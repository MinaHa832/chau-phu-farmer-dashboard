begin;
-- Read-only view of the existing cooperative review ledger. No payouts, new
-- eligibility rules, role changes, or modifications of historical records.
create function public.mekong_delivery_gate_snapshot(requested_season text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.mekong_profiles; area text; result jsonb;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into p from public.mekong_profiles where user_id=auth.uid();
 if not found or not p.approved or p.role='pending' then raise exception 'APPROVAL_REQUIRED' using errcode='42501'; end if;
 if requested_season is not null and length(requested_season)>100 then raise exception 'INVALID_INPUT'; end if;
 if p.role='farmer' then select rmu into area from public.mekong_farms where id=p.farm_id;
 else area=p.rmu; end if;
 select jsonb_build_object('approvals',coalesce(jsonb_agg(jsonb_build_object(
  'id',a.id,'seasonId',a.season_id,'serviceAreaId',a.service_area_id,
  'approvedPlanVersion',a.approved_plan_version,'gateStatus',a.gate_status,
  'reviewedAt',a.approved_at,'_version',a.version
 ) order by a.approved_at desc),'[]'::jsonb),
 'currentPlanVersion',(select version from public.mekong_settings where id='planning'),
 'currentPlanStale',coalesce((select (payload->>'stale')::boolean from public.mekong_settings where id='planning'),true),
 'source','SERVER_ROLE_SCOPED','settlementPayable',false,'requiresVerifiedSettlement',true)
 into result from public.mekong_delivery_approvals a
 where (requested_season is null or a.season_id=requested_season)
  and (p.role in ('platform','manager') or a.service_area_id=area);
 return result;
end $$;
revoke all on function public.mekong_delivery_gate_snapshot(text) from public,anon;
grant execute on function public.mekong_delivery_gate_snapshot(text) to authenticated;
commit;
