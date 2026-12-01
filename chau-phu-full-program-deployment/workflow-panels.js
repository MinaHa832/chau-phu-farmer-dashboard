'use strict';
// Additive UI for existing delivery RPCs, published schedule overlays and quality gates.
// Server roles, optimistic versions and existing adjudicators remain authoritative.
(function(root){
 if(!document.querySelector('link[data-workflow-style]')){
  const css=document.createElement('link');css.rel='stylesheet';css.href='./workflow-panels.css';css.dataset.workflowStyle='true';document.head.append(css);
 }
 const $=id=>document.getElementById(id),client=root.MekongWorkflowClient;
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const t=v=>esc(client.text(v)),role=()=>root.MekongPortal?.role;
 const renderedCalendars=new WeakMap();
 let identity='',generation=0,loading=false,refreshAgain=false,lastFetch=0,data=null,error='',calendarError='',saved=false,pending=false;
 function reset(){
  const next=client.identity();if(next===identity)return;
  identity=next;generation++;loading=false;refreshAgain=false;lastFetch=0;data=null;error='';calendarError='';saved=false;pending=false;
  for(const id of ['workflowDeliveryPanel','workflowBenefitGate','workflowCalendar'])$(id)?.remove();
 }
 function panel(parent,id){
  if(!parent)return null;let n=$(id);if(!n){n=document.createElement('section');n.id=id;n.className='card';parent.append(n);}return n;
 }
 const input=(label,name,type='text')=>'<label class="benefit-field"><span>'+t(label)+'</span><input name="'+name+'" type="'+type+'" required maxlength="2000"></label>';
 const select=(label,name,options)=>'<label class="benefit-field"><span>'+t(label)+'</span><select name="'+name+'">'+options.map(([v,label])=>'<option value="'+esc(v)+'">'+t(label)+'</option>').join('')+'</select></label>';
 const feedback=()=>'<p role="status" aria-live="polite">'+(error?t(error):saved?t('WORKFLOW_SAVED'):data?'':t('WORKFLOW_LOADING'))+'</p>';
 const complianceMark={COMPLIANT:'O',NON_COMPLIANT:'X'};
 const measurementLabel={meter:'WORKFLOW_METER',verified_field:'WORKFLOW_FIELD',verified_alternative:'WORKFLOW_ALTERNATIVE'};
 function verificationDetails(row){
  const operation=row.operatorRecord;
  const independent=row.independentReview;
  if(!operation&&!independent)return '';
  const description=(label,value)=>'<p><b>'+t(label)+'</b>: '+value+'</p>';
  const proof=Array.isArray(operation?.deliveryEvidenceIds)?operation.deliveryEvidenceIds.join(', '):'';
  return '<details data-delivery-evidence><summary>'+t('WORKFLOW_REVIEW_DETAILS')+'</summary>'+
   description('WORKFLOW_STARTED',esc(operation?.actualPumpStartedAt||'—'))+
   description('WORKFLOW_STOPPED',esc(operation?.actualPumpStoppedAt||'—'))+
   description('WORKFLOW_MEASUREMENT',operation?.measurementBasis?t(measurementLabel[operation.measurementBasis]||'UNVERIFIED'):'—')+
   description('WORKFLOW_RECORDED_EVIDENCE',esc(proof||'—'))+
   description('WORKFLOW_ARRIVAL',t(independent?.fieldArrivalStatus||'UNVERIFIED'))+
   description('WORKFLOW_RECORDED_REVIEW',independent?.evidence?'<span data-user-content>'+esc(independent.evidence)+'</span>':'—')+
   '</details>';
 }
 function recordCard(row){
  const who=role();let controls='';
  if(who==='platform')controls=select('WORKFLOW_REVIEW','status',[
   ['EVIDENCE_INSUFFICIENT','EVIDENCE_INSUFFICIENT'],['MATCH_CONFIRMED','MATCH_CONFIRMED'],['MISMATCH_CONFIRMED','MISMATCH_CONFIRMED']]);
  if(who==='manager')controls=select('WORKFLOW_REVIEW','status',[
   ['REMEASURE_REQUIRED','REMEASURE_REQUIRED'],['VERIFIED','VERIFIED']])+
   select('WORKFLOW_ARRIVAL','fieldArrivalStatus',[['UNVERIFIED','UNVERIFIED'],['ARRIVED','ARRIVED'],['NOT_ARRIVED','NOT_ARRIVED'],['CONTRACT_ALTERNATIVE','CONTRACT_ALTERNATIVE']])+
   select('WORKFLOW_DISPUTE','materialDisputeStatus',[['UNVERIFIED','UNVERIFIED'],['CLEAR','CLEAR'],['DISPUTED','DISPUTED']]);
  const action={platform:'delivery.platform.review',manager:'delivery.manager.review',farmer:'delivery.farmer.dispute'}[who];
  if(action)controls='<form data-delivery-action="'+action+'" data-delivery-id="'+esc(row.id)+'">'+controls+
   input('WORKFLOW_EVIDENCE','evidence')+'<button class="btn btn-primary" type="submit">'+t(who==='farmer'?'WORKFLOW_APPEAL':'WORKFLOW_SAVE_REVIEW')+'</button></form>';
  if(who==='manager'&&row.farmerDispute?.status==='OPEN')controls+='<form data-delivery-action="delivery.manager.resolve_dispute" data-delivery-id="'+esc(row.id)+'">'+input('WORKFLOW_RESOLUTION_EVIDENCE','evidence')+'<button class="btn btn-secondary">'+t('WORKFLOW_RESOLVE_DISPUTE')+'</button></form>';
  const tone=row.complianceStatus==='COMPLIANT'?' verified':row.complianceStatus==='NON_COMPLIANT'?' disputed':'';
  return '<article class="benefit-request-card" data-delivery-record="'+esc(row.id)+'"><div class="benefit-operation-top"><h3>'+esc(row.farmId)+' · '+esc(row.weekStart)+'</h3>'+
   '<span class="benefit-state'+tone+'">'+(complianceMark[row.complianceStatus]?'<span aria-hidden="true">'+complianceMark[row.complianceStatus]+' · </span>':'')+
   '<span>'+t(row.complianceStatus)+'</span></span></div>'+
   '<p class="benefit-record-meta">'+t('WORKFLOW_PLAN')+': '+esc(row.plannedM3??'—')+' m³ · '+t('WORKFLOW_ACTUAL')+': '+esc(row.actualM3??'—')+' m³ · '+t('WORKFLOW_DEADLINE')+': '+esc(row.approvedDeadlineAt||'—')+'</p>'+
   '<p class="benefit-record-meta">'+t(row.reviewStatus)+'</p>'+
   (who!=='farmer'?'<p>'+t('WORKFLOW_OPERATOR_STEP')+': '+t(row.operatorRecord?'WORKFLOW_SUBMITTED':'PENDING_VERIFICATION')+' → '+t('WORKFLOW_PLATFORM_STEP')+': '+t(row.platformReview?.status||'PENDING_VERIFICATION')+' → '+t('WORKFLOW_MANAGER_STEP')+': '+t(row.independentReview?.status||'PENDING_VERIFICATION')+'</p>'+verificationDetails(row):'')+controls+'</article>';
 }
 function operationForm(){
  if(role()!=='operator')return '';
  const s=root.MekongCloud.snapshot||{},weeks=s.planning?.plan?.weeks||[],items=s.items||[];
  const options=weeks.flatMap(w=>(w.rows||[]).filter(r=>items.some(i=>i.kind==='operations'&&i.data.farmId===r.farmId&&i.data.weekStart===w.startDate&&Number.isFinite(i.data.actualM3)))
   .map(r=>[w.startDate+'|'+r.farmId,w.startDate+' · '+r.farmId]));
  if(!options.length)return '<p>'+t('WORKFLOW_RECORD_ACTUAL_FIRST')+'</p>';
  return '<form data-delivery-action="delivery.operation.record"><h3>'+t('WORKFLOW_SUBMIT_OPERATION')+'</h3><p>'+t('WORKFLOW_EXISTING_ACTUAL')+'</p>'+
   select('WORKFLOW_PLAN','operationKey',options)+input('WORKFLOW_STARTED','actualPumpStartedAt','datetime-local')+input('WORKFLOW_STOPPED','actualPumpStoppedAt','datetime-local')+
   select('WORKFLOW_MEASUREMENT','measurementBasis',[['meter','WORKFLOW_METER'],['verified_field','WORKFLOW_FIELD'],['verified_alternative','WORKFLOW_ALTERNATIVE']])+
   input('WORKFLOW_EVIDENCE_IDS','evidence')+'<button class="btn btn-primary" type="submit">'+t('WORKFLOW_SUBMIT_OPERATION')+'</button></form>';
 }
 function cooperativeForm(){
  if(role()!=='cooperative'||!data?.records?.length)return '';
  const season=root.MekongCloud.snapshot?.planning?.seasonId;
  if(!season)return '<p>'+t('WORKFLOW_APPROVED_TERMS_REQUIRED')+'</p>';
  return '<form data-delivery-action="delivery.cooperative.review"><h3>'+t('WORKFLOW_COOP_REVIEW')+'</h3><p>'+t('WORKFLOW_COOP_RULE')+'</p>'+input('WORKFLOW_EVIDENCE','evidence')+'<button class="btn btn-secondary" type="submit">'+t('WORKFLOW_COOP_REVIEW')+'</button></form>';
 }
 function render(page=document.body.dataset.portalPage,force=false){
  reset();if(!client.active())return;
  const deliveryPage=role()==='manager'&&page==='reports'?'reports':'requests';
  const parent=deliveryPage==='reports'?$('portalReportsContent'):$('portalRequestsContent');
  const target=panel(parent,'workflowDeliveryPanel');
  if(target){
   if(target.parentElement!==parent)parent.append(target);
   target.hidden=page!==deliveryPage;
   const snapshot=root.MekongCloud.snapshot||{};
   const fingerprint=JSON.stringify([identity,data?.records,error,saved,root.MekongI18n.language,snapshot.planning?._version,
    (snapshot.items||[]).filter(i=>i.kind==='operations').map(i=>[i.data.id,i.data._version])]);
   if(force||target.dataset.fingerprint!==fingerprint){
    target.dataset.fingerprint=fingerprint;
    target.innerHTML='<h2>'+t('WORKFLOW_DELIVERY_TITLE')+'</h2><p>'+t('WORKFLOW_DELIVERY_HELP')+'</p>'+feedback()+
     (root.MekongCloud.profile?.demo?'<p>'+t('DEMO_READ_ONLY')+'</p>':operationForm()+cooperativeForm())+
     '<div class="benefit-request-queue">'+(data?.records?.map(recordCard).join('')||'<p class="benefit-empty">'+t('WORKFLOW_NO_RECORDS')+'</p>')+'</div>';
   }
  }
  if(page==='schedule')renderCalendar();
  if(page==='benefits'){
   const n=panel($('portalBenefitsContent'),'workflowBenefitGate');
   if(n)n.innerHTML='<h2>'+t('WORKFLOW_BONUS_TITLE')+'</h2><p>'+t('WORKFLOW_NO_PAYMENT')+'</p>'+feedback()+
    (data?.workflow?.qualityGates||[]).map(g=>{
     const failed=(data.records||[]).some(r=>r.seasonId===g.seasonId&&r.serviceAreaId===g.serviceAreaId&&r.complianceStatus==='NON_COMPLIANT');
     const status=failed?'PERFORMANCE_HOLD':g.status;
     const reason=failed?'WORKFLOW_BONUS_DELIVERY_HOLD':g.status==='UNVERIFIED'?'WORKFLOW_BONUS_UNKNOWN':g.materialDisputeOpen?'WORKFLOW_BONUS_HOLD':'WORKFLOW_BONUS_REVIEW';
     return '<article data-bonus-area="'+esc(g.serviceAreaId)+'"><b>'+esc(g.serviceAreaId)+'</b> · '+t(status)+'<p>'+t(reason)+'</p></article>';
    }).join('')+
    '<p>'+t('WORKFLOW_DELIVERY_COUNTS')+': '+esc((data?.records||[]).filter(r=>r.complianceStatus==='COMPLIANT').length)+' / '+esc(data?.records?.length||0)+'</p><h3>'+t('WORKFLOW_REVIEW_HISTORY')+'</h3>'+
    ((data?.workflow?.deliveryReviews?.approvals||[]).map(a=>'<p>'+esc(a.serviceAreaId)+' · '+esc(a.seasonId)+' · '+t(a.gateStatus)+' · v'+esc(a.approvedPlanVersion)+' · '+esc(a.reviewedAt)+'</p>').join('')||'<p>'+t('WORKFLOW_NO_REVIEWS')+'</p>');
  }
 }
 function renderCalendar(){
  const parent=$('portalScheduleContent');
  const section=panel(parent,'workflowCalendar');
  if(!section)return;
  if(parent.firstElementChild!==section)parent.prepend(section);
  const calendar=data?.workflow?.calendar;
  const overlayRows=(calendar?.weeks||[]).flatMap(week=>(week.rows||[]).filter(row=>row.caseSchedule)
   .map(row=>({week:week.startDate,...row})));
  const platform=role()==='platform'&&root.MekongRiskCasePortal?.platformSchedule();
  const reviews=new Map(platform?overlayRows.map(row=>[row.caseSchedule.caseId,row.caseSchedule.complianceStatus]):[]);
  const rows=platform?(platform.cases||[]).filter(item=>item.planning?.publishedAt)
   .sort((a,b)=>Date.parse(b.planning.publishedAt)-Date.parse(a.planning.publishedAt))
   .map(item=>({week:item.planning.weekStart,farmId:item.farmId,rmu:item.rmu,caseSchedule:{
    ...item.planning,caseId:item.caseId,
    complianceStatus:reviews.get(item.caseId)||item.deliveryReview?.complianceStatus||'UNVERIFIED'
   }})):overlayRows;
  const status=platform?(platform.error||(platform.cases?'WORKFLOW_NO_CHANGES':'WORKFLOW_LOADING')):
   calendarError||(loading||!calendar?'WORKFLOW_LOADING':
   calendar.source==='PUBLISHED_PLAN_UNAVAILABLE'?'WORKFLOW_APPROVED_TERMS_REQUIRED':'WORKFLOW_NO_CHANGES');
  const time=value=>platform&&value?'<time datetime="'+esc(value)+'">'+esc(client.platformScheduleTime(value))+'</time>':esc(value||'—');
  const table=rows.length?'<div class="table-wrap"><table class="portal-schedule-table"><thead><tr>'+
    ['CASE_REFERENCE','farm','week','WORKFLOW_ORIGINAL','WORKFLOW_REVISED','WORKFLOW_REVIEW']
    .map(key=>'<th scope="col">'+t(key)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr data-calendar-case="'+esc(row.caseSchedule.caseId)+'"><td>'+esc(row.caseSchedule.caseId)+'</td>'+
      '<td><strong>'+esc(row.farmId)+'</strong><small>'+esc(row.rmu||'')+'</small></td><td>'+esc(row.week)+'</td>'+
      '<td>'+time(row.caseSchedule.originalDeliveryAt)+'</td><td><strong>'+time(row.caseSchedule.revisedDeliveryAt)+
      '</strong></td><td>'+t(row.caseSchedule.complianceStatus)+'</td></tr>').join('')+'</tbody></table></div>':
    '<p class="benefit-empty" role="status">'+t(status)+'</p>';
  const markup='<div class="card-top"><div><h2>'+t('WORKFLOW_SCHEDULE_TITLE')+'</h2>'+
   '<p class="muted">'+t('WORKFLOW_SCHEDULE_HELP')+'</p></div></div>'+table;
  if(!platform||renderedCalendars.get(section)!==markup){section.innerHTML=markup;renderedCalendars.set(section,markup);}
 }
 async function refresh(force=false){
  reset();
  if(!client.active())return;
  if(loading){if(force)refreshAgain=true;return;}
  if(!force&&Date.now()-lastFetch<5000)return;
  loading=true;
  const own=generation;
  let accepted=false;
  try{
   const [delivery,workflow]=await Promise.allSettled([client.api('/api/delivery'),client.api('/api/workflow')]);
   if(own!==generation||refreshAgain)return;
   const deliveryError=delivery.status==='rejected'?(delivery.reason?.message||'WORKFLOW_UNAVAILABLE'):'';
   calendarError=workflow.status==='rejected'?(workflow.reason?.message||'WORKFLOW_UNAVAILABLE'):'';
   data={...(delivery.status==='fulfilled'?delivery.value:data||{}),
    workflow:workflow.status==='fulfilled'?workflow.value:data?.workflow};
   error=deliveryError||calendarError;
   if(!error)lastFetch=Date.now();
   accepted=true;
  }finally{
   if(own===generation){
    loading=false;
    if(refreshAgain){refreshAgain=false;void refresh(true);}
    else if(accepted)render();
   }
  }
 }
 document.addEventListener('submit',async event=>{
  const form=event.target;if(!form.matches('[data-delivery-action]'))return;
  event.preventDefault();reset();if(!client.active()||pending)return;
  const own=generation,button=form.querySelector('button'),fields=Object.fromEntries(new FormData(form)),action=form.dataset.deliveryAction;
  const record=data?.records?.find(r=>r.id===form.dataset.deliveryId);
  pending=true;button.disabled=true;
  try{
   const command=client.deliveryCommand(action,fields,record,{snapshot:root.MekongCloud.snapshot,profile:root.MekongCloud.profile,records:data?.records||[]});
   await client.api('/api/delivery','POST',command);if(own!==generation)return;error='';saved=true;await refresh(true);root.dispatchEvent(new CustomEvent('mekong:records-updated'));
  }
  catch(e){if(own===generation&&e.message!=='SESSION_CHANGED'){error=e.message;render(undefined,true);}}
  finally{if(own===generation)pending=false;button.disabled=false;}
 });
 root.addEventListener('mekong:records-updated',()=>{render();refresh(true);});
 root.addEventListener('mekong:language-changed',()=>render());
 root.addEventListener('focus',()=>refresh(true));
 setInterval(()=>{if(!document.hidden){render();refresh();}},15000);
 root.MekongWorkflowPanels={render,refresh};render();refresh(true);
})(window);
