-- Optional owner recovery through Supabase SQL Editor. Never run automatically.
-- A conflicting new request/operation must be reviewed, not overwritten.
begin;
lock table mekong_demo.mekong_items in share row exclusive mode;
do $$
begin
  if not exists(select 1 from mekong_demo.rehearsal_archives where batch_id='demo-cleanup-20261201-final') then
    raise exception 'ARCHIVE_NOT_FOUND';
  end if;
  if exists(select 1 from mekong_demo.rehearsal_archives a,
    jsonb_array_elements(a.items) i
    join mekong_demo.mekong_items current on current.id=i->>'id'
    where a.batch_id='demo-cleanup-20261201-final') then
    raise exception 'ARCHIVE_ID_CONFLICT: existing records will not be overwritten';
  end if;
end $$;
insert into mekong_demo.mekong_items
select restored.* from mekong_demo.rehearsal_archives a,
  lateral jsonb_populate_recordset(null::mekong_demo.mekong_items,a.items) restored
where a.batch_id='demo-cleanup-20261201-final';
commit;
