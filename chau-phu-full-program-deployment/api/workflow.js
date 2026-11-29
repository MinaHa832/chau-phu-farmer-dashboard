'use strict';
// Read-only composition of existing role-scoped RPCs and the existing case engine.
// Does not publish/rewrite a plan, adjudicate delivery, calculate shares or authorize payment.
const auth=require('../lib/portal-auth');
const bridge=require('../case-delivery-bridge');
const risk=require('../risk-case-engine');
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
  const records=delivery?.records||[],inventory=cases?.cases||[];
  const season=shared.planning?.seasonId||null;
  // A farmer's scoped inventory is not a complete RMU inventory.
  const complete=['cooperative','operator','platform','manager'].includes(shared.profile?.role);
  const areas=[...new Set([...(shared.farms||[]).map(f=>f.rmu),...inventory.map(c=>c.serviceAreaId)].filter(Boolean))];
  const qualityGates=areas.map(serviceAreaId=>({serviceAreaId,seasonId:season,
   ...risk.evaluateCaseSettlementHold(inventory,{seasonId:season,serviceAreaId,completeServerInventory:complete})}));
  return res.status(200).json({calendar:bridge.calendarWithCases(shared.planning?.plan,inventory,records),
   qualityGates,deliveryReviews:reviews,source:'SERVER_ROLE_SCOPED',settlementPayable:false});
 }catch(error){auth.fail(res,error);}
};
