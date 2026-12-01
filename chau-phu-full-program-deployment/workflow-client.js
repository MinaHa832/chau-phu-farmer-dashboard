'use strict';
// Shared transport and identity boundary for additive live workflow panels.
(function(root){
 const identity=()=>{
  const c=root.MekongCloud,p=c?.profile||{};
  return JSON.stringify([!!c?.enabled,!!c?.approved,p.userId||p.user_id||p.id||'',
   p.role,p.farmId||p.farm_id,p.rmu,!!p.demo,!!p.guest,root.MekongPortal?.role]);
 };
 const active=()=>root.MekongCloud?.enabled&&root.MekongCloud?.approved&&root.MekongPortal?.role!=='entry';
 const text=value=>root.MekongI18n?.t(value)||String(value??'');
 function platformScheduleTime(value){
  const date=new Date(value);
  if(!value||!Number.isFinite(date.getTime()))return value;
  const locale=({ko:'ko-KR',vi:'vi-VN',en:'en-GB'})[root.MekongI18n?.language]||'ko-KR';
  return new Intl.DateTimeFormat(locale,{year:'numeric',month:'2-digit',day:'2-digit',
   hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset'}).format(date);
 }
 async function api(path,method='GET',body=null){
  const key=identity();
  if(root.MekongCloud?.profile?.guest){
   const result=await root.MekongCloud.requestGuest(path,body);
   if(key!==identity())throw Error('SESSION_CHANGED');
   return result;
  }
  const url=path+(root.MekongCloud?.profile?.demo?(path.includes('?')?'&':'?')+'workspace=demo':'');
  const response=await fetch(url,{method,credentials:'same-origin',cache:'no-store',
   headers:{'Content-Type':'application/json','X-Mekong-Request':'1'},
   body:body===null?undefined:JSON.stringify(body)});
  let data={};try{data=await response.json();}catch{}
  if(key!==identity())throw Error('SESSION_CHANGED');
  if(!response.ok)throw Error(data.error||data.code||'WORKFLOW_UNAVAILABLE');
  return data;
 }
 function deliveryCommand(action,fields,record,{snapshot={},profile={},records=[]}={}){
  const data={farmId:record?.farmId,weekStart:record?.weekStart,evidence:fields.evidence};
  let expectedVersion=record?._version||0;
  if(action==='delivery.operation.record'){
   const key=String(fields.operationKey||'').split('|');if(key.length!==2)throw Error('INVALID_INPUT');
   const [weekStart,farmId]=key;
   const start=new Date(fields.actualPumpStartedAt),stop=new Date(fields.actualPumpStoppedAt);
   if(!Number.isFinite(start.getTime())||!Number.isFinite(stop.getTime())||stop<start)throw Error('INVALID_OPERATION_TIMES');
   const prior=records.find(r=>r.farmId===farmId&&r.weekStart===weekStart&&r.approvedPlanVersion===snapshot.planning?._version);
   return {action,expectedVersion:prior?._version||0,data:{farmId,weekStart,
    actualPumpStartedAt:start.toISOString(),actualPumpStoppedAt:stop.toISOString(),measurementBasis:fields.measurementBasis,
    deliveryEvidenceIds:String(fields.evidence||'').split(',').map(x=>x.trim()).filter(Boolean)}};
  }
  if(action==='delivery.cooperative.review')return {action,expectedVersion:0,data:{seasonId:snapshot.planning?.seasonId,serviceAreaId:profile.rmu,evidence:fields.evidence}};
  if(!record)throw Error('NOT_FOUND');
  if(action==='delivery.platform.review')data.status=fields.status;
  if(action==='delivery.manager.review')Object.assign(data,{status:fields.status,fieldArrivalStatus:fields.fieldArrivalStatus,materialDisputeStatus:fields.materialDisputeStatus});
  if(action==='delivery.farmer.dispute'){data.reason=fields.evidence;delete data.evidence;}
  return {action,expectedVersion,data};
 }
 root.MekongWorkflowClient={identity,active,api,text,platformScheduleTime,deliveryCommand};
})(window);
