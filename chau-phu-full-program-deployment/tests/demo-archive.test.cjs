const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const root=path.resolve(__dirname,'../supabase'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('demo cleanup is reversible, excludes real data and preserves farm, notice, settlement and audit records',async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;");
  for(const f of ['migrations/202611260001_shared_portal.sql','seed.sql','migrations/202611260002_shared_demo.sql','demo-seed.sql','migrations/202611270001_roles_flow_notices.sql'])await db.exec(read(f));
  const user=(await db.query("select user_id from mekong_demo.mekong_profiles where role='platform' limit 1")).rows[0].user_id;
  for(const [id,kind] of [['old-request','requests'],['old-operation','operations'],['keep-notice','notices'],['keep-settlement','records']])
   await db.query("insert into mekong_demo.mekong_items(id,kind,farm_id,rmu,payload,created_by,updated_by) values($1,$2,'DEMO-RMU-01-B','RMU-01',$3::jsonb,$4,$4)",[id,kind,JSON.stringify({id,status:'completed',weekStart:'2026-05-08',deliveredM3:100}),user]);
  const realUser='60000000-0000-4000-8000-000000000001';
  await db.query('insert into auth.users(id,email) values($1,$2)',[realUser,'archive-test@example.invalid']);
  await db.query("insert into public.mekong_items(id,kind,farm_id,rmu,payload,created_by,updated_by) values('real-keep','requests','DEMO-RMU-01-B','RMU-01','{}',$1,$1)",[realUser]);
  await db.exec(read('maintenance/archive-shared-demo-deliveries.sql'));
  assert.deepEqual((await db.query('select id from mekong_demo.mekong_items order by id')).rows.map(x=>x.id),['keep-notice','keep-settlement']);
  assert.equal((await db.query('select count(*)::int n from public.mekong_items')).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from mekong_demo.mekong_farms')).rows[0].n,54);
  assert.equal((await db.query('select jsonb_array_length(items) n from mekong_demo.rehearsal_archives')).rows[0].n,2);
  await assert.rejects(db.transaction(async tx=>{await tx.exec('set local role anon');await tx.query('select * from mekong_demo.rehearsal_archives');}),/permission denied/);
  await db.exec(read('maintenance/restore-shared-demo-deliveries.sql'));
  assert.equal((await db.query('select count(*)::int n from mekong_demo.mekong_items')).rows[0].n,4);
  assert.equal((await db.query("select payload->>'deliveredM3' n from mekong_demo.mekong_items where id='old-request'")).rows[0].n,'100');
  await assert.rejects(db.exec(read('maintenance/restore-shared-demo-deliveries.sql')),/ARCHIVE_ID_CONFLICT/);await db.exec('rollback');
  await assert.rejects(db.exec(read('maintenance/archive-shared-demo-deliveries.sql')),/ARCHIVE_ALREADY_EXISTS/);await db.exec('rollback');
 }finally{await db.close();}
});
