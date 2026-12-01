(function (root) {
'use strict';
// Pure policy engine: never changes published planning, farm master, pump or payment records.
const STATES=Object.freeze(['RECEIVED','TRIAGED','FEASIBILITY_REVIEW','OPERATOR_DECISION',
 'PLAN_CHANGE_PENDING','PLAN_PUBLISHED','DELIVERY_IN_PROGRESS','DELIVERY_REVIEW',
 'CORRECTIVE_ACTION_REQUIRED','RESOLVED','CLOSED']);
const TRANSITIONS=Object.freeze({
 TRIAGE:['RECEIVED','TRIAGED','cooperative'],
 FEASIBILITY:['TRIAGED','FEASIBILITY_REVIEW','cooperative'],
 OPERATOR_DECIDE:['FEASIBILITY_REVIEW','OPERATOR_DECISION','operator'],
 PLAN_PROPOSE:['OPERATOR_DECISION','PLAN_CHANGE_PENDING','operator'],
 PLAN_PUBLISH:['PLAN_CHANGE_PENDING','PLAN_PUBLISHED','platform'],
 OPERATION_START:['PLAN_PUBLISHED','DELIVERY_IN_PROGRESS','operator'],
 DELIVERY_REVIEW:['DELIVERY_IN_PROGRESS','DELIVERY_REVIEW','manager'],
 CORRECTIVE:['DELIVERY_REVIEW','CORRECTIVE_ACTION_REQUIRED','manager'],
 RECHECK:['CORRECTIVE_ACTION_REQUIRED','FEASIBILITY_REVIEW','cooperative'],
 RESOLVE:['DELIVERY_REVIEW','RESOLVED','manager'],
 CLOSE:['RESOLVED','CLOSED','cooperative']
});
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const known=x=>x!==null&&x!==undefined&&x!=='';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
function timestamp(x,k){if(!known(x))return null;if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(x)||!Number.isFinite(Date.parse(x)))throw Error('INVALID_TIME:'+k);return Date.parse(x);}
function volume(x,k){if(!known(x))return null;if(!finite(x)||x<0)throw Error('INVALID_NUMBER:'+k);return x;}
function evaluateRiskCase(input,evidence={},policy={}){
 if(!input||!['WATER_SHORTAGE','DELIVERY_DELAY','SALINITY_WARNING'].includes(input.caseType))throw Error('INVALID_CASE_TYPE');
 const received=timestamp(input.receivedAt,'receivedAt');
 const due=timestamp(input.requiredByAt,'requiredByAt'),now=timestamp(policy.now||new Date().toISOString(),'now');
 if(received===null)throw Error('RECEIVED_AT_REQUIRED');
 const urgent=input.emergencyFieldCheckRequested===true;
 const facilityDanger=evidence.facilitySafetyVerified===true&&evidence.facilityUnsafe===true;
 const regionalAlert=evidence.officialRegionalAlert===true;
 const field=volume(input.fieldSalinity,'fieldSalinity');
 const threshold=volume(policy.salinityThreshold,'salinityThreshold');
 const verified=field!==null&&known(input.salinityUnit)&&known(input.measurementAt)&&known(input.measurementLocation)&&
    known(input.measurementSource)&&known(input.crop)&&known(input.growthStage)&&
    evidence.salinityMeasurementVerified===true&&known(policy.salinityUnit)&&known(policy.salinityThresholdSource)&&
    policy.crop===input.crop&&policy.growthStage===input.growthStage;
 let salinityStatus='NOT_EVALUATED',flags=[];
 if(input.caseType==='SALINITY_WARNING'||field!==null||regionalAlert){
  if(!verified) {
   salinityStatus=field===null?'MEASUREMENT_REQUIRED':'UNVERIFIED';
   if(regionalAlert&&field===null)salinityStatus='CAUTION';
   flags.push('FIELD_AND_POLICY_VERIFICATION_REQUIRED');
  }else if(input.salinityUnit!==policy.salinityUnit){
   salinityStatus='UNVERIFIED';flags.push('UNIT_CONVERSION_EVIDENCE_REQUIRED');
  }else if(threshold===null){
   salinityStatus='UNVERIFIED';flags.push('APPLICABLE_THRESHOLD_MISSING');
  }else if(evidence.authoritativeConflict===true){
   salinityStatus='RECHECK_REQUIRED';flags.push('MEASUREMENT_CONFLICT');
  }else{
   salinityStatus=field>threshold?'INTAKE_HOLD_RECOMMENDED':'WITHIN_COMPARISON_THRESHOLD';
  }
 }
 const critical=urgent||facilityDanger||salinityStatus==='INTAKE_HOLD_RECOMMENDED';
 const overdueSupply=input.approvedDeliveryDelayed===true;
 const deltaHours=due===null?null:(due-now)/3600000;
 const priority=critical?'P0':overdueSupply||(deltaHours!==null&&deltaHours<=24)?'P1':deltaHours!==null?'P2':'UNVERIFIED';
 const targets=priority==='P0'?{acknowledgeMinutes:30,fieldStartMinutes:null,decisionMinutes:null}:
   priority==='P1'?{acknowledgeMinutes:60,fieldStartMinutes:120,decisionMinutes:240}:
   priority==='P2'?{acknowledgeMinutes:240,fieldStartMinutes:null,decisionMinutes:1440}:
   {acknowledgeMinutes:null,fieldStartMinutes:null,decisionMinutes:null};
 const stopped=evidence.pumpStop?.operatorAuthorized===true&&known(evidence.pumpStop?.executedAt)&&
   known(evidence.pumpStop?.operatorId)&&known(evidence.pumpStop?.reason);
 if(evidence.pumpStop?.executedAt&&!stopped)flags.push('STOP_AUTHORIZATION_UNVERIFIED');
 const actualFacilityStatus=stopped?'ACTUALLY_STOPPED':'NO_EXECUTED_STOP_CONFIRMED';
 const resume=evidence.pumpResume?.waterRetested===true&&evidence.pumpResume?.facilityInspected===true&&
   evidence.pumpResume?.operatorConfirmed===true&&evidence.pumpResume?.approvalVerified===true;
 return {priority,salinityStatus,deltaHours,serviceTargets:targets,
  waterAction:salinityStatus==='INTAKE_HOLD_RECOMMENDED'?'INTAKE_HOLD_RECOMMENDED':
    salinityStatus==='MEASUREMENT_REQUIRED'||salinityStatus==='CAUTION'?'FIELD_CHECK_REQUIRED':'NO_AUTOMATIC_ACTION',
  actualFacilityStatus,resumeStatus:stopped?(resume?'RESUME_REVIEW_READY':'RESUME_VERIFICATION_REQUIRED'):'NOT_STOPPED',
  requiredChecks:[...flags,...(facilityDanger?['FACILITY_SAFETY_REVIEW']:[]),...(due===null?['REQUIRED_BY_AT_MISSING']:[])],
  measurementProvenance:{at:input.measurementAt??null,location:input.measurementLocation??null,
    source:input.measurementSource??null,unit:input.salinityUnit??null,reference:policy.salinityThresholdSource??null},
  authorization:'OPERATOR_DECISION_REQUIRED',serviceTargetsAreLegalDeadlines:false};
}
function evaluateSupplyFeasibility(input){
 if(!input||typeof input!=='object')throw Error('INVALID_FEASIBILITY');
 const reasons=[];
 const need=volume(input.requiredDeliveryM3,'requiredDeliveryM3');
 const allocated=volume(input.approvedPlanM3,'approvedPlanM3');
 const available=volume(input.verifiedAvailableM3,'verifiedAvailableM3');
 const pumpCap=volume(input.verifiedPumpCapacityM3h,'verifiedPumpCapacityM3h');
 const hours=volume(input.availablePumpHoursBeforeDeadline,'availablePumpHoursBeforeDeadline');
 if(input.connectionVerified!==true)reasons.push('SHARED_ROUTE_UNVERIFIED');
 if(input.planVersionVerified!==true)reasons.push('PUBLISHED_PLAN_UNVERIFIED');
 if(input.facilityStatus!=='AVAILABLE')reasons.push('FACILITY_UNVERIFIED_OR_UNAVAILABLE');
 if(input.waterQualityStatus!=='SAFE_VERIFIED')reasons.push('WATER_QUALITY_UNVERIFIED');
 if(need===null||allocated===null)reasons.push('REQUIRED_OR_ALLOCATED_VOLUME_MISSING');
 if(available===null||pumpCap===null||hours===null)reasons.push('FLOW_OR_CAPACITY_UNVERIFIED');
 if(input.deadlineVerified!==true)reasons.push('DEADLINE_UNVERIFIED');
 if(input.dataBasis==='DEMO_ASSUMPTION')reasons.push('DEMO_NOT_OPERATIONAL_EVIDENCE');
 const verified=reasons.length===0;
 const capacity=verified?Math.min(allocated,available,pumpCap*hours):null;
 const feasible=verified&&capacity>=need;
 const alternativeVerified=input.alternative?.connectionVerified===true&&input.alternative?.capacityVerified===true&&
   input.alternative?.permissionVerified===true&&input.alternative?.deadlineVerified===true;
 return {status:!verified?'UNVERIFIED':feasible?'FEASIBLE':'INFEASIBLE',
  requiredM3:need,approvedPlanM3:allocated,confirmedSupplyLimitM3:capacity,
  alternativeStatus:alternativeVerified?'VERIFIED_ALTERNATIVE':'ALTERNATIVE_UNVERIFIED',
  issues:reasons,source:input.dataBasis||'UNVERIFIED',
  allocationPriorityChanged:false,requiresOperatorApproval:true};
}
function evaluateResponseDeadline(caseRecord,nowIso=new Date().toISOString()){
 const received=timestamp(caseRecord?.receivedAt,'receivedAt'),now=timestamp(nowIso,'now');
 if(received===null)throw Error('RECEIVED_AT_REQUIRED');
 const targets=caseRecord?.serviceTargets||evaluateRiskCase(caseRecord,{}, {now:nowIso}).serviceTargets;
 const points=[['ACKNOWLEDGEMENT',targets.acknowledgeMinutes,'acknowledgedAt'],
               ['FIELD_CHECK',targets.fieldStartMinutes,'fieldCheckStartedAt'],
               ['INTERIM_DECISION',targets.decisionMinutes,'operatorDecidedAt']];
 const milestones=points.filter(([,minutes])=>Number.isFinite(minutes)).map(([name,minutes,key])=>{
  const dueMs=received+minutes*60000,done=timestamp(caseRecord[key],key);
  return {milestone:name,dueAt:new Date(dueMs).toISOString(),
   status:done===null?(now>dueMs?'OVERDUE':'PENDING'):(done>dueMs?'COMPLETED_LATE':'MET'),
   completedAt:known(caseRecord[key])?caseRecord[key]:null};
 });
 return {milestones,overdue:milestones.some(x=>x.status==='OVERDUE'),
   requiresReconfirmation:milestones.some(x=>x.status==='OVERDUE'),targetType:'PILOT_SERVICE_TARGET'};
}
function classifyDeliveryFailure(input){
 const compliance=input?.deliveryComplianceStatus;
 if(compliance==='COMPLIANT'||compliance==='NOT_REQUIRED')
  return {cause:'NO_VERIFIED_FAILURE',responsibility:'NOT_ASSESSED'};
 if(compliance!=='NON_COMPLIANT')
  return {cause:'CAUSE_UNVERIFIED',responsibility:'NOT_ASSESSED'};
 if(input?.verifiedFacilityConstraintConflict===true&&input?.approvedPlanVersionVerified===true)
  return {cause:'RULE_OR_PLAN_ISSUE',responsibility:'SEPARATE_REVIEW_REQUIRED'};
 if(input?.publishedPlanFeasibleVerified===true&&input?.executionFailureVerified===true)
  return {cause:'EXECUTION_FAILURE',responsibility:'SEPARATE_REVIEW_REQUIRED'};
 return {cause:'CAUSE_UNVERIFIED',responsibility:'NOT_ASSESSED'};
}
function nextCaseStatus(record,action,role,context={}){
 const rule=TRANSITIONS[action];if(!rule)throw Error('INVALID_CASE_ACTION');
 if(record?.status!==rule[0])throw Error('INVALID_TRANSITION:'+String(record?.status)+':'+action);
 if(role!==rule[2])throw Error('FORBIDDEN_ROLE:'+action);
 if(['OPERATOR_DECIDE','PLAN_PROPOSE'].includes(action)&&(!known(context.evidence)||!known(context.reason)))
  throw Error('DECISION_EVIDENCE_REQUIRED');
 if(action==='PLAN_PUBLISH'&&(!context.publishedByPlatform||!context.priorPlanPreserved))
  throw Error('APPROVED_PLAN_VERSION_REQUIRED');
 if(action==='DELIVERY_REVIEW'&&!known(context.deliveryComplianceStatus))throw Error('DELIVERY_VERIFICATION_REQUIRED');
 if(action==='RESOLVE'&&(!['COMPLIANT','NOT_REQUIRED'].includes(context.deliveryComplianceStatus)||
   context.disputeOpen===true||context.noticeIssued!==true||!context.outcomeEvidenceVerified))
   throw Error('UNRESOLVED_CASE');
 if(action==='CLOSE'&&(!context.noticeIssued||context.disputeOpen||!context.deliveryReviewComplete))
   throw Error('CLOSE_BLOCKED');
 return rule[1];
}
function getCaseCalendarOverlay(plan,cases,complianceByKey={}){
 if(!plan||!Array.isArray(plan.weeks))return {weeks:[],source:'PUBLISHED_PLAN_UNAVAILABLE'};
 const scoped=new Map((cases||[]).filter(c=>c.status!=='RECEIVED'&&c.planning?.publishedAt)
  .map(c=>[c.farmId+'|'+c.planning.weekStart,c]));
 return {...plan,weeks:plan.weeks.map(week=>({...week,rows:(week.rows||[]).map(row=>{
  const record=scoped.get(row.farmId+'|'+week.startDate);
  if(!record)return {...row};
  const key=record.caseId;
  return {...row,caseSchedule:{caseId:key,originalDeliveryAt:record.planning.originalDeliveryAt,
    revisedDeliveryAt:record.planning.revisedDeliveryAt,reason:record.planning.reason,
    approvedBy:record.planning.approvedBy,requiredByAt:record.requiredByAt,
    approvedPlanVersion:record.planning.approvedPlanVersion,
    complianceStatus:complianceByKey[key]?.complianceStatus||'UNVERIFIED'}};
 })}))};
}
function evaluateCaseSettlementHold(cases,{seasonId=null,serviceAreaId=null,completeServerInventory=false}={}){
 if(!Array.isArray(cases)||completeServerInventory!==true)
  return {status:'UNVERIFIED',materialDisputeOpen:true,holdCaseIds:[],reason:'SERVER_CASE_INVENTORY_REQUIRED'};
 const scoped=cases.filter(c=>(!seasonId||c.seasonId===seasonId)&&
  (!serviceAreaId||c.serviceAreaId===serviceAreaId));
 const blocking=scoped.filter(c=>c.status!=='CLOSED'||
  c.farmerReply?.status==='DISPUTED'||
  c.deliveryReview?.complianceStatus==='NON_COMPLIANT');
 return {status:blocking.length?'PERFORMANCE_HOLD':'NO_OPEN_CASE_HOLD',
   materialDisputeOpen:blocking.length>0,holdCaseIds:blocking.map(c=>c.caseId),
   reason:blocking.length?'UNRESOLVED_RISK_OR_DELIVERY_CASE':null};
}
const engine={STATES,TRANSITIONS,evaluateRiskCase,evaluateSupplyFeasibility,evaluateResponseDeadline,
 classifyDeliveryFailure,nextCaseStatus,getCaseCalendarOverlay,evaluateCaseSettlementHold};
if (typeof module !== 'undefined' && module.exports) module.exports = engine;
else root.MekongRiskCaseEngine = engine;
})(globalThis);
