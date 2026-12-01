-- Run manually as the project owner, after flow validation. NEVER add to build.
-- User-authorized scope: fictional shared-demo requests and pump operations only.
-- Real public-schema data, farms, plans, notices, settlements and audit stay intact.
begin;
lock table mekong_demo.mekong_items in share row exclusive mode;
create table if not exists mekong_demo.rehearsal_archives (
  batch_id text primary key,
  archived_at timestamptz not null default now(),
  reason text not null,
  items jsonb not null
);
alter table mekong_demo.rehearsal_archives enable row level security;
revoke all on mekong_demo.rehearsal_archives from public,anon,authenticated;
do $$
begin
  if exists(select 1 from mekong_demo.rehearsal_archives where batch_id='demo-cleanup-20261201-final') then
    raise exception 'ARCHIVE_ALREADY_EXISTS: use a new reviewed batch, never overwrite the recovery copy';
  end if;
  if exists(select 1 from mekong_demo.mekong_items i
    where i.kind in ('requests','operations') and not exists
      (select 1 from mekong_demo.mekong_farms f where f.id=i.farm_id and f.payload->>'origin'='DEMO_ASSUMPTION')) then
    raise exception 'NON_DEMO_FARM: stop and review the cleanup scope';
  end if;
end $$;
insert into mekong_demo.rehearsal_archives(batch_id,reason,items)
select 'demo-cleanup-20261201-final','User requested a clean shared demo before presentation; reversible archive of all synthetic water requests and operations',
  coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb)
from mekong_demo.mekong_items i where kind in ('requests','operations');
delete from mekong_demo.mekong_items where kind in ('requests','operations');
commit;
select batch_id,archived_at,jsonb_array_length(items) as recoverable_rows
from mekong_demo.rehearsal_archives where batch_id='demo-cleanup-20261201-final';
