'use strict';
// Optional manager/reports subpanel: no top-level navigation changes or client O/X adjudication.
(function(root){
 const className='mekong-delivery-manager-panel';
 const make=(tag,content)=>{const e=document.createElement(tag);if(content!==undefined)e.textContent=String(content);return e;};
 async function api(url,method='GET',body=null){
  const r=await fetch(url,{method,credentials:'same-origin',
    headers:{'Content-Type':'application/json','X-Mekong-Request':'1'},body:body?JSON.stringify(body):undefined});
  const json=await r.json();if(!r.ok)throw Error(json.error||json.code||'SERVER_VALIDATION_FAILED');return json;
 }
 function mount(container,{role,seasonId=null,baseUrl='/api/delivery'}={}){
  if(!container||typeof container.append!=='function')throw Error('INVALID_MANAGER_PANEL_CONTAINER');
  if(role!=='manager')return {refresh:async()=>{},unmount:()=>{}};
  const section=make('section');section.className=className;section.setAttribute('aria-label','급수이행 독립 검증');
  const title=make('h3','급수이행 독립 검증');
  const note=make('p','확정 계획과 계측·현장 증빙을 서버에서 검증합니다. 자료 누락은 X가 아닙니다.');
  const message=make('p');message.setAttribute('aria-live','polite');
  const entries=make('div');section.append(title,note,message,entries);container.append(section);
  async function refresh(){
   entries.replaceChildren();message.textContent='서버 검증 기록 조회 중';
   try{
    const data=await api(baseUrl+(seasonId?'?seasonId='+encodeURIComponent(seasonId):''));
    const rows=Array.isArray(data.records)?data.records:[];
    message.textContent=rows.length?'조회 '+rows.length+'건':'승인된 검증 기록 없음';
    for(const row of rows){
     const card=make('article');card.className=className+'-row';
     card.append(make('h4',(row.farmId||'—')+' · '+(row.weekStart||'—')),
      make('p','판정 '+(row.complianceStatus||'UNVERIFIED')+' · 검토 '+(row.reviewStatus||'PENDING_VERIFICATION')),
      make('p','계획 '+(row.plannedM3??'N/A')+' m³ · 실제 '+(row.actualM3??'N/A')+
        ' m³ · 승인 기한 '+(row.approvedDeadlineAt||'미등록')));
     const evidence=make('input');evidence.type='text';evidence.placeholder='현장 검증 증빙 필수';
     evidence.setAttribute('aria-label','현장 검증 증빙');
     const status=make('select');
     for(const [v,label] of [['REMEASURE_REQUIRED','재측정·정정 요청'],['VERIFIED','독립 검증 제출']]){
      const option=make('option',label);option.value=v;status.append(option);
     }
     const arrival=make('select');
     for(const [v,label] of [['UNVERIFIED','말단 확인 필요'],['ARRIVED','도달 확인'],
       ['NOT_ARRIVED','미도달 확인'],['CONTRACT_ALTERNATIVE','계약상 대체 증빙']]){
      const option=make('option',label);option.value=v;arrival.append(option);
     }
     const dispute=make('select');
     for(const [v,label] of [['UNVERIFIED','분쟁 확인 대기'],['CLEAR','중대 미해결 분쟁 없음'],
       ['DISPUTED','급수·수질 분쟁 있음']]){
      const option=make('option',label);option.value=v;dispute.append(option);
     }
     const save=make('button','검증 의견 저장');save.type='button';
     save.addEventListener('click',async()=>{
      save.disabled=true;
      try{
       await api(baseUrl,'POST',{action:'delivery.manager.review',expectedVersion:row._version,
        data:{farmId:row.farmId,weekStart:row.weekStart,status:status.value,
          fieldArrivalStatus:arrival.value,materialDisputeStatus:dispute.value,
          evidence:evidence.value}});
       await refresh();
      }catch(e){message.textContent='저장 실패: '+e.message;}
      finally{save.disabled=false;}
     });
     card.append(evidence,status,arrival,dispute,save);entries.append(card);
    }
   }catch(e){message.textContent='서버 검증 기록을 불러오지 못했습니다: '+e.message;}
  }
  refresh();return {refresh,unmount:()=>section.remove()};
 }
 root.MekongDeliveryManagerPanel={mount};
})(typeof window!=='undefined'?window:globalThis);
