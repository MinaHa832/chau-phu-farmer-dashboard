'use strict';
/* Incremental subpanel inside the existing home/requests/reports/schedule pages.
 * No new top-level tabs; no localStorage event store; all mutations use /api/cases.
 */
(function(root){
 let data={cases:[],caseNotices:[]},loaded=false,fetching=false,lastError='',lastFetch=0;
 let identity='',generation=0,snapshotRevision=0;
 const pendingFeasibility=new Set();
 const client=()=>root.MekongWorkflowClient;
 const label=value=>root.MekongI18n?.t(value)||value;
 function resetIdentity(){
  const next=client().identity();if(next===identity)return false;
  identity=next;generation++;pendingFeasibility.clear();data={cases:[],caseNotices:[]};loaded=false;fetching=false;lastError='';lastFetch=0;
  for(const id of ['riskCaseRequestsPanel','riskCaseFarmerHome','riskCaseManagerReports','riskCaseScheduleOverlay']){
   const node=document.getElementById(id);if(node){rendered.delete(node);node.replaceChildren();}
  }
  return true;
 }
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const role=()=>root.MekongPortal?.role||'entry';
 const profile=()=>root.MekongCloud?.profile||{};
 const demo=()=>profile()?.demo===true;
 const now=()=>new Date().toISOString();
 function iso(v){const date=v?new Date(v):null;return date&&Number.isFinite(date.getTime())?date.toISOString():null;}
 const currentCases=()=>Array.isArray(data.cases)?data.cases:[];
 const noticeFor=id=>(data.caseNotices||[]).filter(n=>n.caseId===id);
 const rendered=new WeakMap();
 const feasibilityCards='[data-risk-stage="TRIAGED"]';
 const feasibilityControls='[data-risk-reason],select[name="connectionStatus"],select[name="facilityStatus"],select[name="qualityStatus"]';
 function content(node,html){
  if(rendered.get(node)===html)return;
  const drafts=new Map();
  for(const card of node.querySelectorAll?.(feasibilityCards)||[]){
   const controls=[...card.querySelectorAll(feasibilityControls)];
   const active=controls.indexOf(document.activeElement);
   const input=controls[active];
   const feedback=card.querySelector('[data-feasibility-error]');
   drafts.set(card.dataset.riskCard,{values:controls.map(field=>field.value),active,
    start:input?.selectionStart,end:input?.selectionEnd,error:feedback?.textContent||''});
  }
  node.innerHTML=html;rendered.set(node,html);
  for(const card of node.querySelectorAll?.(feasibilityCards)||[]){
   const draft=drafts.get(card.dataset.riskCard);
   if(!draft)continue;
   const controls=[...card.querySelectorAll(feasibilityControls)];
   controls.forEach((field,index)=>{if(index<draft.values.length)field.value=draft.values[index];});
   const feedback=card.querySelector('[data-feasibility-error]');
   if(feedback)feedback.textContent=draft.error;
   const input=controls[draft.active];
   if(input){
    input.focus({preventScroll:true});
    if(draft.start!=null)input.setSelectionRange(draft.start,draft.end);
   }
  }
 }
 function section(parent,id){
  if(!parent)return null;
  let el=parent.querySelector('#'+id);
  if(!el){el=document.createElement('section');el.id=id;el.className='card';el.setAttribute('aria-label','급수 위험 신고 처리');parent.append(el);}
  return el;
 }
 function statusText(c){return label(c.priority)+' · '+label(c.status);}
 function feasibilityField(name,title,options){
  return '<label>'+esc(label(title))+'<select name="'+name+'">'+
   [['UNVERIFIED','UNVERIFIED'],...options].map(([value,text])=>
    '<option value="'+value+'">'+esc(label(text))+'</option>').join('')+'</select></label>';
 }
 const actions={
  cooperative:{RECEIVED:[['case.triage','신고 접수·긴급도 판정']],
    TRIAGED:[['case.feasibility','시설·공급 가능성 검토 저장']],
    CORRECTIVE_ACTION_REQUIRED:[['case.cooperative.recheck','현장 재검토 요청']],
    RESOLVED:[['case.cooperative.close','사건 종료']]},
  operator:{FEASIBILITY_REVIEW:[['case.operator.decide','운영 결정 기록']],
    OPERATOR_DECISION:[['case.operator.propose','일정 변경안 제출']],
    PLAN_PUBLISHED:[['case.operation.link','기존 가동기록 연결']]},
  platform:{PLAN_CHANGE_PENDING:[['case.platform.publish','일정 변경 승인·게시']]},
  manager:{DELIVERY_IN_PROGRESS:[['case.manager.review','독립 급수이행 검토']],
    DELIVERY_REVIEW:[['case.manager.corrective','시정·재측정 요청'],['case.manager.resolve','해결 확인']]},
  farmer:{PLAN_PUBLISHED:[['case.farmer.confirm','변경 안내 확인'],['case.farmer.dispute','이의제기']],
    DELIVERY_REVIEW:[['case.farmer.confirm','급수 결과 확인'],['case.farmer.dispute','급수 결과 이의제기']],
    RESOLVED:[['case.farmer.confirm','해결 결과 확인'],['case.farmer.dispute','이의제기']]}
 };
 function formForRole(c,who){
  const operations=actions[who]?.[c.status]||[];
  const notices=who==='cooperative'||who==='platform' ?[['case.notice.issue','앱·종이 변경 고지 새로 발행']]:[];
  const opts=operations.concat(c.planning&&['PLAN_PUBLISHED','DELIVERY_IN_PROGRESS','DELIVERY_REVIEW','CORRECTIVE_ACTION_REQUIRED','RESOLVED'].includes(c.status)?notices:[]);
  if(who==='manager'&&c.caseType==='SALINITY_WARNING'&&c.status!=='CLOSED')
   opts.push(['case.manager.safety','현장 염도·시설안전 독립 검증']);
  if(who==='manager'&&c.facilityState?.status==='ACTUALLY_STOPPED')
   opts.push(['case.manager.safety.resumeReview','재측정·시설검사 후 재개 검토']);
  if(who==='operator'&&c.safetyReview?.status==='INTAKE_HOLD_RECOMMENDED'&&
     c.facilityState?.status!=='ACTUALLY_STOPPED'&&c.facilityState?.status!=='ACTUALLY_RESUMED')
   opts.push(['case.operator.safety.stop','운영권자 실제 중단 기록']);
  if(who==='operator'&&c.facilityState?.status==='ACTUALLY_STOPPED'&&
    c.facilityState?.resumeStatus==='RESUME_REVIEW_READY')
   opts.push(['case.operator.safety.resume','운영권자 실제 재개 기록']);
  return opts.map(([id,label])=>
    '<button type="button" class="btn btn-secondary btn-small" data-risk-action="'+esc(id)+'" data-risk-case="'+esc(c.caseId)+'"'+
    (id==='case.feasibility'&&pendingFeasibility.has(c.caseId)?' disabled':'')+'>'+esc(label)+'</button>').join('');
 }
 function caseCard(c,who){
  const versions=c.previousPlanning?'<p>원 계획: '+esc(c.previousPlanning.originalDeliveryAt||'미등록')+
    ' · 계획 버전 '+esc(c.previousPlanning.approvedPlanVersion)+'</p>':'';
  const proposal=c.status==='PLAN_CHANGE_PENDING'?'<p><b>'+esc(label('CASE_PROPOSED_TIME'))+'</b> '+
    esc(c.operatorDecision?.proposedDeliveryAt||label('공급불가·대체조치 검토'))+'</p>':'';
  const changed=c.planning?'<p><b>게시된 변경 일정:</b> '+esc(c.planning.revisedDeliveryAt||'공급불가·대체조치 검토')+
     ' · 승인자 '+esc(c.planning.approvedBy)+' · 게시 '+esc(c.planning.publishedAt)+'</p>'+
     '<p>'+esc(label('CASE_PUBLISH_REASON'))+' <span data-user-content>'+esc(c.planning.reason)+'</span></p>':'';
  const delivery=c.deliveryReview?'<p>급수이행: <b>'+esc(label(c.deliveryReview.complianceStatus||'UNVERIFIED'))+
    '</b> · 원인 '+esc(label(c.deliveryReview.failureCause||'CAUSE_UNVERIFIED'))+'</p>':'';
  const safety=c.safetyReview?'<p>수질/시설 검토: <b>'+esc(label(c.safetyReview.status||'UNVERIFIED'))+
    '</b> · 실제 가동상태 '+esc(label(c.facilityState?.status||'중단·재개 실행기록 없음'))+'</p>':'';
  const salinity=c.caseType==='SALINITY_WARNING'?'<p>'+esc(label('CASE_REPORTED_SALINITY'))+' '+
    esc(c.fieldSalinity==null?label('UNVERIFIED'):
      [c.fieldSalinity,c.salinityUnit,c.measurementAt,c.measurementLocation,c.measurementSource].filter(x=>x!=null&&x!=='').join(' · '))+'</p>':'';
  const reply=c.farmerReply?'<p>'+esc(label('CASE_FARMER_REPLY'))+' '+
    esc(label(c.farmerReply.status==='DISPUTED'?'CASE_REPLY_DISPUTED':'CASE_REPLY_CONFIRMED'))+'</p>':'';
  const evidence=who!=='farmer'&&c.operatorDecision?.evidence?
   '<p>'+esc(label('CASE_OPERATOR_EVIDENCE'))+' <span data-user-content>'+esc(c.operatorDecision.evidence)+'</span></p>':'';
  const notices=noticeFor(c.caseId).map(n=>'<p>고지 '+esc(n.id)+' · '+esc(label(n.channel==='paper'?'paperChannel':'appChannel'))+' · '+esc(label(({issued:'noticeIssued',delivered:'noticeDelivered',acknowledged:'noticeAcknowledged'})[n.status]||n.status))+' · '+esc(n.createdAt)+'</p>').join('');
  const history=who==='farmer'?'':'<details><summary>사건 변경·감사 이력</summary><pre class="risk-case-history" data-user-content>'+esc(JSON.stringify(c.history||[],null,2))+'</pre></details>';
  const editingFeasibility=who==='cooperative'&&c.status==='TRIAGED';
  const handedOff=who==='cooperative'&&c.status==='FEASIBILITY_REVIEW'&&c.feasibility?.reviewedAt;
  return '<article class="risk-case-item" data-risk-card="'+esc(c.caseId)+'"'+
   (editingFeasibility?' data-risk-stage="TRIAGED"':'')+'><h3>'+esc(c.caseId)+'</h3>'+
   '<p><b>'+esc(statusText(c))+'</b> · '+esc(label(c.caseType))+' · '+esc(c.farmId)+' / '+esc(c.rmu)+'</p>'+
   (c.responseDeadline?.overdue?
     '<p role="alert" class="risk-overdue">OVERDUE — 시범 처리목표 경과, 담당자 재확인 필요. 법정 위반 판정 아님.</p>':'')+
   '<p>접수 '+esc(c.receivedAt)+' · 요청 시각 '+esc(c.requestedDeliveryAt||'미등록')+
    ' · 필요 마감 '+esc(c.requiredByAt||'미등록')+'</p>'+
   (c.linkedRequestId?'<p>'+esc(label('CASE_LINKED_REQUEST'))+' <span>'+esc(c.linkedRequestId)+'</span></p>':'')+
   '<p data-user-content>'+esc(c.description||'')+'</p>'+salinity+safety+
   '<p>운영자 결정: '+esc(label(c.operatorDecision?.decision||'확인 대기'))+
    ' · 사유 <span data-user-content>'+esc(c.operatorDecision?.reason||'미등록')+'</span></p>'+
    evidence+versions+proposal+changed+delivery+reply+notices+history+
   (handedOff?'<p class="risk-handoff" role="status">'+esc(label('CASE_FEASIBILITY_HANDOFF'))+'</p>':'')+
   (who==='farmer'||handedOff?'':'<label>처리 사유·확인 증빙'+
    (editingFeasibility?' <small>'+esc(label('CASE_FEASIBILITY_REASON_HINT'))+'</small>':'')+
    '<input type="text" data-risk-reason maxlength="1000" placeholder="필수 증빙 및 판단 근거"></label>')+
   (who==='cooperative'&&c.status==='RECEIVED'?
    '<label><input type="checkbox" data-risk-approved-delay>'+esc(label('CASE_APPROVED_DELAY'))+'</label>':'')+
   (editingFeasibility?
    feasibilityField('connectionStatus','CASE_CONNECTION',[
     ['CONNECTED','CASE_CONNECTED'],['DISCONNECTED','CASE_DISCONNECTED']])+
    feasibilityField('facilityStatus','CASE_FACILITY',[
     ['AVAILABLE','CASE_AVAILABLE'],['UNAVAILABLE','CASE_UNAVAILABLE']])+
    feasibilityField('qualityStatus','CASE_WATER_QUALITY',[
     ['CAUTION','CAUTION'],['RECHECK_REQUIRED','RECHECK_REQUIRED']]):'')+
   (who==='operator'&&c.status==='FEASIBILITY_REVIEW'?
    '<label>운영안<select data-risk-decision><option value="REDELIVERY">재급수</option><option value="RESCHEDULE">일정 변경</option><option value="CANNOT_SUPPLY">공급 불가</option></select></label>'+
    '<label>변경 희망시각<input data-risk-time type="datetime-local"></label>'+
    '<label>'+esc(label('CASE_OPERATOR_EVIDENCE'))+'<textarea data-risk-evidence maxlength="2000" rows="3"></textarea></label>'+
    '<p>'+esc(label('CASE_OPERATOR_CHECKS'))+'</p>':'')+
   (who==='manager'&&c.status==='DELIVERY_REVIEW'?
    '<label>시정 재확인 예정<input data-risk-recheck type="datetime-local"></label>':'')+
   (who==='manager'&&c.caseType==='SALINITY_WARNING'?
     '<details><summary>수질 독립 검증 입력</summary>'+
      '<label>현장 염도<input data-risk-salinity type="number" min="0" step="any" placeholder="측정 전이면 공란"></label>'+
      '<label>단위<input data-risk-unit placeholder="예: ppt"></label>'+
      '<label>측정 위치<input data-risk-location></label>'+
      '<label>측정 출처<input data-risk-source></label>'+
      '<label>측정시각<input data-risk-measured-at type="datetime-local"></label>'+
      '<label>재배 작물<input data-risk-crop placeholder="rice"></label>'+
      '<label>생육단계<input data-risk-stage placeholder="verified-stage"></label>'+
      '<label><input type="checkbox" data-risk-alert>공식 지역 경보</label>'+
      '<label><input type="checkbox" data-risk-conflict>현장값과 공식자료 불일치</label></details>':'')+
   (who==='operator'&&c.caseType==='SALINITY_WARNING'?
      '<details><summary>현장 중단·재개 실행 증빙</summary>'+
      '<label>중단/재개 시각<input data-risk-executed-at type="datetime-local"></label>'+
      '<label>승인 절차 ID<input data-risk-procedure-id></label>'+
      '<label>재개 조건<input data-risk-resume-conditions></label></details>':'')+
   (who==='manager'&&c.facilityState?.status==='ACTUALLY_STOPPED'?
      '<label><input data-risk-water-retested type="checkbox">수질 재측정 확인</label>'+
      '<label><input data-risk-facility-inspected type="checkbox">시설 안전점검 확인</label>'+
      '<label>재측정 염도<input data-risk-retest-salinity type="number" min="0" step="any"></label>'+
      '<label>재측정 단위<input data-risk-retest-unit></label>'+
      '<label>재측정시각<input data-risk-retest-at type="datetime-local"></label>':'')+
   (who==='farmer'?
    '<label>회신·이의 사유<input data-risk-reason type="text" maxlength="1000" placeholder="확인 내용 또는 이의 사유"></label>':'')+
   '<div class="risk-case-actions">'+formForRole(c,who)+'</div>'+
   (editingFeasibility?'<p class="risk-action-error" data-feasibility-error role="alert"></p>':'')+'</article>';
 }
 function farmerForm(){
  const requests=root.MekongBenefit?.getState()?.requests||[];
  return '<form id="riskCaseNewForm"><h3>물 부족·급수 지연·염수 위험 신고</h3>'+
    '<p>담당 RMU에 접수되며 접수시각은 서버에서 기록됩니다. 신고만으로 공급·중단이 승인되지 않습니다.</p>'+
    '<label>신고 유형<select name="caseType" required><option value="WATER_SHORTAGE">급수 부족</option>'+
    '<option value="DELIVERY_DELAY">급수 지연</option><option value="SALINITY_WARNING">염수 경고</option></select></label>'+
    '<label>기존 급수 요청 연결(선택)<select name="linkedRequestId"><option value="">연결 안 함</option>'+
    requests.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.id)+' · '+esc(x.weekStart)+'</option>').join('')+
    '</select></label>'+
    '<label>희망 급수시각<input name="requestedDeliveryAt" type="datetime-local"></label>'+
    '<label>농업상 필요 마감시각<input name="requiredByAt" type="datetime-local"></label>'+
    '<label>현장 내용<textarea name="description" rows="2" minlength="5" maxlength="1500" required></textarea></label>'+
    '<label><input type="checkbox" name="emergencyFieldCheckRequested"> 안전 긴급 현장 확인 요청(우선 연락)</label>'+
    '<details><summary>염도 측정자료(없으면 미확인)</summary>'+
    '<label>염도<input type="number" name="fieldSalinity" min="0" step="any"></label>'+
    '<label>단위<input name="salinityUnit" placeholder="예: ppt"></label>'+
    '<label>측정시각<input name="measurementAt" type="datetime-local"></label>'+
    '<label>측정 위치<input name="measurementLocation"></label>'+
    '<label>측정 출처<input name="measurementSource"></label></details>'+
    '<button class="btn btn-primary" type="submit">공동 사건으로 신고 접수</button></form>';
 }
 function policyForm(){
  return '<details><summary>지역·작물·생육단계별 수질 비교기준 등록 (법정기준 자동인증 아님)</summary>'+
   '<form id="riskPolicyForm"><label>RMU<select name="serviceAreaId">'+
    Array.from({length:18},(_,i)=>'RMU-'+String(i+1).padStart(2,'0'))
      .map(r=>'<option value="'+r+'">'+r+'</option>').join('')+'</select></label>'+
   '<label>작물<select name="crop"><option value="rice">벼</option>'+
   '<option value="durian">두리안</option><option value="mango">망고</option>'+
   '<option value="jackfruit">잭프루트</option></select></label>'+
   '<label>생육단계<input name="growthStage" required placeholder="현장 확정 단계"></label>'+
   '<label>염도 기준값<input name="salinityThreshold" type="number" required min="0" step="any"></label>'+
   '<label>단위<input name="salinityUnit" required placeholder="예: ppt"></label>'+
   '<label>규정·지침 출처<input name="source" required minlength="5"></label>'+
   '<label>원본 근거·검토 이력<input name="evidence" required minlength="5"></label>'+
   '<button type="submit" class="btn btn-secondary">버전으로 기준 등록</button></form></details>';
 }
 function proxyForm(){
  const farms=root.MekongCloud?.snapshot?.farms||[];
  const farmPicker='<label>전화·종이 접수 대상 농가<select name="farmId" required>'+
    farms.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name||f.id)+' · '+esc(f.rmu)+'</option>').join('')+
    '</select></label><label>대리 접수 출처<select name="sourceChannel">'+
    '<option value="phone">전화</option><option value="paper">종이</option></select></label>';
  return farmerForm().replace('id="riskCaseNewForm"','id="riskCaseProxyForm"')
    .replace('<h3>물 부족·급수 지연·염수 위험 신고</h3>',
      '<h3>협동조합 대리 신고 접수 [전화·종이]</h3>'+farmPicker);
 }
 function activePage(){return document.body.dataset.portalPage||'';}
 function render(page=activePage()){
  if(!document.body)return;
  const changed=resetIdentity();
  if(!client().active())return;
  if(changed)refresh(true);
  const who=role(),parent=document.getElementById('portalRequestsContent');
  const rootPanel=section(parent,'riskCaseRequestsPanel');
  if(rootPanel){
   rootPanel.hidden=page!=='requests';
   if(page==='requests'){
    content(rootPanel,'<h2>급수 위험 신고·처리함</h2>'+
      '<p>단일 caseId · 공용 서버기록 · 원 급수요청은 linkedRequestId로만 연결</p>'+
      (demo()?'<p>'+esc(label('CASE_APPROVED_ACCOUNT'))+'</p>':
      (lastError?'<p role="alert">'+esc(label(lastError))+'</p>':'')+
      (who==='farmer'?farmerForm():who==='cooperative'?proxyForm():who==='platform'?policyForm():'')+
      (loaded?currentCases().map(c=>caseCard(c,who)).join('')||'<p>접수된 사건 없음</p>':'<p>서버 사건 기록 확인 중</p>')));
   }
  }
  if(page==='home'&&who==='farmer'){
   const home=section(document.getElementById('portalHomeContent'),'riskCaseFarmerHome');
   if(home)content(home,'<h2>내 신고 처리 결과</h2>'+
     (loaded?currentCases().slice(0,5).map(c=>'<p><b>'+esc(c.caseId)+'</b> · '+esc(statusText(c))+
       ' · '+esc(label(c.operatorDecision?.decision||'운영자 확인 대기'))+'</p>').join('')||'<p>신고 없음</p>':'<p>조회 중</p>'));
  }
  if(page==='reports'&&who==='manager'){
   const reports=section(document.getElementById('portalReportsContent'),'riskCaseManagerReports');
   if(reports)content(reports,'<h2>급수 불이행·시정 검토</h2>'+
     (loaded?currentCases().filter(c=>['DELIVERY_IN_PROGRESS','DELIVERY_REVIEW','CORRECTIVE_ACTION_REQUIRED','RESOLVED'].includes(c.status))
       .map(c=>caseCard(c,who)).join('')||'<p>독립 검토 사건 없음</p>':'<p>조회 중</p>'));
  }
  // The schedule uses /api/workflow → existing case-delivery-bridge, not a second overlay implementation.
 }
 async function api(method='GET',payload=null){
  return client().api('/api/cases',method,payload);
 }
 async function refresh(force=false){
  resetIdentity();
  if(!client().active()||fetching)return;
  if(!force&&Date.now()-lastFetch<3500)return;
  const ownGeneration=generation,ownRevision=snapshotRevision;
  fetching=true;
  try{
   const next=await api();if(ownGeneration!==generation||ownRevision!==snapshotRevision)return;
   const changed=!loaded||lastError||JSON.stringify(data)!==JSON.stringify(next);
   data=next;loaded=true;lastError='';lastFetch=Date.now();if(changed)render();
  }
  catch(err){if(ownGeneration===generation&&ownRevision===snapshotRevision&&err.message!=='SESSION_CHANGED'){lastError=err.message;render();}}
  finally{if(ownGeneration===generation)fetching=false;}
 }
 async function command(action,c,extra={}){
  const payload={caseId:c.caseId,...extra};
  const safety=['case.manager.safety','case.operator.safety.stop',
    'case.manager.safety.resumeReview','case.operator.safety.resume'].includes(action);
  const result=await api('POST',{action,
    expectedVersion:safety?(c._safetyVersion??0):(c._version??0),data:payload});
  snapshotRevision++;data=result;loaded=true;lastError='';render();
  // Case notices use the existing shared notices store. Refresh it immediately,
  // rather than leaving the notice screen empty until the next background poll.
  if(action==='case.notice.issue')await root.MekongCloud.refresh({force:true});
  root.dispatchEvent(new CustomEvent('mekong:records-updated'));
  return result;
 }
 async function onClick(event){
  const btn=event.target.closest('[data-risk-action]');if(!btn)return;
  event.preventDefault();
  if(resetIdentity()||!client().active()||demo())return;
  const c=currentCases().find(row=>row.caseId===btn.dataset.riskCase);if(!c)return;
  const card=btn.closest('[data-risk-card]'),note=card.querySelector('[data-risk-reason]')?.value?.trim()||'';
  const act=btn.dataset.riskAction,extra={reason:note,evidence:note};
  if(act==='case.triage')extra.approvedDelayConfirmed=card.querySelector('[data-risk-approved-delay]')?.checked===true;
  if(act==='case.feasibility'){
   await saveFeasibility(c,card,btn,note);
   return;
  }
  if(act==='case.operator.decide')Object.assign(extra,{decision:card.querySelector('[data-risk-decision]').value,
    proposedDeliveryAt:iso(card.querySelector('[data-risk-time]').value),
    evidence:card.querySelector('[data-risk-evidence]').value.trim()});
  if(act==='case.operator.propose'){
   const weeks=root.MekongCloud?.snapshot?.planning?.plan?.weeks||[];
   const requests=root.MekongBenefit?.getState()?.requests||[];
   const linked=requests.find(x=>x.id===c.linkedRequestId);
   const date=(c.requestedDeliveryAt||c.requiredByAt||'').slice(0,10);
   const possible=weeks.filter(w=>w.rows?.some(r=>r.farmId===c.farmId));
   const week=possible.find(w=>w.startDate===linked?.weekStart)||
     possible.find(w=>w.startDate<=date&&
       new Date(w.startDate+'T00:00:00Z').getTime()+7*86400000>
       new Date(date+'T00:00:00Z').getTime());
   if(!week){lastError='대상 농가와 신고일에 대응하는 게시 주차가 없습니다.';render();return;}
   Object.assign(extra,{weekStart:week.startDate,
     expectedPublishedPlanVersion:root.MekongCloud?.snapshot?.planning?._version});
  }
  if(act==='case.platform.publish')Object.assign(extra,{approvedPlanSourceVersion:String(c.previousPlanning?.approvedPlanVersion??'')});
  if(act==='case.manager.corrective')extra.recheckAt=iso(card.querySelector('[data-risk-recheck]')?.value||'');
  if(act==='case.manager.safety')Object.assign(extra,{
    fieldSalinity:card.querySelector('[data-risk-salinity]')?.value===''?null:
      Number(card.querySelector('[data-risk-salinity]')?.value),
    salinityUnit:card.querySelector('[data-risk-unit]')?.value?.trim()||null,
    measurementLocation:card.querySelector('[data-risk-location]')?.value?.trim()||null,
    measurementSource:card.querySelector('[data-risk-source]')?.value?.trim()||null,
    measurementAt:iso(card.querySelector('[data-risk-measured-at]')?.value||''),
    crop:card.querySelector('[data-risk-crop]')?.value?.trim()||null,
    growthStage:card.querySelector('[data-risk-stage]')?.value?.trim()||null,
    officialRegionalAlert:card.querySelector('[data-risk-alert]')?.checked===true,
    officialConflictReported:card.querySelector('[data-risk-conflict]')?.checked===true});
  if(act==='case.operator.safety.stop')Object.assign(extra,{
    actualStoppedAt:iso(card.querySelector('[data-risk-executed-at]')?.value||''),
    approvedProcedureId:card.querySelector('[data-risk-procedure-id]')?.value||'',
    resumeConditions:card.querySelector('[data-risk-resume-conditions]')?.value||''});
  if(act==='case.operator.safety.resume')Object.assign(extra,{
    actualResumedAt:iso(card.querySelector('[data-risk-executed-at]')?.value||'')});
  if(act==='case.manager.safety.resumeReview')Object.assign(extra,{
    waterRetested:card.querySelector('[data-risk-water-retested]')?.checked===true,
    facilityInspected:card.querySelector('[data-risk-facility-inspected]')?.checked===true,
    retestSalinity:card.querySelector('[data-risk-retest-salinity]')?.value===''?null:
      Number(card.querySelector('[data-risk-retest-salinity]')?.value),
    retestSalinityUnit:card.querySelector('[data-risk-retest-unit]')?.value||null,
    retestAt:iso(card.querySelector('[data-risk-retest-at]')?.value||''),
    retestEvidence:note,facilityEvidence:note});
  if(act==='case.notice.issue')extra.channel=(root.MekongCloud?.snapshot?.deliveryPreferences||[])
    .find(x=>x.farmId===c.farmId)?.channel||'app';
  btn.disabled=true;
  try{await command(act,c,extra);}catch(error){lastError=error.message;render();}
  finally{btn.disabled=false;}
 }
 async function saveFeasibility(record,card,button,note){
  if(pendingFeasibility.has(record.caseId))return;
  const feedback=card.querySelector('[data-feasibility-error]');
  const input=card.querySelector('[data-risk-reason]');
  if(Array.from(note).length<5){
   feedback.textContent=label('EVIDENCE_REQUIRED');
   input.focus();
   return;
  }

  const extra={reason:note};
  for(const name of ['connectionStatus','facilityStatus','qualityStatus']){
   extra[name]=card.querySelector('select[name="'+name+'"]')?.value||'UNVERIFIED';
  }
  const started=generation;
  pendingFeasibility.add(record.caseId);
  button.disabled=true;
  feedback.textContent='';
  try{
   await command('case.feasibility',record,extra);
  }catch(error){
   if(started!==generation||error.message==='SESSION_CHANGED')return;
   const current=[...document.querySelectorAll(feasibilityCards)]
    .find(item=>item.dataset.riskCard===record.caseId&&!item.closest('[hidden]'));
   const target=current?.querySelector('[data-feasibility-error]');
   if(target)target.textContent=label(error.message);
   if(['VERSION_CONFLICT','INVALID_TRANSITION'].includes(error.message))refresh(true);
  }finally{
   if(started===generation){
    pendingFeasibility.delete(record.caseId);
    document.querySelectorAll('[data-risk-action="case.feasibility"]').forEach(control=>{
     if(control.dataset.riskCase===record.caseId)control.disabled=false;
    });
   }
  }
 }
 async function onSubmit(event){
  if(demo())return;
  if(event.target.id==='riskPolicyForm'){
   event.preventDefault();const form=event.target,button=form.querySelector('[type="submit"]');
   const f=Object.fromEntries(new FormData(form));
   const current=(data.riskPolicies||[]).find(row=>row.serviceAreaId===f.serviceAreaId&&
      row.crop===f.crop&&row.growthStage===f.growthStage);
   const payload={serviceAreaId:f.serviceAreaId,crop:f.crop,growthStage:f.growthStage,
    salinityUnit:f.salinityUnit,salinityThreshold:Number(f.salinityThreshold),
    source:f.source,evidence:f.evidence,demo:false};
   button.disabled=true;
   try{data=await api('POST',{action:'case.policy.publish',
     expectedVersion:current?._version||0,data:payload});loaded=true;lastError='';render();}
   catch(error){lastError=error.message;render();}
   finally{button.disabled=false;}return;
  }
  if(!['riskCaseNewForm','riskCaseProxyForm'].includes(event.target.id))return;
  event.preventDefault();const form=event.target,submit=form.querySelector('[type=submit]');
  const fields=Object.fromEntries(new FormData(form));
  const payload={
   caseId:'CASE-'+crypto.randomUUID(),caseType:fields.caseType,description:fields.description,
   ...(event.target.id==='riskCaseProxyForm'?{farmId:fields.farmId,sourceChannel:fields.sourceChannel}:{ }),
   linkedRequestId:fields.linkedRequestId||null,requestedDeliveryAt:iso(fields.requestedDeliveryAt),
   requiredByAt:iso(fields.requiredByAt),
   emergencyFieldCheckRequested:!!fields.emergencyFieldCheckRequested,
   fieldSalinity:fields.fieldSalinity===''?null:Number(fields.fieldSalinity),
   salinityUnit:fields.salinityUnit||null,
   measurementAt:iso(fields.measurementAt),measurementLocation:fields.measurementLocation||null,
   measurementSource:fields.measurementSource||null,evidenceIds:[]
  };
  submit.disabled=true;
  try{const result=await api('POST',{action:'case.create',expectedVersion:0,data:payload});
    snapshotRevision++;data=result;loaded=true;lastError='';render();}
  catch(error){lastError=error.message;render();}
  finally{submit.disabled=false;}
 }
 let renderScheduled=false;
 function scheduled(){if(renderScheduled)return;renderScheduled=true;requestAnimationFrame(()=>{renderScheduled=false;render();});}
 document.addEventListener('click',onClick);
 document.addEventListener('submit',onSubmit);
 root.addEventListener('mekong:records-updated',()=>{scheduled();refresh();});
 root.addEventListener('focus',()=>refresh(true));
 root.addEventListener('mekong:language-changed',()=>render());
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true);});
 setInterval(()=>{if(!document.hidden)refresh();},15000);
 root.MekongRiskCasePortal={render,refresh,getSnapshot:()=>{resetIdentity();return data;}};
 scheduled();refresh(true);
})(window);
