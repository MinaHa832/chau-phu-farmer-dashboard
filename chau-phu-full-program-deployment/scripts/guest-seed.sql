-- Starter data for the browser database. All identities and measurements are fictional.
begin;
do $$
declare
  identity record;
  profile_id uuid;
  platform_id uuid := md5('guest:platform')::uuid;
  operator_id uuid := md5('guest:operator:RMU-01')::uuid;
  farmer_id uuid := md5('guest:farmer:DEMO-RMU-01-A')::uuid;
  farm text;
  previous_week date := date_trunc('week', current_date)::date - 7;
  current_week date := date_trunc('week', current_date)::date;
  example_rows jsonb;
  current_rows jsonb;
  actual integer;
begin
  for identity in
    select 'farmer' as kind, id as scope, id as farm_id, null::text as rmu from public.mekong_farms
    union all
    select role, area, null, area
      from (select distinct rmu as area from public.mekong_farms) areas
      cross join (values ('cooperative'), ('operator')) r(role)
    union all
    select role, null, null, null from (values ('platform'), ('manager')) r(role)
  loop
    profile_id := md5('guest:' || identity.kind || coalesce(':' || identity.scope, ''))::uuid;
    insert into auth.users(id, email) values(profile_id, profile_id || '@workspace.invalid');
    update public.mekong_profiles
       set role = identity.kind, farm_id = identity.farm_id, rmu = identity.rmu, approved = true,
           display_name = identity.kind
     where user_id = profile_id;
  end loop;

  select jsonb_agg(jsonb_build_object('farmId', id, 'rmu', rmu, 'requestM3', 100, 'plannedM3', 100,
    'requiredDeliveryM3', 100, 'deadlineBasis', 'COMPLETION',
    'approvedDeliveryStartAt', previous_week || 'T08:00:00+07:00',
    'approvedDeliveryDeadlineAt', previous_week || 'T18:00:00+07:00') order by id)
    into example_rows
    from public.mekong_farms where id in ('DEMO-RMU-01-A', 'DEMO-RMU-01-B');
  select jsonb_agg(jsonb_build_object('farmId', id, 'rmu', rmu, 'requestM3', 100, 'plannedM3', 100,
    'requiredDeliveryM3', 100, 'deadlineBasis', 'COMPLETION',
    'approvedDeliveryStartAt', current_week || 'T08:00:00+07:00',
    'approvedDeliveryDeadlineAt', current_week || 'T18:00:00+07:00') order by id)
    into current_rows
    from public.mekong_farms;

  perform set_config('request.jwt.claim.sub', platform_id::text, true);
  perform public.mekong_command('planning.publish', jsonb_build_object(
    'seasonId', 'GUEST-SEASON', 'calendarStart', previous_week, 'climateMode', 'csv',
    'plan', jsonb_build_object('weeks', jsonb_build_array(
      jsonb_build_object('index', 1, 'startDate', previous_week, 'rows', example_rows),
      jsonb_build_object('index', 2, 'startDate', current_week, 'rows', current_rows)))), 0);

  perform set_config('request.jwt.claim.sub', farmer_id::text, true);
  perform public.mekong_command('request.create', jsonb_build_object(
    'id', 'REQ-100', 'farmId', 'DEMO-RMU-01-A', 'weekStart', current_week, 'weekIndex', 2,
    'requestM3', 100, 'reason', '주간 관개'), 0);

  foreach farm in array array['DEMO-RMU-01-A', 'DEMO-RMU-01-B'] loop
    actual := case when farm = 'DEMO-RMU-01-A' then 100 else 60 end;
    perform set_config('request.jwt.claim.sub', operator_id::text, true);
    perform public.mekong_command('operation.upsert', jsonb_build_object(
      'id', previous_week || '|' || farm, 'farmId', farm, 'weekStart', previous_week,
      'weekIndex', 1, 'requestM3', 100, 'plannedM3', 100, 'actualM3', actual,
      'status', case when actual = 100 then 'complete' else 'partial' end), 0);
    perform public.mekong_delivery_command('delivery.operation.record', jsonb_build_object(
      'farmId', farm, 'weekStart', previous_week, 'actualPumpStartedAt', previous_week || 'T10:00:00+07:00',
      'actualPumpStoppedAt', previous_week || 'T12:00:00+07:00', 'measurementBasis', 'meter',
      'deliveryEvidenceIds', jsonb_build_array('GUEST-METER-' || right(farm, 1))), 0);

    perform set_config('request.jwt.claim.sub', platform_id::text, true);
    perform public.mekong_delivery_command('delivery.platform.review', jsonb_build_object(
      'farmId', farm, 'weekStart', previous_week,
      'status', case when actual = 100 then 'MATCH_CONFIRMED' else 'MISMATCH_CONFIRMED' end,
      'evidence', '초기 합성 계량기 기록과 승인 계획 대조'), 1);
  end loop;
end $$;
create table public.mekong_guest_initialized (ready boolean primary key);
insert into public.mekong_guest_initialized values (true);
commit;
