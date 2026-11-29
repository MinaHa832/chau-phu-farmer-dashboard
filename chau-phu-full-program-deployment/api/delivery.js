'use strict';
// Protected Supabase RPC proxy. Demo identity has no live verification or approval write path.
const auth=require('../lib/portal-auth');
const WRITE_ACTIONS=new Set(['delivery.operation.record','delivery.platform.review',
 'delivery.manager.review','delivery.manager.resolve_dispute',
 'delivery.cooperative.review','delivery.farmer.dispute']);
module.exports=async(req,res)=>{
 auth.privateHeaders(res);
 try {
  auth.config();
  if(!['GET','POST'].includes(req.method))throw new auth.PortalError('METHOD_NOT_ALLOWED',405);
  const params=new URL(req.url,'https://portal.invalid').searchParams;
  if(params.get('workspace')==='demo') {
   if(req.method==='POST')throw new auth.PortalError('DEMO_READ_ONLY',403);
   return res.status(200).json({records:[],source:'DEMO_UNVERIFIED',liveWritesEnabled:false});
  }
  if(req.method==='POST')auth.checkMutation(req);
  const {access}=await auth.session(req,res);
  let result;
  if(req.method==='GET') {
   const season=params.get('seasonId');
   if(season!==null&&(season.length>100||!/^[\w.-]+$/.test(season)))throw new auth.PortalError('INVALID_INPUT');
   result=await auth.upstream('/rest/v1/rpc/mekong_delivery_snapshot',{method:'POST',token:access,data:{requested_season:season||null}});
  } else {
   const input=auth.body(req);
   if(!WRITE_ACTIONS.has(input.action)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<0||
      !input.data||typeof input.data!=='object'||Array.isArray(input.data))throw new auth.PortalError('INVALID_INPUT');
   result=await auth.upstream('/rest/v1/rpc/mekong_delivery_command',{method:'POST',token:access,
     data:{action:input.action,data:input.data,expected_version:input.expectedVersion}});
  }
  return res.status(200).json(result);
 } catch(error) {auth.fail(res,error);}
};
