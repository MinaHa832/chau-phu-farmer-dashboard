-- Additive risk-case workflow. Existing planning, operation, request, water-demand
-- allocation algorithms and previous RPCs are not replaced by this migration.
begin;
create table public.mekong_risk_cases (
 case_id text primary key,
 farm_id text not null references public.mekong_farms(id),
 rmu text not null, service_area_id text not null,
 season_id text not null,
 case_type text not null check(case_type in ('WATER_SHORTAGE','DELIVERY_DELAY','SALINITY_WARNING')),
 linked_request_id text, source_channel text not null check(source_channel in ('app','phone','paper')),
 status text not null default 'RECEIVED'
  check(status in ('RECEIVED','TRIAGED','FEASIBILITY_REVIEW','OPERATOR_DECISION',
   'PLAN_CHANGE_PENDING','PLAN_PUBLISHED','DELIVERY_IN_PROGRESS','DELIVERY_REVIEW',
   'CORRECTIVE_ACTION_REQUIRED','RESOLVED','CLOSED')),
 priority text not null default 'UNVERIFIED' check(priority in ('P0','P1','P2','UNVERIFIED')),
 received_at timestamptz not null default clock_timestamp(),
 requested_delivery_at timestamptz, required_by_at timestamptz,
 details jsonb not null default '{}'::jsonb, assessment jsonb not null default '{}'::jsonb,
 feasibility jsonb, operator_decision jsonb,
 planning_before jsonb, planning_after jsonb, delivery_review jsonb,
 field_report jsonb, farmer_reply jsonb,
 safety_review jsonb, facility_state jsonb,
 last_notice_id text, version integer not null default 1,
 created_by uuid not null references auth.users(id), updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now(),
 check(rmu=service_area_id),
 check(length(case_id) between 1 and 150)
);
create unique index mekong_risk_linked_request_unique on public.mekong_risk_cases(linked_request_id)
 where linked_request_id is not null;
create index mekong_risk_scope on public.mekong_risk_cases(season_id,rmu,farm_id,status);
alter table public.mekong_risk_cases enable row level security;
revoke all on public.mekong_risk_cases from public,anon,authenticated;

create function public.mekong_case_snapshot(requested_season text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 p public.mekong_profiles; cases jsonb; notices jsonb;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into p from public.mekong_profiles where user_id=auth.uid();
 if not found or not p.approved or p.role='pending'
  then raise exception 'APPROVAL_REQUIRED' using errcode='42501'; end if;
 if requested_season is not null and length(requested_season)>100 then raise exception 'INVALID_INPUT'; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'caseId',c.case_id,'farmId',c.farm_id,'rmu',c.rmu,'serviceAreaId',c.service_area_id,
  'seasonId',c.season_id,'caseType',c.case_type,'linkedRequestId',c.linked_request_id,
  'sourceChannel',c.source_channel,'receivedAt',c.received_at,
  'requestedDeliveryAt',c.requested_delivery_at,'requiredByAt',c.required_by_at,
  'status',c.status,'priority',c.priority,
  'description',c.details->>'description','fieldSalinity',c.details->'fieldSalinity',
  'salinityUnit',c.details->>'salinityUnit','measurementAt',c.details->>'measurementAt',
  'measurementLocation',c.details->>'measurementLocation',
  'measurementSource',c.details->>'measurementSource',
  'evidenceIds',c.details->'evidenceIds',
  'assessment',c.assessment,
  'feasibility',case when p.role='farmer' then
    jsonb_build_object('status',c.feasibility->>'status','reviewedAt',c.feasibility->'reviewedAt')
    else c.feasibility end,
  'operatorDecision',c.operator_decision,
  'planning',c.planning_after,
  'previousPlanning',c.planning_before,
  'deliveryReview',c.delivery_review,
  'fieldReport',case when p.role='farmer' then null else c.field_report end,
  'safetyReview',c.safety_review,'facilityState',c.facility_state,
  'farmerReply',c.farmer_reply,
  'lastNoticeId',c.last_notice_id,
  'history',case when p.role='farmer' then '[]'::jsonb else
   (select coalesce(jsonb_agg(jsonb_build_object('action',a.action,'at',a.at,
      'actorId',a.actor_id,'before',a.before_data,'after',a.after_data) order by a.at),'[]'::jsonb)
    from public.mekong_audit a where a.record_id=c.case_id) end,
  '_version',c.version) order by c.received_at desc),'[]'::jsonb) into cases
 from public.mekong_risk_cases c
 where (requested_season is null or c.season_id=requested_season)
   and (p.role in ('platform','manager')
    or (p.role in ('operator','cooperative') and c.rmu=p.rmu)
    or (p.role='farmer' and c.farm_id=p.farm_id));
 select coalesce(jsonb_agg(n.payload||jsonb_build_object('_version',n.version)
      order by n.payload->>'createdAt' desc),'[]'::jsonb) into notices
 from public.mekong_items n
 where n.kind='notices' and n.payload ? 'caseId'
  and (requested_season is null or n.payload->>'seasonId'=requested_season)
  and (p.role in ('platform','manager')
   or (p.role in ('operator','cooperative') and n.rmu=p.rmu)
   or (p.role='farmer' and n.farm_id=p.farm_id));
 return jsonb_build_object('cases',cases,'caseNotices',notices,'source','SERVER_SCOPED');
end $$;

create function public.mekong_case_command(action text,data jsonb,expected_version integer default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 p public.mekong_profiles; f public.mekong_farms; c public.mekong_risk_cases;
 planning public.mekong_settings; req public.mekong_items; op public.mekong_items;
 delivery public.mekong_delivery_checks; record_id text; caseid text;
 linked text; ch text; requested timestamptz; due timestamptz;
 riskpolicy public.mekong_settings; metric numeric; threshold numeric; safety_status text;
 prior jsonb; after_doc jsonb; planrow jsonb; planweek jsonb; published jsonb;
 nowat timestamptz=clock_timestamp(); tag text; text_note text;
 priority_value text; urgent boolean; late boolean; next_value text; currentvalue numeric;
 delta_hours numeric; allowed boolean; evidence jsonb; accepted boolean;
 notice_channel text; noticeid text; affected text;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into p from public.mekong_profiles where user_id=auth.uid();
 if not found or not p.approved or p.role='pending' then raise exception 'APPROVAL_REQUIRED' using errcode='42501'; end if;
 if action not in ('case.policy.publish','case.manager.safety','case.operator.safety.stop',
   'case.manager.safety.resumeReview','case.operator.safety.resume',
   'case.create','case.triage','case.feasibility','case.operator.decide',
   'case.operator.propose','case.platform.publish','case.operation.link',
   'case.manager.review','case.manager.corrective','case.cooperative.recheck',
   'case.manager.resolve','case.cooperative.close','case.notice.issue',
   'case.farmer.confirm','case.farmer.dispute')
  or data is null or jsonb_typeof(data)<>'object' or octet_length(data::text)>30000
  or expected_version is null or expected_version<0 then raise exception 'INVALID_INPUT'; end if;
 if data ?| array['status','priority','receivedAt','reviewerId','actorId','complianceStatus',
   'approvedPlanVersion','approvedPlanId','actualM3','deliveredM3','approved','confirmedBy']
   then raise exception 'FORGED_STATE' using errcode='42501'; end if;
 -- Risk thresholds are separately versioned and cannot be invented by the classifier.
 if action='case.policy.publish' then
  if p.role<>'platform' then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if data->>'serviceAreaId' !~ '^RMU-(0[1-9]|1[0-8])
 if caseid is null or length(caseid) not between 5 and 150 then raise exception 'INVALID_CASE_ID'; end if;
 perform pg_advisory_xact_lock(hashtextextended('risk-case:'||caseid,0));
 select * into c from public.mekong_risk_cases where case_id=caseid for update;
 if coalesce(c.version,0)<>expected_version then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 if action='case.create' then
  if c.case_id is not null then raise exception 'DUPLICATE_CASE'; end if;
  select * into f from public.mekong_farms
   where id=case when p.role='farmer' then p.farm_id else data->>'farmId' end;
  if f.id is null or not ((p.role='farmer' and f.id=p.farm_id) or
    (p.role='cooperative' and f.rmu=p.rmu)) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  tag=data->>'caseType';if tag not in ('WATER_SHORTAGE','DELIVERY_DELAY','SALINITY_WARNING')
    or length(trim(coalesce(data->>'description','')))<5 then raise exception 'INVALID_INPUT'; end if;
  ch=case when p.role='farmer' then 'app' else data->>'sourceChannel' end;
  if ch not in ('app','phone','paper') then raise exception 'INVALID_SOURCE'; end if;
  if p.role='cooperative' and ch='app' then raise exception 'INVALID_PROXY_SOURCE'; end if;
  linked=nullif(data->>'linkedRequestId','');
  if linked is not null then
   select * into req from public.mekong_items where id=linked and kind='requests';
   if req.id is null or req.farm_id<>f.id then raise exception 'LINKED_REQUEST_MISMATCH'; end if;
  end if;
  if tag<>'SALINITY_WARNING' and linked is null and data->>'requestedDeliveryAt' is null
   then raise exception 'DELIVERY_CONTEXT_REQUIRED'; end if;
  requested=nullif(data->>'requestedDeliveryAt','')::timestamptz;
  due=nullif(data->>'requiredByAt','')::timestamptz;
  if requested is not null and due is not null and requested>due then raise exception 'INVALID_DEADLINE'; end if;
  select * into planning from public.mekong_settings where id='planning';
  if planning.id is null then raise exception 'PUBLISHED_PLAN_REQUIRED'; end if;
  insert into public.mekong_risk_cases
   (case_id,farm_id,rmu,service_area_id,season_id,case_type,linked_request_id,
    source_channel,requested_delivery_at,required_by_at,details,created_by,updated_by)
  values(caseid,f.id,f.rmu,f.rmu,
   coalesce(nullif(planning.payload->>'seasonId',''),'SEASON_UNVERIFIED'),
   tag,linked,ch,requested,due,
   jsonb_build_object('description',left(data->>'description',1500),
    'fieldSalinity',data->'fieldSalinity','salinityUnit',data->>'salinityUnit',
    'measurementAt',data->>'measurementAt','measurementLocation',data->>'measurementLocation',
    'measurementSource',data->>'measurementSource',
    'evidenceIds',case when jsonb_typeof(data->'evidenceIds')='array' then data->'evidenceIds' else '[]'::jsonb end,
    'emergencyFieldCheckRequested',data->'emergencyFieldCheckRequested',
    'createdFrom','CASE_ONLY_NO_DUPLICATE_REQUEST'),p.user_id,p.user_id);
 else
  if c.case_id is null then raise exception 'CASE_NOT_FOUND'; end if;
  select * into f from public.mekong_farms where id=c.farm_id;
  if action in ('case.triage','case.feasibility','case.cooperative.recheck','case.cooperative.close') then
   allowed=p.role='cooperative' and p.rmu=c.rmu;
  elsif action in ('case.operator.decide','case.operator.propose','case.operation.link',
    'case.operator.safety.stop','case.operator.safety.resume') then
   allowed=p.role='operator' and p.rmu=c.rmu;
  elsif action in ('case.platform.publish') then allowed=p.role='platform';
  elsif action in ('case.manager.review','case.manager.corrective','case.manager.resolve',
    'case.manager.safety','case.manager.safety.resumeReview') then
   allowed=p.role='manager';
  elsif action in ('case.farmer.confirm','case.farmer.dispute') then
   allowed=p.role='farmer' and p.farm_id=c.farm_id;
  elsif action='case.notice.issue' then allowed=p.role='platform' or
   (p.role='cooperative' and p.rmu=c.rmu);
  else allowed=false;end if;
  if not coalesce(allowed,false) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  prior=jsonb_build_object('status',c.status,'priority',c.priority,'version',c.version,
   'assessment',c.assessment,'feasibility',c.feasibility,'operatorDecision',c.operator_decision,
   'planning',c.planning_after,'deliveryReview',c.delivery_review,'farmerReply',c.farmer_reply);
  text_note=left(trim(coalesce(data->>'reason',data->>'evidence',data->>'description','')),2000);
  if action='case.manager.safety' then
   -- A manager attests measurement provenance; missing unit, time, location or
   -- registered policy cannot silently pass an intake safety threshold.
   if c.status='CLOSED' or length(trim(coalesce(data->>'evidence','')))<5
    then raise exception 'EVIDENCE_REQUIRED'; end if;
   metric=nullif(data->>'fieldSalinity','')::numeric;
   if metric is not null and metric<0 then raise exception 'INVALID_SALINITY'; end if;
   safety_status='MEASUREMENT_REQUIRED';
   if metric is not null then
    safety_status='UNVERIFIED';
    if length(trim(coalesce(data->>'salinityUnit','')))>0
      and length(trim(coalesce(data->>'measurementLocation','')))>0
      and length(trim(coalesce(data->>'measurementSource','')))>0
      and nullif(data->>'measurementAt','')::timestamptz is not null
      and length(trim(coalesce(data->>'crop','')))>0
      and length(trim(coalesce(data->>'growthStage','')))>0 then
       record_id='case-risk-policy:'||c.rmu||':'||(data->>'crop')||':'||(data->>'growthStage');
       select * into riskpolicy from public.mekong_settings where id=record_id;
       if riskpolicy.id is not null and riskpolicy.payload->>'policyStatus'='REGISTERED_REVIEWED_SOURCE'
         and riskpolicy.payload->>'salinityUnit'=data->>'salinityUnit' then
         threshold=(riskpolicy.payload->>'salinityThreshold')::numeric;
         safety_status=case when metric>threshold then 'INTAKE_HOLD_RECOMMENDED'
                           else 'WITHIN_COMPARISON_THRESHOLD' end;
       end if;
    end if;
   end if;
   if coalesce((data->>'officialConflictReported')::boolean,false)
     then safety_status='RECHECK_REQUIRED'; end if;
   if safety_status='INTAKE_HOLD_RECOMMENDED' or
      coalesce((data->>'facilityUnsafeVerified')::boolean,false) then priority_value='P0';
   else priority_value=c.priority; end if;
   update public.mekong_risk_cases set safety_review=jsonb_build_object(
     'status',safety_status,'fieldSalinity',metric,
     'salinityUnit',data->>'salinityUnit','measurementAt',data->>'measurementAt',
     'measurementLocation',data->>'measurementLocation',
     'measurementSource',data->>'measurementSource',
     'crop',data->>'crop','growthStage',data->>'growthStage',
     'policyId',riskpolicy.id,'policyVersion',riskpolicy.version,
     'threshold',threshold,'evidence',left(data->>'evidence',2000),
     'facilityUnsafeVerified',coalesce((data->>'facilityUnsafeVerified')::boolean,false),
     'reviewedBy',p.user_id,'reviewedAt',nowat,'notAnAutomaticPumpStop',true),
     priority=priority_value,version=version+1,
     updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.operator.safety.stop' then
   if c.status='CLOSED' or c.safety_review is null or
      (c.safety_review->>'status'<>'INTAKE_HOLD_RECOMMENDED' and
       c.safety_review->>'facilityUnsafeVerified'<>'true') or
      length(trim(coalesce(data->>'reason','')))<5 or
      length(trim(coalesce(data->>'approvedProcedureId','')))<3 or
      length(trim(coalesce(data->>'resumeConditions','')))<5 or
      nullif(data->>'actualStoppedAt','')::timestamptz is null
      then raise exception 'STOP_AUTHORIZATION_REQUIRED'; end if;
   update public.mekong_risk_cases set facility_state=jsonb_build_object(
     'status','ACTUALLY_STOPPED','operatorId',p.user_id,
     'actualStoppedAt',(data->>'actualStoppedAt')::timestamptz,
     'reason',left(data->>'reason',2000),
     'procedureId',data->>'approvedProcedureId',
     'resumeConditions',left(data->>'resumeConditions',2000),
     'recordedAt',nowat,'pumpControlExecutedByPlatform',false),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.manager.safety.resumeReview' then
   if c.facility_state->>'status'<>'ACTUALLY_STOPPED'
      or c.facility_state->>'operatorId'=p.user_id::text
      or data->>'waterRetested'<>'true' or data->>'facilityInspected'<>'true'
      or length(trim(coalesce(data->>'evidence','')))<5
      then raise exception 'RESUME_VERIFICATION_REQUIRED'; end if;
   update public.mekong_risk_cases set facility_state=c.facility_state||
     jsonb_build_object('resumeStatus','RESUME_REVIEW_READY',
      'resumeReviewedBy',p.user_id,'resumeReviewedAt',nowat,
      'resumeEvidence',left(data->>'evidence',2000)),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.operator.safety.resume' then
   if c.facility_state->>'status'<>'ACTUALLY_STOPPED' or
      c.facility_state->>'resumeStatus'<>'RESUME_REVIEW_READY' or
      c.facility_state->>'resumeReviewedBy'=p.user_id::text
      or nullif(data->>'actualResumedAt','')::timestamptz is null
      or length(trim(coalesce(data->>'reason','')))<5
      then raise exception 'RESUME_AUTHORIZATION_REQUIRED'; end if;
   update public.mekong_risk_cases set facility_state=c.facility_state||
     jsonb_build_object('status','ACTUALLY_RESUMED',
      'actualResumedAt',(data->>'actualResumedAt')::timestamptz,
      'resumedBy',p.user_id,'resumeReason',left(data->>'reason',2000),
      'recordedAt',nowat),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  if action='case.triage' then
   if c.status<>'RECEIVED' then raise exception 'INVALID_TRANSITION'; end if;
   urgent=coalesce((c.details->>'emergencyFieldCheckRequested')::boolean,false);
   due=c.required_by_at;
   late=coalesce((data->>'approvedDelayConfirmed')::boolean,false);
   priority_value=case when urgent then 'P0'
    when late or (due is not null and due<=nowat+interval '24 hours') then 'P1'
    when due is not null then 'P2' else 'UNVERIFIED' end;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set status='TRIAGED',priority=priority_value,
     assessment=jsonb_build_object('reviewedBy',p.user_id,'at',nowat,
       'priority',priority_value,'reason',text_note,
       'salinityStatus',case when c.case_type='SALINITY_WARNING' then 'MEASUREMENT_REQUIRED' else 'NOT_EVALUATED' end,
       'serviceTargets',case priority_value
        when 'P0' then jsonb_build_object('acknowledgeMinutes',30)
        when 'P1' then jsonb_build_object('acknowledgeMinutes',60,'fieldStartMinutes',120,'decisionMinutes',240)
        when 'P2' then jsonb_build_object('acknowledgeMinutes',240,'decisionMinutes',1440)
        else '{}'::jsonb end,
       'deadlineBasis','PILOT_TARGET_NOT_LAW'),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.feasibility' then
   if c.status<>'TRIAGED' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   select * into planning from public.mekong_settings where id='planning';
   update public.mekong_risk_cases set status='FEASIBILITY_REVIEW',
     feasibility=jsonb_build_object('status','UNVERIFIED',
      'connectionStatus',coalesce(data->>'connectionStatus','UNVERIFIED'),
      'facilityStatus',coalesce(data->>'facilityStatus','UNVERIFIED'),
      'qualityStatus',coalesce(data->>'qualityStatus','UNVERIFIED'),
      'publishedPlanningVersion',planning.version,
      'source','REVIEW_INPUT_NOT_VERIFIED_SUPPLY','reviewedBy',p.user_id,'reviewedAt',nowat,
      'reason',text_note),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.operator.decide' then
   if c.status<>'FEASIBILITY_REVIEW' then raise exception 'INVALID_TRANSITION'; end if;
   if data->>'decision' not in ('REDELIVERY','RESCHEDULE','CANNOT_SUPPLY') or
      length(text_note)<5 or length(trim(coalesce(data->>'evidence','')))<5
      then raise exception 'DECISION_EVIDENCE_REQUIRED'; end if;
   requested=nullif(data->>'proposedDeliveryAt','')::timestamptz;
   if data->>'decision'<>'CANNOT_SUPPLY' and requested is null then raise exception 'PROPOSED_TIME_REQUIRED'; end if;
   update public.mekong_risk_cases set status='OPERATOR_DECISION',
     operator_decision=jsonb_build_object('decision',data->>'decision',
      'reason',text_note,'evidence',left(data->>'evidence',2000),
      'proposedDeliveryAt',requested,'operatorId',p.user_id,
      'decidedAt',nowat,'supplyGuaranteed',false),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.operator.propose' then
   if c.status<>'OPERATOR_DECISION' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   select * into planning from public.mekong_settings where id='planning';
   if planning.id is null or coalesce((planning.payload->>'stale')::boolean,false)
    then raise exception 'PLAN_CHANGED'; end if;
   if planning.version<>coalesce((data->>'expectedPublishedPlanVersion')::integer,-1)
    then raise exception 'VERSION_CONFLICT'; end if;
   tag=data->>'weekStart';
   select w.value into planweek from jsonb_array_elements(planning.payload->'plan'->'weeks') w(value)
    where w.value->>'startDate'=tag;
   if planweek is null then raise exception 'WEEK_NOT_FOUND'; end if;
   select r.value into planrow from jsonb_array_elements(planweek->'rows') r(value)
     where r.value->>'farmId'=f.id;
   if planrow is null then raise exception 'PLAN_NOT_FOUND'; end if;
   update public.mekong_risk_cases set status='PLAN_CHANGE_PENDING',
     planning_before=jsonb_build_object('weekStart',tag,'farmId',f.id,
      'approvedPlanVersion',planning.version,'originalDeliveryAt',planrow->>'approvedDeliveryStartAt',
      'plannedM3',planrow->'plannedM3','row',planrow,'planningPublishedAt',planning.payload->>'publishedAt'),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.platform.publish' then
   if c.status<>'PLAN_CHANGE_PENDING' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   select * into planning from public.mekong_settings where id='planning' for share;
   if planning.id is null or coalesce((planning.payload->>'stale')::boolean,false)
    or planning.version<>(c.planning_before->>'approvedPlanVersion')::integer then raise exception 'PLAN_CHANGED'; end if;
   if data->>'approvedPlanSourceVersion' is distinct from planning.version::text then raise exception 'PLAN_CHANGED'; end if;
   if c.operator_decision->>'decision' not in ('REDELIVERY','RESCHEDULE','CANNOT_SUPPLY')
    then raise exception 'DECISION_MISSING'; end if;
   tag=c.planning_before->>'weekStart';
   published=jsonb_build_object('caseId',caseid,'weekStart',tag,'farmId',f.id,
     'originalDeliveryAt',c.planning_before->>'originalDeliveryAt',
     'revisedDeliveryAt',c.operator_decision->>'proposedDeliveryAt',
     'reason',text_note,'approvedBy',p.user_id,'publishedAt',nowat,
     'approvedPlanVersion',planning.version,'planId','planning:'||planning.version,
     'plannedM3Unchanged',true,'status','CASE_SCHEDULE_PUBLISHED',
     'decision',c.operator_decision->>'decision');
   -- Publication of an operational schedule overlay. The 45/30/15/10 algorithm,
   -- underlying week rows, AWD/ETc computations and pump records stay untouched.
   insert into public.mekong_settings(id,payload,version) values('case-plan:'||caseid,published,1)
     on conflict(id) do update set payload=excluded.payload,version=public.mekong_settings.version+1;
   update public.mekong_risk_cases set status='PLAN_PUBLISHED',planning_after=published,
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.operation.link' then
   if c.status<>'PLAN_PUBLISHED' then raise exception 'INVALID_TRANSITION'; end if;
   tag=c.planning_before->>'weekStart';
   select * into op from public.mekong_items where kind='operations' and id=tag||'|'||f.id;
   if op.id is null or op.rmu<>c.rmu then raise exception 'OPERATION_EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set status='DELIVERY_IN_PROGRESS',
    field_report=jsonb_build_object('operationId',op.id,'operationVersion',op.version,
      'status',op.payload->>'status','actualM3',op.payload->'actualM3',
      'source','EXISTING_OPERATION_ONLY_NOT_DUPLICATED','linkedAt',nowat),
    version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.manager.review' then
   if c.status<>'DELIVERY_IN_PROGRESS' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   select * into delivery from public.mekong_delivery_checks d where d.farm_id=c.farm_id
     and d.week_start=(c.planning_before->>'weekStart')::date
     and d.approved_plan_version=(c.planning_after->>'approvedPlanVersion')::integer
     order by d.version desc limit 1;
   next_value=coalesce(delivery.compliance_status,'UNVERIFIED');
   if delivery.id is null or (delivery.independent_review->>'status'<>'VERIFIED')
    or (delivery.operation_version is distinct from
      (select version from public.mekong_items where kind='operations'
       and id=(c.planning_before->>'weekStart')||'|'||c.farm_id))
     then next_value='UNVERIFIED'; end if;
   if delivery.independent_review->>'reviewerId'=p.user_id::text and
     delivery.operator_record->>'operatorId'=p.user_id::text then raise exception 'SELF_REVIEW_FORBIDDEN'; end if;
   update public.mekong_risk_cases set status='DELIVERY_REVIEW',
      delivery_review=jsonb_build_object('complianceStatus',next_value,
       'deliveryId',delivery.id,'deliveryVersion',delivery.version,
       'reviewedBy',p.user_id,'at',nowat,'note',text_note,
       'failureCause','CAUSE_UNVERIFIED','responsibility','NOT_ASSESSED'),
      version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.manager.corrective' then
   if c.status<>'DELIVERY_REVIEW' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set status='CORRECTIVE_ACTION_REQUIRED',
     delivery_review=c.delivery_review||jsonb_build_object('correctiveAction',text_note,
       'recheckAt',data->>'recheckAt','failureCause',
       case when c.delivery_review->>'complianceStatus'<>'NON_COMPLIANT' then 'CAUSE_UNVERIFIED'
         when data->>'verifiedFailureCause' in ('RULE_OR_PLAN_ISSUE','EXECUTION_FAILURE')
           and length(trim(coalesce(data->>'causeEvidence','')))>5 then data->>'verifiedFailureCause'
         else 'CAUSE_UNVERIFIED' end,'responsibility','NOT_ASSESSED'),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.cooperative.recheck' then
   if c.status<>'CORRECTIVE_ACTION_REQUIRED' or length(text_note)<5
    then raise exception 'INVALID_TRANSITION'; end if;
   update public.mekong_risk_cases set status='FEASIBILITY_REVIEW',
     feasibility=c.feasibility||jsonb_build_object('recheckRequestedBy',p.user_id,
        'recheckReason',text_note,'recheckAt',nowat),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.manager.resolve' then
   if c.status<>'DELIVERY_REVIEW' or
    c.delivery_review->>'complianceStatus' not in ('COMPLIANT','NOT_REQUIRED') or
    c.last_notice_id is null or c.farmer_reply->>'status'='DISPUTED'
    then raise exception 'CLOSE_BLOCKED'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set status='RESOLVED',
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.cooperative.close' then
   if c.status<>'RESOLVED' or c.last_notice_id is null or
    c.farmer_reply->>'status'='DISPUTED' or c.operator_decision is null
    or c.delivery_review->>'complianceStatus' not in ('COMPLIANT','NOT_REQUIRED')
    then raise exception 'CLOSE_BLOCKED'; end if;
   update public.mekong_risk_cases set status='CLOSED',
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.notice.issue' then
   if c.status not in ('PLAN_PUBLISHED','DELIVERY_IN_PROGRESS','DELIVERY_REVIEW',
    'CORRECTIVE_ACTION_REQUIRED','RESOLVED','CLOSED') then raise exception 'NOTICE_NOT_READY'; end if;
   select payload->>'channel' into notice_channel from public.mekong_settings where id='notice-pref:'||f.id;
   notice_channel=coalesce(notice_channel,'app');
   if data->>'channel' is distinct from notice_channel then raise exception 'CHANNEL_MISMATCH'; end if;
   noticeid='CASE-NOTICE-'||caseid||'-'||c.version::text;
   if exists(select 1 from public.mekong_items where id=noticeid) then raise exception 'DUPLICATE_NOTICE'; end if;
   insert into public.mekong_items(id,kind,farm_id,rmu,payload,version,created_by,updated_by)
    values(noticeid,'notices',c.farm_id,c.rmu,jsonb_build_object(
      'id',noticeid,'caseId',caseid,'seasonId',c.season_id,'farmId',c.farm_id,
      'farmName',f.payload->>'name','rmu',c.rmu,'channel',notice_channel,
      'status','issued','issuedBy',p.role,'issuedAt',nowat,'weekStart',
       c.planning_before->>'weekStart','plannedM3',c.planning_before->'plannedM3',
      'requestM3',c.planning_before->'row'->'requestM3',
      'originalDeliveryAt',c.planning_before->>'originalDeliveryAt',
      'revisedDeliveryAt',c.planning_after->>'revisedDeliveryAt',
      'caseStatus',c.status,'reason',c.planning_after->>'reason',
      'createdAt',nowat,'updatedAt',nowat,'history',jsonb_build_array(
        jsonb_build_object('at',nowat,'role',p.role,'action','case.notice.issue'))),
      1,p.user_id,p.user_id);
   update public.mekong_risk_cases set last_notice_id=noticeid,
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action in ('case.farmer.confirm','case.farmer.dispute') then
   if c.status='CLOSED' then raise exception 'CLOSE_BLOCKED'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set farmer_reply=jsonb_build_object(
      'status',case when action='case.farmer.dispute' then 'DISPUTED' else 'CONFIRMED' end,
      'reason',text_note,'reviewedAt',nowat,'reporterId',p.user_id),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
   if action='case.farmer.dispute' then
     -- Invalidate independent performance-eligibility until dispute is resolved.
     update public.mekong_delivery_checks set compliance_status='UNVERIFIED',
       version=version+1,updated_by=p.user_id,updated_at=nowat
     where farm_id=c.farm_id and week_start=(c.planning_before->>'weekStart')::date;
   end if;
  else raise exception 'INVALID_ACTION'; end if;
 end if;
 select * into c from public.mekong_risk_cases where case_id=caseid;
 after_doc=jsonb_build_object('status',c.status,'priority',c.priority,'version',c.version,
   'assessment',c.assessment,'feasibility',c.feasibility,'operatorDecision',c.operator_decision,
   'planning',c.planning_after,'deliveryReview',c.delivery_review,'farmerReply',c.farmer_reply);
 insert into public.mekong_audit(actor_id,action,record_id,before_data,after_data)
 values(p.user_id,action,caseid,prior,after_doc);
 return public.mekong_case_snapshot(c.season_id);
end $$;
revoke all on function public.mekong_case_snapshot(text) from public,anon;
revoke all on function public.mekong_case_command(text,jsonb,integer) from public,anon;
grant execute on function public.mekong_case_snapshot(text) to authenticated;
grant execute on function public.mekong_case_command(text,jsonb,integer) to authenticated;
commit;

    or length(trim(coalesce(data->>'crop','')))=0
    or length(trim(coalesce(data->>'growthStage','')))=0
    or length(trim(coalesce(data->>'salinityUnit','')))=0
    or length(trim(coalesce(data->>'source','')))<5
    or length(trim(coalesce(data->>'evidence','')))<5
    or jsonb_typeof(data->'salinityThreshold')<>'number'
    or (data->>'salinityThreshold')::numeric<0
    or coalesce((data->>'demo')::boolean,false)
    then raise exception 'POLICY_EVIDENCE_REQUIRED'; end if;
  record_id='case-risk-policy:'||(data->>'serviceAreaId')||':'||
    (data->>'crop')||':'||(data->>'growthStage');
  if length(record_id)>250 then raise exception 'INVALID_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtextextended('risk-policy:'||record_id,0));
  select * into riskpolicy from public.mekong_settings where id=record_id for update;
  if coalesce(riskpolicy.version,0)<>expected_version then raise exception 'VERSION_CONFLICT'; end if;
  prior=riskpolicy.payload;
  after_doc=jsonb_build_object('serviceAreaId',data->>'serviceAreaId',
   'crop',data->>'crop','growthStage',data->>'growthStage',
   'salinityThreshold',(data->>'salinityThreshold')::numeric,
   'salinityUnit',data->>'salinityUnit','source',data->>'source',
   'evidence',data->>'evidence','policyStatus','REGISTERED_REVIEWED_SOURCE',
   'reviewedBy',p.user_id,'reviewedAt',nowat,'isLegalStandard',false);
  insert into public.mekong_settings(id,payload,version)
   values(record_id,after_doc,1)
   on conflict(id) do update set payload=excluded.payload,version=public.mekong_settings.version+1;
  insert into public.mekong_audit(actor_id,action,record_id,before_data,after_data)
   values(p.user_id,action,record_id,prior,after_doc);
  return jsonb_build_object('policyId',record_id,'status','REGISTERED_REVIEWED_SOURCE',
    'isLegalStandard',false);
 end if;
 caseid=data->>'caseId';
 if caseid is null or length(caseid) not between 5 and 150 then raise exception 'INVALID_CASE_ID'; end if;
 perform pg_advisory_xact_lock(hashtextextended('risk-case:'||caseid,0));
 select * into c from public.mekong_risk_cases where case_id=caseid for update;
 if coalesce(c.version,0)<>expected_version then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 if action='case.create' then
  if c.case_id is not null then raise exception 'DUPLICATE_CASE'; end if;
  select * into f from public.mekong_farms
   where id=case when p.role='farmer' then p.farm_id else data->>'farmId' end;
  if f.id is null or not ((p.role='farmer' and f.id=p.farm_id) or
    (p.role='cooperative' and f.rmu=p.rmu)) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  tag=data->>'caseType';if tag not in ('WATER_SHORTAGE','DELIVERY_DELAY','SALINITY_WARNING')
    or length(trim(coalesce(data->>'description','')))<5 then raise exception 'INVALID_INPUT'; end if;
  ch=case when p.role='farmer' then 'app' else data->>'sourceChannel' end;
  if ch not in ('app','phone','paper') then raise exception 'INVALID_SOURCE'; end if;
  if p.role='cooperative' and ch='app' then raise exception 'INVALID_PROXY_SOURCE'; end if;
  linked=nullif(data->>'linkedRequestId','');
  if linked is not null then
   select * into req from public.mekong_items where id=linked and kind='requests';
   if req.id is null or req.farm_id<>f.id then raise exception 'LINKED_REQUEST_MISMATCH'; end if;
  end if;
  if tag<>'SALINITY_WARNING' and linked is null and data->>'requestedDeliveryAt' is null
   then raise exception 'DELIVERY_CONTEXT_REQUIRED'; end if;
  requested=nullif(data->>'requestedDeliveryAt','')::timestamptz;
  due=nullif(data->>'requiredByAt','')::timestamptz;
  if requested is not null and due is not null and requested>due then raise exception 'INVALID_DEADLINE'; end if;
  select * into planning from public.mekong_settings where id='planning';
  if planning.id is null then raise exception 'PUBLISHED_PLAN_REQUIRED'; end if;
  insert into public.mekong_risk_cases
   (case_id,farm_id,rmu,service_area_id,season_id,case_type,linked_request_id,
    source_channel,requested_delivery_at,required_by_at,details,created_by,updated_by)
  values(caseid,f.id,f.rmu,f.rmu,
   coalesce(nullif(planning.payload->>'seasonId',''),'SEASON_UNVERIFIED'),
   tag,linked,ch,requested,due,
   jsonb_build_object('description',left(data->>'description',1500),
    'fieldSalinity',data->'fieldSalinity','salinityUnit',data->>'salinityUnit',
    'measurementAt',data->>'measurementAt','measurementLocation',data->>'measurementLocation',
    'measurementSource',data->>'measurementSource',
    'evidenceIds',case when jsonb_typeof(data->'evidenceIds')='array' then data->'evidenceIds' else '[]'::jsonb end,
    'emergencyFieldCheckRequested',data->'emergencyFieldCheckRequested',
    'createdFrom','CASE_ONLY_NO_DUPLICATE_REQUEST'),p.user_id,p.user_id);
 else
  if c.case_id is null then raise exception 'CASE_NOT_FOUND'; end if;
  select * into f from public.mekong_farms where id=c.farm_id;
  if action in ('case.triage','case.feasibility','case.cooperative.recheck','case.cooperative.close') then
   allowed=p.role='cooperative' and p.rmu=c.rmu;
  elsif action in ('case.operator.decide','case.operator.propose','case.operation.link') then
   allowed=p.role='operator' and p.rmu=c.rmu;
  elsif action in ('case.platform.publish') then allowed=p.role='platform';
  elsif action in ('case.manager.review','case.manager.corrective','case.manager.resolve') then
   allowed=p.role='manager';
  elsif action in ('case.farmer.confirm','case.farmer.dispute') then
   allowed=p.role='farmer' and p.farm_id=c.farm_id;
  elsif action='case.notice.issue' then allowed=p.role='platform' or
   (p.role='cooperative' and p.rmu=c.rmu);
  else allowed=false;end if;
  if not coalesce(allowed,false) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  prior=jsonb_build_object('status',c.status,'priority',c.priority,'version',c.version,
   'assessment',c.assessment,'feasibility',c.feasibility,'operatorDecision',c.operator_decision,
   'planning',c.planning_after,'deliveryReview',c.delivery_review,'farmerReply',c.farmer_reply);
  text_note=left(trim(coalesce(data->>'reason',data->>'evidence',data->>'description','')),2000);
  if action='case.triage' then
   if c.status<>'RECEIVED' then raise exception 'INVALID_TRANSITION'; end if;
   urgent=coalesce((c.details->>'emergencyFieldCheckRequested')::boolean,false);
   due=c.required_by_at;
   late=coalesce((data->>'approvedDelayConfirmed')::boolean,false);
   priority_value=case when urgent then 'P0'
    when late or (due is not null and due<=nowat+interval '24 hours') then 'P1'
    when due is not null then 'P2' else 'UNVERIFIED' end;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set status='TRIAGED',priority=priority_value,
     assessment=jsonb_build_object('reviewedBy',p.user_id,'at',nowat,
       'priority',priority_value,'reason',text_note,
       'salinityStatus',case when c.case_type='SALINITY_WARNING' then 'MEASUREMENT_REQUIRED' else 'NOT_EVALUATED' end,
       'serviceTargets',case priority_value
        when 'P0' then jsonb_build_object('acknowledgeMinutes',30)
        when 'P1' then jsonb_build_object('acknowledgeMinutes',60,'fieldStartMinutes',120,'decisionMinutes',240)
        when 'P2' then jsonb_build_object('acknowledgeMinutes',240,'decisionMinutes',1440)
        else '{}'::jsonb end,
       'deadlineBasis','PILOT_TARGET_NOT_LAW'),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.feasibility' then
   if c.status<>'TRIAGED' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   select * into planning from public.mekong_settings where id='planning';
   update public.mekong_risk_cases set status='FEASIBILITY_REVIEW',
     feasibility=jsonb_build_object('status','UNVERIFIED',
      'connectionStatus',coalesce(data->>'connectionStatus','UNVERIFIED'),
      'facilityStatus',coalesce(data->>'facilityStatus','UNVERIFIED'),
      'qualityStatus',coalesce(data->>'qualityStatus','UNVERIFIED'),
      'publishedPlanningVersion',planning.version,
      'source','REVIEW_INPUT_NOT_VERIFIED_SUPPLY','reviewedBy',p.user_id,'reviewedAt',nowat,
      'reason',text_note),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.operator.decide' then
   if c.status<>'FEASIBILITY_REVIEW' then raise exception 'INVALID_TRANSITION'; end if;
   if data->>'decision' not in ('REDELIVERY','RESCHEDULE','CANNOT_SUPPLY') or
      length(text_note)<5 or length(trim(coalesce(data->>'evidence','')))<5
      then raise exception 'DECISION_EVIDENCE_REQUIRED'; end if;
   requested=nullif(data->>'proposedDeliveryAt','')::timestamptz;
   if data->>'decision'<>'CANNOT_SUPPLY' and requested is null then raise exception 'PROPOSED_TIME_REQUIRED'; end if;
   update public.mekong_risk_cases set status='OPERATOR_DECISION',
     operator_decision=jsonb_build_object('decision',data->>'decision',
      'reason',text_note,'evidence',left(data->>'evidence',2000),
      'proposedDeliveryAt',requested,'operatorId',p.user_id,
      'decidedAt',nowat,'supplyGuaranteed',false),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.operator.propose' then
   if c.status<>'OPERATOR_DECISION' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   select * into planning from public.mekong_settings where id='planning';
   if planning.id is null or coalesce((planning.payload->>'stale')::boolean,false)
    then raise exception 'PLAN_CHANGED'; end if;
   if planning.version<>coalesce((data->>'expectedPublishedPlanVersion')::integer,-1)
    then raise exception 'VERSION_CONFLICT'; end if;
   tag=data->>'weekStart';
   select w.value into planweek from jsonb_array_elements(planning.payload->'plan'->'weeks') w(value)
    where w.value->>'startDate'=tag;
   if planweek is null then raise exception 'WEEK_NOT_FOUND'; end if;
   select r.value into planrow from jsonb_array_elements(planweek->'rows') r(value)
     where r.value->>'farmId'=f.id;
   if planrow is null then raise exception 'PLAN_NOT_FOUND'; end if;
   update public.mekong_risk_cases set status='PLAN_CHANGE_PENDING',
     planning_before=jsonb_build_object('weekStart',tag,'farmId',f.id,
      'approvedPlanVersion',planning.version,'originalDeliveryAt',planrow->>'approvedDeliveryStartAt',
      'plannedM3',planrow->'plannedM3','row',planrow,'planningPublishedAt',planning.payload->>'publishedAt'),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.platform.publish' then
   if c.status<>'PLAN_CHANGE_PENDING' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   select * into planning from public.mekong_settings where id='planning' for share;
   if planning.id is null or coalesce((planning.payload->>'stale')::boolean,false)
    or planning.version<>(c.planning_before->>'approvedPlanVersion')::integer then raise exception 'PLAN_CHANGED'; end if;
   if data->>'approvedPlanSourceVersion' is distinct from planning.version::text then raise exception 'PLAN_CHANGED'; end if;
   if c.operator_decision->>'decision' not in ('REDELIVERY','RESCHEDULE','CANNOT_SUPPLY')
    then raise exception 'DECISION_MISSING'; end if;
   tag=c.planning_before->>'weekStart';
   published=jsonb_build_object('caseId',caseid,'weekStart',tag,'farmId',f.id,
     'originalDeliveryAt',c.planning_before->>'originalDeliveryAt',
     'revisedDeliveryAt',c.operator_decision->>'proposedDeliveryAt',
     'reason',text_note,'approvedBy',p.user_id,'publishedAt',nowat,
     'approvedPlanVersion',planning.version,'planId','planning:'||planning.version,
     'plannedM3Unchanged',true,'status','CASE_SCHEDULE_PUBLISHED',
     'decision',c.operator_decision->>'decision');
   -- Publication of an operational schedule overlay. The 45/30/15/10 algorithm,
   -- underlying week rows, AWD/ETc computations and pump records stay untouched.
   insert into public.mekong_settings(id,payload,version) values('case-plan:'||caseid,published,1)
     on conflict(id) do update set payload=excluded.payload,version=public.mekong_settings.version+1;
   update public.mekong_risk_cases set status='PLAN_PUBLISHED',planning_after=published,
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.operation.link' then
   if c.status<>'PLAN_PUBLISHED' then raise exception 'INVALID_TRANSITION'; end if;
   tag=c.planning_before->>'weekStart';
   select * into op from public.mekong_items where kind='operations' and id=tag||'|'||f.id;
   if op.id is null or op.rmu<>c.rmu then raise exception 'OPERATION_EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set status='DELIVERY_IN_PROGRESS',
    field_report=jsonb_build_object('operationId',op.id,'operationVersion',op.version,
      'status',op.payload->>'status','actualM3',op.payload->'actualM3',
      'source','EXISTING_OPERATION_ONLY_NOT_DUPLICATED','linkedAt',nowat),
    version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.manager.review' then
   if c.status<>'DELIVERY_IN_PROGRESS' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   select * into delivery from public.mekong_delivery_checks d where d.farm_id=c.farm_id
     and d.week_start=(c.planning_before->>'weekStart')::date
     and d.approved_plan_version=(c.planning_after->>'approvedPlanVersion')::integer
     order by d.version desc limit 1;
   next_value=coalesce(delivery.compliance_status,'UNVERIFIED');
   if delivery.id is null or (delivery.independent_review->>'status'<>'VERIFIED')
    or (delivery.operation_version is distinct from
      (select version from public.mekong_items where kind='operations'
       and id=(c.planning_before->>'weekStart')||'|'||c.farm_id))
     then next_value='UNVERIFIED'; end if;
   if delivery.independent_review->>'reviewerId'=p.user_id::text and
     delivery.operator_record->>'operatorId'=p.user_id::text then raise exception 'SELF_REVIEW_FORBIDDEN'; end if;
   update public.mekong_risk_cases set status='DELIVERY_REVIEW',
      delivery_review=jsonb_build_object('complianceStatus',next_value,
       'deliveryId',delivery.id,'deliveryVersion',delivery.version,
       'reviewedBy',p.user_id,'at',nowat,'note',text_note,
       'failureCause','CAUSE_UNVERIFIED','responsibility','NOT_ASSESSED'),
      version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.manager.corrective' then
   if c.status<>'DELIVERY_REVIEW' then raise exception 'INVALID_TRANSITION'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set status='CORRECTIVE_ACTION_REQUIRED',
     delivery_review=c.delivery_review||jsonb_build_object('correctiveAction',text_note,
       'recheckAt',data->>'recheckAt','failureCause',
       case when c.delivery_review->>'complianceStatus'<>'NON_COMPLIANT' then 'CAUSE_UNVERIFIED'
         when data->>'verifiedFailureCause' in ('RULE_OR_PLAN_ISSUE','EXECUTION_FAILURE')
           and length(trim(coalesce(data->>'causeEvidence','')))>5 then data->>'verifiedFailureCause'
         else 'CAUSE_UNVERIFIED' end,'responsibility','NOT_ASSESSED'),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.cooperative.recheck' then
   if c.status<>'CORRECTIVE_ACTION_REQUIRED' or length(text_note)<5
    then raise exception 'INVALID_TRANSITION'; end if;
   update public.mekong_risk_cases set status='FEASIBILITY_REVIEW',
     feasibility=c.feasibility||jsonb_build_object('recheckRequestedBy',p.user_id,
        'recheckReason',text_note,'recheckAt',nowat),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.manager.resolve' then
   if c.status<>'DELIVERY_REVIEW' or
    c.delivery_review->>'complianceStatus' not in ('COMPLIANT','NOT_REQUIRED') or
    c.last_notice_id is null or c.farmer_reply->>'status'='DISPUTED'
    then raise exception 'CLOSE_BLOCKED'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set status='RESOLVED',
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.cooperative.close' then
   if c.status<>'RESOLVED' or c.last_notice_id is null or
    c.farmer_reply->>'status'='DISPUTED' or c.operator_decision is null
    or c.delivery_review->>'complianceStatus' not in ('COMPLIANT','NOT_REQUIRED')
    then raise exception 'CLOSE_BLOCKED'; end if;
   update public.mekong_risk_cases set status='CLOSED',
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action='case.notice.issue' then
   if c.status not in ('PLAN_PUBLISHED','DELIVERY_IN_PROGRESS','DELIVERY_REVIEW',
    'CORRECTIVE_ACTION_REQUIRED','RESOLVED','CLOSED') then raise exception 'NOTICE_NOT_READY'; end if;
   select payload->>'channel' into notice_channel from public.mekong_settings where id='notice-pref:'||f.id;
   notice_channel=coalesce(notice_channel,'app');
   if data->>'channel' is distinct from notice_channel then raise exception 'CHANNEL_MISMATCH'; end if;
   noticeid='CASE-NOTICE-'||caseid||'-'||c.version::text;
   if exists(select 1 from public.mekong_items where id=noticeid) then raise exception 'DUPLICATE_NOTICE'; end if;
   insert into public.mekong_items(id,kind,farm_id,rmu,payload,version,created_by,updated_by)
    values(noticeid,'notices',c.farm_id,c.rmu,jsonb_build_object(
      'id',noticeid,'caseId',caseid,'seasonId',c.season_id,'farmId',c.farm_id,
      'farmName',f.payload->>'name','rmu',c.rmu,'channel',notice_channel,
      'status','issued','issuedBy',p.role,'issuedAt',nowat,'weekStart',
       c.planning_before->>'weekStart','plannedM3',c.planning_before->'plannedM3',
      'requestM3',c.planning_before->'row'->'requestM3',
      'originalDeliveryAt',c.planning_before->>'originalDeliveryAt',
      'revisedDeliveryAt',c.planning_after->>'revisedDeliveryAt',
      'caseStatus',c.status,'reason',c.planning_after->>'reason',
      'createdAt',nowat,'updatedAt',nowat,'history',jsonb_build_array(
        jsonb_build_object('at',nowat,'role',p.role,'action','case.notice.issue'))),
      1,p.user_id,p.user_id);
   update public.mekong_risk_cases set last_notice_id=noticeid,
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
  elsif action in ('case.farmer.confirm','case.farmer.dispute') then
   if c.status='CLOSED' then raise exception 'CLOSE_BLOCKED'; end if;
   if length(text_note)<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   update public.mekong_risk_cases set farmer_reply=jsonb_build_object(
      'status',case when action='case.farmer.dispute' then 'DISPUTED' else 'CONFIRMED' end,
      'reason',text_note,'reviewedAt',nowat,'reporterId',p.user_id),
     version=version+1,updated_by=p.user_id,updated_at=nowat where case_id=caseid;
   if action='case.farmer.dispute' then
     -- Invalidate independent performance-eligibility until dispute is resolved.
     update public.mekong_delivery_checks set compliance_status='UNVERIFIED',
       version=version+1,updated_by=p.user_id,updated_at=nowat
     where farm_id=c.farm_id and week_start=(c.planning_before->>'weekStart')::date;
   end if;
  else raise exception 'INVALID_ACTION'; end if;
 end if;
 select * into c from public.mekong_risk_cases where case_id=caseid;
 after_doc=jsonb_build_object('status',c.status,'priority',c.priority,'version',c.version,
   'assessment',c.assessment,'feasibility',c.feasibility,'operatorDecision',c.operator_decision,
   'planning',c.planning_after,'deliveryReview',c.delivery_review,'farmerReply',c.farmer_reply);
 insert into public.mekong_audit(actor_id,action,record_id,before_data,after_data)
 values(p.user_id,action,caseid,prior,after_doc);
 return public.mekong_case_snapshot(c.season_id);
end $$;
revoke all on function public.mekong_case_snapshot(text) from public,anon;
revoke all on function public.mekong_case_command(text,jsonb,integer) from public,anon;
grant execute on function public.mekong_case_snapshot(text) to authenticated;
grant execute on function public.mekong_case_command(text,jsonb,integer) to authenticated;
commit;
