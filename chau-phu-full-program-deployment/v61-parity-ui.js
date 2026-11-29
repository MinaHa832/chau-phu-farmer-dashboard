(function(){
'use strict';
// Additive demonstration-only integration of V61 supervision into the existing five-role portal.
// This file never changes AWD demand, RMU supply, allocation weights, cloud APIs or billing.
const S=window.MekongV61Supervision,F=window.MekongV61FormulaRegistry;
if(!S||!F)return;
const KEY='mekong-suksuk.v61-supervision-demo.v1';
const defaults=()=>({cases:[],awdEvents:[],awdRules:[{id:'awd_demo_29_35',version:'1',status:'DEMO_ASSUMPTION',description:'29~35일차 시범 계획 취수 제외'}],formulas:[],runs:[]});
let state=defaults(),notice='',farmSignatures=new Map(),climateSignature='';
try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved&&typeof saved==='object')for(const k of Object.keys(state))if(Array.isArray(saved[k]))state[k]=saved[k]}catch(_){}
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cloud=()=>!!window.MekongCloud?.enabled;
const role=()=>window.MekongPortal?.role||'entry';
const farms=()=>window.__MEKONG_TEST__?.farms||[];
const permitted=o=>window.MekongPortal?.allows?.(o)??false;
const scopedFarms=()=>window.MekongPortal?.scopeFarms?.(farms())||[];
const requests=()=> (window.MekongBenefit?.getState?.().requests||[]).filter(permitted);
const visibleCases=()=>state.cases.filter(c=>permitted({farmId:c.farmId,rmu:c.rmu}));
const selection=(xs,key='id',caption='항목')=>'<select name="'+esc(key)+'" required><option value="">'+esc(caption)+' 선택</option>'+xs.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.label||x.id)+'</option>').join('')+'</select>';
const field=(label,name,type='text',required=true,extra='')=>'<label>'+esc(label)+'<input name="'+esc(name)+'" type="'+type+'" '+(required?'required':'')+' '+extra+'></label>';
const choose=(label,name,values)=>'<label>'+esc(label)+'<select name="'+esc(name)+'">'+values.map(([v,t])=>'<option value="'+esc(v)+'">'+esc(t)+'</option>').join('')+'</select></label>';
const form=(action,title,inside,submit='기록')=>'<details class="v61-task"'+(['formula','review','triage'].includes(action)?' open':'')+'><summary>'+esc(title)+'</summary><form data-v61-action="'+esc(action)+'" class="v61-form"><div class="v61-fields">'+inside+'</div><button type="submit" class="btn btn-secondary">'+esc(submit)+'</button></form></details>';
const caseSelect=()=>selection(visibleCases().map(c=>({id:c.id,label:c.id+' · '+c.farmId+' · '+S.caseStatus(c)})),'caseId','감독 건');
const farmSelect=()=>selection(scopedFarms().map(f=>({id:f.id,label:(f.name||f.id)+' · '+f.rmu})),'farmId','농가');
const snapshot=()=>JSON.parse(JSON.stringify(state));
function save(){
 try{localStorage.setItem(KEY,JSON.stringify(state));return true}
 catch(_){notice='브라우저 저장에 실패했습니다. 이 시연 기록은 저장되지 않았습니다.';return false}
}
function findCase(id){const c=state.cases.find(x=>x.id===id&&permitted({farmId:x.farmId,rmu:x.rmu}));if(!c)throw Error('담당 범위 내 감독 건을 선택하세요.');return c}
function storeCase(next){const i=state.cases.findIndex(c=>c.id===next.id);if(i>=0)state.cases[i]=next;else state.cases.push(next)}
function casesHtml(){
 const list=visibleCases();
 if(!list.length)return '<p>이 범위에 감독 기록이 없습니다. 기존 급수 요청을 선택해 연결할 수 있습니다.</p>';
 return '<div class="v61-list">'+list.map(c=>{
  const due=S.serviceMilestones(c).map(m=>m.field+' '+esc(m.at||m.targetAt)+(m.overdue?' · 목표 초과':'')).join(' / ');
  const existing=requests().find(x=>String(x.id)===String(c.requestId));
  const shared=existing?('기존 급수 요청 '+esc(existing.status||'pending')+' · 실제 처리량 '+(Number.isFinite(existing.deliveredM3)?existing.deliveredM3+' m³':'N/A')):'기존 요청 기록 조회 필요';
  return '<article><strong>'+esc(c.id)+' · '+esc(c.priority)+' · '+esc(S.caseStatus(c))+'</strong><p>'+
   esc(c.farmId)+' · '+esc(c.rmu)+' · '+esc(c.issue)+'<br>운영상 검토 '+esc(c.operational)+' · 실제 회신 '+esc(c.delivery)+
   '<br>'+shared+'<br>안전검토 '+esc(c.safetyState)+' · 정산 '+esc(c.settlement)+'<br>처리목표 '+esc(due)+
   '<br>계획·가동 이력 '+esc(c.events?.length||0)+'건 · LOCAL_DEMO_ONLY</p></article>';
 }).join('')+'</div>';
}
function awdHtml(){
 const options=scopedFarms().filter(f=>f.crop==='rice'&&f.awd);
 if(!options.length)return '<p>담당 범위 내 AWD 적용 벼 농가가 없습니다.</p>';
 const first=options[0],w=window.__MEKONG_TEST__?.computeWeek?.(first,0);
 const text=w?'1주차 '+w.period+' · AWD '+S.awdStatus(first,w,state.awdEvents)+' · 계획 '+(Number.isFinite(w.volume)?w.volume+' m³':'N/A')+
  ' · ETc '+(Number.isFinite(w.etc)?(w.etc*Number(first.area)*10).toFixed(2)+' m³':'N/A'):'계산 데이터 N/A';
 return '<p>'+esc(first.name||first.id)+' · '+esc(text)+'</p><p>AWD 0 m³는 계획 취수 가정이며 실제 인도량이나 실측 절수량이 아닙니다.</p>'+
 '<p>운영기록 '+state.awdEvents.filter(e=>options.some(f=>f.id===e.farmId)).length+'건 · 실측 없는 절수량 N/A</p>';
}
function formulaHtml(){
 const selected=state.formulas;
 return '<p>등록 '+selected.length+'건 · 테스트·독립 검토 후에도 실제 정산 확정은 불가합니다.</p>'+
 (selected.length?'<div class="v61-list">'+selected.map(f=>'<article>'+esc(f.name)+' v'+esc(f.version)+' · '+esc(f.status)+' · '+esc(f.outputUnit)+' · '+esc(f.expression)+'</article>').join('')+'</div>':'')+
 '<p>산식 실행 스냅샷 '+state.runs.length+'건 (DEMO_SIMULATED · NOT_PAYABLE)</p>';
}
function render(){
 const r=role();
 const targetId=r==='farmer'||r==='cooperative'||r==='operator'?'portalRequestsContent':r==='manager'?'portalReportsContent':'portalBenefitsContent';
 const parent=document.getElementById(targetId);
 if(!parent)return;
 let box=document.getElementById('v61ParityPanel');
 if(!box){
  box=document.createElement('section');box.id='v61ParityPanel';box.className='card';
  parent.append(box);
  box.addEventListener('submit',handleSubmit);
 }
 if(box.parentElement!==parent)parent.append(box);
 const scheduleOps=document.getElementById('v61AwdSchedule');
 if(scheduleOps)scheduleOps.hidden=r!=='operator'||cloud();
 if(r==='entry'){box.hidden=true;return}
 box.hidden=false;
 if(cloud()){
  box.innerHTML='<h2>V61 AWD · 공동펌프 감독</h2><p>Supabase 운영·공유 모드에서는 추가 감독기록의 서버 저장 및 권한 검증이 연결되지 않았습니다. 해당 시연 입력은 비활성화했습니다. 기존 급수 요청·공급·배분·계정 권한은 그대로 사용합니다.</p>';
  return;
 }
 let html='<h2>V61 AWD · 공동펌프 감독 시연</h2><p>원본 V61의 단계별 감독 기능을 기존 역할 화면에 추가했습니다. 모든 신규 기록은 이 브라우저에만 저장되는 가상 시연입니다. 실제 펌프 제어·승인·정산·기기 간 공유는 수행하지 않습니다.</p>'+
 '<p role="status" aria-live="polite">'+esc(notice)+'</p><h3>감독 기록</h3>'+casesHtml();
 const allowedCases=visibleCases().length>0;
 if(r==='farmer'){
  const existing=requests().filter(x=>x.farmId);
  html+=form('open','기존 급수 요청과 감독 건 연결',selection(existing.map(x=>({id:x.id,label:x.id+' · '+x.farmId+' · '+(x.weekStart||'')})),'requestId','급수 요청')+
    choose('신고 종류','issue',[['물 부족','물 부족'],['지연','지연'],['염수침입','염수침입'],['시설 이상','시설 이상']])+
    field('최초 접수 시각','received','datetime-local')+field('필요 시한','deadline','datetime-local'),'감독 건 생성');
  html+='<p class="portal-hint">실제 처리결과는 위 기존 급수요청 기록에서 확인합니다. 미도달·수질 이의는 기존 신고 화면에 기록하세요. 감독 기록은 이 브라우저 시연용입니다.</p>';
 }
 if(r==='cooperative'){
  html+=form('triage','P0/P1/P2 접수·처리기한 확인',caseSelect()+
    choose('긴급도','priority',[['P0','P0 안전·시설'],['P1','P1 긴급'],['P2','P2 일반']])+
    field('담당 연락 시각','contactAt','datetime-local',false)+field('현장 착수 시각','fieldAt','datetime-local',false)+
    field('운영 결정 시각','decisionAt','datetime-local',false)+field('처리 참고','note','text',false),'접수 검토');
 }
 if(r==='operator'){
  // Keep the workflow discoverable even before any linked request is available.
   html+=form('plan','펌프 · 공급 운영계획 이력',caseSelect()+field('펌프 ID','pump')+
      field('승인 시작','start','datetime-local')+field('승인 종료','end','datetime-local')+field('계획 변경 사유','reason'),'계획 기록');
   html+=form('pump','가동·중단·재개 기록 (실제 제어 없음)',caseSelect()+field('펌프 ID','pump')+
      choose('결정','decision',[['START','가동'],['STOP','실제 중단 기록'],['RESTART','재개'],['UNAVAILABLE','공급 불가']])+
      field('기록 시각','at','datetime-local')+field('사유','reason'),'운영 이력 저장');
   html+=form('safety','염도 · 시설안전 · 재개 검토',caseSelect()+
      field('염도 g/L','salinity','number',false,'min="0" step="any"')+field('비교 기준 g/L','threshold','number',false,'min="0" step="any"')+
      field('수원','waterSource','text',false)+field('위치','location','text',false)+field('측정시각','measuredAt','datetime-local',false)+
      field('측정 출처','source','text',false)+choose('현장 측정 확인','verified',[['NO','미확인'],['YES','시연상 확인']])+
      choose('시설상태','facility',[['UNKNOWN','미확인'],['OK','확인됨'],['LIMIT','운전 제한']])+
      choose('안전 검토','state',[['CAUTION','주의'],['ACTUALLY_STOPPED','중단 기록 확인'],['RESTART_REVIEW','재개 검토'],['RESTART_APPROVED','재개 검토 승인']]),'안전 검토 저장');
  html+=form('awd','AWD 운영 이벤트',farmSelect()+field('작기 ID','seasonId')+
    field('계획 시작','plannedStart','date')+field('계획 종료','plannedEnd','date')+
    field('조치 사유','trigger')+field('측정·근거','measurement','text',false)+
    field('AWD 규칙 버전','ruleVersion','text',true,'value="awd_demo_29_35/v1"')+
    choose('상태','status',[['AWD_PLANNED_DEMO','계획'],['AWD_OPERATOR_CONFIRMED','운영 확인'],['AWD_REVISED','변경']]),'AWD 이벤트 저장');
 }
 if(r==='manager'){
  html+=form('review','독립 운영 이행 검토',caseSelect()+field('검토자','reviewer','text',true,'value="independent-reviewer"'),'검토 기록');
  if(state.formulas.some(f=>f.status==='TESTED'))html+=form('approve','산식 버전 독립 검토',selection(state.formulas.filter(f=>f.status==='TESTED').map(f=>({id:f.id,label:f.name+' v'+f.version})),'formulaId','산식')+
    field('독립 검토자','reviewer','text',true,'value="independent-reviewer"'),'시연상 승인');
 }
 if(r==='platform'){
  html+=form('formula','정산 산식의 별도 버전 등록 (기존 정산 엔진 미변경)',
    field('산식 이름','name','text',true,'pattern="[A-Za-z_][A-Za-z0-9_]*"')+
    field('버전','version')+field('단위검증 수식','expression','text',true,'value="C0 - C1"')+
    field('첫 번째 원본 필드','sourceA','text',true,'value="baselineCosts"')+
    field('두 번째 원본 필드','sourceB','text',true,'value="actualCosts"'),'초안 등록');
  if(state.formulas.length){
   const opts=selection(state.formulas.filter(f=>f.status!=='APPROVED_DEMO').map(f=>({id:f.id,label:f.name+' v'+f.version+' · '+f.status})),'formulaId','산식');
   html+=form('test','샘플·결측·단위 검증',opts+field('C0 샘플 (VND)','C0','number',true,'min="0" step="any"')+
     field('C1 샘플 (VND)','C1','number',true,'min="0" step="any"'),'샘플 검증');
   html+=form('run','승인·시험 산식 시연 실행',selection(state.formulas.filter(f=>['TESTED','APPROVED_DEMO'].includes(f.status)).map(f=>({id:f.id,label:f.name+' v'+f.version})),'formulaId','산식')+
     field('C0 입력','C0','number',true,'min="0" step="any"')+field('C1 입력','C1','number',true,'min="0" step="any"'),'스냅샷 생성');
  }
 }
 if(r==='platform'||r==='manager')html+='<h3>산식 · 스냅샷</h3>'+formulaHtml();
 box.innerHTML=html;
 if(r==='operator'){
   const schedule=document.getElementById('portalScheduleContent');
   if(schedule){
     let addon=document.getElementById('v61AwdSchedule');
     if(!addon){addon=document.createElement('section');addon.id='v61AwdSchedule';addon.className='card';schedule.append(addon);addon.addEventListener('submit',handleSubmit);}
     addon.hidden=false;
     const awdForm=box.querySelector('form[data-v61-action="awd"]')?.closest('details');
     addon.innerHTML='<h3>AWD 운영·변경 이벤트 · 로컬 시연</h3>'+awdHtml();
     if(awdForm){awdForm.open=true;addon.append(awdForm);}
   }
 }
}
function handleSubmit(event){
 const formEl=event.target.closest('form[data-v61-action]');if(!formEl)return;
 event.preventDefault();
 if(cloud()){notice='서버 연결 상태에서는 시연용 변경을 저장할 수 없습니다.';render();return}
 const r=role(),v=Object.fromEntries(new FormData(formEl)),action=formEl.dataset.v61Action;
 try{
  const request=()=>requests().find(x=>x.id===v.requestId);
  const c=()=>findCase(v.caseId);
  const eligible={open:['farmer'],delivery:['farmer'],triage:['cooperative'],plan:['operator'],pump:['operator'],safety:['operator'],awd:['operator'],review:['manager'],approve:['manager'],formula:['platform'],test:['platform'],run:['platform']};
  if(!eligible[action]?.includes(r))throw Error('이 역할에 허용되지 않는 작업입니다.');
  if(action==='open'){
   const item=request();if(!item||!permitted(item))throw Error('기존 담당 급수 요청을 선택하세요.');
   if(state.cases.some(x=>x.id===item.id))throw Error('이미 감독 건이 연결된 요청입니다.');
   storeCase(S.createCase({requestId:item.id,farmId:item.farmId,rmu:item.rmu,issue:v.issue,received:v.received,deadline:v.deadline}));
  }else if(action==='delivery'){const item=c();storeCase(S.delivery(item,v.result))}
  else if(action==='triage'){
   const item=c();
   if(['염수침입','시설 이상'].includes(item.issue)&&v.priority!=='P0')throw Error('염수·시설 안전 신고는 P0 유지가 필요합니다.');
   for(const key of ['contactAt','fieldAt','decisionAt'])if(v[key]&&Date.parse(v[key])<Date.parse(item.received))throw Error('처리시각이 최초 접수 전입니다.');
   storeCase({...item,priority:v.priority,contactAt:v.contactAt||item.contactAt,fieldAt:v.fieldAt||item.fieldAt,
    decisionAt:v.decisionAt||item.decisionAt,events:[...item.events,{type:'TRIAGE',at:new Date().toISOString(),detail:{priority:v.priority,note:v.note}}]});
  }else if(action==='plan'){
   const item=c();storeCase(S.plan(item,{farmId:item.farmId,rmu:item.rmu,pump:v.pump,start:v.start,end:v.end,reason:v.reason}));
  }else if(action==='pump'){
   const item=c();storeCase(S.pump(item,{farmId:item.farmId,rmu:item.rmu,pump:v.pump,decision:v.decision,at:v.at,reason:v.reason}));
  }else if(action==='safety'){
   storeCase(S.safety(c(),{salinity:v.salinity,threshold:v.threshold,waterSource:v.waterSource,location:v.location,
     measuredAt:v.measuredAt,source:v.source,verified:v.verified,facility:v.facility,state:v.state}));
  }else if(action==='awd'){
   const farm=scopedFarms().find(f=>String(f.id)===v.farmId);if(!farm)throw Error('담당 농가를 선택하세요.');
   state.awdEvents.push(S.awdEvent(farm,v));
  }else if(action==='review'){storeCase(S.review(c(),v.reviewer))}
  else if(action==='formula'){
   const draft={name:v.name,version:v.version,expression:v.expression,author:'platform',
      inputSchema:{C0:{unit:'VND',source:v.sourceA},C1:{unit:'VND',source:v.sourceB}},outputUnit:'VND'};
   state.formulas.push(F.register(state.formulas,draft));
  }else if(action==='test'){
   const i=state.formulas.findIndex(f=>f.id===v.formulaId);
   if(i<0)throw Error('산식을 선택하세요.');
   const result=F.testFormula(state.formulas[i],{C0:Number(v.C0),C1:Number(v.C1)});
   state.formulas[i]=result.formula;
  }else if(action==='approve'){
   const i=state.formulas.findIndex(f=>f.id===v.formulaId);if(i<0)throw Error('산식을 선택하세요.');
   state.formulas[i]=F.approve(state.formulas[i],v.reviewer);
  }else if(action==='run'){
   const f=state.formulas.find(f=>f.id===v.formulaId);if(!f)throw Error('산식을 선택하세요.');
   state.runs.push(F.run(f,{C0:Number(v.C0),C1:Number(v.C1)}));
  }
  notice='시연 기록이 저장되었습니다. 실제 급수·펌프·공동정산에는 반영하지 않습니다.';
  save();render();renderLayers();
 }catch(e){notice='기록 보류: '+e.message;render()}
}
function trackPlans(){
 const key=f=>JSON.stringify({rmu:f.rmu,awd:f.awd,crop:f.crop,area:f.area,start:f.start,variety:f.variety,irrigation:f.irrigation});
 const current=new Map(farms().map(f=>[f.id,key(f)]));
 for(const [id,old] of farmSignatures)if(current.has(id)&&current.get(id)!==old){
  state.cases=state.cases.map(c=>c.farmId===id?S.invalidate(c,'FARM_INPUT_CHANGED'):c);
 }
 farmSignatures=current;
 const sig=window.__MEKONG_TEST__?.climateSignature||'';
 if(climateSignature&&sig&&climateSignature!==sig)state.cases=state.cases.map(c=>S.invalidate(c,'CLIMATE_CHANGED'));
 climateSignature=sig;
}
function renderLayers(){
 if(cloud())return;
 const all=visibleCases(),inspection=document.getElementById('atlasInspection'),selected=window.__MEKONG_INTEGRATED__?.selected;
 if(inspection){
  let summary=document.getElementById('v61DemoMapStatus');
  if(!summary){summary=document.createElement('p');summary.id='v61DemoMapStatus';summary.className='v61-map-summary';inspection.insertAdjacentElement('afterend',summary)}
  const zone=selected?.kind==='zone'?selected.id:selected?.kind==='farm'?farms().find(f=>f.id===selected.id)?.rmu:null;
  const matches=all.filter(c=>c.rmu===zone);
  summary.textContent=zone?zone+' · 감독 시연 '+matches.length+'건 · '+(matches.map(S.caseStatus).join(' / ')||'신고 없음')+' · 실제 펌프 연결 없음':'구역을 선택하면 시연 감독 상태를 표시합니다.';
 }
 const table=document.getElementById('calendarTable'),start=document.getElementById('calendarStart')?.value;
 if(!table||!start)return;
 table.querySelectorAll('tr[data-calendar-farm-id]').forEach(row=>{
  const f=farms().find(f=>f.id===row.dataset.calendarFarmId);
  if(!f||!permitted({farmId:f.id,rmu:f.rmu}))return;
  [...row.querySelectorAll('td.week-cell')].forEach((cell,i)=>{
   let b=cell.querySelector('.v61-parity-marker');
   if(!b){b=document.createElement('button');b.type='button';b.className='v61-parity-marker';cell.append(b)}
   const w=window.__MEKONG_TEST__?.computeWeek?.(f,i);
   if(!w){b.hidden=true;return}b.hidden=false;
   const status=S.awdStatus(f,w,state.awdEvents);
   b.textContent='AWD '+(status==='AWD_OFF'?'미적용':status==='AWD_NOT_APPLICABLE'?'비대상':status==='AWD_OPERATOR_CONFIRMED'?'확인':status==='AWD_REVISED'?'변경':'검증대기');
   b.title='시연 운영상태: '+status+' · 계획 취수 '+(Number.isFinite(w.volume)?w.volume+' m³':'N/A')+' · 실제 절수량 N/A';
   b.onclick=()=>window.alert(b.title);
  });
 });
}
function init(){
 const root=document.getElementById('portalBenefitsContent');
 if(!root){window.addEventListener('mekong:portal-dom-ready',init,{once:true});return;}
 if(window.MekongV61Parity)return;
 const style=document.createElement('style');
 style.textContent='#v61ParityPanel .v61-task{margin:10px 0;border:1px solid #c5d4d4;padding:10px;border-radius:7px}#v61ParityPanel .v61-form{margin-top:10px}#v61ParityPanel .v61-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:10px}#v61ParityPanel .v61-fields label{display:grid;gap:4px;font-size:12px}#v61ParityPanel input,#v61ParityPanel select{max-width:100%;min-width:0;padding:6px}#v61ParityPanel .v61-list article{padding:8px 0;border-bottom:1px solid #d8e0df}#v61ParityPanel .v61-list p{line-height:1.6}.v61-parity-marker{display:block;margin:4px auto;border:1px solid #cda46c;border-radius:4px;background:#fff5e9;font-size:10px}.v61-map-summary{margin-top:8px;font-size:12px}';
 document.head.append(style);
 trackPlans();render();renderLayers();
 window.addEventListener('mekong:records-updated',()=>{trackPlans();if(!cloud())save();render();renderLayers()});
 document.addEventListener('click',e=>{if(e.target.closest?.('[data-portal-page],[data-enter-role],[data-switch-role]'))setTimeout(()=>{render();renderLayers()},0)});
 document.addEventListener('change',e=>{if(e.target?.id==='portalRmuSelect'||e.target?.id==='portalFarmSelect')setTimeout(()=>{render();renderLayers()},0)});
 window.MekongV61Parity={snapshot,render,renderLayers};
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();