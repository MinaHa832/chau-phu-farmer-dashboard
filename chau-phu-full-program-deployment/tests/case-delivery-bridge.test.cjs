'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const b=require('../case-delivery-bridge');
const scope={seasonId:'2026-DS',serviceAreaId:'RMU-01'};
const settlement={B:15000000,shares:{operators:3750000}};
const compliance={complianceStatus:'COMPLIANT',allVerified:true,obligatedCount:1};
const auth={operatorId:'op',platformReviewerId:'platform',managerReviewerId:'manager',
 cooperativeApproverId:'coop',independentVerified:true,cooperativeApproved:true,
 planVersionsCurrent:true,settlementServerVerified:true,serverAuthorized:true,
 qualityDisputeClear:true};
const one={caseId:'CASE-A',farmId:'A',serviceAreaId:'RMU-01',seasonId:'2026-DS',
 status:'RECEIVED',previousPlanning:{weekStart:'2026-11-30'},
 planning:{weekStart:'2026-11-30',approvedPlanVersion:1,publishedAt:'2026-11-29T10:00:00Z',
  revisedDeliveryAt:'2026-12-01T09:00:00Z',reason:'repair',approvedBy:'platform'}};
test('D: unresolved risk case is a full performance HOLD, not an automatic salary penalty',()=>{
 const x=b.evaluateBonusWithRiskCases(settlement,compliance,[one],auth,{...scope,completeServerInventory:true});
 assert.equal(x.status,'PERFORMANCE_HOLD');assert.equal(x.payableVnd,0);
 assert.equal(x.doesNotAffectBaseWages,true);
 assert.deepEqual(x.caseQualityGate.holdCaseIds,['CASE-A']);
});
test('D: incomplete server case inventory can never authorize payout',()=>{
 const x=b.evaluateBonusWithRiskCases(settlement,compliance,[],auth,{...scope,completeServerInventory:false});
 assert.equal(x.status,'PERFORMANCE_HOLD');assert.equal(x.caseQualityGate.status,'UNVERIFIED');
});
test('D: completed, verified case itself is not a block when server confirms complete inventory',()=>{
 const x=b.evaluateBonusWithRiskCases(settlement,compliance,[{...one,status:'CLOSED',
 deliveryReview:{complianceStatus:'COMPLIANT'}}],auth,{...scope,completeServerInventory:true});
 assert.equal(x.status,'PERFORMANCE_PAYABLE');assert.equal(x.transferExecuted,false);
});
test('A: calendar overlay leaves initial plan and ETc volumes unchanged',()=>{
 const plan={weeks:[{startDate:'2026-11-30',rows:[{farmId:'A',plannedM3:100,ETc:44}]}]};
 const overlay=b.calendarWithCases(plan,[{...one,status:'PLAN_PUBLISHED'}],
   [{farmId:'A',seasonId:'2026-DS',weekStart:'2026-11-30',
      approvedPlanVersion:1,complianceStatus:'COMPLIANT',actualM3:100,plannedM3:100}]);
 assert.equal(overlay.weeks[0].rows[0].caseSchedule.complianceStatus,'COMPLIANT');
 assert.equal(plan.weeks[0].rows[0].plannedM3,100);
 assert.equal(overlay.weeks[0].rows[0].ETc,44);
});
test('A: missing or ambiguous compliance evidence stays UNVERIFIED',()=>{
 assert.equal(b.getCaseDeliveryStatus(one,[]).complianceStatus,'UNVERIFIED');
 assert.equal(b.getCaseDeliveryStatus(one,[{farmId:'A',weekStart:'2026-11-30',
  approvedPlanVersion:1,seasonId:'2026-DS',complianceStatus:'UNVERIFIED',actualM3:null}]).actualM3,null);
});
