'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {calculateSettlement,SHARES}=require('../benefit-settlement');
const {reviewSelfPumpEligibility,allocatePolicyShares,prorateVnd}=require('../self-pump-support');
const costs=(electricity,fuel,labor,maintenance,verification)=>[
 {category:'electricity',amount:electricity},{category:'fuel',amount:fuel},
 {category:'labor',amount:labor},{category:'maintenance',amount:maintenance},
 {category:'verification',amount:verification}];
const participant=(farmId,fee,cap,extra={})=>({farmId,serviceAreaId:'DEMO-RMU',seasonId:'DEMO-2026',
 sharedConnectionStatus:'CONNECTED',sharedServiceBaseFeeVnd:fee,contractVerified:true,
 privatePumpStatus:'SELF_FUNDED',verifiedPrivatePumpingCostVnd:cap,otherPrivateCostSupportVnd:0,
 agreementStatus:'REGISTERED_BEFORE_SEASON',evidenceIds:['contract-'+farmId,'meter-'+farmId],
 privatePumpCostEvidenceIds:['meter-'+farmId],reviewedBy:'demo-reviewer',
 reviewedAt:'2026-11-29T00:00:00Z',verificationStatus:'VERIFIED',...extra});
const fixture=()=>({baselineCosts:costs(40000000,20000000,20000000,10000000,10000000),
 actualCosts:costs(30000000,15000000,20000000,10000000,10000000),
 comparison:{measureBasis:'estimate'},
 farmers:[{id:'A',contractVerified:true,contractIrrigationFee:2800000,amountAlreadyPaidVnd:2000000},
 {id:'B',contractVerified:true,contractIrrigationFee:1400000,amountAlreadyPaidVnd:0}],
 selfPumpParticipants:[participant('A',2800000,500000),participant('B',1400000,500000)],
 eligibilityReviewComplete:true, approvals:{normalDeliveryReviewed:true,cooperativeApproved:true,independentVerified:true}});
test('A: B=15m policy shares reconcile, cost formula unchanged',()=>{
 const s=calculateSettlement(fixture());
 assert.equal(s.C0,100000000);assert.equal(s.C1,85000000);assert.equal(s.B,15000000);
 assert.deepEqual(SHARES,{farmers:60,operators:25,platform:10,reserve:3,selfPumpSupport:2});
 assert.deepEqual(s.shares,{farmers:9000000,operators:3750000,platform:1500000,reserve:450000,selfPumpSupport:300000});
 assert.equal(Object.values(s.distributed).reduce((a,b)=>a+b,0),s.B);
 assert.equal(s.finalized,false);assert.equal(s.payableShares,null);
});
test('B: eligible A/B split support 200k/100k based on shared-service contract fee',()=>{
 const s=calculateSettlement(fixture());
 assert.deepEqual(s.support.lines.map(x=>x.selfPumpSupportVnd),[200000,100000]);
 assert.equal(s.support.releasedToReserveVnd,0);
});
test('C: verified personal cost cap 80k, unused 120k returns to reserve with no redistribution',()=>{
 const f=fixture();f.selfPumpParticipants[0].verifiedPrivatePumpingCostVnd=80000;
 const s=calculateSettlement(f);
 assert.deepEqual(s.support.lines.map(x=>x.selfPumpSupportVnd),[80000,100000]);
 assert.equal(s.support.releasedToReserveVnd,120000);
 assert.equal(s.distributed.reserve,570000);
});
test('D: no eligible participants after completed inventory, 2% released to reserve',()=>{
 const f=fixture();f.selfPumpParticipants=[];
 const s=calculateSettlement(f);
 assert.equal(s.support.distributedVnd,0);assert.equal(s.distributed.reserve,750000);
});
test('E: incomplete connection or unfinished review keeps 2% HELD',()=>{
 const f=fixture();f.selfPumpParticipants[1].sharedConnectionStatus='UNKNOWN';
 const s=calculateSettlement(f);
 assert.equal(s.status,'PENDING_VERIFICATION');assert.equal(s.support.heldVnd,300000);
 assert.equal(s.support.distributedVnd,0);assert.equal(s.distributed.reserve,450000);
 const g=fixture();g.eligibilityReviewComplete=false;
 assert.equal(calculateSettlement(g).support.heldVnd,300000);
});
test('F: zero and negative cost benefit both clamp B to zero',()=>{
 const a=fixture();a.actualCosts=structuredClone(a.baselineCosts);
 assert.equal(calculateSettlement(a).B,0);
 const b=fixture();b.actualCosts[0].amount=60000000;
 assert.equal(calculateSettlement(b).B,0);
});
test('F: duplicate evidence and shared/private cost overlap rejected',()=>{
 const a=fixture();a.selfPumpParticipants[1].evidenceIds[0]='meter-A';
 assert.throws(()=>calculateSettlement(a),/DUPLICATE_EVIDENCE/);
 const b=fixture();b.actualCosts[0].costEvidenceIds=['meter-A'];
 assert.throws(()=>calculateSettlement(b),/DOUBLE_COUNTED_PRIVATE_PUMP_COST/);
});
test('F: other private pumping grants reduce cap; cannot exceed verified cost',()=>{
 const f=fixture();f.selfPumpParticipants[0].verifiedPrivatePumpingCostVnd=120000;
 f.selfPumpParticipants[0].otherPrivateCostSupportVnd=100000;
 assert.equal(calculateSettlement(f).support.lines[0].selfPumpSupportVnd,20000);
 f.selfPumpParticipants[0].otherPrivateCostSupportVnd=120001;
 assert.throws(()=>calculateSettlement(f),/OTHER_SUPPORT_EXCEEDS_PRIVATE_COST/);
});
test('F: unverified contract is PENDING, independent personal water source INELIGIBLE',()=>{
 const row=participant('A',2800000,100000,{contractVerified:null});
 assert.equal(reviewSelfPumpEligibility(row).status,'PENDING_VERIFICATION');
 row.sharedConnectionStatus='INDEPENDENT_SOURCE';
 assert.equal(reviewSelfPumpEligibility(row).status,'INELIGIBLE');
});
test('F: approvals sent by browser do not grant payout or independent audit',()=>{
 const f=fixture();f.threeStageDeliveryVerification={status:'PASSED',claimedByClient:true};
 const s=calculateSettlement(f);
 assert.equal(s.paymentAuthorization,'SERVER_VERIFICATION_REQUIRED');
 assert.equal(s.farmerSettlements[0].paymentStatus,'NOT_PAYABLE');
 f.deliveryDisputed=true;assert.equal(calculateSettlement(f).status,'HELD');
});
test('F: safe VND remainder allocation is deterministic and conserved',()=>{
 const s=allocatePolicyShares(101);
 assert.equal(Object.values(s).reduce((a,b)=>a+b,0),101);
 assert.deepEqual(prorateVnd(5,[{key:'a',weight:1},{key:'b',weight:1},{key:'c',weight:1}]),{a:2,b:2,c:1});
});
test('F: missing paid amount stays null and non-negative bills produce credit',()=>{
 const f=fixture();delete f.farmers[0].amountAlreadyPaidVnd;
 assert.equal(calculateSettlement(f).farmerSettlements[0].finalPayableVnd,null);
 const g=fixture();assert.equal(calculateSettlement(g).farmerSettlements[0].finalPayableVnd,0);
 assert.equal(calculateSettlement(g).farmerSettlements[0].unappliedCreditVnd,5400000);
});
test('F: duplicate/unknown farm IDs and inconsistent contracted fees rejected',()=>{
 const f=fixture();f.selfPumpParticipants.push(participant('C',1000,1000));
 assert.throws(()=>calculateSettlement(f),/UNKNOWN_SELF_PUMP_FARM/);
 const g=fixture();g.selfPumpParticipants.push(participant('A',2800000,1000,{evidenceIds:['z']}));
 assert.throws(()=>calculateSettlement(g),/DUPLICATE_FARM_ID/);
 const h=fixture();h.selfPumpParticipants[0].sharedServiceBaseFeeVnd=999;
 assert.throws(()=>calculateSettlement(h),/CONTRACT_FEE_MISMATCH/);
});
test('F: no contract fee denominator is rejected; calculations are pure',()=>{
 const f=fixture();f.farmers.forEach(x=>x.contractIrrigationFee=0);
 f.selfPumpParticipants.forEach(x=>x.sharedServiceBaseFeeVnd=0);
 assert.throws(()=>calculateSettlement(f),/INVALID_WEIGHTS/);
 const valid=fixture(),copy=structuredClone(valid);
 calculateSettlement(valid);assert.deepEqual(valid,copy);
});
test('50 demo farms: normal 60% rebate 180k and additional amount due 620k',()=>{
 const f=fixture();f.farmers=Array.from({length:50},(_,i)=>({id:'F'+i,contractVerified:true,
  contractIrrigationFee:2800000,amountAlreadyPaidVnd:2000000}));
 f.selfPumpParticipants=[];const s=calculateSettlement(f);
 assert.equal(s.farmerSettlements[0].normalFarmerRebateVnd,180000);
 assert.equal(s.farmerSettlements[0].finalPayableVnd,620000);
 assert.equal(s.distributed.reserve,750000);
});

test('private pumping cost evidence cannot be reused across farms',()=>{
 const f=fixture();f.selfPumpParticipants[1].privatePumpCostEvidenceIds=['meter-A'];
 assert.throws(()=>calculateSettlement(f),/DUPLICATE_PRIVATE_COST_EVIDENCE/);
});
