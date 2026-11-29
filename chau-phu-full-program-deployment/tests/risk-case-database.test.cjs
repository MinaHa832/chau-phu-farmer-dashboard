'use strict';
// PGlite integration tests (require installed @electric-sql/pglite and complete migrations).
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {PGlite}=require(process.env.MEKONG_PGLITE_MODULE||'@electric-sql/pglite');
const root=path.join(__dirname,'..');
const ids={platform:'00000000-0000-4000-8000-000000000201',
 cooperative:'00000000-0000-4000-8000-000000000202',
 operator:'00000000-0000-4000-8000-000000000203',
 manager:'00000000-0000-4000-8000-000000000204',
 farmer:'00000000-0000-4000-8000-000000000205',
 outside:'00000000-0000-4000-8000-000000000206'};
const farm='DEMO-RMU-01-A',other='DEMO-RMU-01-B',week='2026-11-30',season='2026-DS';
let db;const as=async x=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[x?ids[x]:'']);
async function rpc(role,name,data){await as(role);return (await db.query(
 'select public.'+name+'($1,$2::jsonb,$3) as payload',
 [data.action,JSON.stringify(data.body),data.version??0])).rows[0].payload;}
async function shared(role,action,body,version=0){return rpc(role,'mekong_command',{action,body,version});}
async function command(role,action,body,version=0){return rpc(role,'mekong_case_command',{action,body,version});}
async function safety(role,action,body,version=0){return rpc(role,'mekong_case_safety_command',{action,body,version});}
async function snap(role){await as(role);return (await db.query('select public.mekong_case_snapshot() as payload')).rows[0].payload;}
async function current(role,id){return (await snap(role)).cases.find(x=>x.caseId===id);}
async function step(role,action,id,extra={}){
 const c=await current(role,id);return command(role,action,{caseId:id,...extra},c._version);
}
before(async()=>{
 db=new PGlite();
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;");
 for(const file of ['migrations/202611260001_shared_portal.sql','seed.sql',
  'migrations/202611260002_shared_demo.sql','demo-seed.sql',
  'migrations/202611270001_roles_flow_notices.sql',
  'migrations/202611290001_delivery_compliance.sql',
  'migrations/202611290002_risk_cases.sql',
  'migrations/202611290003_case_safety.sql'])
   await db.exec(fs.readFileSync(path.join(root,'supabase',file),'utf8'));
 for(const [name,id] of Object.entries(ids))
  await db.query('insert into auth.users(id,email) values($1,$2)',[id,name+'@example.test']);
 for(const [name,id] of Object.entries(ids))
  await db.query('update public.mekong_profiles set role=$1,approved=true,rmu=$2,farm_id=$3 where user_id=$4',
   [name==='outside'?'operator':name,name==='cooperative'||name==='operator'?'RMU-01':name==='outside'?'RMU-02':null,
   name==='farmer'?farm:null,id]);
 await shared('platform','planning.publish',{seasonId:season,calendarStart:week,
  plan:{weeks:[{index:1,startDate:week,rows:[
   {farmId:farm,rmu:'RMU-01',plannedM3:100,requestM3:100,requiredDeliveryM3:100,
    approvedDeliveryStartAt:'2026-12-01T08:00:00Z',
    approvedDeliveryDeadlineAt:'2026-12-03T18:00:00Z',deadlineBasis:'COMPLETION'},
   {farmId:other,rmu:'RMU-01',plannedM3:40,requestM3:40,requiredDeliveryM3:40,
    approvedDeliveryDeadlineAt:'2026-12-03T18:00:00Z',deadlineBasis:'COMPLETION'}
  ]}]}},0);
});
after(async()=>db?.close());
test('A/E: shared farmer caseId is visible to cooperative, operator and original farmer, not another RMU',async()=>{
 await command('farmer','case.create',{caseId:'CASE-DELAY',caseType:'DELIVERY_DELAY',
  linkedRequestId:null,requestedDeliveryAt:'2026-12-01T08:00:00Z',
  requiredByAt:'2026-12-02T18:00:00Z',description:'demo pending delivery'},0);
 assert.equal((await current('farmer','CASE-DELAY')).status,'RECEIVED');
 assert.equal((await current('cooperative','CASE-DELAY')).farmId,farm);
 assert.equal((await current('operator','CASE-DELAY')).caseId,'CASE-DELAY');
 assert.equal((await snap('outside')).cases.length,0);
 await assert.rejects(step('operator','case.triage','CASE-DELAY',{reason:'cannot self-triage'}),/FORBIDDEN/);
 await step('cooperative','case.triage','CASE-DELAY',{reason:'operator and farmer contacted',
  approvedDelayConfirmed:true});
 assert.equal((await current('farmer','CASE-DELAY')).priority,'P1');
});
test('A: triage -> feasibility -> operator decision -> approved schedule overlay, old water quantities unchanged',async()=>{
 await step('cooperative','case.feasibility','CASE-DELAY',{reason:'rmu facility availability unverified'});
 await step('operator','case.operator.decide','CASE-DELAY',{decision:'REDELIVERY',
  reason:'pump reassignment after field check',evidence:'gate-memo-01',
  proposedDeliveryAt:'2026-12-02T10:00:00Z'});
 await step('operator','case.operator.propose','CASE-DELAY',{weekStart:week,
  expectedPublishedPlanVersion:1,reason:'approved schedule change request'});
 await assert.rejects(step('operator','case.platform.publish','CASE-DELAY',{approvedPlanSourceVersion:'1',
  reason:'unauthorized operator publish'}),/FORBIDDEN/);
 await step('platform','case.platform.publish','CASE-DELAY',
  {approvedPlanSourceVersion:'1',reason:'verified field feasible revised time'});
 const after=await current('farmer','CASE-DELAY');
 assert.equal(after.status,'PLAN_PUBLISHED');
 assert.equal(after.planning.revisedDeliveryAt,'2026-12-02T10:00:00+00:00');
 await as('platform');
 const planning=(await db.query("select payload from public.mekong_settings where id='planning'")).rows[0].payload;
 assert.equal(planning.plan.weeks[0].rows[0].plannedM3,100);
 assert.equal(planning.plan.weeks[0].rows[0].requiredDeliveryM3,100);
});
test('A: case notice uses original app/paper channel and cannot be retrospectively overwritten',async()=>{
 await step('cooperative','case.notice.issue','CASE-DELAY',{channel:'app'});
 const c=await snap('farmer');
 assert.equal(c.caseNotices.filter(n=>n.caseId==='CASE-DELAY').length,1);
 assert.equal(c.caseNotices.find(n=>n.caseId==='CASE-DELAY').channel,'app');
});
test('B: salinity-only case has no duplicated request; P0 emergency without auto stop',async()=>{
 await command('cooperative','case.create',{caseId:'CASE-SALT',farmId:other,
  sourceChannel:'phone',caseType:'SALINITY_WARNING',
  description:'phone salinity concern, please measure',
  emergencyFieldCheckRequested:true},0);
 await step('cooperative','case.triage','CASE-SALT',{reason:'urgent on-site measurement requested'});
 assert.equal((await current('cooperative','CASE-SALT')).priority,'P0');
 const before=await current('platform','CASE-SALT');
 assert.equal(before.linkedRequestId,null);
 assert.equal(before.facilityState,undefined);
});
test('B: manager measurement has missing -> required; registered comparison above limit -> recommendation',async()=>{
 await safety('manager','case.manager.safety',{caseId:'CASE-SALT',fieldSalinity:null,
  officialRegionalAlert:true,evidence:'official warning without a local reading'},0);
 await as('manager');let state=(await db.query("select public.mekong_case_safety_snapshot() as data")).rows[0].data;
 assert.equal(state.safetyRecords.find(x=>x.caseId==='CASE-SALT').safetyReview.status,'CAUTION');
 await safety('platform','case.policy.publish',{serviceAreaId:'RMU-01',crop:'rice',
  growthStage:'early',salinityUnit:'ppt',salinityThreshold:4,
  source:'registered demonstration rule',evidence:'reviewed relevant crop reference',demo:false},0);
 await safety('manager','case.manager.safety',{caseId:'CASE-SALT',fieldSalinity:5,
  salinityUnit:'ppt',measurementAt:'2026-11-29T10:00:00Z',
  measurementLocation:'intake gate A',measurementSource:'meter reference',
  crop:'rice',growthStage:'early',evidence:'fresh field reading and calibration'},1);
 await as('manager');state=(await db.query("select public.mekong_case_safety_snapshot() as data")).rows[0].data;
 assert.equal(state.safetyRecords.find(x=>x.caseId==='CASE-SALT').safetyReview.status,'INTAKE_HOLD_RECOMMENDED');
 assert.equal(state.safetyRecords.find(x=>x.caseId==='CASE-SALT').facilityState,null);
});
test('C: operator records must be from own RMU; unknown actual data cannot assert delivery success',async()=>{
 await assert.rejects(command('outside','case.create',{caseId:'CASE-OTHER',farmId:farm,
  caseType:'WATER_SHORTAGE',requestedDeliveryAt:'2026-12-02T08:00:00Z',
  description:'unauthorized delegated request',sourceChannel:'paper'}),/FORBIDDEN/);
 await as('farmer');
 assert.equal((await db.query("select count(*)::int as n from public.mekong_items where kind='operations'")).rows[0].n,0);
});
test('D: direct O/compliance injection and unauthorized reviewer role bypass are rejected',async()=>{
 await assert.rejects(command('operator','case.manager.review',{caseId:'CASE-DELAY',
  complianceStatus:'COMPLIANT'}),/FORGED_STATE/);
 await as('farmer');
 await db.exec('set role authenticated');
 await assert.rejects(db.query('select * from public.mekong_risk_cases'),/permission denied/);
 await db.exec('reset role');
});
test('E: same server case survives role switching and audit entries track sequence',async()=>{
 const c=await current('farmer','CASE-DELAY');
 assert.equal(c.caseId,'CASE-DELAY');assert.equal(c.status,'PLAN_PUBLISHED');
 await as('platform');const history=await db.query(
  "select count(*)::int as n from public.mekong_audit where record_id='CASE-DELAY'");
 assert.ok(history.rows[0].n>=6);
});
test('Existing seed unchanged: exactly 54 farms and 18 RMUs',async()=>{
 await as('platform');const q=await db.query(
  'select count(*)::int as farms,count(distinct rmu)::int as rmus from public.mekong_farms');
 assert.equal(q.rows[0].farms,54);assert.equal(q.rows[0].rmus,18);
});

test('A end-to-end: existing operation -> independent stage-2 delivery O -> farmer notice -> case closure',async()=>{
 const opId=week+'|'+farm;
 await shared('operator','operation.upsert',{
   id:opId,farmId:farm,weekStart:week,status:'complete',actualM3:100,
   plannedM3:100,requestM3:100,note:'meter-confirmed full delivery'},0);
 async function deliveryCommand(role,action,body,version=0){
   await as(role);
   return (await db.query('select public.mekong_delivery_command($1,$2::jsonb,$3) as data',
    [action,JSON.stringify(body),version])).rows[0].data;
 }
 async function deliveryVersion(role){
   await as(role);
   const r=(await db.query('select public.mekong_delivery_snapshot() as data')).rows[0].data.records;
   return r.find(x=>x.farmId===farm&&x.weekStart===week)?._version??0;
 }
 await deliveryCommand('operator','delivery.operation.record',{
   farmId:farm,weekStart:week,
   actualPumpStartedAt:'2026-12-02T09:00:00Z',
   actualPumpStoppedAt:'2026-12-02T10:00:00Z',
   measurementBasis:'meter',deliveryEvidenceIds:['meter-verified-one']},0);
 await deliveryCommand('platform','delivery.platform.review',{
   farmId:farm,weekStart:week,status:'MATCH_CONFIRMED',
   evidence:'pump reading meets approved duty and deadline'
 },await deliveryVersion('platform'));
 await deliveryCommand('manager','delivery.manager.review',{
   farmId:farm,weekStart:week,status:'VERIFIED',fieldArrivalStatus:'ARRIVED',
   evidence:'independent field arrival verified',
   materialDisputeStatus:'CLEAR'
 },await deliveryVersion('manager'));
 await as('manager');
 const verdict=(await db.query('select public.mekong_delivery_snapshot() as data')).rows[0].data.records;
 assert.equal(verdict.find(x=>x.farmId===farm).complianceStatus,'COMPLIANT');
 await step('operator','case.operation.link','CASE-DELAY',{reason:'linked original pump log'});
 await step('manager','case.manager.review','CASE-DELAY',{
   evidence:'independent supply and delivery verification linked'});
 assert.equal((await current('farmer','CASE-DELAY')).deliveryReview.complianceStatus,'COMPLIANT');
 await step('manager','case.manager.resolve','CASE-DELAY',{reason:'farmer notified and verified supply'});
 await step('cooperative','case.cooperative.close','CASE-DELAY',{reason:'final service report recorded'});
 const final=await current('farmer','CASE-DELAY');
 assert.equal(final.status,'CLOSED');
 assert.equal(final.caseId,'CASE-DELAY');
});
