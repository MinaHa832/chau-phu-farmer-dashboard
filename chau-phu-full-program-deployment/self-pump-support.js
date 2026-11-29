'use strict';
// Pure policy layer: no pump scheduling, database writes, or payment side effects.
// Every monetary value is a safe, non-negative integer VND.
const SHARES = Object.freeze({farmers:60,operators:25,platform:10,reserve:3,selfPumpSupport:2});
const ELIGIBILITY = Object.freeze({ELIGIBLE:'ELIGIBLE',INELIGIBLE:'INELIGIBLE',PENDING:'PENDING_VERIFICATION'});
const has = value => value !== undefined && value !== null && value !== '';
function integerVnd(value, name) {
  if (!has(value) || typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('INVALID_VND:'+name);
  return value;
}
function sumVnd(items) {
  const total = items.reduce((sum,value)=>sum+BigInt(value),0n);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('AMOUNT_OVERFLOW');
  return Number(total);
}
function textId(value,name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('INVALID_ID:'+name);
  return value;
}
function prorateVnd(total,rows) {
  integerVnd(total,'total');
  const weights=rows.map(row=>integerVnd(row.weight,'weight:'+row.key));
  const denom=weights.reduce((sum,w)=>sum+BigInt(w),0n);
  if (denom===0n) {
    if (total===0) return Object.fromEntries(rows.map(row=>[row.key,0]));
    throw new Error('ZERO_FEE_DENOMINATOR');
  }
  const t=BigInt(total);
  const portions=rows.map((row,index)=>({key:row.key,index,
    value:(t*BigInt(weights[index]))/denom,
    remainder:(t*BigInt(weights[index]))%denom}));
  let remaining=t-portions.reduce((sum,p)=>sum+p.value,0n);
  portions.sort((a,b)=>a.remainder===b.remainder?a.index-b.index:(a.remainder>b.remainder?-1:1));
  for (let index=0;remaining>0n;index++,remaining--) portions[index].value++;
  return Object.fromEntries(portions.map(p=>[p.key,Number(p.value)]));
}
function allocatePolicyShares(B) {
  integerVnd(B,'B');
  const shares=prorateVnd(B,Object.entries(SHARES).map(([key,weight])=>({key,weight})));
  if (sumVnd(Object.values(shares))!==B) throw new Error('SHARE_RECONCILIATION_FAILED');
  return shares;
}
function reviewSelfPumpEligibility(row) {
  if (!row || typeof row!=='object') throw new Error('INVALID_PARTICIPANT');
  textId(row.farmId,'farmId');
  for(const field of ['sharedServiceBaseFeeVnd','verifiedPrivatePumpingCostVnd','otherPrivateCostSupportVnd'])
    if(has(row[field])) integerVnd(row[field],row.farmId+':'+field);
  if(has(row.verifiedPrivatePumpingCostVnd) && has(row.otherPrivateCostSupportVnd) &&
    row.otherPrivateCostSupportVnd>row.verifiedPrivatePumpingCostVnd)
    throw new Error('OTHER_SUPPORT_EXCEEDS_PRIVATE_COST:'+row.farmId);
  if (row.sharedConnectionStatus==='INDEPENDENT_SOURCE' || row.sharedConnectionStatus==='NOT_CONNECTED' ||
      row.privatePumpStatus==='NOT_USED' || row.agreementStatus==='NOT_REGISTERED' ||
      (row.contractVerified===true && row.sharedServiceBaseFeeVnd===0))
    return {farmId:row.farmId,status:ELIGIBILITY.INELIGIBLE,reasons:['REQUIREMENT_NOT_MET']};
  const pending=[];
  if(!has(row.serviceAreaId) || !has(row.seasonId)) pending.push('SERVICE_OR_SEASON_UNVERIFIED');
  if(row.sharedConnectionStatus!=='CONNECTED') pending.push('SHARED_CONNECTION_UNVERIFIED');
  if(row.contractVerified!==true || !has(row.sharedServiceBaseFeeVnd)) pending.push('CONTRACT_UNVERIFIED');
  if(row.privatePumpStatus!=='SELF_FUNDED' || !has(row.verifiedPrivatePumpingCostVnd) ||
      !has(row.otherPrivateCostSupportVnd)) pending.push('PRIVATE_PUMP_COST_UNVERIFIED');
  if(row.agreementStatus!=='REGISTERED_BEFORE_SEASON') pending.push('AGREEMENT_UNVERIFIED');
  if(row.verificationStatus!=='VERIFIED'||!has(row.reviewedBy)||!has(row.reviewedAt)||
      !Array.isArray(row.evidenceIds)||row.evidenceIds.length===0) pending.push('EVIDENCE_UNVERIFIED');
  return {farmId:row.farmId,status:pending.length?ELIGIBILITY.PENDING:ELIGIBILITY.ELIGIBLE,reasons:pending};
}
function evidenceIdsFor(row) {
  if(!has(row.evidenceIds)) return [];
  if(!Array.isArray(row.evidenceIds)) throw new Error('INVALID_EVIDENCE_IDS:'+row.farmId);
  return row.evidenceIds.map(id=>textId(id,'evidenceId'));
}
function calculateSelfPumpSupport({B,supportPoolVnd,participants,eligibilityReviewComplete=false,sharedCostEvidenceIds=[]}) {
  integerVnd(B,'B');
  const maxPool=allocatePolicyShares(B).selfPumpSupport;
  const pool=has(supportPoolVnd)?integerVnd(supportPoolVnd,'supportPoolVnd'):maxPool;
  if(pool!==maxPool) throw new Error('SUPPORT_POOL_MISMATCH');
  if(!Array.isArray(participants)) throw new Error('INVALID_PARTICIPANTS');
  if(!Array.isArray(sharedCostEvidenceIds)) throw new Error('INVALID_EVIDENCE_IDS:shared');
  const costIds=new Set(sharedCostEvidenceIds.map(id=>textId(id,'sharedCostEvidenceId')));
  if(costIds.size!==sharedCostEvidenceIds.length) throw new Error('DUPLICATE_EVIDENCE:shared');
  const farmIds=new Set(),evidenceIds=new Set(),privateCostIds=new Set();
  const reviewed=participants.map(row=>{
    const id=textId(row?.farmId,'farmId');
    if(farmIds.has(id))throw new Error('DUPLICATE_FARM_ID:'+id);
    farmIds.add(id);
    for(const evidenceId of evidenceIdsFor(row)) {
      if(evidenceIds.has(evidenceId))throw new Error('DUPLICATE_EVIDENCE:'+evidenceId);
      evidenceIds.add(evidenceId);
    }
    const costSpecific=row.privatePumpCostEvidenceIds||[];
    if(!Array.isArray(costSpecific)) throw new Error('INVALID_PRIVATE_COST_EVIDENCE:'+id);
    for (const costEvidenceId of costSpecific) {
      textId(costEvidenceId,'privatePumpCostEvidenceId');
      if(costIds.has(costEvidenceId))throw new Error('DOUBLE_COUNTED_PRIVATE_PUMP_COST:'+costEvidenceId);
      if(privateCostIds.has(costEvidenceId))throw new Error('DUPLICATE_PRIVATE_COST_EVIDENCE:'+costEvidenceId);
      privateCostIds.add(costEvidenceId);
    }
    return {...reviewSelfPumpEligibility(row),row};
  });
  const pending=reviewed.some(p=>p.status===ELIGIBILITY.PENDING);
  const ready=eligibilityReviewComplete===true&&!pending;
  const eligible=reviewed.filter(p=>p.status===ELIGIBILITY.ELIGIBLE);
  const portions=ready && eligible.length ? prorateVnd(pool,eligible.map(p=>({key:p.farmId,weight:p.row.sharedServiceBaseFeeVnd}))) : {};
  const lines=reviewed.map(p=>{
    const cap=p.status===ELIGIBILITY.ELIGIBLE?
      p.row.verifiedPrivatePumpingCostVnd-p.row.otherPrivateCostSupportVnd:null;
    const share=ready&&p.status===ELIGIBILITY.ELIGIBLE?portions[p.farmId]:0;
    return {farmId:p.farmId,eligibility:p.status,reasons:p.reasons,
      feeWeightVnd:has(p.row.sharedServiceBaseFeeVnd)?p.row.sharedServiceBaseFeeVnd:null,
      verifiedCostCapVnd:cap,notionalSupportVnd:ready?share:null,
      selfPumpSupportVnd:ready?Math.min(share,cap??0):0,
      supportStatus:ready?'PROVISIONAL':p.status===ELIGIBILITY.PENDING?'PENDING_VERIFICATION':'HELD'};
  });
  const distributedVnd=sumVnd(lines.map(line=>line.selfPumpSupportVnd));
  const heldVnd=ready?0:pool;
  const releasedToReserveVnd=ready?pool-distributedVnd:0;
  if(sumVnd([distributedVnd,heldVnd,releasedToReserveVnd])!==pool)
    throw new Error('SUPPORT_RECONCILIATION_FAILED');
  return {poolVnd:pool,distributedVnd,heldVnd,releasedToReserveVnd,
    status:ready?'PROVISIONAL':pending?'PENDING_VERIFICATION':'HELD',lines};
}
function buildFarmerSettlements({farmers,normalRebates,supportLines,defaultSeasonId}) {
  const support=new Map(supportLines.map(line=>[line.farmId,line]));
  return farmers.map(f=>{
    const farmId=textId(f.id,'farmId');
    const normalFarmerRebateVnd=integerVnd(normalRebates[farmId]||0,'normalRebate');
    const selfPumpSupportVnd=support.get(farmId)?.selfPumpSupportVnd||0;
    const contractIrrigationFeeVnd=integerVnd(f.contractIrrigationFee,'contractIrrigationFee');
    const amountAlreadyPaidVnd=has(f.amountAlreadyPaidVnd)?integerVnd(f.amountAlreadyPaidVnd,'amountAlreadyPaidVnd'):null;
    const balance=amountAlreadyPaidVnd===null?null:
      BigInt(contractIrrigationFeeVnd)-BigInt(normalFarmerRebateVnd)-BigInt(selfPumpSupportVnd)-BigInt(amountAlreadyPaidVnd);
    if(balance!==null && (balance>BigInt(Number.MAX_SAFE_INTEGER) || balance < -BigInt(Number.MAX_SAFE_INTEGER)))
      throw new Error('AMOUNT_OVERFLOW');
    const finalPayableVnd=balance===null?null:Number(balance>0n?balance:0n);
    const unappliedCreditVnd=balance===null?null:Number(balance<0n?-balance:0n);
    const eligibility=support.get(farmId)?.eligibility||ELIGIBILITY.PENDING;
    return {farmId,seasonId:f.seasonId||defaultSeasonId||null,normalFarmerRebateVnd,selfPumpSupportVnd,
      contractIrrigationFeeVnd,amountAlreadyPaidVnd,finalPayableVnd,unappliedCreditVnd,
      supportStatus:eligibility===ELIGIBILITY.PENDING?'PENDING_VERIFICATION':'PROVISIONAL',
      paymentStatus:'NOT_PAYABLE',cashRefundAuthorized:false};
  });
}
module.exports={SHARES,ELIGIBILITY,integerVnd,prorateVnd,allocatePolicyShares,reviewSelfPumpEligibility,
 calculateSelfPumpSupport,buildFarmerSettlements};
