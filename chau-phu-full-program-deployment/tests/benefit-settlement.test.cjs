const {test}=require('node:test');
const assert=require('node:assert/strict');
const {calculateSettlement,compareExisting}=require('../benefit-settlement');
const costs=(electricity,fuel,labor,maintenance,verification)=>[
 {category:'electricity',amount:electricity},{category:'fuel',amount:fuel},
 {category:'labor',amount:labor},{category:'maintenance',amount:maintenance},
 {category:'verification',amount:verification}];
const fixture=()=>({baselineCosts:costs(400,200,250,100,50),actualCosts:costs(300,150,200,100,50),
 comparison:{baselineWaterM3:1000,actualWaterM3:800,baselineKwh:40,actualKwh:30,electricityRate:10,
 baselineFuelL:20,actualFuelL:15,fuelRate:10,measureBasis:'meter'},
 farmers:[{id:'A',contractVerified:true,contractIrrigationFee:600},{id:'B',contractVerified:true,contractIrrigationFee:400}],
 approvals:{normalDeliveryReviewed:false,cooperativeApproved:false,independentVerified:true}});
test('C0 C1 B and 60/25/10/3/2 shares reconcile; provisional cannot pay',()=>{
 const s=calculateSettlement(fixture());assert.equal(s.C0,1000);assert.equal(s.C1,800);assert.equal(s.B,200);
 assert.deepEqual(s.shares,{farmers:120,operators:50,platform:20,reserve:6,selfPumpSupport:4});
 assert.equal(s.distributed.selfPumpSupportHeld,4);
 assert.deepEqual(s.farmers.map(f=>[f.reduction,f.finalPayable]),[[72,528],[48,352]]);
 assert.equal(s.finalized,false);assert.equal(s.payableShares,null);
});
test('browser approval flags cannot finalize without server verification and delivery stage 3',()=>{
 const f=fixture();f.approvals.normalDeliveryReviewed=true;f.approvals.cooperativeApproved=true;
 assert.equal(calculateSettlement(f).finalized,false);f.demo=true;assert.equal(calculateSettlement(f).finalized,false);
 assert.equal(calculateSettlement(f).paymentAuthorization,'SERVER_VERIFICATION_REQUIRED');
});
test('missing and duplicate categories, missing costs, unverified contracts rejected',()=>{
 const f=fixture();f.baselineCosts.pop();assert.throws(()=>calculateSettlement(f),/MISSING_COST/);
 const g=fixture();g.actualCosts.push(g.actualCosts[0]);assert.throws(()=>calculateSettlement(g),/DUPLICATE_COST/);
 const h=fixture();h.farmers[0].contractVerified=false;assert.throws(()=>calculateSettlement(h),/UNVERIFIED_CONTRACT/);
});
test('comparison mismatch rejected to avoid double counting',()=>{
 const f=fixture();f.actualCosts[0].amount=250;assert.throws(()=>calculateSettlement(f),/COMPARISON_COST_MISMATCH/);
});
test('unmetered water is N/A and does not fabricate savings',()=>{
 const f=fixture();f.comparison.measureBasis='estimate';
 assert.equal(compareExisting(f.comparison).waterDelta,null);assert.equal(calculateSettlement(f).comparison.waterDelta,null);
});
test('no positive benefit when costs increase; safe rounding',()=>{
 const f=fixture();f.actualCosts=costs(500,250,300,100,50);f.comparison={measureBasis:'estimate'};
 assert.equal(calculateSettlement(f).B,0);
});
test('formula version can be substituted without changing demo calculation',()=>{
 const f=fixture();const custom=calculateSettlement(f,{formulaId:'approved-v2',formulas:{'approved-v2':({C0,C1})=>C0-C1-20}});
 assert.equal(custom.B,180);assert.equal(calculateSettlement(f).B,200);
});
test('credits exceeding contract fee are tracked, not made negative',()=>{
 const f=fixture();f.farmers=[{id:'A',contractVerified:true,contractIrrigationFee:1},{id:'B',contractVerified:true,contractIrrigationFee:1}];
 const s=calculateSettlement(f);assert.equal(s.farmers[0].finalPayable,0);assert.equal(s.unappliedFarmerPool,118);
});
