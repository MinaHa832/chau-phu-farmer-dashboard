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
 let identity='',generation=0,loading=false,lastFetch=0,data=null,error='',saved=false,pending=false;
 function reset(){
  const next=client.identity();if(next===identity)return;
  identity=next;generation++;loading=false;lastFetch=0;data=null;error='';saved=false;pending=false;
  for(const id of ['workflowDeliveryPanel','workflowBenefitGate','workflowCalendar'])$(id)?.remove();
 }
 function panel(parent,id){
  if(!parent)return null;let n=$(id);if(!n){n=document.createElement('section');n.id=id;n.className='card';parent.append(n);}return n;
 }
 const input=(label,name,type='text')=>'<label class="field">'+t(label)+'<input name="'+name+'" type="'+type+'" required maxlength="2000"></label>';
 const select=(label,name,options)=>'<label class="field">'+t(label)+'<select name="'+name+'">'+options.map(([v,label])=>'<option value="'+esc(v)+'">'+t(label)+'</option>').join('')+'</select></label>';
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
  return '<article class="workspace-notice" data-delivery-record="'+esc(row.id)+'"><h3>'+esc(row.farmId)+' · '+esc(row.weekStart)+'</h3>'+
   '<p>'+t('WORKFLOW_PLAN')+': '+esc(row.plannedM3??'—')+' m³ · '+t('WORKFLOW_ACTUAL')+': '+esc(row.actualM3??'—')+' m³ · '+t('WORKFLOW_DEADLINE')+': '+esc(row.approvedDeadlineAt||'—')+'</p>'+
   '<p>'+(complianceMark[row.complianceStatus]?'<span aria-hidden="true">'+complianceMark[row.complianceStatus]+' · </span>':'')+
   '<strong>'+t(row.complianceStatus)+'</strong> · '+t(row.reviewStatus)+'</p>'+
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
     (data?.records?.map(recordCard).join('')||'<p>'+t('WORKFLOW_NO_RECORDS')+'</p>');
   }
  }
  if(page==='schedule'){
   const n=panel($('portalScheduleContent'),'workflowCalendar');
   const rows=(data?.workflow?.calendar?.weeks||[]).flatMap(w=>(w.rows||[]).filter(r=>r.caseSchedule).map(r=>({week:w.startDate,...r})));
   if(n)n.innerHTML='<h2>'+t('WORKFLOW_SCHEDULE_TITLE')+'</h2><p>'+t('WORKFLOW_SCHEDULE_HELP')+'</p>'+feedback()+
    (rows.length?'<div class="table-wrap"><table><thead><tr>'+['farm','week','WORKFLOW_ORIGINAL','WORKFLOW_REVISED','WORKFLOW_REVIEW'].map(k=>'<th>'+t(k)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.farmId)+'</td><td>'+esc(r.week)+'</td><td>'+esc(r.caseSchedule.originalDeliveryAt||'—')+'</td><td>'+esc(r.caseSchedule.revisedDeliveryAt||'—')+'</td><td>'+t(r.caseSchedule.complianceStatus)+'</td></tr>').join('')+'</tbody></table></div>':'<p>'+t('WORKFLOW_NO_CHANGES')+'</p>');
  }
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
 async function refresh(force=false){
  reset();if(!client.active()||loading||(!force&&Date.now()-lastFetch<5000))return;
  loading=true;const own=generation;
  try{
   const [delivery,workflow]=await Promise.all([client.api('/api/delivery'),client.api('/api/workflow')]);
   if(own!==generation)return;
   data={...delivery,workflow};error='';lastFetch=Date.now();render();
  }catch(e){if(own===generation&&e.message!=='SESSION_CHANGED'){error=e.message;render();}}
  finally{if(own===generation)loading=false;}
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
