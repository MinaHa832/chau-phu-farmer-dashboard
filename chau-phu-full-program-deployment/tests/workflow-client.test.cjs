'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function runtime(fetch){
 const panels=new Map(),listeners={};
 const root={MekongCloud:{enabled:true,approved:true,profile:{id:'first-user',role:'farmer',farmId:'FARM-A'}},
  MekongPortal:{role:'farmer'},MekongI18n:{t:x=>x},addEventListener:(name,fn)=>listeners[name]=fn,dispatchEvent:()=>{}};
 const document={body:{dataset:{portalPage:'requests'}},hidden:false,getElementById:id=>panels.get(id)||null,addEventListener:()=>{}};
 const ctx=vm.createContext({window:root,document,fetch,Date,JSON,Error,CustomEvent:class{},requestAnimationFrame:fn=>fn(),setInterval:()=>{}});
 const load=file=>vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),ctx);
 load('workflow-client.js');return {root,document,panels,listeners,load};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('calendar formats missing age without inventing data and localizes week labels',()=>{
 const env=runtime(()=>{});env.document.documentElement={};env.document.querySelectorAll=()=>[];
 env.load('portal-i18n.js');env.load('workflow-i18n.js');
 const i18n=env.root.MekongI18n;
 assert.equal(i18n.translateText('null~null일차'),'생육일 정보 없음');
 i18n.setLanguage('en');assert.equal(i18n.translateText('16주차'),'Week 16');assert.equal(i18n.translateText('null~null일차'),'Crop age unavailable');
 i18n.setLanguage('vi');assert.equal(i18n.translateText('1주차'),'Tuần 1');assert.equal(i18n.translateText('null~null일차'),'Chưa có tuổi cây');
 assert.equal(i18n.translateText(null),null);
});
test('workflow transport includes CSRF header, retains safe server categories and no-store',async()=>{
 let request;const {root}=runtime(async(url,options)=>{request={url,options};return {ok:false,json:async()=>({error:'EVIDENCE_REQUIRED'})};});
 await assert.rejects(root.MekongWorkflowClient.api('/api/cases','POST',{action:'case.create'}),/EVIDENCE_REQUIRED/);
 assert.equal(request.options.headers['X-Mekong-Request'],'1');assert.equal(request.options.credentials,'same-origin');assert.equal(request.options.cache,'no-store');
 root.MekongCloud.profile.demo=true;
 await assert.rejects(root.MekongWorkflowClient.api('/api/delivery?seasonId=2026'),/EVIDENCE_REQUIRED/);
 assert.match(request.url,/&workspace=demo$/);
});
test('delivery UI sends farmer reason and only server-accepted evidence fields',()=>{
 const {root}=runtime(()=>{}),build=root.MekongWorkflowClient.deliveryCommand;
 const record={farmId:'FARM-A',weekStart:'2026-11-30',_version:4};
 const cmd=build('delivery.farmer.dispute',{evidence:'water did not arrive',actualDeliveredM3:999,complianceStatus:'COMPLIANT'},record);
 assert.equal(cmd.data.reason,'water did not arrive');assert.equal(cmd.expectedVersion,4);
 assert.equal(cmd.data.actualDeliveredM3,undefined);assert.equal(cmd.data.complianceStatus,undefined);
 const op=build('delivery.operation.record',{operationKey:'2026-11-30|FARM-A',actualPumpStartedAt:'2026-12-01T08:00:00Z',actualPumpStoppedAt:'2026-12-01T09:00:00Z',measurementBasis:'meter',evidence:'METER-01, FIELD-02',actualM3:999},null,
  {snapshot:{planning:{_version:3}},records:[{...record,approvedPlanVersion:3}]});
 assert.equal(op.expectedVersion,4);assert.deepEqual(Array.from(op.data.deliveryEvidenceIds),['METER-01','FIELD-02']);assert.equal(op.data.actualM3,undefined);
 assert.throws(()=>build('delivery.operation.record',{operationKey:'2026-11-30|FARM-A',actualPumpStartedAt:'invalid'}),/INVALID_OPERATION_TIMES/);
});
test('late response from an old identity cannot populate the next user case panel',async()=>{
 const requests=[];const env=runtime(()=>new Promise(resolve=>requests.push(resolve)));env.load('risk-case-portal.js');
 assert.equal(requests.length,1);
 env.root.MekongCloud.profile={id:'second-user',role:'farmer',farmId:'FARM-B'};
 env.root.MekongRiskCasePortal.render();assert.equal(requests.length,2);
 requests[0]({ok:true,json:async()=>({cases:[{caseId:'PRIVATE-OLD',farmId:'FARM-A'}]})});await tick();
 assert.equal(env.root.MekongRiskCasePortal.getSnapshot().cases.length,0);
 requests[1]({ok:true,json:async()=>({cases:[{caseId:'CURRENT',farmId:'FARM-B'}]})});await tick();
 assert.deepEqual(JSON.parse(JSON.stringify(env.root.MekongRiskCasePortal.getSnapshot().cases)),[{caseId:'CURRENT',farmId:'FARM-B'}]);
 env.root.MekongPortal.role='entry';env.root.MekongCloud.approved=false;
 assert.equal(env.root.MekongRiskCasePortal.getSnapshot().cases.length,0);
});
test('unchanged background renders do not replace a farmer draft form',async()=>{
 let writes=0;const env=runtime(async()=>({ok:true,json:async()=>({cases:[],caseNotices:[]})}));
 const section={hidden:false,replaceChildren(){},set innerHTML(value){writes++;this.html=value;}};
 env.panels.set('portalRequestsContent',{querySelector:()=>section});
 env.load('risk-case-portal.js');await tick();const before=writes;
 env.root.MekongRiskCasePortal.render();env.root.MekongRiskCasePortal.render();
 assert.equal(writes,before,'shared polling must preserve draft fields');
});
test('workflow text keys provide ko/vi/en without altering enum values',()=>{
 const catalog={};const env=runtime(async()=>({ok:true,json:async()=>({})}));
 env.root.MekongI18n={register:rows=>{for(const [key,...texts] of rows)catalog[key]=texts;},add:()=>{}};
 env.load('workflow-i18n.js');
 for(const [key,texts] of Object.entries(catalog)){
  assert.equal(texts.length,3,key);assert.ok(texts.every(Boolean),key);
  assert.doesNotMatch(texts[1],/[가-힣]/,key+' vi');assert.doesNotMatch(texts[2],/[가-힣]/,key+' en');
 }
 for(const key of ['COMPLIANT','NON_COMPLIANT','WORKFLOW_SCHEDULE_TITLE','DEMO_READ_ONLY','EVIDENCE_REQUIRED'])assert.ok(catalog[key],key);
});

test('calendar refreshes a published change after an in-flight request even when delivery records fail',async()=>{
 const calls=[];
 const env=runtime(url=>new Promise(resolve=>calls.push({url,resolve})));
 env.root.MekongPortal.role='platform';
 env.root.MekongCloud.profile.role='platform';
 env.document.body.dataset.portalPage='schedule';
 env.document.querySelector=()=>true;
 env.document.createElement=()=>({});
 const ordinary={id:'ordinary-weekly-schedule'};
 const parent={
  firstElementChild:ordinary,
  append(node){env.panels.set(node.id,node);},
  prepend(node){this.firstElementChild=node;}
 };
 env.panels.set('portalScheduleContent',parent);
 env.load('workflow-panels.js');
 assert.equal(parent.firstElementChild.id,'workflowCalendar');
 assert.match(parent.firstElementChild.innerHTML,/WORKFLOW_LOADING/);
 env.listeners['mekong:records-updated']();
 const result=(value,ok=true)=>({ok,json:async()=>value});
 calls[0].resolve(result({records:[]}));
 calls[1].resolve(result({calendar:{weeks:[]}}));
 await tick();
 assert.deepEqual(calls.map(call=>call.url),['/api/delivery','/api/workflow','/api/delivery','/api/workflow']);
 const row={farmId:'FARM-A',rmu:'RMU-01',caseSchedule:{caseId:'CASE-123',originalDeliveryAt:'08:00',revisedDeliveryAt:'10:00',complianceStatus:'UNVERIFIED'}};
 calls[2].resolve(result({error:'WORKFLOW_UNAVAILABLE'},false));
 calls[3].resolve(result({calendar:{weeks:[{startDate:'2026-11-30',rows:[row]}]}}));
 await tick();
 assert.match(parent.firstElementChild.innerHTML,/data-calendar-case="CASE-123"[\s\S]*08:00[\s\S]*10:00/);
});
