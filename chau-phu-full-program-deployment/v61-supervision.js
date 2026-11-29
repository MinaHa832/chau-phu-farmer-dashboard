(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MekongV61Supervision=api;
})(typeof window==='undefined'?globalThis:window,function(){
  'use strict';
  // Selective V61 parity: DEMO supervisory records only, never pump control or allocation.
  const statuses=Object.freeze(['AWD_PLANNED_DEMO','AWD_OPERATOR_CONFIRMED','AWD_REVISED']);
  const clone=x=>JSON.parse(JSON.stringify(x));
  const validDate=x=>typeof x==='string'&&x.trim()!==''&&Number.isFinite(Date.parse(x));
  const stamp=x=>validDate(x)?Date.parse(x):NaN;
  const required=(v,n)=>{if(v===null||v===undefined||String(v).trim()==='')throw Error('MISSING:'+n);return v};
  const fail=(s)=>{throw Error(s)};
  function casePriority(issue,received,deadline){
    if(!validDate(received)||!validDate(deadline)||stamp(deadline)<stamp(received))fail('INVALID_CASE_DATES');
    if(['염수침입','시설 이상','salinity','facility'].includes(issue))return 'P0';
    return stamp(deadline)-stamp(received)<=86400000?'P1':'P2';
  }
  function serviceMilestones(c){
    const start=stamp(c.received);if(!Number.isFinite(start))fail('INVALID_CASE_DATES');
    const p=c.priority;
    const stages=p==='P0'?[['contactAt',.5]]:p==='P1'?[['contactAt',1],['fieldAt',2],['decisionAt',4]]:[['contactAt',4],['decisionAt',24]];
    return stages.map(([field,hours])=>({field,targetAt:new Date(Math.min(start+hours*3600000,stamp(c.deadline))).toISOString(),at:c[field]||null,
      overdue:c[field]?stamp(c[field])>Math.min(start+hours*3600000,stamp(c.deadline)):false}));
  }
  function createCase(v){
    const id=required(v.requestId,'requestId'),farmId=required(v.farmId,'farmId'),rmu=required(v.rmu,'rmu');
    const issue=required(v.issue,'issue'),received=required(v.received,'received'),deadline=required(v.deadline,'deadline');
    return {id:String(id),requestId:String(id),farmId:String(farmId),rmu:String(rmu),issue:String(issue),
      received,deadline,priority:casePriority(issue,received,deadline),operational:'UNVERIFIED',
      delivery:'UNVERIFIED',settlement:'SETTLEMENT_ON_HOLD',safetyState:'UNVERIFIED',replan:null,
      plan:null,log:null,safetyReadings:[],events:[{type:'CASE_OPENED',at:new Date().toISOString()}],
      scope:'LOCAL_DEMO_ONLY'};
  }
  function evolve(c,type,change,detail={}){
    return {...c,...change,events:[...(c.events||[]),{type,detail:clone(detail),at:new Date().toISOString()}]};
  }
  function plan(c,v){
    for(const k of ['farmId','rmu','pump','start','end','reason'])required(v[k],k);
    if(v.farmId!==c.farmId||v.rmu!==c.rmu)fail('PLAN_SCOPE_MISMATCH');
    if(!validDate(v.start)||!validDate(v.end)||stamp(v.end)<=stamp(v.start))fail('INVALID_PLAN_TIME');
    const next={farmId:v.farmId,rmu:v.rmu,pump:v.pump,start:v.start,end:v.end,reason:v.reason};
    return evolve(c,'PLAN_RECORDED',{plan:next,replan:null,operational:'UNVERIFIED',settlement:'SETTLEMENT_ON_HOLD'}, {before:c.plan||null,after:next});
  }
  function pump(c,v){
    for(const k of ['farmId','rmu','pump','decision','at','reason'])required(v[k],k);
    if(!['START','STOP','RESTART','UNAVAILABLE'].includes(v.decision))fail('INVALID_PUMP_DECISION');
    if(v.farmId!==c.farmId||v.rmu!==c.rmu||!validDate(v.at))fail('PUMP_SCOPE_MISMATCH');
    if(v.decision==='RESTART'&&c.safetyState!=='RESTART_APPROVED')fail('RESTART_NOT_APPROVED');
    const change={log:clone(v),operational:'UNVERIFIED',settlement:'SETTLEMENT_ON_HOLD'};
    if(v.decision==='STOP'){change.stoppedAt=v.at;change.safetyState='ACTUALLY_STOPPED';change.safetyReadings=[];}
    return evolve(c,'PUMP_LOG',change,v);
  }
  function readingValid(v,now){
    const n=Number(v.salinity),t=Number(v.threshold),time=stamp(v.measuredAt);
    return v.salinity!==''&&v.salinity!=null&&v.threshold!==''&&v.threshold!=null&&Number.isFinite(n)&&Number.isFinite(t)&&n>=0&&t>=0&&
      !!v.source&&!!v.waterSource&&!!v.location&&v.verified==='YES'&&Number.isFinite(time)&&time<=now&&now-time<=7200000;
  }
  function safety(c,v,now=Date.now()){
    if(!['CAUTION','ACTUALLY_STOPPED','RESTART_REVIEW','RESTART_APPROVED'].includes(v.state))fail('INVALID_SAFETY_STATE');
    if(v.state==='ACTUALLY_STOPPED'&&c.log?.decision!=='STOP')fail('MISSING_STOP_LOG');
    if(v.state==='RESTART_REVIEW'&&!c.stoppedAt)fail('MISSING_STOP_LOG');
    const valid=readingValid(v,now);
    const previous=Array.isArray(c.safetyReadings)?c.safetyReadings:[];
    if(v.state==='RESTART_APPROVED'){
      const last=previous.slice(-2),stop=stamp(c.stoppedAt);
      if(c.safetyState!=='RESTART_REVIEW'||v.facility!=='OK'||last.length<2||last.some(r=>!r.valid||r.salinity>r.threshold||stamp(r.measuredAt)<stop||now-stamp(r.measuredAt)>7200000)
         ||stamp(last[0].measuredAt)>=stamp(last[1].measuredAt)
         ||last[0].location!==last[1].location||last[0].waterSource!==last[1].waterSource||last[0].threshold!==last[1].threshold)
        fail('RESTART_EVIDENCE_REQUIRED');
    }
    const state=v.facility==='LIMIT'?'STOP_REVIEW_REQUIRED':valid&&Number(v.salinity)>Number(v.threshold)?'INTAKE_HOLD_ADVISORY':v.state;
    const safetyReadings=(v.measuredAt||(v.salinity!==undefined&&v.salinity!==''))?[...previous,{...clone(v),salinity:Number(v.salinity),threshold:Number(v.threshold),valid}]:previous;
    return evolve(c,'SAFETY_REVIEW',{safetyState:state,safetyReadings,settlement:'SETTLEMENT_ON_HOLD'},{...v,valid,advisory:state});
  }
  function review(c,actor){
    required(actor,'reviewer');
    const p=c.plan,l=c.log;
    const compliant=!c.replan&&p&&l&&['START','RESTART'].includes(l.decision)&&
      p.farmId===c.farmId&&p.farmId===l.farmId&&p.rmu===l.rmu&&p.pump===l.pump&&
      stamp(l.at)>=stamp(p.start)&&stamp(l.at)<=stamp(p.end)&&stamp(l.at)<=stamp(c.deadline);
    const status=!p||!l||c.replan?'UNVERIFIED':compliant?'OPERATIONALLY_COMPLIANT':'NON_COMPLIANT';
    return evolve(c,'INDEPENDENT_OPERATION_REVIEW',{operational:status,reviewer:actor}, {reviewer:actor,result:status});
  }
  function delivery(c,result){
    if(!['DELIVERED','NOT_DELIVERED','QUALITY_DISPUTED'].includes(result))fail('INVALID_DELIVERY');
    return evolve(c,'FARM_DELIVERY_FEEDBACK',{delivery:result,settlement:'SETTLEMENT_ON_HOLD'},{result});
  }
  function awdEvent(farm,v){
    if(!farm||farm.crop!=='rice'||!farm.awd)fail('AWD_NOT_APPLICABLE');
    for(const k of ['seasonId','plannedStart','plannedEnd','trigger','ruleVersion','status'])required(v[k],k);
    if(!validDate(v.plannedStart)||!validDate(v.plannedEnd)||stamp(v.plannedEnd)<stamp(v.plannedStart))fail('INVALID_AWD_DATE');
    if(!statuses.includes(v.status))fail('INVALID_AWD_STATUS');
    if(v.status==='AWD_OPERATOR_CONFIRMED'&&!v.measurement)fail('AWD_MEASUREMENT_REQUIRED');
    return {id:v.id||String(Date.now())+'-'+farm.id,farmId:farm.id,seasonId:v.seasonId,
      plannedStart:v.plannedStart,plannedEnd:v.plannedEnd,actualStart:v.actualStart||null,actualEnd:v.actualEnd||null,
      status:v.status,trigger:v.trigger,measurement:v.measurement||null,ruleVersion:v.ruleVersion,
      source:'DEMO_ASSUMPTION',at:new Date().toISOString()};
  }
  function awdStatus(farm,week,events=[]){
    if(farm.crop!=='rice')return 'AWD_NOT_APPLICABLE';
    if(!farm.awd)return 'AWD_OFF';
    if(!week?.period)return 'AWD_MEASUREMENT_REQUIRED';
    const end=new Date(stamp(week.period)+7*86400000).toISOString().slice(0,10);
    const e=events.filter(e=>e.farmId===farm.id&&e.plannedStart<end&&e.plannedEnd>=week.period).at(-1);
    if(e?.status==='AWD_REVISED'||e?.status==='AWD_OPERATOR_CONFIRMED')return e.status;
    return week.dryDays?'AWD_PLANNED_DEMO · AWD_MEASUREMENT_REQUIRED':'AWD_MEASUREMENT_REQUIRED';
  }
  function invalidate(c,reason){
    return c.plan?evolve(c,'REPLAN_REVIEW_REQUIRED',{replan:'REPLAN_REVIEW_REQUIRED',operational:'UNVERIFIED',settlement:'SETTLEMENT_ON_HOLD'},{reason}):c;
  }
  function caseStatus(c){
    if(['NOT_DELIVERED','QUALITY_DISPUTED'].includes(c.delivery))return '미도달·분쟁';
    if(c.replan)return 'REPLAN_REVIEW_REQUIRED';
    if(c.delivery==='DELIVERED')return '도달 회신';
    if(c.operational==='NON_COMPLIANT')return '운영상 미이행';
    if(c.operational==='OPERATIONALLY_COMPLIANT')return '운영상 검토 완료';
    if(c.log?.decision==='UNAVAILABLE')return '공급 불가';
    if(c.log)return '가동 기록';
    if(c.plan)return '운영 계획';
    return '접수·확인 대기';
  }
  return {casePriority,serviceMilestones,createCase,plan,pump,readingValid,safety,review,delivery,awdEvent,awdStatus,invalidate,caseStatus};
});
