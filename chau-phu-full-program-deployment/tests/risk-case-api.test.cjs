'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const file=require.resolve('../api/cases.js');
function mock(fn){
 const original=Module._load;let calls=0;const paths=[];
 const auth={privateHeaders(){},config(){},checkMutation(){},
  PortalError:class extends Error{constructor(code,status=400){super(code);this.code=code;this.status=status;}},
  body:req=>req.body,session:async()=>({access:'verified-cookie-token'}),
  upstream:async(path,options)=>{calls++;paths.push(path);
   return {path,request:options.data,cases:[],caseNotices:[],safetyRecords:[],policies:[]};},
  fail:(res,error)=>res.status(error.status||400).json({code:error.code||error.message})};
 Module._load=function(name,parent,isMain){if(name==='../lib/portal-auth'&&parent?.filename===file)return auth;return original.call(this,name,parent,isMain);};
 delete require.cache[file];const handler=require(file);Module._load=original;return fn(handler,()=>calls,()=>paths);
}
async function invoke(handler,method='GET',url='/api/cases',body){
 let response;const res={status(code){this.code=code;return this;},json(data){response={status:this.code||200,data};return this;}};
 await handler({method,url,body},res);return response;
}
test('A: persisted case commands use authenticated RPC and combine read-only safety result',()=>mock(async (h,n,paths)=>{
 const create=await invoke(h,'POST','/api/cases',{action:'case.create',expectedVersion:0,data:{caseId:'C12345',caseType:'DELIVERY_DELAY'}});
 assert.equal(create.status,200);assert.ok(paths().includes('/rest/v1/rpc/mekong_case_command'));
 const snapshot=await invoke(h,'GET','/api/cases?seasonId=2026-DS');
 assert.equal(snapshot.status,200);
 assert.ok(paths().includes('/rest/v1/rpc/mekong_case_snapshot'));
 assert.ok(paths().includes('/rest/v1/rpc/mekong_case_safety_snapshot'));
}));
test('B: public demo can read isolated empty demo state, but never mutate live case',()=>mock(async (h,count)=>{
 const r=await invoke(h,'GET','/api/cases?workspace=demo');
 assert.equal(r.data.source,'DEMO_UNVERIFIED');
 const blocked=await invoke(h,'POST','/api/cases?workspace=demo',{action:'case.create',expectedVersion:0,data:{}});
 assert.equal(blocked.status,403);assert.equal(blocked.data.code,'DEMO_READ_ONLY');assert.equal(count(),0);
}));
test('C: unknown action, malformed versions and invalid seasons are rejected',()=>mock(async h=>{
 const out=await invoke(h,'POST','/api/cases',{action:'case.mark_paid',expectedVersion:0,data:{}});
 assert.equal(out.status,400);
 const bad=await invoke(h,'POST','/api/cases',{action:'case.create',expectedVersion:-1,data:{}});
 assert.equal(bad.status,400);
 const season=await invoke(h,'GET','/api/cases?seasonId=%3Dbad');
 assert.equal(season.status,400);
}));
test('D: POST cannot submit an array as case payload',()=>mock(async h=>{
 assert.equal((await invoke(h,'POST','/api/cases',{action:'case.create',expectedVersion:0,data:[]})).status,400);
}));

test('E: independent safety inputs route to protected safety RPC',()=>mock(async (h,n,paths)=>{
 const result=await invoke(h,'POST','/api/cases',{action:'case.manager.safety',
   expectedVersion:0,data:{caseId:'CASE-1',evidence:'meter observation'}});
 assert.equal(result.status,200);
 assert.ok(paths().includes('/rest/v1/rpc/mekong_case_safety_command'));
}));
