'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const r=require('../risk-case-engine');
const ts='2026-11-29T10:00:00Z';
const base=(x={})=>({caseId:'CASE-123',farmId:'DEMO-RMU-01-A',rmu:'RMU-01',
 caseType:'WATER_SHORTAGE',receivedAt:ts,requiredByAt:'2026-11-30T04:00:00Z',...x});
test('A: delayed delivery P1; 1h acknowledgment, 2h field, 4h interim decision',()=>{
 const out=r.evaluateRiskCase(base({caseType:'DELIVERY_DELAY',approvedDeliveryDelayed:true}),{}, {now:ts});
 assert.equal(out.priority,'P1');
 assert.deepEqual(out.serviceTargets,{acknowledgeMinutes:60,fieldStartMinutes:120,decisionMinutes:240});
});
test('B: salinity warning without field measurements is caution only; never pump stopped',()=>{
 const out=r.evaluateRiskCase(base({caseType:'SALINITY_WARNING',fieldSalinity:null}),{officialRegionalAlert:true},{now:ts});
 assert.equal(out.salinityStatus,'CAUTION');assert.equal(out.actualFacilityStatus,'NO_EXECUTED_STOP_CONFIRMED');
 assert.equal(out.waterAction,'FIELD_CHECK_REQUIRED');
});
test('B: urgent field check P0 with a 30min target, not automatic pump stop',()=>{
 const out=r.evaluateRiskCase(base({emergencyFieldCheckRequested:true}),{}, {now:ts});
 assert.equal(out.priority,'P0');assert.equal(out.serviceTargets.acknowledgeMinutes,30);
 assert.equal(out.actualFacilityStatus,'NO_EXECUTED_STOP_CONFIRMED');
});
test('B: verified salinity threshold breach recommends intake hold; same units required',()=>{
 const input=base({caseType:'SALINITY_WARNING',fieldSalinity:5,salinityUnit:'ppt',
  measurementAt:ts,measurementLocation:'gate-A',measurementSource:'field-meter',
  crop:'rice',growthStage:'seedling'});
 const policy={now:ts,salinityThreshold:4,salinityUnit:'ppt',salinityThresholdSource:'DEMO_RULE',
  crop:'rice',growthStage:'seedling'};
 const evidence={salinityMeasurementVerified:true};
 const out=r.evaluateRiskCase(input,evidence,policy);
 assert.equal(out.priority,'P0');assert.equal(out.salinityStatus,'INTAKE_HOLD_RECOMMENDED');
 assert.equal(out.actualFacilityStatus,'NO_EXECUTED_STOP_CONFIRMED');
 assert.equal(r.evaluateRiskCase({...input,salinityUnit:'EC'},evidence,policy).salinityStatus,'UNVERIFIED');
});
test('B: disagreement with official measurements requires re-check',()=>{
 const input=base({caseType:'SALINITY_WARNING',fieldSalinity:5,salinityUnit:'ppt',
  measurementAt:ts,measurementLocation:'field',measurementSource:'meter',crop:'rice',growthStage:'early'});
 const out=r.evaluateRiskCase(input,{salinityMeasurementVerified:true,authoritativeConflict:true},
 {now:ts,salinityThreshold:4,salinityUnit:'ppt',salinityThresholdSource:'verified',crop:'rice',growthStage:'early'});
 assert.equal(out.salinityStatus,'RECHECK_REQUIRED');
});
test('B: actual stop requires a verified operator execution record, resume is separate',()=>{
 const x=base({emergencyFieldCheckRequested:true});
 const out=r.evaluateRiskCase(x,{pumpStop:{operatorAuthorized:true,executedAt:ts,operatorId:'op1',reason:'unsafe'}},{now:ts});
 assert.equal(out.actualFacilityStatus,'ACTUALLY_STOPPED');assert.equal(out.resumeStatus,'RESUME_VERIFICATION_REQUIRED');
 const resumed=r.evaluateRiskCase(x,{pumpStop:{operatorAuthorized:true,executedAt:ts,operatorId:'op1',reason:'unsafe'},
  pumpResume:{waterRetested:true,facilityInspected:true,operatorConfirmed:true,approvalVerified:true}},{now:ts});
 assert.equal(resumed.resumeStatus,'RESUME_REVIEW_READY');
});
test('P2 only beyond 24h, overdue metrics are independent of risk status',()=>{
 const out=r.evaluateRiskCase(base({requiredByAt:'2026-12-02T10:00:00Z'}),{},{now:ts});
 assert.equal(out.priority,'P2');assert.equal(out.serviceTargets.decisionMinutes,1440);
 const over=r.evaluateResponseDeadline({...base(),serviceTargets:out.serviceTargets},'2026-11-30T12:00:00Z');
 assert.equal(over.overdue,true);assert.equal(over.requiresReconfirmation,true);
});
test('missing due and no verified hazard is UNVERIFIED not a safe P2',()=>{
 assert.equal(r.evaluateRiskCase(base({requiredByAt:null}),{},{now:ts}).priority,'UNVERIFIED');
});
test('persisted priority targets can omit milestones without blocking case snapshots',()=>{
 const configured=[
  [{acknowledgeMinutes:30},['ACKNOWLEDGEMENT']],
  [{acknowledgeMinutes:60,fieldStartMinutes:120,decisionMinutes:240},['ACKNOWLEDGEMENT','FIELD_CHECK','INTERIM_DECISION']],
  [{acknowledgeMinutes:240,decisionMinutes:1440},['ACKNOWLEDGEMENT','INTERIM_DECISION']],
  [{},[]]
 ];
 for(const [serviceTargets,expected] of configured){
  const {milestones,overdue}=r.evaluateResponseDeadline(base({serviceTargets}),ts);
  assert.deepEqual(milestones.map(item=>item.milestone),expected);
  assert.equal(overdue,false);
 }
});
test('C: missing connection or pump capacity cannot assert supply feasibility',()=>{
 const out=r.evaluateSupplyFeasibility({requiredDeliveryM3:100,approvedPlanM3:100,
  verifiedAvailableM3:null,verifiedPumpCapacityM3h:null,availablePumpHoursBeforeDeadline:null,
  connectionVerified:false,planVersionVerified:true,facilityStatus:'AVAILABLE',
  waterQualityStatus:'SAFE_VERIFIED',deadlineVerified:true});
 assert.equal(out.status,'UNVERIFIED');assert.equal(out.confirmedSupplyLimitM3,null);
});
test('C: verified facility shortfall is infeasible, alternative requires all proofs',()=>{
 const out=r.evaluateSupplyFeasibility({requiredDeliveryM3:100,approvedPlanM3:120,
  verifiedAvailableM3:90,verifiedPumpCapacityM3h:30,availablePumpHoursBeforeDeadline:2,
  connectionVerified:true,planVersionVerified:true,facilityStatus:'AVAILABLE',
  waterQualityStatus:'SAFE_VERIFIED',deadlineVerified:true});
 assert.equal(out.status,'INFEASIBLE');assert.equal(out.confirmedSupplyLimitM3,60);
});
test('C: MRC water level alone cannot be treated as known pump volume',()=>{
 const out=r.evaluateSupplyFeasibility({requiredDeliveryM3:100,approvedPlanM3:100,
  verifiedAvailableM3:null,verifiedPumpCapacityM3h:null,availablePumpHoursBeforeDeadline:null,
  connectionVerified:false,planVersionVerified:true,facilityStatus:'AVAILABLE',
  waterQualityStatus:'SAFE_VERIFIED',deadlineVerified:true,dataBasis:'MRC_STAGE_ONLY'});
 assert.equal(out.status,'UNVERIFIED');assert.equal(out.allocationPriorityChanged,false);
});
test('C: DEMO_ASSUMPTION cannot be mistaken for verified supply',()=>{
 const out=r.evaluateSupplyFeasibility({requiredDeliveryM3:50,approvedPlanM3:50,
  verifiedAvailableM3:100,verifiedPumpCapacityM3h:100,availablePumpHoursBeforeDeadline:1,
  connectionVerified:true,planVersionVerified:true,facilityStatus:'AVAILABLE',
  waterQualityStatus:'SAFE_VERIFIED',deadlineVerified:true,dataBasis:'DEMO_ASSUMPTION'});
 assert.equal(out.status,'UNVERIFIED');
});
test('D: independently verified execution failure is a fact classification not blame',()=>{
 const out=r.classifyDeliveryFailure({deliveryComplianceStatus:'NON_COMPLIANT',
  publishedPlanFeasibleVerified:true,executionFailureVerified:true});
 assert.equal(out.cause,'EXECUTION_FAILURE');assert.equal(out.responsibility,'SEPARATE_REVIEW_REQUIRED');
});
test('D: approved plan colliding with a verified facility limit is RULE_OR_PLAN_ISSUE',()=>{
 assert.equal(r.classifyDeliveryFailure({deliveryComplianceStatus:'NON_COMPLIANT',
   verifiedFacilityConstraintConflict:true,approvedPlanVersionVerified:true}).cause,'RULE_OR_PLAN_ISSUE');
});
test('D: insufficient delivery evidence remains CAUSE_UNVERIFIED, not misconduct',()=>{
 assert.equal(r.classifyDeliveryFailure({deliveryComplianceStatus:'UNVERIFIED'}).cause,'CAUSE_UNVERIFIED');
});
test('A: case workflow enforces each role and evidence',()=>{
 assert.equal(r.nextCaseStatus({status:'RECEIVED'},'TRIAGE','cooperative'),'TRIAGED');
 assert.throws(()=>r.nextCaseStatus({status:'RECEIVED'},'TRIAGE','operator'),/FORBIDDEN_ROLE/);
 assert.equal(r.nextCaseStatus({status:'FEASIBILITY_REVIEW'},'OPERATOR_DECIDE','operator',
 {reason:'facility available',evidence:'field check'}),'OPERATOR_DECISION');
 assert.throws(()=>r.nextCaseStatus({status:'DELIVERY_REVIEW'},'RESOLVE','manager',
 {deliveryComplianceStatus:'NON_COMPLIANT',noticeIssued:true}),/UNRESOLVED_CASE/);
 assert.equal(r.nextCaseStatus({status:'DELIVERY_REVIEW'},'RESOLVE','manager',
 {deliveryComplianceStatus:'COMPLIANT',noticeIssued:true,outcomeEvidenceVerified:true}), 'RESOLVED');
});
test('A: case published schedule overlay never alters original water volume',()=>{
 const plan={weeks:[{startDate:'2026-03-02',rows:[{farmId:'F1',plannedM3:100,ETc:42}]}]};
 const original=JSON.stringify(plan);
 const cases=[{caseId:'C1',farmId:'F1',status:'PLAN_PUBLISHED',
 planning:{weekStart:'2026-03-02',publishedAt:ts,revisedDeliveryAt:'2026-03-04T08:00:00Z',
  originalDeliveryAt:'2026-03-03T08:00:00Z',approvedBy:'platform',reason:'pump issue',approvedPlanVersion:2}}];
 const result=r.getCaseCalendarOverlay(plan,cases,{C1:{complianceStatus:'COMPLIANT'}});
 assert.equal(result.weeks[0].rows[0].caseSchedule.caseId,'C1');
 assert.equal(result.weeks[0].rows[0].plannedM3,100);
 assert.equal(result.weeks[0].rows[0].ETc,42);assert.equal(JSON.stringify(plan),original);
});
test('E: identical caseId is stable through state transitions',()=>{
 let s='RECEIVED';
 for(const [action,role,context] of [
 ['TRIAGE','cooperative',{}],['FEASIBILITY','cooperative',{}],
 ['OPERATOR_DECIDE','operator',{reason:'proof',evidence:'record'}],
 ['PLAN_PROPOSE','operator',{reason:'proof',evidence:'record'}],
 ['PLAN_PUBLISH','platform',{publishedByPlatform:true,priorPlanPreserved:true}],
 ['OPERATION_START','operator',{}],
 ['DELIVERY_REVIEW','manager',{deliveryComplianceStatus:'COMPLIANT'}],
 ['RESOLVE','manager',{deliveryComplianceStatus:'COMPLIANT',noticeIssued:true,outcomeEvidenceVerified:true}],
 ['CLOSE','cooperative',{noticeIssued:true,deliveryReviewComplete:true}]])
  s=r.nextCaseStatus({status:s,caseId:'CASE-fixed'},action,role,context);
 assert.equal(s,'CLOSED');
});
