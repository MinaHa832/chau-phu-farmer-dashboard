const {test}=require('node:test');const assert=require('node:assert/strict');const x=require('../v61-supervision.js');
const source=()=>x.createCase({requestId:'REQ-1',farmId:'F1',rmu:'RMU-01',issue:'물 부족',received:'2026-11-24T09:00:00Z',deadline:'2026-11-24T18:00:00Z'});
const p={farmId:'F1',rmu:'RMU-01',pump:'P1',start:'2026-11-24T10:00:00Z',end:'2026-11-24T14:00:00Z',reason:'demo'};
const log=(decision,at='2026-11-24T11:00:00Z')=>({...p,decision,at});
test('V61 issue classification has separate P0/P1/P2 supervision, not water allocation',()=>{
 assert.equal(x.casePriority('염수침입','2026-11-24T09:00:00Z','2026-11-26T09:00:00Z'),'P0');
 assert.equal(source().priority,'P1');
 assert.equal(x.casePriority('지연','2026-11-24T09:00:00Z','2026-11-26T09:00:00Z'),'P2');
 assert.throws(()=>x.casePriority('물 부족','bad','bad'),/INVALID_CASE_DATES/);
});
test('V61 pump plan and logs are independently reviewed, not auto approved',()=>{
 let c=x.plan(source(),p);c=x.pump(c,log('START'));assert.equal(c.operational,'UNVERIFIED');
 c=x.review(c,'manager');assert.equal(c.operational,'OPERATIONALLY_COMPLIANT');
 c=x.pump(c,{...log('START'),pump:'P2'});c=x.review(c,'manager');assert.equal(c.operational,'NON_COMPLIANT');
});
test('plan scope, pump scope, restart without safety clearance rejected',()=>{
 const c=x.plan(source(),p);
 assert.throws(()=>x.plan(c,{...p,rmu:'RMU-02'}),/PLAN_SCOPE_MISMATCH/);
 assert.throws(()=>x.pump(c,{...log('START'),rmu:'RMU-02'}),/PUMP_SCOPE_MISMATCH/);
 assert.throws(()=>x.pump(c,log('RESTART')),/RESTART_NOT_APPROVED/);
});
test('safety requires stop and two timely verified compatible salinity measurements before restart',()=>{
 const now=Date.parse('2026-11-24T13:00:00Z');
 let c=x.plan(source(),p);
 assert.throws(()=>x.safety(c,{state:'RESTART_REVIEW'},now),/MISSING_STOP_LOG/);
 c=x.pump(c,log('STOP','2026-11-24T12:00:00Z'));
 const r={state:'RESTART_REVIEW',salinity:0.3,threshold:0.5,waterSource:'source',location:'intake',source:'manual',verified:'YES',facility:'OK'};
 c=x.safety(c,{...r,measuredAt:'2026-11-24T12:30:00Z'},now);
 assert.throws(()=>x.safety(c,{state:'RESTART_APPROVED',facility:'OK',salinity:'',threshold:''},now),/RESTART_EVIDENCE_REQUIRED/);
 c=x.safety(c,{...r,measuredAt:'2026-11-24T12:45:00Z'},now);
 c=x.safety(c,{state:'RESTART_APPROVED',facility:'OK',salinity:'',threshold:''},now);
 assert.equal(c.safetyState,'RESTART_APPROVED');assert.equal(x.pump(c,log('RESTART')).log.decision,'RESTART');
});
test('unverified or high salinity observations do not create safe approval',()=>{
 let c=source();c=x.safety(c,{state:'CAUTION',salinity:1.2,threshold:0.5,waterSource:'source',location:'intake',source:'lab',verified:'YES',facility:'OK',measuredAt:'2026-11-24T12:59:00Z'},Date.parse('2026-11-24T13:00:00Z'));
 assert.equal(c.safetyState,'INTAKE_HOLD_ADVISORY');
});
test('unserved farmer feedback holds settlement and farm change invalidates review without erasing pump log',()=>{
 let c=x.review(x.pump(x.plan(source(),p),log('START')),'manager');
 c=x.delivery(c,'NOT_DELIVERED');assert.equal(c.settlement,'SETTLEMENT_ON_HOLD');
 c=x.invalidate(c,'farm changed');assert.equal(c.operational,'UNVERIFIED');
 assert.equal(c.log.pump,'P1');assert.equal(x.caseStatus(c),'미도달·분쟁');
});
test('AWD event requires eligible rice farm and measurement for operator confirmation',()=>{
 const f={id:'F1',crop:'rice',awd:true};
 const e={seasonId:'S1',plannedStart:'2026-11-24',plannedEnd:'2026-11-27',trigger:'demo',ruleVersion:'awd_demo/v1',status:'AWD_OPERATOR_CONFIRMED'};
 assert.throws(()=>x.awdEvent(f,e),/AWD_MEASUREMENT_REQUIRED/);
 const event=x.awdEvent(f,{...e,measurement:'field log'});
 assert.equal(x.awdStatus(f,{period:'2026-11-24',dryDays:4},[event]),'AWD_OPERATOR_CONFIRMED');
 assert.throws(()=>x.awdEvent({...f,crop:'mango'},e),/AWD_NOT_APPLICABLE/);
 assert.match(x.awdStatus(f,{period:'2026-11-24',dryDays:4},[]),/AWD_PLANNED_DEMO/);
});
