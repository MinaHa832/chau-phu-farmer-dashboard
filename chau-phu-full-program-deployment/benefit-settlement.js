'use strict';
// Standalone settlement engine. No API, database, or allocation-plan side effects.
// Amounts are integer minor currency units; rates and contract fees use the same unit.
const SHARES = Object.freeze({farmers:60,cooperative:25,maintenance:10,verification:5});
const COSTS = Object.freeze(['electricity','fuel','labor','maintenance','verification']);
const DEMO_FORMULA = 'demo-v1';
const has = x => x !== null && x !== undefined && x !== '';
function amount(x, name) {
  if (!has(x) || typeof x !== 'number' || !Number.isSafeInteger(x) || x < 0) throw new Error('INVALID_AMOUNT:'+name);
  return x;
}
function costItems(items, side) {
  if (!Array.isArray(items)) throw new Error('MISSING_COSTS:'+side);
  const seen=new Set(), result=Object.fromEntries(COSTS.map(k=>[k,0]));
  for(const item of items) {
    if (!item || !COSTS.includes(item.category)) throw new Error('INVALID_COST_CATEGORY:'+side);
    if(seen.has(item.category)) throw new Error('DUPLICATE_COST:'+side+':'+item.category);
    seen.add(item.category);
    result[item.category]=amount(item.amount,side+':'+item.category);
  }
  for(const key of COSTS) if(!seen.has(key)) throw new Error('MISSING_COST:'+side+':'+key);
  return result;
}
function sumSafe(values) {
  const n=values.reduce((a,b)=>a+b,0);
  if(!Number.isSafeInteger(n)) throw new Error('AMOUNT_OVERFLOW');
  return n;
}
function compareExisting(record) {
  if (!record || typeof record !== 'object') throw new Error('MISSING_COMPARISON');
  const pair=(a,b,rate)=>{
    if(!has(record[a]) || !has(record[b]) || !has(record[rate])) return null;
    const v=[record[a],record[b],record[rate]];
    if(v.some(x=>typeof x!=='number'||!Number.isFinite(x)||x<0)) throw new Error('INVALID_COMPARISON');
    return (v[0]-v[1])*v[2];
  };
  const water=has(record.baselineWaterM3)&&has(record.actualWaterM3)
    ? Number(record.baselineWaterM3)-Number(record.actualWaterM3):null;
  if(water!==null && (!Number.isFinite(water)||Number(record.baselineWaterM3)<0||Number(record.actualWaterM3)<0))throw new Error('INVALID_WATER');
  return {waterDelta:record.measureBasis==='estimate'?null:water,
    electricityDelta:pair('baselineKwh','actualKwh','electricityRate'),
    fuelDelta:pair('baselineFuelL','actualFuelL','fuelRate')};
}
function validateComparisonCosts(comparison,base,actual) {
  for(const [key,category] of [['electricityDelta','electricity'],['fuelDelta','fuel']]) {
    if(comparison[key]===null) continue;
    const observed=base[category]-actual[category];
    if(Math.abs(observed-comparison[key])>0.5)throw new Error('COMPARISON_COST_MISMATCH:'+category);
  }
}
function allocate(total, weights, keys) {
  const denom=sumSafe(keys.map(k=>weights[k]));
  if(denom<=0)throw new Error('INVALID_WEIGHTS');
  const parts=keys.map((key,index)=>{
    const exact=total*(weights[key]/denom);
    const floor=Math.floor(exact);
    return {key,index,amount:floor,remainder:exact-floor};
  });
  let left=total-sumSafe(parts.map(p=>p.amount));
  parts.sort((a,b)=>b.remainder-a.remainder||a.index-b.index);
  for(let i=0;i<left;i++)parts[i].amount++;
  return Object.fromEntries(parts.map(p=>[p.key,p.amount]));
}
function farmersFor(pool,farms) {
  if(!Array.isArray(farms)||!farms.length)throw new Error('MISSING_FARMERS');
  const ids=new Set(),weights={};
  for(const f of farms){
    if(!f || typeof f.id!=='string'||!f.id.trim()||ids.has(f.id))throw new Error('INVALID_FARM_ID');
    ids.add(f.id);
    if(f.contractVerified!==true)throw new Error('UNVERIFIED_CONTRACT:'+f.id);
    weights[f.id]=amount(f.contractIrrigationFee,f.id);
  }
  const portions=allocate(pool,weights,farms.map(f=>f.id));
  return farms.map(f=>({farmId:f.id,contractIrrigationFee:f.contractIrrigationFee,
    reduction:Math.min(portions[f.id],f.contractIrrigationFee),
    finalPayable:Math.max(0,f.contractIrrigationFee-portions[f.id]),
    unappliedCredit:Math.max(0,portions[f.id]-f.contractIrrigationFee)}));
}
function calculateSettlement(input,{formulas={},formulaId=DEMO_FORMULA}={}) {
  if(!input||!input.baselineCosts||!input.actualCosts)throw new Error('MISSING_INPUT');
  const baseline=costItems(input.baselineCosts,'baseline');
  const actual=costItems(input.actualCosts,'actual');
  const comparison=compareExisting(input.comparison||{});
  validateComparisonCosts(comparison,baseline,actual);
  const C0=sumSafe(Object.values(baseline)),C1=sumSafe(Object.values(actual));
  const formula=formulaId===DEMO_FORMULA ? ({C0,C1})=>Math.max(0,C0-C1):formulas[formulaId];
  if(typeof formula!=='function')throw new Error('UNKNOWN_FORMULA');
  const B=amount(formula({C0,C1,baseline:{...baseline},actual:{...actual},comparison}), 'B');
  const shares=allocate(B,SHARES,Object.keys(SHARES));
  const farmers=farmersFor(shares.farmers,input.farmers);
  const approvals=input.approvals||{};
  const approved=approvals.normalDeliveryReviewed===true&&approvals.cooperativeApproved===true
    &&approvals.independentVerified===true&&input.demo!==true;
  return {formulaId,C0,C1,B,baseline,actual,comparison,shares,farmers,
    status:approved?'final':'provisional',finalized:approved,
    // A provisional result is not a payable award.
    payableShares:approved?shares:null,
    payableFarmers:approved?farmers:null,
    unappliedFarmerPool:sumSafe(farmers.map(f=>f.unappliedCredit))};
}
module.exports={DEMO_FORMULA,SHARES,COSTS,compareExisting,calculateSettlement};
