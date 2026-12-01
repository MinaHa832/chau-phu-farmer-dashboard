(function (root) {
'use strict';
// A pure adjudication module; caller must supply a server-published plan.
// This module cannot operate pumps, mutate Supabase, or authorize money transfers.
const STATUS=Object.freeze({O:'COMPLIANT',X:'NON_COMPLIANT',UNKNOWN:'UNVERIFIED',NONE:'NOT_REQUIRED'});
const BONUS=Object.freeze({PAYABLE:'PERFORMANCE_PAYABLE',HOLD:'PERFORMANCE_HOLD',REVIEW:'PERFORMANCE_REVIEW_REQUIRED',ZERO:'NO_POSITIVE_SAVINGS'});
const present=x=>x!==null&&x!==undefined&&x!=='';
const safeId=(x,name)=>{if(typeof x!=='string'||!x.trim())throw Error('INVALID_'+name);return x.trim();};
const safeVolume=(x,name)=>{if(!present(x))return null;if(typeof x!=='number'||!Number.isFinite(x)||x<0)throw Error('INVALID_'+name);return x;};
const parseAt=(x,name)=>{
 if(!present(x))return null;
 if(typeof x!=='string'||!/^(?:\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(x)||!Number.isFinite(Date.parse(x)))throw Error('INVALID_'+name);
 return Date.parse(x);
};
const keyOf=r=>[r.seasonId,r.serviceAreaId,r.farmId,r.weekStart,r.approvedPlanVersion].map(x=>safeId(String(x??''),'COMPLIANCE_KEY')).join('|');
function resolveDeliveryEvidence({operation=null,requests=[]}={}){
 if(operation&&present(operation.actualM3))return {actualM3:safeVolume(operation.actualM3,'ACTUAL_M3'),source:'operation',status:operation.status||null,evidenceIds:operation.deliveryEvidenceIds||[]};
 const verified=Array.isArray(requests)?requests.filter(r=>present(r.deliveredM3)&&Array.isArray(r.deliveryEvidenceIds)&&r.deliveryEvidenceIds.length&&['meter','verified_field','verified_alternative'].includes(r.measurementBasis)):[];
 if(verified.length===1)return {actualM3:safeVolume(verified[0].deliveredM3,'REQUEST_M3'),source:'verified_request_fallback',status:verified[0].status||null,evidenceIds:verified[0].deliveryEvidenceIds};
 return {actualM3:null,source:verified.length>1?'ambiguous_requests':'missing',status:null,evidenceIds:[]};
}
function evaluateDeliveryCompliance(record){
 if(!record||typeof record!=='object')throw Error('INVALID_DELIVERY_RECORD');
 const reasons=[];let status=STATUS.UNKNOWN;
 const missing=(test,reason)=>{if(!test)reasons.push(reason);};
 const baseKey=['seasonId','serviceAreaId','farmId','weekStart','approvedPlanVersion','approvedPlanId'];
 for(const field of baseKey)missing(present(record[field]),'MISSING_'+field.toUpperCase());
 const planned=safeVolume(record.plannedDeliveryM3,'PLANNED_M3');
 const required=safeVolume(record.requiredDeliveryM3,'REQUIRED_M3');
 const actual=safeVolume(record.actualDeliveredM3,'ACTUAL_M3');
 const deadline=parseAt(record.approvedDeliveryDeadlineAt,'DEADLINE');
 const startBoundary=parseAt(record.approvedDeliveryStartAt,'APPROVED_START');
 const actualStart=parseAt(record.actualPumpStartedAt,'PUMP_STARTED');
 const actualStop=parseAt(record.actualPumpStoppedAt,'PUMP_STOPPED');
 if(actualStart!==null&&actualStop!==null&&actualStop<actualStart)throw Error('STOP_BEFORE_START');
 const planValid=record.approvedPlanSourceVerified===true&&record.approvedPlanPublished===true&&
   record.approvedPlanVersion===record.currentPublishedPlanVersion&&record.approvedPlanId===record.currentPublishedPlanId;
 if(!planValid)reasons.push('PLAN_SOURCE_OR_VERSION_UNVERIFIED');
 if(planned===null||required===null)reasons.push('APPROVED_QUANTITY_MISSING');
 if(planned!==null&&required!==null&&required>planned)reasons.push('REQUIRED_EXCEEDS_PLAN');
 const identities=[record.operatorId,record.platformReviewerId,record.managerReviewerId].filter(present);
 if(new Set(identities).size!==identities.length)reasons.push('REVIEWER_ROLE_CONFLICT');
 const conflict=reasons.includes('REVIEWER_ROLE_CONFLICT');
 const noDuty=planValid&&planned===0&&required===0&&record.approvedNoDeliveryDuty===true;
 if(noDuty&&!conflict&&baseKey.every(field=>present(record[field])))
   return {complianceStatus:STATUS.NONE,plannedM3:0,requiredM3:0,actualM3:actual,approvedDeadlineAt:record.approvedDeliveryDeadlineAt||null,
    verifiedAt:record.independentVerifiedAt||null,failureReason:null,reviewStatus:'NOT_REQUIRED',reasons:[],key:keyOf(record),history:record.history||[]};
 if(required===0&&record.approvedNoDeliveryDuty!==true)reasons.push('NO_DUTY_NOT_ATTESTED');
 if(!present(record.approvedDeliveryDeadlineAt)||!present(record.deadlineBasis)||!['START','COMPLETION'].includes(record.deadlineBasis))reasons.push('DEADLINE_CONTRACT_UNVERIFIED');
 if(!present(record.measurementBasis)||!['meter','verified_field','verified_alternative'].includes(record.measurementBasis))reasons.push('MEASUREMENT_REQUIRED');
 if(!Array.isArray(record.deliveryEvidenceIds)||record.deliveryEvidenceIds.length===0)reasons.push('DELIVERY_EVIDENCE_MISSING');
 if(actual===null)reasons.push('ACTUAL_VOLUME_MISSING');
 if(actualStart===null||actualStop===null)reasons.push('PUMP_TIMES_MISSING');
 if(!present(record.fieldArrivalStatus)||!['ARRIVED','NOT_ARRIVED','CONTRACT_ALTERNATIVE'].includes(record.fieldArrivalStatus))reasons.push('ARRIVAL_VERIFICATION_MISSING');
 if(record.fieldArrivalStatus==='CONTRACT_ALTERNATIVE'&&!record.contractAlternativeVerified)reasons.push('ALTERNATIVE_EVIDENCE_UNVERIFIED');
 if(record.materialDisputeStatus!=='CLEAR')reasons.push('MATERIAL_DISPUTE_UNRESOLVED');
 if(record.platformReviewStatus!=='MATCH_CONFIRMED')reasons.push('PLATFORM_REVIEW_PENDING');
 if(record.independentReviewStatus!=='VERIFIED'||!present(record.managerReviewerId)||!present(record.independentVerifiedAt)||record.evidenceIndependentlyConfirmed!==true)reasons.push('INDEPENDENT_REVIEW_PENDING');
 const tolerance=record.approvedVolumeToleranceM3;
 if(present(tolerance)){
   safeVolume(tolerance,'TOLERANCE_M3');
   if(record.approvedToleranceSourceVerified!==true)reasons.push('TOLERANCE_UNAPPROVED');
 }
 const allowedTolerance=record.approvedToleranceSourceVerified===true&&present(tolerance)?tolerance:0;
 const meetsQuantity=actual!==null&&required!==null&&actual+allowedTolerance>=required;
 const time=record.deadlineBasis==='START'?actualStart:actualStop;
 const withinTime=deadline!==null&&time!==null&&time<=deadline&&(startBoundary===null||actualStart>=startBoundary);
 const failures=[];
 if(actual!==null&&required!==null&&!meetsQuantity)failures.push('QUANTITY_SHORTFALL');
 if(deadline!==null&&time!==null&&!withinTime)failures.push('DELIVERY_DEADLINE_MISSED');
 if(record.fieldArrivalStatus==='NOT_ARRIVED')failures.push('TERMINAL_NOT_REACHED');
 if(record.nonDeliveryVerified===true)failures.push('VERIFIED_NON_DELIVERY');
 if(record.unauthorizedChangeVerified===true)failures.push('UNAUTHORIZED_PLAN_CHANGE');
 const confirmedFailure=record.independentReviewStatus==='VERIFIED'&&record.platformReviewStatus==='MISMATCH_CONFIRMED'&&!conflict&&record.approvedPlanSourceVerified===true;
 const factsConfirmed=record.evidenceIndependentlyConfirmed===true&&record.independentReviewStatus==='VERIFIED'&&!conflict;
 if((confirmedFailure||factsConfirmed)&&planValid&&failures.length)status=STATUS.X;
 else if(reasons.length===0&&meetsQuantity&&withinTime&&(record.fieldArrivalStatus==='ARRIVED'||record.fieldArrivalStatus==='CONTRACT_ALTERNATIVE'))status=STATUS.O;
 if(status===STATUS.UNKNOWN&&failures.length)reasons.push('POTENTIAL_NONCOMPLIANCE_REVIEW_REQUIRED');
 return {complianceStatus:status,plannedM3:planned,requiredM3:required,actualM3:actual,
  approvedDeadlineAt:record.approvedDeliveryDeadlineAt||null,verifiedAt:record.independentVerifiedAt||null,
  failureReason:status===STATUS.X?failures.join(','):null,
  reviewStatus:status===STATUS.X?'INDEPENDENTLY_CONFIRMED':status===STATUS.O?'VERIFIED':'PENDING_VERIFICATION',
  reasons:[...new Set(status===STATUS.O?[]:status===STATUS.X?failures:reasons)],
  key:baseKey.every(field=>present(record[field]))?keyOf(record):null,
  history:Array.isArray(record.history)?record.history:[]};
}
function evaluateSeasonCompliance(records,{expectedObligations=null,serviceAreaId=null,seasonId=null,planVersionsCurrent=true}={}){
 if(!Array.isArray(records))throw Error('INVALID_COMPLIANCE_RECORDS');
 if(!Array.isArray(expectedObligations))return {complianceStatus:STATUS.UNKNOWN,reviewStatus:'OBLIGATION_REGISTER_REQUIRED',counts:null,obligatedCount:null,records:[],allVerified:false};
 const keys=new Set(),mapped=new Map();
 for(const r of records){const k=keyOf(r);if(keys.has(k))throw Error('DUPLICATE_COMPLIANCE_KEY');keys.add(k);mapped.set(k,r);}
 const assessed=[],expectedKeys=new Set();let obligatedCount=0;
 for(const plan of expectedObligations){
  if(serviceAreaId&&plan.serviceAreaId!==serviceAreaId)continue;
  if(seasonId&&plan.seasonId!==seasonId)continue;
  const k=keyOf(plan);if(expectedKeys.has(k))throw Error('DUPLICATE_APPROVED_DUTY');expectedKeys.add(k);
  const noDuty=plan.approvedNoDeliveryDuty===true&&plan.requiredDeliveryM3===0&&plan.plannedDeliveryM3===0;
  if(!noDuty)obligatedCount++;
  assessed.push(evaluateDeliveryCompliance(mapped.get(k)||plan));
 }
 const counts=Object.fromEntries(Object.values(STATUS).map(s=>[s,assessed.filter(r=>r.complianceStatus===s).length]));
 const extras=[...mapped.keys()].filter(k=>!expectedKeys.has(k));
 const missing=expectedKeys.size===0||planVersionsCurrent!==true||assessed.length!==expectedKeys.size||extras.length>0;
 const status=counts[STATUS.X]?STATUS.X:(missing||counts[STATUS.UNKNOWN]?STATUS.UNKNOWN:STATUS.O);
 return {complianceStatus:status,unexpectedRecordCount:extras.length,reviewStatus:status===STATUS.O?'ALL_VERIFIED':status===STATUS.X?'NONCOMPLIANCE_PRESENT':'REVIEW_REQUIRED',
  counts,expectedCount:expectedKeys.size,obligatedCount,records:assessed,allVerified:status===STATUS.O&&!missing};
}
function evaluateOperatorBonusEligibility(settlement,compliance,authorization={}){
 const B=settlement?.B;
 if(typeof B!=='number'||!Number.isSafeInteger(B)||B<0)throw Error('INVALID_SETTLEMENT_B');
 if(B===0)return {status:BONUS.ZERO,operatorBonusVnd:0,payableVnd:0,reasons:['NO_POSITIVE_SAVINGS'],doesNotAffectBaseWages:true};
 const amount=settlement.shares?.operators;
 if(!Number.isSafeInteger(amount)||amount<0)throw Error('INVALID_OPERATOR_SHARE');
 const reasons=[];
 const status=compliance?.complianceStatus;
 if(status===STATUS.X||authorization.materialDisputeOpen===true)reasons.push('NONCOMPLIANT_OR_DISPUTED');
 if(!compliance?.allVerified||!(compliance.obligatedCount>0)||status!==STATUS.O)reasons.push('SEASON_DELIVERY_NOT_FULLY_VERIFIED');
 if(authorization.independentVerified!==true)reasons.push('INDEPENDENT_VERIFICATION_REQUIRED');
 if(authorization.cooperativeApproved!==true)reasons.push('COOPERATIVE_APPROVAL_REQUIRED');
 if(authorization.planVersionsCurrent!==true)reasons.push('PLAN_REVISION_REVIEW_REQUIRED');
 if(authorization.settlementServerVerified!==true)reasons.push('SERVER_SETTLEMENT_REQUIRED');
 if(authorization.serverAuthorized!==true)reasons.push('SERVER_AUTHORIZATION_REQUIRED');
 if(authorization.qualityDisputeClear!==true)reasons.push('QUALITY_GATE_REQUIRED');
 const ids=[authorization.operatorId,authorization.platformReviewerId,authorization.managerReviewerId,authorization.cooperativeApproverId];
 if(ids.some(x=>!present(x))||new Set(ids).size!==4)reasons.push('ROLE_SEPARATION_REQUIRED');
 const outcome=reasons.includes('NONCOMPLIANT_OR_DISPUTED')?BONUS.HOLD:reasons.length?BONUS.REVIEW:BONUS.PAYABLE;
 return {status:outcome,operatorBonusVnd:amount,payableVnd:outcome===BONUS.PAYABLE?amount:0,reasons,
  doesNotAffectBaseWages:true,transferExecuted:false};
}
function createDeliveryLookup(records,expectedObligations,options={}){
 const map=new Map(records.map(r=>[keyOf(r),r]));
 return {
  getDeliveryCompliance(farmId,weekStart){
   const found=expectedObligations.filter(p=>p.farmId===farmId&&p.weekStart===weekStart);
   if(found.length!==1)return {complianceStatus:STATUS.UNKNOWN,plannedM3:null,actualM3:null,approvedDeadlineAt:null,verifiedAt:null,failureReason:null,reviewStatus:'PLAN_LOOKUP_REQUIRED'};
   const r=evaluateDeliveryCompliance(map.get(keyOf(found[0]))||found[0]);
   return {complianceStatus:r.complianceStatus,plannedM3:r.plannedM3,actualM3:r.actualM3,approvedDeadlineAt:r.approvedDeadlineAt,verifiedAt:r.verifiedAt,failureReason:r.failureReason,reviewStatus:r.reviewStatus};
  },
  getSeasonCompliance(serviceAreaId,seasonId){return evaluateSeasonCompliance(records,{...options,expectedObligations,serviceAreaId,seasonId});}
 };
}
const engine={STATUS,BONUS,keyOf,resolveDeliveryEvidence,evaluateDeliveryCompliance,evaluateSeasonCompliance,evaluateOperatorBonusEligibility,createDeliveryLookup};
if (typeof module !== 'undefined' && module.exports) module.exports = engine;
else root.MekongDeliveryCompliance = engine;
})(globalThis);
