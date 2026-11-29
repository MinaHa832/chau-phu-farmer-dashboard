'use strict';
// Single-source read adapter for published farm/week delivery and quality-gated bonus.
// No new allocation, ETc, AWD, operation quantities, or payment ledger are computed here.
const risk=require('./risk-case-engine');
const delivery=require('./delivery-compliance');
function getCaseDeliveryStatus(record,deliveryRecords=[]){
 if(!record||typeof record.caseId!=='string')throw Error('INVALID_CASE');
 const weekStart=record.previousPlanning?.weekStart||record.planning?.weekStart;
 const version=record.planning?.approvedPlanVersion;
 const matches=(deliveryRecords||[]).filter(x=>x.farmId===record.farmId&&
   x.weekStart===weekStart&&x.approvedPlanVersion===version&&
   (x.seasonId===record.seasonId || !record.seasonId));
 if(matches.length!==1)return {caseId:record.caseId,complianceStatus:'UNVERIFIED',
  reviewStatus:'DELIVERY_RECORD_NOT_UNIQUE_OR_MISSING',actualM3:null,
  source:'DELIVERY_COMPLIANCE_ONLY'};
 const x=matches[0];
 return {caseId:record.caseId,complianceStatus:x.complianceStatus||'UNVERIFIED',
  reviewStatus:x.reviewStatus||'PENDING_VERIFICATION',
  plannedM3:x.plannedM3??null,actualM3:x.actualM3??null,
  verifiedAt:x.verifiedAt||null,failureReason:x.failureReason||null,
  source:'DELIVERY_COMPLIANCE_ONLY'};
}
function calendarWithCases(publishedPlan,serverCases,deliveryRecords=[]){
 const byId=Object.fromEntries(serverCases.map(c=>[c.caseId,getCaseDeliveryStatus(c,deliveryRecords)]));
 return risk.getCaseCalendarOverlay(publishedPlan,serverCases,byId);
}
function evaluateBonusWithRiskCases(settlement,seasonCompliance,serverCases,
 authorization,{seasonId,serviceAreaId,completeServerInventory=false}={}){
 const quality=risk.evaluateCaseSettlementHold(serverCases,{seasonId,serviceAreaId,completeServerInventory});
 const bonus=delivery.evaluateOperatorBonusEligibility(settlement,seasonCompliance,{
   ...authorization,materialDisputeOpen:quality.materialDisputeOpen||
     authorization?.materialDisputeOpen===true});
 return {...bonus,caseQualityGate:quality};
}
module.exports={getCaseDeliveryStatus,calendarWithCases,evaluateBonusWithRiskCases};
