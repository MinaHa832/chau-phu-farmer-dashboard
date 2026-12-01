'use strict';
/* Incremental subpanel inside the existing home/requests/reports/schedule pages.
 * No new top-level tabs; no localStorage event store; all mutations use /api/cases.
 */
(function(root){
 let data={cases:[],caseNotices:[]},loaded=false,fetching=false,lastError='',lastFetch=0;
 let identity='',generation=0,snapshotRevision=0;
 const pendingCooperativeReviews=new Set();
 const pendingPlatformPublications=new Set();
 const client=()=>root.MekongWorkflowClient;
 const label=value=>root.MekongI18n?.t(value)||value;
 function resetIdentity(){
  const next=client().identity();if(next===identity)return false;
  identity=next;generation++;pendingCooperativeReviews.clear();data={cases:[],caseNotices:[]};loaded=false;fetching=false;lastError='';lastFetch=0;
  pendingPlatformPublications.clear();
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
 const cooperativeCards='[data-risk-cooperative-stage]';
 const cooperativeControls='[data-risk-reason],[data-risk-approved-delay],select';
 const platformPublishForm='form[data-risk-platform-publish]';
 function content(node,html){
  if(rendered.get(node)===html)return;
  const approvalDrafts=new Map([...node.querySelectorAll?.(platformPublishForm)||[]].map(form=>{
   const input=form.elements.reason;
   return [form.dataset.riskPlatformPublish,{reason:input.value,focused:document.activeElement===input,
    start:input.selectionStart,end:input.selectionEnd,error:form.querySelector('[data-risk-platform-error]').dataset.error}];
  }));
  const drafts=new Map();
  for(const card of node.querySelectorAll?.(cooperativeCards)||[]){
   const controls=[...card.querySelectorAll(cooperativeControls)];
   const active=controls.indexOf(document.activeElement);
   const input=controls[active];
   const feedback=card.querySelector('[data-risk-cooperative-error]');
   drafts.set(card.dataset.riskCard,{stage:card.dataset.riskCooperativeStage,
    values:controls.map(field=>field.type==='checkbox'?field.checked:field.value),active,
    start:input?.selectionStart,end:input?.selectionEnd,error:feedback?.textContent||''});
  }
  node.innerHTML=html;rendered.set(node,html);
  for(const form of node.querySelectorAll?.(platformPublishForm)||[]){
   const draft=approvalDrafts.get(form.dataset.riskPlatformPublish);
   if(!draft)continue;
   const input=form.elements.reason;
   input.value=draft.reason;
   platformApprovalError(form,draft.error);
   if(draft.focused){input.focus({preventScroll:true});input.setSelectionRange(draft.start,draft.end);}
  }
  for(const card of node.querySelectorAll?.(cooperativeCards)||[]){
   const draft=drafts.get(card.dataset.riskCard);
   if(draft?.stage!==card.dataset.riskCooperativeStage)continue;
   const controls=[...card.querySelectorAll(cooperativeControls)];
   controls.forEach((field,index)=>{field[field.type==='checkbox'?'checked':'value']=draft.values[index];});
   const feedback=card.querySelector('[data-risk-cooperative-error]');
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
 function field(title,control,{full=false,check=false}={}){
  const text=esc(label(title));
  return check?'<label class="benefit-check">'+control+'<span>'+text+'</span></label>':
   '<label class="benefit-field'+(full?' full':'')+'"><span>'+text+'</span>'+control+'</label>';
 }
 function feasibilityField(name,title,options){
  return field(title,'<select name="'+name+'">'+
   [['UNVERIFIED','UNVERIFIED'],...options].map(([value,text])=>
    '<option value="'+value+'">'+esc(label(text))+'</option>').join('')+'</select>');
 }
 function block(title,content){
  return '<details class="benefit-advanced risk-case-detail"><summary><strong>'+esc(label(title))+'</strong></summary>'+content+'</details>';
 }
 const actions={
  cooperative:{RECEIVED:[['case.triage','신고 접수·긴급도 판정']],
    TRIAGED:[['case.feasibility','시설·공급 가능성 검토 저장']],
    CORRECTIVE_ACTION_REQUIRED:[['case.cooperative.recheck','현장 재검토 요청']],
    RESOLVED:[['case.cooperative.close','사건 종료']]},
  operator:{FEASIBILITY_REVIEW:[['case.operator.decide','운영 결정 기록']],
    OPERATOR_DECISION:[['case.operator.propose','일정 변경안 제출']],
    PLAN_PUBLISHED:[['case.operation.link','기존 가동기록 연결']]},
  platform:{},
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
  return opts.map(([id,title],index)=>
    '<button type="button" class="btn btn-'+(!index&&!id.includes('dispute')?'primary':'secondary')+
    ' btn-small" data-risk-action="'+esc(id)+'" data-risk-case="'+esc(c.caseId)+'"'+
    (pendingCooperativeReviews.has(c.caseId)?' disabled':'')+'>'+esc(label(title))+'</button>').join('');
 }
 const auditTitles=new Map([
  ...Object.values(actions).flatMap(stages=>Object.values(stages).flat()),
  ['case.platform.publish','일정 변경 승인·게시'],
  ['case.create','신고 접수'],['case.notice.issue','앱·종이 변경 고지 새로 발행']
 ]);
 function auditHistory(records){
  const rows=records.map(record=>{
   const action=auditTitles.get(record.action)||record.action;
   return '<tr><td>'+esc(record.at)+'</td><td>'+esc(label(action))+'</td>'+
    '<td>'+esc(label(record.after?.status||'—'))+'</td></tr>';
  }).join('');
  return block('사건 변경·감사 이력',
   '<div class="table-wrap"><table class="portal-schedule-table"><thead><tr>'+
   ['CASE_HISTORY_TIME','CASE_HISTORY_ACTION','WORKFLOW_REVIEW'].map(key=>'<th scope="col">'+esc(label(key))+'</th>').join('')+
   '</tr></thead><tbody>'+rows+'</tbody></table></div>'+
   block('CASE_HISTORY_RAW','<pre class="risk-case-history" data-user-content>'+esc(JSON.stringify(records,null,2))+'</pre>'));
 }
 function scheduleLink(caseId){
  const mode=new URLSearchParams(root.location.search).get('mode');
  const query=new URLSearchParams({page:'schedule'});
  if(['guest','live'].includes(mode))query.set('mode',mode);
  return '<a class="btn btn-secondary btn-small" href="?'+esc(query.toString())+'#workflowCalendar" data-risk-show-schedule="'+esc(caseId)+'">'+
   esc(label('CASE_OPEN_SCHEDULE'))+'</a>';
 }
 function platformApproval(c){
  return '<form class="risk-case-fields" data-risk-platform-publish="'+esc(c.caseId)+'">'+
   field('CASE_APPROVAL_REASON','<small>'+esc(label('CASE_COOPERATIVE_REASON_HINT'))+'</small>'+
    '<input type="text" name="reason" data-risk-reason maxlength="1000">',{full:true})+
   '<div class="benefit-card-actions risk-case-actions"><button type="submit" class="btn btn-primary btn-small" '+
   'data-risk-action="case.platform.publish"'+(pendingPlatformPublications.has(c.caseId)?' disabled':'')+'>'+
   esc(label('일정 변경 승인·게시'))+'</button></div>'+
   '<p class="risk-action-error" data-risk-platform-error role="alert"></p></form>';
 }
 function caseCard(c,who){
  const time=value=>who==='platform'?client().platformScheduleTime(value):value;
  const versions=c.previousPlanning?'<p class="benefit-record-meta">원 계획: '+esc(c.previousPlanning.originalDeliveryAt||'미등록')+
    ' · 계획 버전 '+esc(c.previousPlanning.approvedPlanVersion)+'</p>':'';
  const proposal=c.status==='PLAN_CHANGE_PENDING'?'<div class="benefit-operation-volumes"><span>'+esc(label('WORKFLOW_ORIGINAL'))+' <b>'+
    esc(time(c.previousPlanning?.originalDeliveryAt)||'미등록')+'</b></span><span><strong>'+esc(label('CASE_PROPOSED_TIME'))+'</strong> <b>'+
    esc(time(c.operatorDecision?.proposedDeliveryAt)||label('공급불가·대체조치 검토'))+'</b></span></div>':'';
  const changed=c.planning?'<div class="benefit-operation-volumes"><span>'+esc(label('WORKFLOW_ORIGINAL'))+' <b>'+
     esc(time(c.planning.originalDeliveryAt)||'미등록')+'</b></span><span><strong>게시된 변경 일정:</strong> <b>'+
     esc(time(c.planning.revisedDeliveryAt)||'공급불가·대체조치 검토')+'</b></span></div>'+
     '<p class="benefit-record-meta">승인자 '+esc(c.planning.approvedBy)+' · 게시 '+esc(c.planning.publishedAt)+'</p>'+
     '<p class="benefit-record-meta">'+esc(label('CASE_PUBLISH_REASON'))+' <span data-user-content>'+esc(c.planning.reason)+'</span></p>':'';
  const delivery=c.deliveryReview?'<p class="benefit-record-meta">급수이행: <b>'+esc(label(c.deliveryReview.complianceStatus||'UNVERIFIED'))+
    '</b> · 원인 '+esc(label(c.deliveryReview.failureCause||'CAUSE_UNVERIFIED'))+'</p>':'';
  const safety=c.safetyReview?'<p class="benefit-record-meta">수질/시설 검토: <b>'+esc(label(c.safetyReview.status||'UNVERIFIED'))+
    '</b> · 실제 가동상태 '+esc(label(c.facilityState?.status||'중단·재개 실행기록 없음'))+'</p>':'';
  const salinity=c.caseType==='SALINITY_WARNING'?'<p class="benefit-record-meta">'+esc(label('CASE_REPORTED_SALINITY'))+' '+
    esc(c.fieldSalinity==null?label('UNVERIFIED'):
      [c.fieldSalinity,c.salinityUnit,c.measurementAt,c.measurementLocation,c.measurementSource].filter(x=>x!=null&&x!=='').join(' · '))+'</p>':'';
  const reply=c.farmerReply?'<p class="benefit-record-meta">'+esc(label('CASE_FARMER_REPLY'))+' '+
    esc(label(c.farmerReply.status==='DISPUTED'?'CASE_REPLY_DISPUTED':'CASE_REPLY_CONFIRMED'))+'</p>':'';
  const evidence=who!=='farmer'&&c.operatorDecision?.evidence?
   '<p class="benefit-record-meta">'+esc(label('CASE_OPERATOR_EVIDENCE'))+' <span data-user-content>'+esc(c.operatorDecision.evidence)+'</span></p>':'';
  const notices=noticeFor(c.caseId).map(n=>'<p class="benefit-record-meta">고지 '+esc(n.id)+' · '+esc(label(n.channel==='paper'?'paperChannel':'appChannel'))+' · '+esc(label(({issued:'noticeIssued',delivered:'noticeDelivered',acknowledged:'noticeAcknowledged'})[n.status]||n.status))+' · '+esc(n.createdAt)+'</p>').join('');
  const cooperativeReview=who==='cooperative'&&['RECEIVED','TRIAGED'].includes(c.status);
  const handedOff=who==='cooperative'&&c.status==='FEASIBILITY_REVIEW'&&c.feasibility?.reviewedAt;
  const tone=c.farmerReply?.status==='DISPUTED'?' disputed':c.status==='CLOSED'||c.status==='RESOLVED'?' verified':'';
  const actionButtons=formForRole(c,who);
  const buttons=actionButtons+(who==='platform'&&c.planning?scheduleLink(c.caseId):'');
  const approval=who==='platform'&&c.status==='PLAN_CHANGE_PENDING'?platformApproval(c):'';
  const controls=actionButtons?caseFields(c,who,cooperativeReview,handedOff):'';
  return '<article class="benefit-request-card risk-case-item" data-risk-card="'+esc(c.caseId)+'"'+
   (cooperativeReview?' data-risk-cooperative-stage="'+esc(c.status)+'"':'')+'>'+
   '<div class="benefit-operation-top"><div><h3><strong>'+esc(c.caseId)+'</strong></h3><small>'+
   esc(label(c.caseType))+' · '+esc(c.farmId)+' / '+esc(c.rmu)+'</small></div>'+
   '<span class="benefit-state'+tone+'">'+esc(statusText(c))+'</span></div>'+
   (c.responseDeadline?.overdue?
     '<p role="alert" class="risk-overdue">OVERDUE — 시범 처리목표 경과, 담당자 재확인 필요. 법정 위반 판정 아님.</p>':'')+
   '<p class="benefit-record-meta">접수 '+esc(c.receivedAt)+' · 요청 시각 '+esc(c.requestedDeliveryAt||'미등록')+
    ' · 필요 마감 '+esc(c.requiredByAt||'미등록')+'</p>'+
   (c.linkedRequestId?'<p class="benefit-record-meta">'+esc(label('CASE_LINKED_REQUEST'))+' <span>'+esc(c.linkedRequestId)+'</span></p>':'')+
   '<p data-user-content>'+esc(c.description||'')+'</p>'+salinity+safety+
   '<p class="benefit-record-meta">운영자 결정: '+esc(label(c.operatorDecision?.decision||'확인 대기'))+
    ' · 사유 <span data-user-content>'+esc(c.operatorDecision?.reason||'미등록')+'</span></p>'+
   evidence+versions+proposal+changed+delivery+reply+notices+
   (handedOff?'<p class="risk-handoff" role="status">'+esc(label('CASE_FEASIBILITY_HANDOFF'))+'</p>':'')+
   (controls?'<div class="benefit-operation-fields risk-case-fields">'+controls+'</div>':'')+
   (buttons?'<div class="benefit-card-actions risk-case-actions">'+buttons+'</div>':'')+approval+
   (cooperativeReview?'<p class="risk-action-error" data-risk-cooperative-error role="alert"></p>':'')+
   (who!=='farmer'&&c.history?.length?auditHistory(c.history):'')+'</article>';
 }
 function caseFields(c,who,cooperativeReview,handedOff){
  const fields=[];
  if(!handedOff){
   const reason=who==='farmer'?'회신·이의 사유':'처리 사유·확인 증빙';
   const hint=cooperativeReview?'<small>'+esc(label('CASE_COOPERATIVE_REASON_HINT'))+'</small>':'';
   fields.push(field(reason,hint+'<input type="text" data-risk-reason maxlength="1000" placeholder="'+
    esc(label(who==='farmer'?'확인 내용 또는 이의 사유':'필수 증빙 및 판단 근거'))+'">',{full:true}));
  }
  if(cooperativeReview&&c.status==='RECEIVED')fields.push(
   field('CASE_APPROVED_DELAY','<input type="checkbox" data-risk-approved-delay>',{check:true}),
   '<p class="benefit-record-meta full">'+esc(label('CASE_TRIAGE_NEXT'))+'</p>');
  if(cooperativeReview&&c.status==='TRIAGED')fields.push(
   feasibilityField('connectionStatus','CASE_CONNECTION',[['CONNECTED','CASE_CONNECTED'],['DISCONNECTED','CASE_DISCONNECTED']]),
   feasibilityField('facilityStatus','CASE_FACILITY',[['AVAILABLE','CASE_AVAILABLE'],['UNAVAILABLE','CASE_UNAVAILABLE']]),
   feasibilityField('qualityStatus','CASE_WATER_QUALITY',[['CAUTION','CAUTION'],['RECHECK_REQUIRED','RECHECK_REQUIRED']]));
  if(who==='operator'&&c.status==='FEASIBILITY_REVIEW')fields.push(
   field('운영안','<select data-risk-decision><option value="REDELIVERY">재급수</option><option value="RESCHEDULE">일정 변경</option><option value="CANNOT_SUPPLY">공급 불가</option></select>'),
   field('변경 희망시각','<input data-risk-time type="datetime-local">'),
   field('CASE_OPERATOR_EVIDENCE','<textarea data-risk-evidence maxlength="2000" rows="3"></textarea>',{full:true}),
   '<p class="benefit-record-meta full">'+esc(label('CASE_OPERATOR_CHECKS'))+'</p>');
  if(who==='manager'&&c.status==='DELIVERY_REVIEW')fields.push(field('시정 재확인 예정','<input data-risk-recheck type="datetime-local">'));
  if(who==='manager'&&c.caseType==='SALINITY_WARNING')fields.push(block('수질 독립 검증 입력',
   '<div class="benefit-operation-fields">'+[
    field('현장 염도','<input data-risk-salinity type="number" min="0" step="any" placeholder="측정 전이면 공란">'),
    field('단위','<input data-risk-unit placeholder="예: ppt">'),field('측정 위치','<input data-risk-location>'),
    field('측정 출처','<input data-risk-source>'),field('측정시각','<input data-risk-measured-at type="datetime-local">'),
    field('재배 작물','<input data-risk-crop placeholder="rice">'),
    field('생육단계','<input data-risk-stage placeholder="verified-stage">'),
    field('공식 지역 경보','<input type="checkbox" data-risk-alert>',{check:true}),
    field('현장값과 공식자료 불일치','<input type="checkbox" data-risk-conflict>',{check:true})
   ].join('')+'</div>'));
  if(who==='operator'&&c.caseType==='SALINITY_WARNING')fields.push(block('현장 중단·재개 실행 증빙',
   '<div class="benefit-operation-fields">'+field('중단/재개 시각','<input data-risk-executed-at type="datetime-local">')+
   field('승인 절차 ID','<input data-risk-procedure-id>')+field('재개 조건','<input data-risk-resume-conditions>')+'</div>'));
  if(who==='manager'&&c.facilityState?.status==='ACTUALLY_STOPPED')fields.push(
   field('수질 재측정 확인','<input data-risk-water-retested type="checkbox">',{check:true}),
   field('시설 안전점검 확인','<input data-risk-facility-inspected type="checkbox">',{check:true}),
   field('재측정 염도','<input data-risk-retest-salinity type="number" min="0" step="any">'),
   field('재측정 단위','<input data-risk-retest-unit>'),field('재측정시각','<input data-risk-retest-at type="datetime-local">'));
  return fields.join('');
 }
 function farmerForm(proxy=false){
  const requests=root.MekongBenefit?.getState()?.requests||[];
  const farms=root.MekongCloud?.snapshot?.farms||[];
  const proxyFields=proxy?field('전화·종이 접수 대상 농가','<select name="farmId" required>'+
    farms.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name||f.id)+' · '+esc(f.rmu)+'</option>').join('')+'</select>')+
    field('대리 접수 출처','<select name="sourceChannel"><option value="phone">전화</option><option value="paper">종이</option></select>'):'';
  const title=proxy?'협동조합 대리 신고 접수 [전화·종이]':'물 부족·급수 지연·염수 위험 신고';
  return '<form class="benefit-request-card benefit-request-form" id="'+(proxy?'riskCaseProxyForm':'riskCaseNewForm')+'">'+
    '<div class="risk-form-heading full"><h3>'+esc(label(title))+'</h3>'+
    '<p class="benefit-record-meta">담당 RMU에 접수되며 접수시각은 서버에서 기록됩니다. 신고만으로 공급·중단이 승인되지 않습니다.</p></div>'+
    proxyFields+field('신고 유형','<select name="caseType" required><option value="WATER_SHORTAGE">급수 부족</option>'+
    '<option value="DELIVERY_DELAY">급수 지연</option><option value="SALINITY_WARNING">염수 경고</option></select>')+
    field('기존 급수 요청 연결(선택)','<select name="linkedRequestId"><option value="">연결 안 함</option>'+
    requests.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.id)+' · '+esc(x.weekStart)+'</option>').join('')+'</select>')+
    field('희망 급수시각','<input name="requestedDeliveryAt" type="datetime-local">')+
    field('농업상 필요 마감시각','<input name="requiredByAt" type="datetime-local">')+
    field('현장 내용','<textarea name="description" rows="2" minlength="5" maxlength="1500" required></textarea>',{full:true})+
    field('안전 긴급 현장 확인 요청(우선 연락)','<input type="checkbox" name="emergencyFieldCheckRequested">',{check:true})+
    block('염도 측정자료(없으면 미확인)','<div class="benefit-operation-fields">'+[
     field('염도','<input type="number" name="fieldSalinity" min="0" step="any">'),
     field('단위','<input name="salinityUnit" placeholder="예: ppt">'),
     field('측정시각','<input name="measurementAt" type="datetime-local">'),
     field('측정 위치','<input name="measurementLocation">'),
     field('측정 출처','<input name="measurementSource">')
    ].join('')+'</div>')+
    '<div class="benefit-card-actions full"><button class="btn btn-primary" type="submit">공동 사건으로 신고 접수</button></div></form>';
 }
 function policyForm(){
  return block('지역·작물·생육단계별 수질 비교기준 등록 (법정기준 자동인증 아님)',
   '<form class="benefit-request-form" id="riskPolicyForm">'+
   field('RMU','<select name="serviceAreaId">'+Array.from({length:18},(_,i)=>'RMU-'+String(i+1).padStart(2,'0'))
      .map(r=>'<option value="'+r+'">'+r+'</option>').join('')+'</select>')+
   field('작물','<select name="crop"><option value="rice">벼</option><option value="durian">두리안</option>'+
      '<option value="mango">망고</option><option value="jackfruit">잭프루트</option></select>')+
   field('생육단계','<input name="growthStage" required placeholder="현장 확정 단계">')+
   field('염도 기준값','<input name="salinityThreshold" type="number" required min="0" step="any">')+
   field('단위','<input name="salinityUnit" required placeholder="예: ppt">')+
   field('규정·지침 출처','<input name="source" required minlength="5">')+
   field('원본 근거·검토 이력','<input name="evidence" required minlength="5">',{full:true})+
   '<button type="submit" class="btn btn-secondary">버전으로 기준 등록</button></form>');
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
    content(rootPanel,'<div class="card-top"><h2>급수 위험 신고·처리함</h2></div>'+
      (demo()?'<p>'+esc(label('CASE_APPROVED_ACCOUNT'))+'</p>':
      (lastError?'<p role="alert">'+esc(label(lastError))+'</p>':'')+
      '<div class="benefit-request-queue">'+(who==='farmer'?farmerForm():who==='cooperative'?farmerForm(true):who==='platform'?policyForm():'')+
      (loaded?currentCases().map(c=>caseCard(c,who)).join('')||'<p class="benefit-empty">접수된 사건 없음</p>':'<p class="benefit-empty">서버 사건 기록 확인 중</p>')+'</div>'));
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
   if(reports)content(reports,'<div class="card-top"><h2>급수 불이행·시정 검토</h2></div><div class="benefit-request-queue">'+
     (loaded?currentCases().filter(c=>['DELIVERY_IN_PROGRESS','DELIVERY_REVIEW','CORRECTIVE_ACTION_REQUIRED','RESOLVED'].includes(c.status))
       .map(c=>caseCard(c,who)).join('')||'<p class="benefit-empty">독립 검토 사건 없음</p>':'<p class="benefit-empty">조회 중</p>')+'</div>');
  }
  if(page==='schedule'&&who==='platform')root.MekongWorkflowPanels?.render(page);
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
  const link=event.target.closest('[data-risk-show-schedule]');
  if(link&&role()==='platform'&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){
   event.preventDefault();openPlatformSchedule(link.dataset.riskShowSchedule);return;
  }
  const btn=event.target.closest('[data-risk-action]');if(!btn||btn.closest(platformPublishForm))return;
  event.preventDefault();
  if(resetIdentity()||!client().active()||demo())return;
  const c=currentCases().find(row=>row.caseId===btn.dataset.riskCase);if(!c)return;
  const card=btn.closest('[data-risk-card]'),note=card.querySelector('[data-risk-reason]')?.value?.trim()||'';
  const act=btn.dataset.riskAction,extra={reason:note,evidence:note};
  if(act==='case.triage'||act==='case.feasibility'){
   await saveCooperativeReview(act,c,card,btn,note);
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
 function openPlatformSchedule(caseId){
  root.MekongPortal.navigate('schedule');
  const row=[...document.querySelectorAll('#workflowCalendar [data-calendar-case]')]
   .find(item=>item.dataset.calendarCase===caseId);
  if(row){row.tabIndex=-1;row.focus({preventScroll:true});row.scrollIntoView({block:'nearest'});}
 }
 function platformApprovalError(form,code=''){
  const feedback=form.querySelector('[data-risk-platform-error]');
  feedback.dataset.error=code;feedback.textContent=code?label(code):'';
 }
 async function publishPlatformSchedule(form){
  if(resetIdentity()||!client().active()||role()!=='platform')return;
  const record=currentCases().find(item=>item.caseId===form.dataset.riskPlatformPublish);
  if(record?.status!=='PLAN_CHANGE_PENDING'||pendingPlatformPublications.has(record.caseId))return;
  const input=form.elements.reason,reason=input.value.trim();
  if(Array.from(reason).length<5){platformApprovalError(form,'EVIDENCE_REQUIRED');input.focus();return;}
  const ownGeneration=generation;
  const currentForm=()=>[...document.querySelectorAll(platformPublishForm)]
   .find(item=>item.dataset.riskPlatformPublish===record.caseId);
  pendingPlatformPublications.add(record.caseId);
  form.querySelector('button').disabled=true;platformApprovalError(form);
  try{
   const result=await command('case.platform.publish',record,{reason,
    approvedPlanSourceVersion:String(record.previousPlanning?.approvedPlanVersion??'')});
   if(result.cases.some(item=>item.caseId===record.caseId&&item.planning?.publishedAt)&&activePage()==='requests'){
    openPlatformSchedule(record.caseId);
   }
  }catch(error){
   if(ownGeneration!==generation||error.message==='SESSION_CHANGED')return;
   const current=currentForm();
   if(current)platformApprovalError(current,error.message==='PLAN_CHANGED'?'CASE_APPROVAL_PLAN_CHANGED':error.message);
   if(['VERSION_CONFLICT','INVALID_TRANSITION'].includes(error.message))refresh(true);
  }finally{
   if(ownGeneration===generation){
    pendingPlatformPublications.delete(record.caseId);
    const current=currentForm();
    if(current)current.querySelector('button').disabled=false;
   }
  }
 }
 async function saveCooperativeReview(action,record,card,button,note){
  if(pendingCooperativeReviews.has(record.caseId))return;
  const feedback=card.querySelector('[data-risk-cooperative-error]');
  const input=card.querySelector('[data-risk-reason]');
  if(Array.from(note).length<5){
   feedback.textContent=label('EVIDENCE_REQUIRED');
   input.focus();
   return;
  }

  const extra={reason:note};
  if(action==='case.triage'){
   extra.approvedDelayConfirmed=card.querySelector('[data-risk-approved-delay]').checked;
  }else{
   for(const name of ['connectionStatus','facilityStatus','qualityStatus']){
    extra[name]=card.querySelector('select[name="'+name+'"]').value;
   }
  }
  const started=generation;
  pendingCooperativeReviews.add(record.caseId);
  button.disabled=true;
  feedback.textContent='';
  try{
   await command(action,record,extra);
  }catch(error){
   if(started!==generation||error.message==='SESSION_CHANGED')return;
   const current=[...document.querySelectorAll(cooperativeCards)]
    .find(item=>item.dataset.riskCard===record.caseId&&!item.closest('[hidden]'));
   const target=current?.querySelector('[data-risk-cooperative-error]');
   if(target)target.textContent=label(error.message);
   if(['VERSION_CONFLICT','INVALID_TRANSITION'].includes(error.message))refresh(true);
  }finally{
   if(started===generation){
    pendingCooperativeReviews.delete(record.caseId);
    document.querySelectorAll(cooperativeCards).forEach(item=>{
     if(item.dataset.riskCard===record.caseId)item.querySelector('[data-risk-action]').disabled=false;
    });
   }
  }
 }
 async function onSubmit(event){
  if(demo())return;
  if(event.target.matches(platformPublishForm)){
   event.preventDefault();await publishPlatformSchedule(event.target);return;
  }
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
 root.MekongRiskCasePortal={render,refresh,getSnapshot:()=>{resetIdentity();return data;},platformSchedule:()=>{
  resetIdentity();
  if(role()!=='platform')return null;
  return {cases:loaded?currentCases():null,error:lastError};
 }};
 scheduled();refresh(true);
})(window);
