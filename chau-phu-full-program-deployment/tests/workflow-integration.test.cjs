'use strict';
// HTTP -> real auth boundary -> role-scoped RPC -> PostgreSQL integration.
// Managed Supabase Auth is simulated; this is not evidence of real-device/live-DB validation.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {startServer}=require('./helpers/shared-server.cjs');
let fixture;const cookies={};
const farm='DEMO-RMU-01-A',week='2026-11-30',season='2026-DS';
before(async()=>{fixture=await startServer(0,{extended:true});
 for(const who of ['farmer','operator','cooperative','independent','manager','outside']){
  const r=await request('/api/session?action=login',null,{email:who+'@example.test',password:'test-password-123'});
  assert.equal(r.status,200);cookies[who]=r.cookie;
 }});
after(async()=>fixture?.close());
async function request(path,who,body,headers={}){
 const r=await fetch(fixture.url+path,{method:body===undefined?'GET':'POST',
  headers:{Cookie:cookies[who]||'',...(body===undefined?{}:{'Content-Type':'application/json',Origin:fixture.url,'X-Mekong-Request':'1'}),...headers},body:body===undefined?undefined:JSON.stringify(body)});
 return {status:r.status,body:await r.json(),headers:r.headers,cookie:r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')};
}
async function ok(path,who,body){const r=await request(path,who,body);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
const shared=(who,action,data,expectedVersion=0)=>ok('/api/shared',who,{action,data,expectedVersion});
async function step(who,action,extra={}){
 const state=await ok('/api/cases',who),c=state.cases.find(c=>c.caseId==='CASE-HTTP');
 return ok('/api/cases',who,{action,expectedVersion:c._version,data:{caseId:c.caseId,reason:'field evidence checked',evidence:'independent record evidence',...extra}});
}
async function delivery(who,action,extra={}){
 const state=await ok('/api/delivery',who),r=state.records.find(r=>r.farmId===farm&&r.weekStart===week);
 return ok('/api/delivery',who,{action,expectedVersion:r?._version||0,data:{farmId:farm,weekStart:week,...extra}});
}
test('new workflow routes retain CSRF, same-origin, role and demo boundaries',async()=>{
 for(const path of ['/api/cases','/api/delivery','/api/workflow']){
  assert.equal((await request(path)).status,401);
  const demo=await request(path+'?workspace=demo');assert.equal(demo.status,200);assert.match(demo.body.source,/DEMO/);
 }
 for(const path of ['/api/cases','/api/delivery']){
  assert.equal((await request(path,'farmer',{},{'X-Mekong-Request':''})).status,403);
  assert.equal((await request(path,'farmer',{}, {Origin:'https://attacker.invalid'})).status,403);
  assert.equal((await request(path+'?workspace=demo','farmer',{})).status,403);
 }
 assert.equal((await request('/api/workflow','manager',{})).status,405);
});
test('five HTTP sessions: farmer case -> schedule -> actual -> independent review -> farmer result',async()=>{
 await shared('manager','planning.publish',{seasonId:season,calendarStart:week,
  plan:{weeks:[{index:1,startDate:week,rows:[{farmId:farm,rmu:'RMU-01',plannedM3:100,requestM3:100,requiredDeliveryM3:100,
   approvedDeliveryStartAt:'2026-12-01T08:00:00Z',approvedDeliveryDeadlineAt:'2026-12-03T18:00:00Z',deadlineBasis:'COMPLETION'}]}]}});
 await shared('farmer','request.create',{id:'HTTP-REQUEST',farmId:farm,weekIndex:1,weekStart:week,requestM3:100});
 const planBefore=(await ok('/api/shared','manager')).planning;
 await ok('/api/cases','farmer',{action:'case.create',expectedVersion:0,data:{caseId:'CASE-HTTP',linkedRequestId:'HTTP-REQUEST',
  caseType:'DELIVERY_DELAY',description:'please check delayed delivery',requestedDeliveryAt:'2026-12-01T08:00:00Z',requiredByAt:'2026-12-03T18:00:00Z'}});
 assert.equal((await ok('/api/cases','outside')).cases.length,0);
 assert.equal((await ok('/api/workflow','operator')).qualityGates[0].status,'PERFORMANCE_HOLD');
 await step('cooperative','case.triage');await step('cooperative','case.feasibility');
 await step('operator','case.operator.decide',{decision:'REDELIVERY',proposedDeliveryAt:'2026-12-02T10:00:00Z'});
 await step('operator','case.operator.propose',{weekStart:week,expectedPublishedPlanVersion:1});
 await step('manager','case.platform.publish',{approvedPlanSourceVersion:'1'});
 const calendar=(await ok('/api/workflow','farmer')).calendar;
 assert.equal(calendar.weeks[0].rows[0].caseSchedule.revisedDeliveryAt,'2026-12-02T10:00:00+00:00');
 assert.equal(calendar.weeks[0].rows[0].plannedM3,100);
 assert.deepEqual((await ok('/api/shared','manager')).planning,planBefore,'case overlay cannot rewrite the published water plan');
 await shared('operator','operation.upsert',{id:week+'|'+farm,farmId:farm,weekStart:week,status:'complete',actualM3:100,plannedM3:100,requestM3:100,note:'meter actual confirmed'});
 await delivery('operator','delivery.operation.record',{actualPumpStartedAt:'2026-12-02T09:00:00Z',actualPumpStoppedAt:'2026-12-02T10:00:00Z',measurementBasis:'meter',deliveryEvidenceIds:['meter-HTTP-01']});
 assert.equal((await ok('/api/delivery','farmer')).records[0].complianceStatus,'UNVERIFIED');
 assert.equal((await request('/api/delivery','operator',{action:'delivery.manager.review',expectedVersion:1,data:{farmId:farm,weekStart:week,status:'VERIFIED',evidence:'self approval denied'}})).status,403);
 await delivery('manager','delivery.platform.review',{status:'MATCH_CONFIRMED',evidence:'plan and meter match'});
 await delivery('independent','delivery.manager.review',{status:'VERIFIED',fieldArrivalStatus:'ARRIVED',materialDisputeStatus:'CLEAR',evidence:'field arrival independently confirmed'});
 const viewed=(await ok('/api/delivery','farmer')).records[0];
 assert.equal(viewed.complianceStatus,'COMPLIANT');assert.equal(viewed.operatorRecord,null);assert.deepEqual(viewed.history,[]);
 await ok('/api/delivery','cooperative',{action:'delivery.cooperative.review',expectedVersion:0,data:{seasonId:season,serviceAreaId:'RMU-01',evidence:'all obligations checked independently'}});
 const review=(await ok('/api/workflow','farmer')).deliveryReviews;
 assert.equal(review.approvals[0].gateStatus,'DELIVERY_REVIEWED');assert.equal(review.settlementPayable,false);
 assert.equal(review.approvals[0].evidence,undefined);assert.equal(review.approvals[0].approvedBy,undefined);
 assert.equal((await ok('/api/workflow','outside')).deliveryReviews.approvals.length,0);
 await step('operator','case.operation.link');await step('independent','case.manager.review');
 assert.equal((await ok('/api/cases','farmer')).cases[0].deliveryReview.complianceStatus,'COMPLIANT');
 await step('cooperative','case.notice.issue',{channel:'app'});
 await step('farmer','case.farmer.confirm',{reason:'delivery result checked at field'});
 await step('independent','case.manager.resolve');await step('cooperative','case.cooperative.close');
 const final=await ok('/api/workflow','operator');assert.equal(final.qualityGates[0].status,'NO_OPEN_CASE_HOLD');assert.equal(final.settlementPayable,false);
 assert.equal((await ok('/api/workflow','farmer')).qualityGates[0].status,'UNVERIFIED','farmer inventory is never a complete RMU settlement inventory');
 const unchanged=await fixture.db.query('select count(*)::int farms,count(distinct rmu)::int rmus from public.mekong_farms');
 assert.deepEqual(unchanged.rows[0],{farms:54,rmus:18});
});
test('a farmer delivery dispute immediately invalidates verification and the recorded seasonal review',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const context={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../workflow-client.js'),'utf8'),context);
 const current=(await ok('/api/delivery','farmer')).records[0];
 const command=context.window.MekongWorkflowClient.deliveryCommand('delivery.farmer.dispute',{evidence:'independent terminal recheck requested'},current);
 await ok('/api/delivery','farmer',command);
 const after=await ok('/api/workflow','operator');
 assert.equal(after.deliveryReviews.approvals[0].gateStatus,'HELD');
 assert.equal((await ok('/api/delivery','farmer')).records[0].complianceStatus,'UNVERIFIED');
 assert.equal(after.settlementPayable,false);
});
test('app and paper: preference -> immutable issue -> delivery -> farmer receipt',async()=>{
 for(const [i,channel] of ['app','paper'].entries()){
  const snapshot=await ok('/api/shared','farmer');
  const pref=(snapshot.deliveryPreferences||[]).find(p=>p.farmId===farm);
  await shared('farmer','notice.preference',{farmId:farm,channel},pref?._version||0);
  const id='HTTP-NOTICE-'+channel;
  await shared('cooperative','notice.issue',{id,farmId:farm,weekStart:week,channel});
  let notice=(await ok('/api/shared','cooperative')).items.find(i=>i.data.id===id).data;
  if(channel==='paper'){
   // Print rendering is separately checked in the browser; it must not acknowledge delivery.
   assert.equal(notice.acknowledgedAt,undefined);
   await shared('cooperative','notice.deliver',{id,note:'printed notice handed over at field'},notice._version);
   notice=(await ok('/api/shared','farmer')).items.find(i=>i.data.id===id).data;
  }
  await shared('farmer','notice.ack',{id},notice._version);
  const received=(await ok('/api/shared','operator')).items.find(i=>i.data.id===id).data;
  assert.ok(received.acknowledgedAt);assert.equal(received.channel,channel);assert.equal(received.plannedM3,100);
 }
});
