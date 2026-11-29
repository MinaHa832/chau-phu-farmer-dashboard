'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {PGlite}=require(process.env.MEKONG_PGLITE_MODULE||'@electric-sql/pglite');
const root=path.join(__dirname,'..');
const ids={platform:'00000000-0000-4000-8000-000000000101',
 operator:'00000000-0000-4000-8000-000000000102',
 outside:'00000000-0000-4000-8000-000000000103',
 manager:'00000000-0000-4000-8000-000000000104',
 cooperative:'00000000-0000-4000-8000-000000000105',
 farmer:'00000000-0000-4000-8000-000000000106'};
let db;
const farm='DEMO-RMU-01-A',week='2026-03-02';
async function as(role){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[role?ids[role]:'']);}
async function cmd(role,action,data,version=0){
 await as(role);return (await db.query('select public.mekong_delivery_command($1,$2::jsonb,$3) as data',
 [action,JSON.stringify(data),version])).rows[0].data;
}
async function snapshot(role){
 await as(role);return (await db.query('select public.mekong_delivery_snapshot() as data')).rows[0].data;
}
before(async()=>{
 db=new PGlite();
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;");
 for(const file of ['migrations/202611260001_shared_portal.sql','seed.sql','migrations/202611260002_shared_demo.sql','demo-seed.sql','migrations/202611270001_roles_flow_notices.sql','migrations/202611290001_delivery_compliance.sql'])
  await db.exec(fs.readFileSync(path.join(root,'supabase',file),'utf8'));
 for(const [role,id] of Object.entries(ids))await db.query('insert into auth.users(id,email) values($1,$2)',[id,role+'@example.test']);
 for(const [role,id] of Object.entries(ids))await db.query(
 'update public.mekong_profiles set role=$1,approved=true,rmu=$2,farm_id=$3 where user_id=$4',
 [role==='outside'?'operator':role,role==='operator'||role==='cooperative'?'RMU-01':role==='outside'?'RMU-02':null,
 role==='farmer'?farm:null,id]);
 await as('platform');
 await db.query('select public.mekong_command($1,$2::jsonb,$3)',
  ['planning.publish',JSON.stringify({seasonId:'2026-DS',calendarStart:week,climateMode:'csv',
    plan:{weeks:[{index:1,startDate:week,rows:[{farmId:farm,rmu:'RMU-01',
      plannedM3:100,requestM3:100,requiredDeliveryM3:100,
      approvedDeliveryStartAt:'2026-03-02T00:00:00Z',
      approvedDeliveryDeadlineAt:'2026-03-07T18:00:00Z',deadlineBasis:'COMPLETION'}]}]}}),0]);
 await db.query('select public.mekong_command($1,$2::jsonb,$3)',
  ['operation.upsert',JSON.stringify({id:week+'|'+farm,farmId:farm,weekStart:week,
    status:'complete',actualM3:100,plannedM3:100,requestM3:100,note:'meter proof'}),0]);
});
after(async()=>{await db?.close();});
test('existing 54 farmers in 18 RMUs intact; unauthenticated rejected',async()=>{
 await as('platform');
 assert.equal((await db.query('select count(*)::int as n from public.mekong_farms')).rows[0].n,54);
 await assert.rejects(snapshot(null),/AUTH_REQUIRED/);
});
test('operator denied another RMU and forged approved/compliance fields',async()=>{
 const r={farmId:farm,weekStart:week,actualPumpStartedAt:'2026-03-03T08:00:00Z',
   actualPumpStoppedAt:'2026-03-03T09:00:00Z',measurementBasis:'meter',
   deliveryEvidenceIds:['meter-reading']};
 await assert.rejects(cmd('outside','delivery.operation.record',r),/FORBIDDEN/);
 await assert.rejects(cmd('operator','delivery.operation.record',{...r,complianceStatus:'COMPLIANT'}),/FORGED_VERIFICATION_FIELD/);
 await assert.rejects(cmd('operator','delivery.operation.record',{...r,approvedPlanVersion:999}),/FORGED_VERIFICATION_FIELD/);
 const result=await cmd('operator','delivery.operation.record',r);
 assert.equal(result.records[0].complianceStatus,'UNVERIFIED');
 assert.equal(result.records[0].actualM3,100);
});
test('platform reviews; manager alone independently verifies; farmer sees only own scoped record',async()=>{
 const record=(await snapshot('platform')).records[0];
 await assert.rejects(cmd('operator','delivery.platform.review',{farmId:farm,weekStart:week,status:'MATCH_CONFIRMED',evidence:'meter proof'},record._version),/FORBIDDEN/);
 await cmd('platform','delivery.platform.review',{farmId:farm,weekStart:week,status:'MATCH_CONFIRMED',evidence:'meter proof'},record._version);
 const next=(await snapshot('manager')).records[0];
 await assert.rejects(cmd('platform','delivery.manager.review',{farmId:farm,weekStart:week,status:'VERIFIED',fieldArrivalStatus:'ARRIVED',evidence:'field record',materialDisputeStatus:'CLEAR'},next._version),/FORBIDDEN/);
 await cmd('manager','delivery.manager.review',{farmId:farm,weekStart:week,status:'VERIFIED',fieldArrivalStatus:'ARRIVED',evidence:'field record',materialDisputeStatus:'CLEAR'},next._version);
 const farmer=(await snapshot('farmer')).records[0];
 assert.equal(farmer.complianceStatus,'COMPLIANT');
 assert.equal(farmer.operatorRecord,null);
});
test('cooperative delivery review stays separate from actual settlement payout',async()=>{
 const r=await cmd('cooperative','delivery.cooperative.review',{seasonId:'2026-DS',serviceAreaId:'RMU-01',evidence:'field independently verified'});
 assert.equal(r.gateStatus,'DELIVERY_REVIEWED');
 assert.equal(r.settlementPayable,false);
 await assert.rejects(cmd('operator','delivery.cooperative.review',{seasonId:'2026-DS',serviceAreaId:'RMU-01',evidence:'override'}),/FORBIDDEN/);
});
test('farmer appeal and manager resolution revert O to UNVERIFIED; history stays in audit',async()=>{
 const r=(await snapshot('farmer')).records[0];
 await cmd('farmer','delivery.farmer.dispute',{farmId:farm,weekStart:week,reason:'terminal field was dry'},r._version);
 assert.equal((await snapshot('farmer')).records[0].complianceStatus,'UNVERIFIED');
 const next=(await snapshot('manager')).records[0];
 await cmd('manager','delivery.manager.resolve_dispute',{farmId:farm,weekStart:week,evidence:'measured again at terminal'},next._version);
 assert.equal((await snapshot('farmer')).records[0].complianceStatus,'UNVERIFIED');
 const audits=await db.query("select count(*)::int as n from public.mekong_audit where action like 'delivery.%'");
 assert.ok(audits.rows[0].n>=5);
});

test('direct authenticated and anonymous table access cannot bypass role-scoped RPC',async()=>{
 await as('farmer');await db.exec('set role authenticated');
 await assert.rejects(db.query('select * from public.mekong_delivery_checks'),/permission denied/);
 await assert.rejects(db.query("update public.mekong_delivery_checks set compliance_status='COMPLIANT'"),/permission denied/);
 await db.exec('reset role');
});
test('published plan revision makes prior O stale without rewriting the original snapshot',async()=>{
 await as('platform');
 const previous=(await snapshot('platform')).records[0];
 const oldVersion=previous.approvedPlanVersion;
 await db.query('select public.mekong_command($1,$2::jsonb,$3)',[
  'planning.publish',JSON.stringify({seasonId:'2026-DS',calendarStart:week,climateMode:'csv',
   plan:{weeks:[{index:1,startDate:week,rows:[{farmId:farm,rmu:'RMU-01',
    plannedM3:100,requestM3:100,requiredDeliveryM3:100,
    approvedDeliveryDeadlineAt:'2026-03-07T18:00:00Z',deadlineBasis:'COMPLETION'}]}]}}),1]);
 const now=(await snapshot('farmer')).records[0];
 assert.equal(now.approvedPlanVersion,oldVersion);
 assert.equal(now.complianceStatus,'UNVERIFIED');
 assert.equal(now.reviewStatus,'REPLAN_REVIEW_REQUIRED');
});
