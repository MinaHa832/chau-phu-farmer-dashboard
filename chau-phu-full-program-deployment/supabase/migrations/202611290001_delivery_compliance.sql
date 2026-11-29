
-- Additive migration. Does not replace mekong_command/mekong_snapshot or existing role/RMU policies.
-- Public demo has no access to this live approval surface; all mutations use verified auth.uid().
begin;
create table public.mekong_delivery_checks (
 id text primary key,
 season_id text not null, service_area_id text not null,
 farm_id text not null references public.mekong_farms(id), rmu text not null,
 week_start date not null, approved_plan_version integer not null,
 approved_plan_id text not null, approved_plan jsonb not null,
 operation_version integer, operation_snapshot jsonb, operator_record jsonb,
 platform_review jsonb, independent_review jsonb, farmer_dispute jsonb,
 compliance_status text not null default 'UNVERIFIED'
   check(compliance_status in ('COMPLIANT','NON_COMPLIANT','UNVERIFIED','NOT_REQUIRED')),
 version integer not null default 1, created_by uuid not null references auth.users(id),
 updated_by uuid not null references auth.users(id), updated_at timestamptz not null default now(),
 unique(season_id,service_area_id,farm_id,week_start,approved_plan_version),
 check(service_area_id=rmu)
);
create index mekong_delivery_scope on public.mekong_delivery_checks(season_id,service_area_id,farm_id);
create table public.mekong_delivery_approvals (
 id text primary key, season_id text not null, service_area_id text not null,
 approved_plan_version integer not null,
 gate_status text not null check(gate_status in ('DELIVERY_REVIEWED','HELD')),
 evidence jsonb not null, approved_by uuid not null references auth.users(id),
 approved_at timestamptz not null default now(), version integer not null default 1,
 unique(season_id,service_area_id,approved_plan_version)
);
alter table public.mekong_delivery_checks enable row level security;
alter table public.mekong_delivery_approvals enable row level security;
revoke all on public.mekong_delivery_checks,public.mekong_delivery_approvals from anon,authenticated;

-- Scopes both summary and details to authenticated role (never caller-provided role).
create function public.mekong_delivery_snapshot(requested_season text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.mekong_profiles; result jsonb;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into p from public.mekong_profiles where user_id=auth.uid();
 if not found or not p.approved or p.role='pending' then raise exception 'APPROVAL_REQUIRED' using errcode='42501'; end if;
 if requested_season is not null and length(requested_season)>100 then raise exception 'INVALID_INPUT'; end if;
 select jsonb_build_object('records',coalesce(jsonb_agg(r.data order by r.week_start,r.farm_id),'[]'::jsonb),
   'source','SERVER_ROLE_SCOPED') into result
 from (
  select c.week_start,c.farm_id,jsonb_build_object(
    'id',c.id,'farmId',c.farm_id,'serviceAreaId',c.service_area_id,'seasonId',c.season_id,
    'weekStart',c.week_start,'approvedPlanVersion',c.approved_plan_version,'approvedPlanId',c.approved_plan_id,
    'plannedM3',c.approved_plan->'plannedDeliveryM3',
    'requiredM3',c.approved_plan->'requiredDeliveryM3',
    'approvedDeadlineAt',c.approved_plan->'approvedDeliveryDeadlineAt',
    'actualM3',c.operation_snapshot->'actualM3',
    'complianceStatus',case
      when c.approved_plan_version is distinct from
        (select version from public.mekong_settings where id='planning')
        or (c.operation_version is not null and c.operation_version is distinct from
          (select version from public.mekong_items
            where kind='operations' and id=c.week_start::text||'|'||c.farm_id))
      then 'UNVERIFIED' else c.compliance_status end,
    'reviewStatus',case
      when c.approved_plan_version is distinct from
       (select version from public.mekong_settings where id='planning')
       then 'REPLAN_REVIEW_REQUIRED'
      when c.operation_version is not null and c.operation_version is distinct from
       (select version from public.mekong_items where kind='operations'
          and id=c.week_start::text||'|'||c.farm_id)
       then 'OPERATION_CHANGED'
      else coalesce(c.independent_review->>'status','PENDING_VERIFICATION') end,
    'verifiedAt',c.independent_review->'reviewedAt',
    'failureReason',c.independent_review->>'failureReason',
    'history',case when p.role='farmer' then '[]'::jsonb else
      (select coalesce(jsonb_agg(jsonb_build_object('at',a.at,'action',a.action,
        'actorId',a.actor_id) order by a.at),'[]'::jsonb)
       from public.mekong_audit a where a.record_id=c.id) end,
    'operatorRecord',case when p.role='farmer' then null else c.operator_record end,
    'platformReview',case when p.role='farmer' then null else c.platform_review end,
    'independentReview',case when p.role='farmer' then null else c.independent_review end,
    'farmerDispute',c.farmer_dispute,
    '_version',c.version
  ) as data
  from public.mekong_delivery_checks c
  where (requested_season is null or c.season_id=requested_season)
    and (p.role in ('platform','manager')
     or (p.role in ('operator','cooperative') and c.rmu=p.rmu)
     or (p.role='farmer' and c.farm_id=p.farm_id))
 ) r;
 return result;
end $$;

-- Never accepts a compliance/O/X/plan-version/payment status from the client.
-- Plan and actual volume are loaded server-side from the existing published plan and operations.
create function public.mekong_delivery_command(action text,data jsonb,expected_version integer default 0)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 p public.mekong_profiles; farm public.mekong_farms;
 planning public.mekong_settings; c public.mekong_delivery_checks;
 op public.mekong_items; w jsonb; plan_row jsonb; plan_data jsonb;
 item_id text; season text; area text; date_of_week date; plan_version integer;
 before_data jsonb; after_data jsonb;
 op_record jsonb; platform_record jsonb; manager_record jsonb; dispute_record jsonb;
 measured numeric; required numeric; tol numeric; deadline timestamptz;
 started timestamptz; stopped timestamptz; checked_at timestamptz;
 arrival text; next_status text; qty_ok boolean; time_ok boolean;
 expected_count integer; obligated_count integer; verified_count integer;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into p from public.mekong_profiles where user_id=auth.uid();
 if not found or not p.approved or p.role='pending' then raise exception 'APPROVAL_REQUIRED' using errcode='42501'; end if;
 if action not in ('delivery.operation.record','delivery.platform.review','delivery.manager.review',
   'delivery.manager.resolve_dispute','delivery.cooperative.review','delivery.farmer.dispute')
   or data is null or jsonb_typeof(data)<>'object' or octet_length(data::text)>30000
   or expected_version is null or expected_version<0 then raise exception 'INVALID_INPUT'; end if;
 if data ?| array['complianceStatus','approved','approvedPlanVersion','approvedPlanId',
   'requiredDeliveryM3','plannedDeliveryM3','actualDeliveredM3','operatorId',
   'platformReviewerId','managerReviewerId','cooperativeApproverId','payableVnd']
   then raise exception 'FORGED_VERIFICATION_FIELD' using errcode='42501'; end if;
 if action='delivery.cooperative.review' then
   if p.role<>'cooperative' then raise exception 'FORBIDDEN' using errcode='42501'; end if;
   season=data->>'seasonId';area=data->>'serviceAreaId';
   if season is null or length(season) not between 1 and 100 or area is distinct from p.rmu
     then raise exception 'FORBIDDEN' using errcode='42501'; end if;
   if length(trim(coalesce(data->>'evidence','')))<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   select * into planning from public.mekong_settings where id='planning' for share;
   if planning.id is null or planning.payload->>'seasonId' is distinct from season
     or coalesce((planning.payload->>'stale')::boolean,false)
     then raise exception 'PLAN_CHANGED'; end if;
   -- Use the full server-published plan, not just operator-submitted deliveries.
   select count(*)::integer,count(*) filter
     (where coalesce((duty.value->>'requiredDeliveryM3')::numeric,
                     (duty.value->>'plannedM3')::numeric)>0)::integer
     into expected_count,obligated_count
   from public.mekong_settings setting_record
     cross join lateral jsonb_array_elements(setting_record.payload->'plan'->'weeks') plan_week(value)
     cross join lateral jsonb_array_elements(plan_week.value->'rows') duty(value)
   where setting_record.id='planning' and duty.value->>'rmu'=area;
   if expected_count=0 or obligated_count=0 then raise exception 'DELIVERY_REVIEW_REQUIRED'; end if;
   select count(*)::integer into verified_count from public.mekong_delivery_checks d
    where d.season_id=season and d.service_area_id=area
     and d.approved_plan_version=planning.version
     and d.compliance_status in ('COMPLIANT','NOT_REQUIRED')
     and d.independent_review->>'reviewerId' is not null
     and (d.farmer_dispute is null or d.farmer_dispute->>'status'='RESOLVED')
     and (d.operation_version is null or d.operation_version is not distinct from
        (select version from public.mekong_items where kind='operations'
           and id=d.week_start::text||'|'||d.farm_id))
     and d.operator_record->>'operatorId' is distinct from p.user_id::text
     and d.platform_review->>'reviewerId' is distinct from p.user_id::text
     and d.independent_review->>'reviewerId' is distinct from p.user_id::text;
   if verified_count<>expected_count then raise exception 'DELIVERY_REVIEW_REQUIRED'; end if;
   item_id='delivery-approval:'||season||':'||area||':'||planning.version;
   if exists(select 1 from public.mekong_delivery_approvals
       where id=item_id and gate_status='DELIVERY_REVIEWED') then raise exception 'ALREADY_REVIEWED'; end if;
   insert into public.mekong_delivery_approvals
     (id,season_id,service_area_id,approved_plan_version,gate_status,evidence,approved_by)
   values (item_id,season,area,planning.version,'DELIVERY_REVIEWED',
      jsonb_build_object('note',left(data->>'evidence',2000),'reviewerId',p.user_id,
         'at',now(),'settlementPayable',false),p.user_id)
   on conflict(id) do update set gate_status='DELIVERY_REVIEWED',
     evidence=excluded.evidence,approved_by=p.user_id,approved_at=now(),
     version=public.mekong_delivery_approvals.version+1;
   insert into public.mekong_audit(actor_id,action,record_id,before_data,after_data)
    values(p.user_id,action,item_id,null,jsonb_build_object('reviewedCount',verified_count,
      'seasonId',season,'serviceAreaId',area,'settlementPayable',false));
   return jsonb_build_object('gateStatus','DELIVERY_REVIEWED',
     'settlementPayable',false,'requiresVerifiedSettlement',true);
 end if;
 select * into farm from public.mekong_farms where id=data->>'farmId';
 if farm.id is null then raise exception 'NOT_FOUND'; end if;
 if p.role='operator' and (action<>'delivery.operation.record' or p.rmu<>farm.rmu)
    then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.role='platform' and action<>'delivery.platform.review'
    then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.role='manager' and action not in ('delivery.manager.review','delivery.manager.resolve_dispute')
    then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.role='farmer' and (action<>'delivery.farmer.dispute' or p.farm_id<>farm.id)
    then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p.role not in ('operator','platform','manager','farmer')
    then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into planning from public.mekong_settings where id='planning' for share;
 if planning.id is null or planning.payload->>'publishedAt' is null
   or coalesce((planning.payload->>'stale')::boolean,false)
   then raise exception 'PLAN_CHANGED'; end if;
 season=planning.payload->>'seasonId';area=farm.rmu;
 if season is null or length(season) not between 1 and 100 then raise exception 'PLAN_METADATA_REQUIRED'; end if;
 if data ? 'seasonId' and data->>'seasonId' is distinct from season then raise exception 'PLAN_CHANGED'; end if;
 if data ? 'serviceAreaId' and data->>'serviceAreaId' is distinct from area
   then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 date_of_week=(data->>'weekStart')::date;
 select wk.value into w from jsonb_array_elements(planning.payload->'plan'->'weeks') wk(value)
    where wk.value->>'startDate'=date_of_week::text;
 if w is null then raise exception 'PLAN_NOT_FOUND'; end if;
 select rr.value into plan_row from jsonb_array_elements(w->'rows') rr(value)
    where rr.value->>'farmId'=farm.id;
 if plan_row is null or plan_row->>'rmu' is distinct from farm.rmu
    then raise exception 'PLAN_NOT_FOUND'; end if;
 plan_version=planning.version;
 item_id='delivery:'||season||':'||area||':'||farm.id||':'||date_of_week::text||':'||plan_version;
 if length(item_id)>250 then raise exception 'INVALID_INPUT'; end if;
 perform pg_advisory_xact_lock(hashtextextended('delivery:'||item_id,0));
 select * into c from public.mekong_delivery_checks where id=item_id for update;
 if coalesce(c.version,0)<>expected_version then raise exception 'VERSION_CONFLICT' using errcode='40001'; end if;
 if c.id is null and action<>'delivery.operation.record' then raise exception 'RECORD_REQUIRED'; end if;
 plan_data=jsonb_build_object(
   'plannedDeliveryM3',plan_row->'plannedM3',
   'requiredDeliveryM3',plan_row->'requiredDeliveryM3',
   'approvedDeliveryStartAt',plan_row->'approvedDeliveryStartAt',
   'approvedDeliveryDeadlineAt',plan_row->'approvedDeliveryDeadlineAt',
   'deadlineBasis',plan_row->'deadlineBasis',
   'approvedNoDeliveryDuty',plan_row->'approvedNoDeliveryDuty',
   'approvedVolumeToleranceM3',plan_row->'approvedVolumeToleranceM3',
   'approvedToleranceSourceVerified',plan_row->'approvedToleranceSourceVerified',
   'planPublishedAt',planning.payload->'publishedAt');
 select * into op from public.mekong_items
   where kind='operations' and id=date_of_week::text||'|'||farm.id;
 measured=nullif(op.payload->>'actualM3','')::numeric;
 before_data=case when c.id is null then null else
  jsonb_build_object('operatorRecord',c.operator_record,'platformReview',c.platform_review,
    'independentReview',c.independent_review,'complianceStatus',c.compliance_status,
    'farmerDispute',c.farmer_dispute,'version',c.version) end;
 if action='delivery.operation.record' then
   if data ?| array['fieldArrivalStatus','platformReviewStatus','independentReviewStatus']
      then raise exception 'FORGED_VERIFICATION_FIELD' using errcode='42501'; end if;
   if not (plan_data->>'approvedNoDeliveryDuty'='true'
      and (plan_data->>'plannedDeliveryM3')::numeric=0
      and (plan_data->>'requiredDeliveryM3')::numeric=0)
      and (jsonb_typeof(data->'deliveryEvidenceIds') is distinct from 'array'
        or (case when jsonb_typeof(data->'deliveryEvidenceIds')='array' then jsonb_array_length(data->'deliveryEvidenceIds') else 0 end)<1
        or data->>'measurementBasis' not in ('meter','verified_field','verified_alternative'))
      then raise exception 'EVIDENCE_REQUIRED'; end if;
   started=(data->>'actualPumpStartedAt')::timestamptz;
   stopped=(data->>'actualPumpStoppedAt')::timestamptz;
   if (started is null) is distinct from (stopped is null)
      or (started is not null and stopped<started)
      then raise exception 'INVALID_OPERATION_TIMES'; end if;
   op_record=jsonb_build_object('actualPumpStartedAt',started,'actualPumpStoppedAt',stopped,
     'actualDeliveredM3',measured,'measurementBasis',data->>'measurementBasis',
     'deliveryEvidenceIds',data->'deliveryEvidenceIds',
     'failureReason',left(coalesce(data->>'failureReason',''),500),
     'correctiveAction',left(coalesce(data->>'correctiveAction',''),500),
     'operatorId',p.user_id,'submittedAt',now(),
     'operationItemId',op.id,'operationVersion',op.version);
   if c.id is null then
    insert into public.mekong_delivery_checks
     (id,season_id,service_area_id,farm_id,rmu,week_start,approved_plan_version,
      approved_plan_id,approved_plan,operation_version,operation_snapshot,
      operator_record,compliance_status,created_by,updated_by)
    values(item_id,season,area,farm.id,farm.rmu,date_of_week,plan_version,
      'planning:'||plan_version,plan_data,op.version,op.payload,
      op_record,'UNVERIFIED',p.user_id,p.user_id);
   else
    update public.mekong_delivery_checks set operator_record=op_record,
       operation_snapshot=op.payload,operation_version=op.version,
       platform_review=null,independent_review=null,compliance_status='UNVERIFIED',
       version=version+1,updated_by=p.user_id,updated_at=now()
    where id=item_id;
   end if;
 elsif action='delivery.platform.review' then
   if c.operator_record is null or c.operation_version is distinct from op.version
      then raise exception 'OPERATION_CHANGED'; end if;
   if c.operator_record->>'operatorId'=p.user_id::text
      then raise exception 'SELF_REVIEW_FORBIDDEN' using errcode='42501'; end if;
   if data->>'status' is null or data->>'status' not in
      ('MATCH_CONFIRMED','MISMATCH_CONFIRMED','EVIDENCE_INSUFFICIENT')
      then raise exception 'INVALID_INPUT'; end if;
   if length(trim(coalesce(data->>'evidence','')))<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   required=(plan_data->>'requiredDeliveryM3')::numeric;
   deadline=(plan_data->>'approvedDeliveryDeadlineAt')::timestamptz;
   started=(c.operator_record->>'actualPumpStartedAt')::timestamptz;
   stopped=(c.operator_record->>'actualPumpStoppedAt')::timestamptz;
   if data->>'status'='MATCH_CONFIRMED' then
    if required is null or deadline is null
      or plan_data->>'deadlineBasis' not in ('START','COMPLETION')
      or measured is null or started is null or stopped is null
      then raise exception 'MATCH_NOT_SUPPORTED'; end if;
    checked_at=case when plan_data->>'deadlineBasis'='START'
      then started else stopped end;
    if checked_at>deadline or (plan_data->>'approvedDeliveryStartAt' is not null
      and started<(plan_data->>'approvedDeliveryStartAt')::timestamptz)
      or (measured+case when plan_data->>'approvedToleranceSourceVerified'='true' then coalesce((plan_data->>'approvedVolumeToleranceM3')::numeric,0) else 0 end)<required
      then raise exception 'MATCH_NOT_SUPPORTED'; end if;
   end if;
   platform_record=jsonb_build_object('status',data->>'status','reviewerId',p.user_id,
     'reviewedAt',now(),'evidence',left(data->>'evidence',2000),
     'operationVersion',op.version,'planVersion',plan_version);
   update public.mekong_delivery_checks set platform_review=platform_record,
     independent_review=null,compliance_status='UNVERIFIED',version=version+1,
     updated_by=p.user_id,updated_at=now() where id=item_id;
 elsif action='delivery.manager.review' then
   if c.operator_record is null or c.operation_version is distinct from op.version
      then raise exception 'OPERATION_CHANGED'; end if;
   if c.operator_record->>'operatorId'=p.user_id::text
      or c.platform_review->>'reviewerId'=p.user_id::text
      then raise exception 'SELF_REVIEW_FORBIDDEN' using errcode='42501'; end if;
   if c.platform_review is null then raise exception 'PLATFORM_REVIEW_REQUIRED'; end if;
   arrival=data->>'fieldArrivalStatus';
   if arrival not in ('ARRIVED','NOT_ARRIVED','CONTRACT_ALTERNATIVE','UNVERIFIED')
     or data->>'status' is null or data->>'status' not in ('VERIFIED','REMEASURE_REQUIRED')
     then raise exception 'INVALID_INPUT'; end if;
   if length(trim(coalesce(data->>'evidence','')))<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   required=(plan_data->>'requiredDeliveryM3')::numeric;
   deadline=(plan_data->>'approvedDeliveryDeadlineAt')::timestamptz;
   started=(c.operator_record->>'actualPumpStartedAt')::timestamptz;
   stopped=(c.operator_record->>'actualPumpStoppedAt')::timestamptz;
   tol=case when plan_data->>'approvedToleranceSourceVerified'='true'
       then coalesce((plan_data->>'approvedVolumeToleranceM3')::numeric,0)
       else 0 end;
   qty_ok=measured is not null and required is not null and measured+tol>=required;
   time_ok=deadline is not null and started is not null and stopped is not null
     and plan_data->>'deadlineBasis' in ('START','COMPLETION')
     and (case when plan_data->>'deadlineBasis'='START' then started else stopped end)<=deadline;
   next_status='UNVERIFIED';
   if data->>'status'='VERIFIED' then
    if plan_data->>'approvedNoDeliveryDuty'='true'
      and (plan_data->>'plannedDeliveryM3')::numeric=0 and required=0
      then next_status='NOT_REQUIRED';
    elsif arrival='NOT_ARRIVED'
      or (required is not null and measured is not null and not qty_ok)
      or (deadline is not null and started is not null and stopped is not null and not time_ok)
      then next_status='NON_COMPLIANT';
    elsif qty_ok and time_ok
      and (arrival='ARRIVED' or (arrival='CONTRACT_ALTERNATIVE'
         and data->>'alternativeEvidenceConfirmed'='true'))
      and c.platform_review->>'status'='MATCH_CONFIRMED'
      and data->>'materialDisputeStatus'='CLEAR'
      then next_status='COMPLIANT'; end if;
   end if;
   if (data->>'materialDisputeStatus' is distinct from 'CLEAR'
      or (c.farmer_dispute is not null and c.farmer_dispute->>'status'<>'RESOLVED'))
       and next_status='COMPLIANT' then next_status='UNVERIFIED'; end if;
   manager_record=jsonb_build_object('status',data->>'status','reviewerId',p.user_id,
      'reviewedAt',now(),'fieldArrivalStatus',arrival,
      'materialDisputeStatus',coalesce(data->>'materialDisputeStatus','UNVERIFIED'),
      'evidence',left(data->>'evidence',2000),
      'alternativeEvidenceConfirmed',data->>'alternativeEvidenceConfirmed',
      'complianceStatus',next_status,
      'failureReason',case when next_status='NON_COMPLIANT'
         then 'VERIFIED_DELIVERY_FAILURE' else null end,
      'operationVersion',op.version,'planVersion',plan_version);
   update public.mekong_delivery_checks set independent_review=manager_record,
     compliance_status=next_status,version=version+1,updated_by=p.user_id,
     updated_at=now() where id=item_id;
 elsif action='delivery.manager.resolve_dispute' then
   if c.farmer_dispute is null or c.farmer_dispute->>'status'<>'OPEN'
     or length(trim(coalesce(data->>'evidence','')))<5
     then raise exception 'EVIDENCE_REQUIRED'; end if;
   if c.operator_record->>'operatorId'=p.user_id::text
     or c.platform_review->>'reviewerId'=p.user_id::text
     then raise exception 'SELF_REVIEW_FORBIDDEN' using errcode='42501'; end if;
   dispute_record=c.farmer_dispute||jsonb_build_object('status','RESOLVED',
     'resolutionEvidence',left(data->>'evidence',2000),
     'resolvedBy',p.user_id,'resolvedAt',now());
   update public.mekong_delivery_checks set farmer_dispute=dispute_record,
     independent_review=null,compliance_status='UNVERIFIED',
     version=version+1,updated_by=p.user_id,updated_at=now() where id=item_id;
 elsif action='delivery.farmer.dispute' then
   if length(trim(coalesce(data->>'reason','')))<5 then raise exception 'EVIDENCE_REQUIRED'; end if;
   dispute_record=jsonb_build_object('status','OPEN',
      'reason',left(data->>'reason',2000),'reportedAt',now(),'farmId',farm.id);
   update public.mekong_delivery_checks set farmer_dispute=dispute_record,
     compliance_status='UNVERIFIED',version=version+1,
     updated_by=p.user_id,updated_at=now() where id=item_id;
 end if;
 -- Any revision or dispute invalidates the previously reviewed seasonal gate.
 update public.mekong_delivery_approvals set gate_status='HELD',
   evidence=evidence||jsonb_build_object('heldAt',now(),
      'reason','DELIVERY_RECORD_CHANGED'),
   version=version+1
 where season_id=season and service_area_id=area
   and approved_plan_version=plan_version and gate_status='DELIVERY_REVIEWED';
 select * into c from public.mekong_delivery_checks where id=item_id;
 after_data=jsonb_build_object('approvedPlanVersion',c.approved_plan_version,
   'operatorRecord',c.operator_record,'platformReview',c.platform_review,
   'independentReview',c.independent_review,
   'complianceStatus',c.compliance_status,'farmerDispute',c.farmer_dispute,
   'version',c.version);
 insert into public.mekong_audit(actor_id,action,record_id,before_data,after_data)
 values(p.user_id,action,item_id,before_data,after_data);
 return public.mekong_delivery_snapshot(season);
end $$;
revoke all on function public.mekong_delivery_snapshot(text) from public,anon;
revoke all on function public.mekong_delivery_command(text,jsonb,integer) from public,anon;
grant execute on function public.mekong_delivery_snapshot(text) to authenticated;
grant execute on function public.mekong_delivery_command(text,jsonb,integer) to authenticated;
commit;
