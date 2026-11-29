'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const file=require.resolve('../api/delivery.js');
function harness(fn){
 const original=Module._load;let upstreamCalls=0;
 const auth={privateHeaders(){},config(){},checkMutation(){},
  PortalError:class extends Error{constructor(code,status=400){super(code);this.code=code;this.status=status;}},
  body:req=>req.body,session:async()=>({access:'server-verified-cookie-session'}),
  upstream:async(path,options)=>{upstreamCalls++;return {path,request:options.data};},
  fail:(res,error)=>res.status(error.status||400).json({code:error.code||error.message})};
 Module._load=function(name,parent,isMain){
  if(name==='../lib/portal-auth'&&parent?.filename===file)return auth;
  return original.call(this,name,parent,isMain);
 };
 delete require.cache[file];const handler=require(file);Module._load=original;
 return fn(handler,()=>upstreamCalls);
}
async function run(handler,{method='GET',url='/api/delivery',body}={}){
 let response;const res={status(status){this.statusCode=status;return this;},
  json(payload){response={status:this.statusCode||200,payload};return this;}};
 await handler({method,url,body},res);return response;
}
test('demo public route cannot mutate live verification or payment state',()=>harness(async(handler,requests)=>{
 const get=await run(handler,{url:'/api/delivery?workspace=demo'});
 assert.equal(get.payload.source,'DEMO_UNVERIFIED');
 const post=await run(handler,{method:'POST',url:'/api/delivery?workspace=demo',
   body:{action:'delivery.manager.review',expectedVersion:0,data:{}}});
 assert.equal(post.status,403);assert.equal(post.payload.code,'DEMO_READ_ONLY');assert.equal(requests(),0);
}));
test('only explicit server RPC command actions are proxied',()=>harness(async handler=>{
 const no=await run(handler,{method:'POST',body:{action:'delivery.mark_paid',expectedVersion:0,data:{approved:true}}});
 assert.equal(no.status,400);
 const yes=await run(handler,{method:'POST',body:{action:'delivery.operation.record',expectedVersion:0,data:{farmId:'A'}}});
 assert.equal(yes.payload.path,'/rest/v1/rpc/mekong_delivery_command');
 assert.equal(yes.payload.request.action,'delivery.operation.record');
}));
test('GET and POST use separate role-scoped stored procedures; season validated',()=>harness(async handler=>{
 const get=await run(handler,{url:'/api/delivery?seasonId=2026-DS'});
 assert.equal(get.payload.path,'/rest/v1/rpc/mekong_delivery_snapshot');
 const bad=await run(handler,{url:'/api/delivery?seasonId=%3Fbad%3F'});
 assert.equal(bad.status,400);
}));
