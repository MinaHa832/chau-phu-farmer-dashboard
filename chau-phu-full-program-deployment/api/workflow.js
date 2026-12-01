'use strict';
// Read-only composition of existing role-scoped RPCs and the existing case engine.
// Does not publish/rewrite a plan, adjudicate delivery, calculate shares or authorize payment.
const auth=require('../lib/portal-auth');
const bridge=require('../case-delivery-bridge');
module.exports=async(req,res)=>{
 auth.privateHeaders(res);
 try{
  auth.config();
  if(req.method!=='GET')throw new auth.PortalError('METHOD_NOT_ALLOWED',405);
  const params=new URL(req.url,'https://portal.invalid').searchParams;
  if(params.get('workspace')==='demo')return res.status(200).json({
   calendar:{weeks:[],source:'DEMO_UNVERIFIED'},qualityGates:[],source:'DEMO_UNVERIFIED',settlementPayable:false});
  const {access}=await auth.session(req,res);
  const read=(name)=>auth.upstream('/rest/v1/rpc/'+name,{method:'POST',token:access,data:name==='mekong_snapshot'?{}:{requested_season:null}});
  const [shared,cases,delivery,reviews]=await Promise.all([read('mekong_snapshot'),read('mekong_case_snapshot'),read('mekong_delivery_snapshot'),read('mekong_delivery_gate_snapshot')]);
  if(!shared?.profile?.approved||!Array.isArray(cases?.cases)||!Array.isArray(delivery?.records)||!Array.isArray(reviews?.approvals))
   throw new auth.PortalError('WORKFLOW_UNAVAILABLE',503);
  return res.status(200).json(bridge.workflowSnapshot(shared,cases,delivery,reviews));
 }catch(error){auth.fail(res,error);}
};
