'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const d=require('../delivery-compliance');
function row(overrides={}){
 return {farmId:'F1',rmu:'RMU-01',serviceAreaId:'RMU-01',seasonId:'2026-DS',weekStart:'2026-03-02',
  approvedPlanVersion:'7',approvedPlanId:'planning:7',currentPublishedPlanVersion:'7',currentPublishedPlanId:'planning:7',
  approvedPlanSourceVerified:true,approvedPlanPublished:true,plannedDeliveryM3:100,requiredDeliveryM3:100,
  approvedDeliveryStartAt:'2026-03-02T00:00:00Z',approvedDeliveryDeadlineAt:'2026-03-07T18:00:00Z',deadlineBasis:'COMPLETION',
  actualPumpStartedAt:'2026-03-03T08:00:00Z',actualPumpStoppedAt:'2026-03-03T09:00:00Z',actualDeliveredM3:100,
  measurementBasis:'meter',deliveryEvidenceIds:['meter-1'],fieldArrivalStatus:'ARRIVED',materialDisputeStatus:'CLEAR',
  platformReviewStatus:'MATCH_CONFIRMED',independentReviewStatus:'VERIFIED',independentVerifiedAt:'2026-03-08T00:00:00Z',
  operatorId:'op1',platformReviewerId:'platform1',managerReviewerId:'manager1',evidenceIndependentlyConfirmed:true,...overrides};
}
const season=rows=>d.evaluateSeasonCompliance(rows,{expectedObligations:rows});
const settlement={B:15000000,shares:{operators:3750000}};
const auth={operatorId:'op1',platformReviewerId:'platform1',managerReviewerId:'manager1',cooperativeApproverId:'coop1',
 independentVerified:true,cooperativeApproved:true,planVersionsCurrent:true,settlementServerVerified:true,serverAuthorized:true,qualityDisputeClear:true};
test('01. verified 100 of approved 100 before deadline is O',()=>assert.equal(d.evaluateDeliveryCompliance(row()).complianceStatus,'COMPLIANT'));
test('02. pump events without metered quantity remain UNVERIFIED, not 0',()=>{
 const r=d.evaluateDeliveryCompliance(row({actualDeliveredM3:null}));assert.equal(r.complianceStatus,'UNVERIFIED');assert.equal(r.actualM3,null);
});
test('03. deadline miss is X after review; changed plan remains pending',()=>{
 assert.equal(d.evaluateDeliveryCompliance(row({actualPumpStoppedAt:'2026-03-08T12:00:00Z',platformReviewStatus:'MISMATCH_CONFIRMED'})).complianceStatus,'NON_COMPLIANT');
 assert.equal(d.evaluateDeliveryCompliance(row({currentPublishedPlanVersion:'8'})).complianceStatus,'UNVERIFIED');
});
test('04. independently published AWD zero-duty week is NOT_REQUIRED',()=>{
 assert.equal(d.evaluateDeliveryCompliance(row({plannedDeliveryM3:0,requiredDeliveryM3:0,approvedNoDeliveryDuty:true,actualDeliveredM3:null,actualPumpStartedAt:null,actualPumpStoppedAt:null})).complianceStatus,'NOT_REQUIRED');
});
test('05. verified shortfall 60 against required 100 is X',()=>{
 const r=d.evaluateDeliveryCompliance(row({actualDeliveredM3:60,platformReviewStatus:'MISMATCH_CONFIRMED'}));assert.equal(r.complianceStatus,'NON_COMPLIANT');assert.match(r.failureReason,/QUANTITY_SHORTFALL/);
});
test('06. self-approval cannot produce O',()=>{
 const r=d.evaluateDeliveryCompliance(row({managerReviewerId:'op1'}));assert.equal(r.complianceStatus,'UNVERIFIED');assert.ok(r.reasons.includes('REVIEWER_ROLE_CONFLICT'));
});
test('07. platform-only verification cannot release bonus',()=>{
 const s=season([row({independentReviewStatus:null,managerReviewerId:null,independentVerifiedAt:null})]);
 assert.equal(s.complianceStatus,'UNVERIFIED');assert.equal(d.evaluateOperatorBonusEligibility(settlement,s,auth).status,'PERFORMANCE_REVIEW_REQUIRED');
});
test('08. 49 O and 1 X holds full performance bonus',()=>{
 const rs=Array.from({length:50},(_,i)=>row({farmId:'F'+i,...(i===49?{actualDeliveredM3:60,platformReviewStatus:'MISMATCH_CONFIRMED'}:{})}));
 const s=season(rs);assert.equal(s.counts.NON_COMPLIANT,1);assert.equal(d.evaluateOperatorBonusEligibility(settlement,s,auth).status,'PERFORMANCE_HOLD');
});
test('09. full season, independent verification and cooperative approval => payable eligibility, no transfer',()=>{
 const v=d.evaluateOperatorBonusEligibility(settlement,season([row()]),auth);
 assert.equal(v.status,'PERFORMANCE_PAYABLE');assert.equal(v.payableVnd,3750000);assert.equal(v.transferExecuted,false);assert.equal(v.doesNotAffectBaseWages,true);
});
test('10. operation and request describe same weekly quantity, counted once',()=>{
 const x=d.resolveDeliveryEvidence({operation:{actualM3:100},requests:[{deliveredM3:100,measurementBasis:'meter',deliveryEvidenceIds:['meter-1']}]});
 assert.equal(x.actualM3,100);
 assert.equal(d.resolveDeliveryEvidence({requests:[{deliveredM3:50,measurementBasis:'meter',deliveryEvidenceIds:['a']},{deliveredM3:50,measurementBasis:'meter',deliveryEvidenceIds:['b']}]}).actualM3,null);
});
test('11. RMU and season lookup are scoped; DB permissions are tested separately',()=>{
 const lookup=d.createDeliveryLookup([row()],[row()]);
 assert.equal(lookup.getSeasonCompliance('RMU-01','2026-DS').expectedCount,1);
 assert.equal(lookup.getSeasonCompliance('RMU-02','2026-DS').expectedCount,0);
});
test('12. missing actual quantity is null in calendar interface',()=>{
 const r=row({actualDeliveredM3:null}),lookup=d.createDeliveryLookup([r],[r]);
 const v=lookup.getDeliveryCompliance('F1','2026-03-02');assert.equal(v.complianceStatus,'UNVERIFIED');assert.equal(v.actualM3,null);
});
test('13. unapproved tolerance not accepted; contract tolerance can apply',()=>{
 assert.equal(d.evaluateDeliveryCompliance(row({actualDeliveredM3:98,approvedVolumeToleranceM3:2,approvedToleranceSourceVerified:false})).complianceStatus,'NON_COMPLIANT');
 assert.equal(d.evaluateDeliveryCompliance(row({actualDeliveredM3:98,approvedVolumeToleranceM3:2,approvedToleranceSourceVerified:true})).complianceStatus,'COMPLIANT');
});
test('14. zero positive savings, quality disputes, missing server approval',()=>{
 const s=season([row()]);
 assert.equal(d.evaluateOperatorBonusEligibility({B:0,shares:{operators:0}},s,auth).status,'NO_POSITIVE_SAVINGS');
 assert.equal(d.evaluateOperatorBonusEligibility(settlement,s,{...auth,materialDisputeOpen:true}).status,'PERFORMANCE_HOLD');
 assert.equal(d.evaluateOperatorBonusEligibility(settlement,s,{...auth,serverAuthorized:false}).status,'PERFORMANCE_REVIEW_REQUIRED');
});
test('15. all NOT_REQUIRED or missing obligation registry never releases bonus',()=>{
 const none=row({plannedDeliveryM3:0,requiredDeliveryM3:0,approvedNoDeliveryDuty:true});
 assert.equal(d.evaluateOperatorBonusEligibility(settlement,season([none]),auth).status,'PERFORMANCE_REVIEW_REQUIRED');
 assert.equal(d.evaluateSeasonCompliance([row()]).complianceStatus,'UNVERIFIED');
});
test('16. missing meter data is pending; independently confirmed non-arrival is X',()=>{
 assert.equal(d.evaluateDeliveryCompliance(row({deliveryEvidenceIds:[]})).complianceStatus,'UNVERIFIED');
 assert.equal(d.evaluateDeliveryCompliance(row({fieldArrivalStatus:'NOT_ARRIVED',platformReviewStatus:'MISMATCH_CONFIRMED'})).complianceStatus,'NON_COMPLIANT');
});
test('17. stale plan version cannot relabel historical operations',()=>{
 const r=row({currentPublishedPlanVersion:'8'}),snapshot=JSON.stringify(r);
 assert.equal(d.evaluateDeliveryCompliance(r).complianceStatus,'UNVERIFIED');assert.equal(JSON.stringify(r),snapshot);
});
test('18. no contract deadline cannot yield compliant',()=>assert.equal(d.evaluateDeliveryCompliance(row({approvedDeliveryDeadlineAt:null})).complianceStatus,'UNVERIFIED'));
