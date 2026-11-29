-- Independent safety policy and stop/resume evidence. Apply AFTER 002_risk_cases.
-- This migration never controls an actual pump and does not rewrite planning, AWD,
-- allocation, or the existing shared RPC functions.
begin;
create table public.mekong_case_safety (
 case_id text primary key references public.mekong_risk_cases(case_id),
 farm_id text not null references public.mekong_farms(id),
 rmu text not null,
 salinity_review jsonb, facility_state jsonb,
 version integer not null default 1,
 updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now()
);
create index mekong_case_safety_scope on public.mekong_case_safety(rmu,farm_id);
alter table public.mekong_case_safety enable row level security;
revoke all on public.mekong_case_safety from public,anon,authenticated;

create function public.mekong_case_safety_snapshot(requested_season text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.mekong_profiles; result jsonb;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into p from public.mekong_profiles where user_id=auth.uid();
 if not found or not p.approved or p.role='pending'
  then raise exception 'APPROVAL_REQUIRED' using errcode='42501'; end if;
 if requested_season is not null and length(requested_season)>100 then raise exception 'INVALID_INPUT'; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'caseId',s.case_id,'farmId',s.farm_id,'rmu',s.rmu,
  'safetyReview',s.salinity_review,
  'facilityState',s.facility_state,'_safetyVersion',s.version
 ) order by s.updated_at desc),'[]'::jsonb) into result
 from public.mekong_case_safety s
 join public.mekong_risk_cases c on c.case_id=s.case_id
 where (requested_season is null or c.season_id=requested_season)
  and (p.role in ('platform','manager')
   or (p.role in ('cooperative','operator') and p.rmu=s.rmu)
   or (p.role='farmer' and p.farm_id=s.farm_id));
 return jsonb_build_object('safetyRecords',result,
   'policies',case when p.role='platform' then
     (select coalesce(jsonb_agg(payload||jsonb_build_object(
       'policyId',id,'_version',version)),'[]'::jsonb)
      from public.mekong_settings where id like 'case-risk-policy:%')
      else '[]'::jsonb end,
   'source','SERVER_SCOPED_SAFETY');
end $$;

create function public.mekong_case_safety_command(action text,data jsonb,expected_version integer default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 p public.mekong_profiles; c public.mekong_risk_cases; f public.mekong_farms;
 s public.mekong_case_safety; policy public.mekong_settings;
 policy_id text; caseid text; old_doc jsonb; new_review jsonb;
 new_facility jsonb; old_policy jsonb; new_policy jsonb;
 measured numeric; cutoff numeric; status_value text; recorded_at timestamptz=clock_timestamp();
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into p from public.mekong_profiles where user_id=auth.uid();
 if not found or not p.approved or p.role='pending'
  then raise exception 'APPROVAL_REQUIRED' using errcode='42501'; end if;
 if data is null or jsonb_typeof(data)<>'object' or octet_length(data::text)>30000
  or expected_version is null or expected_version<0 or
   action not in ('case.policy.publish','case.manager.safety','case.operator.safety.stop',
   'case.manager.safety.resumeReview','case.operator.safety.resume')
  then raise exception 'INVALID_INPUT'; end if;
 if data ?| array['status','complianceStatus','approved','reviewerId',
  'actorId','actualM3','priority','receivedAt','payableVnd']
  then raise exception 'FORGED_STATE' using errcode='42501'; end if;

 if action='case.policy.publish' then
  if p.role<>'platform' then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if coalesce(data->>'serviceAreaId','') !~ '^RMU-(0[1-9]|1[0-8])$'
   or length(trim(coalesce(data->>'crop','')))=0
   or length(trim(coalesce(data->>'growthStage','')))=0
   or length(trim(coalesce(data->>'salinityUnit','')))=0
   or jsonb_typeof(data->'salinityThreshold') is distinct from 'number'
   or coalesce((data->>'salinityThreshold')::numeric,-1)<0
   or length(trim(coalesce(data->>'source','')))<5
   or length(trim(coalesce(data->>'evidence','')))<5
   or coalesce((data->>'demo')::boolean,false)
   then raise exception 'POLICY_EVIDENCE_REQUIRED'; end if;
  policy_id='case-risk-policy:'||(data->>'serviceAreaId')||':'||
   (data->>'crop')||':'||(data->>'growthStage');
  if length(policy_id)>250 then raise exception 'INVALID_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtextextended('risk-policy:'||policy_id,0));
  select * into policy from public.mekong_settings where id=policy_id for update;
  if coalesce(policy.version,0)<>expected_version then raise exception 'VERSION_CONFLICT'; end if;
  old_policy=policy.payload;
  new_policy=jsonb_build_object('serviceAreaId',data->>'serviceAreaId',
   'crop',data->>'crop','growthStage',data->>'growthStage',
   'salinityThreshold',(data->>'salinityThreshold')::numeric,
   'salinityUnit',data->>'salinityUnit',
   'source',left(data->>'source',2000),'evidence',left(data->>'evidence',2000),
   'reviewStatus','REGISTERED_REVIEWED_SOURCE',
   'reviewedBy',p.user_id,'reviewedAt',recorded_at,'isLegalStandard',false);
  insert into public.mekong_settings(id,payload,version) values(policy_id,new_policy,1)
    on conflict(id) do update set payload=excluded.payload,
      version=public.mekong_settings.version+1;
  insert into public.mekong_audit(actor_id,action,record_id,before_data,after_data)
    values(p.user_id,action,policy_id,old_policy,new_policy);
  return jsonb_build_object('policyId',policy_id,'reviewStatus','REGISTERED_REVIEWED_SOURCE',
    'isLegalStandard',false);
 end if;

 caseid=data->>'caseId';
 if caseid is null or length(caseid) not between 5 and 150 then raise exception 'INVALID_CASE_ID'; end if;
 perform pg_advisory_xact_lock(hashtextextended('case-safety:'||caseid,0));
 select * into c from public.mekong_risk_cases where case_id=caseid;
 if c.case_id is null or c.status='CLOSED' then raise exception 'CASE_NOT_OPEN'; end if;
 select * into f from public.mekong_farms where id=c.farm_id;
 if action in ('case.manager.safety','case.manager.safety.resumeReview') and p.role<>'manager'
   then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if action in ('case.operator.safety.stop','case.operator.safety.resume') and
    (p.role<>'operator' or p.rmu is distinct from c.rmu)
   then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into s from public.mekong_case_safety where case_id=caseid for update;
 if coalesce(s.version,0)<>expected_version then raise exception 'VERSION_CONFLICT'; end if;
 old_doc=jsonb_build_object('safetyReview',s.salinity_review,
   'facilityState',s.facility_state,'version',s.version);
 new_review=s.salinity_review;new_facility=s.facility_state;

 if action='case.manager.safety' then
  if length(trim(coalesce(data->>'evidence','')))<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
  measured=nullif(data->>'fieldSalinity','')::numeric;
  if measured is not null and measured<0 then raise exception 'INVALID_SALINITY'; end if;
  status_value=case when measured is null and data->>'officialRegionalAlert'='true'
    then 'CAUTION' when measured is null then 'MEASUREMENT_REQUIRED' else 'UNVERIFIED' end;
  if measured is not null then
   if data->>'crop' is distinct from f.payload->>'crop'
     then raise exception 'CROP_SOURCE_MISMATCH'; end if;
   if length(trim(coalesce(data->>'salinityUnit','')))>0 and
    length(trim(coalesce(data->>'measurementLocation','')))>0 and
    length(trim(coalesce(data->>'measurementSource','')))>0 and
    nullif(data->>'measurementAt','')::timestamptz is not null and
    length(trim(coalesce(data->>'growthStage','')))>0 then
     policy_id='case-risk-policy:'||c.rmu||':'||
       (data->>'crop')||':'||(data->>'growthStage');
     select * into policy from public.mekong_settings where id=policy_id;
     if policy.id is not null and policy.payload->>'reviewStatus'='REGISTERED_REVIEWED_SOURCE'
       and policy.payload->>'salinityUnit'=data->>'salinityUnit' then
       cutoff=(policy.payload->>'salinityThreshold')::numeric;
       status_value=case when measured>cutoff then 'INTAKE_HOLD_RECOMMENDED'
                         else 'WITHIN_COMPARISON_THRESHOLD' end;
     end if;
   end if;
  end if;
  if data->>'officialConflictReported'='true' then status_value='RECHECK_REQUIRED'; end if;
  new_review=jsonb_build_object('status',status_value,'fieldSalinity',measured,
    'salinityUnit',data->>'salinityUnit','measurementAt',data->>'measurementAt',
    'measurementLocation',data->>'measurementLocation',
    'measurementSource',data->>'measurementSource',
    'policyId',policy.id,'policyVersion',policy.version,'policyThreshold',cutoff,
    'crop',f.payload->>'crop','growthStage',data->>'growthStage',
    'facilityUnsafeVerified',coalesce((data->>'facilityUnsafeVerified')::boolean,false),
    'reviewerId',p.user_id,'reviewedAt',recorded_at,
    'evidence',left(data->>'evidence',2000),'doesNotOperatePump',true);
  if status_value='INTAKE_HOLD_RECOMMENDED' or
     new_review->>'facilityUnsafeVerified'='true' then
    update public.mekong_risk_cases set priority='P0',
     version=version+1,updated_by=p.user_id,updated_at=recorded_at where case_id=caseid;
  end if;
 elsif action='case.operator.safety.stop' then
  if s.facility_state->>'status'='ACTUALLY_STOPPED'
    then raise exception 'ALREADY_STOPPED'; end if;
  if s.salinity_review is null or not (
     s.salinity_review->>'status'='INTAKE_HOLD_RECOMMENDED' or
     s.salinity_review->>'facilityUnsafeVerified'='true')
     or length(trim(coalesce(data->>'reason','')))<5
     or length(trim(coalesce(data->>'approvedProcedureId','')))<3
     or length(trim(coalesce(data->>'resumeConditions','')))<5
     or length(trim(coalesce(data->>'evidence','')))<5
     or nullif(data->>'actualStoppedAt','')::timestamptz is null
     then raise exception 'STOP_AUTHORIZATION_REQUIRED'; end if;
  new_facility=jsonb_build_object('status','ACTUALLY_STOPPED',
    'operatorId',p.user_id,'actualStoppedAt',(data->>'actualStoppedAt')::timestamptz,
    'approvedProcedureId',data->>'approvedProcedureId',
    'reason',left(data->>'reason',2000),
    'resumeConditions',left(data->>'resumeConditions',2000),
    'evidence',left(data->>'evidence',2000),
    'recordedAt',recorded_at,'pumpControlExecutedByPlatform',false);
 elsif action='case.manager.safety.resumeReview' then
  measured=nullif(data->>'retestSalinity','')::numeric;
  cutoff=nullif(s.salinity_review->>'policyThreshold','')::numeric;
  if s.facility_state->>'status'<>'ACTUALLY_STOPPED'
    or s.facility_state->>'operatorId'=p.user_id::text
    or data->>'waterRetested'<>'true' or data->>'facilityInspected'<>'true'
    or measured is null or measured<0 or cutoff is null or measured>cutoff
    or data->>'retestSalinityUnit' is distinct from s.salinity_review->>'salinityUnit'
    or nullif(data->>'retestAt','')::timestamptz is null
    or length(trim(coalesce(data->>'retestEvidence','')))<5
    or length(trim(coalesce(data->>'facilityEvidence','')))<5
    then raise exception 'RESUME_VERIFICATION_REQUIRED'; end if;
  new_facility=s.facility_state||jsonb_build_object(
    'resumeStatus','RESUME_REVIEW_READY','resumeReviewedBy',p.user_id,
    'resumeReviewedAt',recorded_at,
    'retestSalinity',measured,'retestSalinityUnit',data->>'retestSalinityUnit',
    'retestAt',data->>'retestAt',
    'retestEvidence',left(data->>'retestEvidence',2000),
    'facilityEvidence',left(data->>'facilityEvidence',2000));
 elsif action='case.operator.safety.resume' then
  if s.facility_state->>'status'<>'ACTUALLY_STOPPED'
    or s.facility_state->>'resumeStatus'<>'RESUME_REVIEW_READY'
    or s.facility_state->>'resumeReviewedBy'=p.user_id::text
    or nullif(data->>'actualResumedAt','')::timestamptz is null
    or (data->>'actualResumedAt')::timestamptz<
      (s.facility_state->>'resumeReviewedAt')::timestamptz
    or length(trim(coalesce(data->>'reason','')))<5
    or length(trim(coalesce(data->>'evidence','')))<5
    then raise exception 'RESUME_AUTHORIZATION_REQUIRED'; end if;
  new_facility=s.facility_state||jsonb_build_object(
    'status','ACTUALLY_RESUMED','actualResumedAt',(data->>'actualResumedAt')::timestamptz,
    'resumedBy',p.user_id,'reason',left(data->>'reason',2000),
    'evidence',left(data->>'evidence',2000),'recordedAt',recorded_at);
 else raise exception 'INVALID_ACTION'; end if;

 insert into public.mekong_case_safety(case_id,farm_id,rmu,salinity_review,facility_state,updated_by)
 values(caseid,c.farm_id,c.rmu,new_review,new_facility,p.user_id)
 on conflict(case_id) do update set salinity_review=excluded.salinity_review,
   facility_state=excluded.facility_state,updated_by=p.user_id,
   version=public.mekong_case_safety.version+1,updated_at=recorded_at;
 insert into public.mekong_audit(actor_id,action,record_id,before_data,after_data)
 values(p.user_id,action,caseid,old_doc,
   jsonb_build_object('safetyReview',new_review,'facilityState',new_facility));
 return public.mekong_case_safety_snapshot(c.season_id);
end $$;
revoke all on function public.mekong_case_safety_snapshot(text) from public,anon;
revoke all on function public.mekong_case_safety_command(text,jsonb,integer) from public,anon;
grant execute on function public.mekong_case_safety_snapshot(text) to authenticated;
grant execute on function public.mekong_case_safety_command(text,jsonb,integer) to authenticated;
commit;
