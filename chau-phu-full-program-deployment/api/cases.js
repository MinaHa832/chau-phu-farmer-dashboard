'use strict';
// Authenticated, same-origin RPC gateway. Synthetic/demo sessions NEVER write live cases.
const auth=require('../lib/portal-auth');
const risk=require('../risk-case-engine');
const ACTIONS=new Set([
 'case.policy.publish','case.manager.safety','case.operator.safety.stop',
 'case.manager.safety.resumeReview','case.operator.safety.resume',
 'case.create','case.triage','case.feasibility','case.operator.decide',
 'case.operator.propose','case.platform.publish','case.operation.link',
 'case.manager.review','case.manager.corrective','case.cooperative.recheck',
 'case.manager.resolve','case.cooperative.close','case.notice.issue',
 'case.farmer.confirm','case.farmer.dispute']);
const SAFETY_ACTIONS=new Set(['case.policy.publish','case.manager.safety',
 'case.operator.safety.stop','case.manager.safety.resumeReview','case.operator.safety.resume']);
async function combinedSnapshot(access,season=null){
 const [cases,safety]=await Promise.all([
  auth.upstream('/rest/v1/rpc/mekong_case_snapshot',{method:'POST',token:access,data:{requested_season:season}}),
  auth.upstream('/rest/v1/rpc/mekong_case_safety_snapshot',{method:'POST',token:access,data:{requested_season:season}})
 ]);
 const indexed=new Map((safety?.safetyRecords||[]).map(row=>[row.caseId,row]));
 const combined=(cases?.cases||[]).map(row=>{
   const result={...row,...(indexed.get(row.caseId)||{})};
   try {
     result.responseDeadline=risk.evaluateResponseDeadline({
       receivedAt:row.receivedAt,requiredByAt:row.requiredByAt,caseType:row.caseType,
       serviceTargets:row.assessment?.serviceTargets||null,
       acknowledgedAt:row.assessment?.at,
       fieldCheckStartedAt:row.feasibility?.reviewedAt,
       operatorDecidedAt:row.operatorDecision?.decidedAt
     });
   }catch(error){result.responseDeadline={overdue:false,requiresReconfirmation:false,
      reason:'DEADLINE_UNVERIFIED'};}
   return result;
 });
 return {...cases,riskPolicies:safety?.policies||[],cases:combined};
}
module.exports=async(req,res)=>{
 auth.privateHeaders(res);
 try{
  auth.config();
  if(!['GET','POST'].includes(req.method))throw new auth.PortalError('METHOD_NOT_ALLOWED',405);
  const params=new URL(req.url,'https://portal.invalid').searchParams;
  if(params.get('workspace')==='demo'){
   if(req.method==='POST')throw new auth.PortalError('DEMO_READ_ONLY',403);
   return res.status(200).json({cases:[],caseNotices:[],source:'DEMO_UNVERIFIED',liveWritesEnabled:false});
  }
  if(req.method==='POST')auth.checkMutation(req);
  const {access}=await auth.session(req,res);
  if(req.method==='GET'){
   const season=params.get('seasonId');
   if(season!==null&&(season.length>100||!/^[\w.-]+$/.test(season)))throw new auth.PortalError('INVALID_INPUT');
   const data=await combinedSnapshot(access,season||null);
   return res.status(200).json(data);
  }
  const input=auth.body(req);
  if(!input||!ACTIONS.has(input.action)||!Number.isSafeInteger(input.expectedVersion)||
    input.expectedVersion<0||!input.data||typeof input.data!=='object'||
    Array.isArray(input.data))throw new auth.PortalError('INVALID_INPUT');
  const rpc=SAFETY_ACTIONS.has(input.action)?'mekong_case_safety_command':'mekong_case_command';
  const saved=await auth.upstream('/rest/v1/rpc/'+rpc,{method:'POST',token:access,
    data:{action:input.action,data:input.data,expected_version:input.expectedVersion}});
  const snapshot=await combinedSnapshot(access,null);
  return res.status(200).json({...snapshot,policyResult:input.action==='case.policy.publish'?saved:null});
 }catch(err){auth.fail(res,err);}
};
