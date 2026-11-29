(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MekongAwdDaily=api;
})(typeof window==='undefined'?globalThis:window,function(){
  'use strict';
  // Read-only, role-scoped view of the current computeWeek() daily[] output.
  const words={
    ko:{title:'AWD 일별 물수요·계획 취수 상세',farm:'농가',week:'주차',date:'날짜',age:'생육일수',stage:'생육단계',et0:'ET₀ mm',kc:'Kc',etc:'ETc mm',rain:'강우 mm',pe:'유효강우 mm',net:'순관개수요 mm',plan:'계획 취수 m³',status:'AWD·기후상태',source:'기후자료 출처',dry:'AWD 건조일',wet:'관개일',missing:'기후 결측',na:'N/A',allocated:'RMU 배분 예정량',actual:'실제 공급량',weekly:'주간 계획 취수량',daily:'일별 계획 합계',history:'AWD 운영·변경 이력',noHistory:'기록 없음',pending:'주간 계산 미완료: 일별 수치를 실제 공급 또는 확정 총량으로 해석할 수 없습니다.',match:'일별 합계와 기존 주간 계획량 일치',mismatch:'일별 합계 검증 필요',note:'계획 취수량·ETc는 모델 계산값이며 실제 급수·계측 절수량과 구분됩니다.'},
    vi:{title:'Chi tiết AWD và nhu cầu tưới theo ngày',farm:'Nông hộ',week:'Tuần',date:'Ngày',age:'Ngày sinh trưởng',stage:'Giai đoạn',et0:'ET₀ mm',kc:'Kc',etc:'ETc mm',rain:'Mưa mm',pe:'Mưa hữu hiệu mm',net:'Nhu cầu tưới ròng mm',plan:'Lấy nước dự kiến m³',status:'AWD·khí hậu',source:'Nguồn khí hậu',dry:'Ngày khô AWD',wet:'Ngày tưới',missing:'Thiếu khí hậu',na:'N/A',allocated:'Phân bổ RMU',actual:'Nước cấp thực tế',weekly:'Kế hoạch tuần',daily:'Tổng từng ngày',history:'Nhật ký AWD',noHistory:'Không có',pending:'Chưa đủ dữ liệu tuần; không coi là nước cấp thực tế.',match:'Tổng ngày khớp kế hoạch tuần',mismatch:'Cần kiểm tra tổng ngày',note:'ETc và nước kế hoạch là ước tính, không phải lượng cấp thực tế.'},
    en:{title:'Daily AWD and irrigation demand',farm:'Farm',week:'Week',date:'Date',age:'Crop day',stage:'Stage',et0:'ET₀ mm',kc:'Kc',etc:'ETc mm',rain:'Rain mm',pe:'Effective rain mm',net:'Net irrigation demand mm',plan:'Planned intake m³',status:'AWD·climate',source:'Climate source',dry:'AWD dry day',wet:'Irrigation day',missing:'Missing climate',na:'N/A',allocated:'RMU allocation plan',actual:'Recorded delivery',weekly:'Weekly intake plan',daily:'Daily plan sum',history:'AWD operation/change history',noHistory:'No record',pending:'Incomplete week: daily values are not final totals or delivered water.',match:'Daily sum matches the original weekly plan',mismatch:'Daily sum requires verification',note:'ETc and planned intake are model estimates, not actual delivered water or measured water saving.'}
  };
  const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const available=v=>v!==null&&v!==undefined&&typeof v==='number'&&Number.isFinite(v);
  const fmt=(v,lang)=>available(v)?new Intl.NumberFormat(lang==='vi'?'vi-VN':lang==='en'?'en-GB':'ko-KR',{maximumFractionDigits:2}).format(v):'N/A';
  function details({rows=[],weekIndex=0,selectedFarmId='',language='ko',getWeek,getHistory,displayName}){
    const t=words[language]||words.ko;
    const row=rows.find(r=>String(r.farm?.id)===String(selectedFarmId))||rows[0];
    if(!row)return {html:'',farmId:null,weekly:null,dailyTotal:null,consistent:null};
    const w=getWeek(row.farm,weekIndex)||row.demand||{};
    const daily=Array.isArray(w.daily)?w.daily:[];
    const complete=['valid','dry'].includes(w.status)&&daily.length===7&&daily.every(x=>available(x.plannedM3));
    const dailyTotal=complete?daily.reduce((sum,x)=>sum+x.plannedM3,0):null;
    const weekly=complete&&available(w.volume)?w.volume:null;
    const consistent=weekly!==null&&dailyTotal!==null?Math.abs(dailyTotal-weekly)<=1e-6*Math.max(1,Math.abs(weekly)):null;
    const events=(getHistory?.(row.farm,w)||[]).filter(e=>e?.farmId===row.farm.id);
    const mk=(v,unit='')=>fmt(v,language)+(available(v)?unit:'');
    const summary='<div class="portal-awd-metrics"><span>'+escape(t.weekly)+': <b>'+mk(weekly,' m³')+'</b></span><span>'+escape(t.daily)+': <b>'+mk(dailyTotal,' m³')+'</b></span><span>'+escape(t.allocated)+': <b>'+mk(row.plannedM3,' m³')+'</b></span><span>'+escape(t.actual)+': <b>'+mk(row.actualM3,' m³')+'</b></span></div>';
    const headings=['date','age','stage','et0','kc','etc','rain','pe','net','plan','status','source'];
    const body=daily.map(day=>{
      const state=day.status==='missing'?t.missing:day.awdDry?t.dry:day.status==='active'?t.wet:day.status||t.na;
      return '<tr data-awd-daily-date="'+escape(day.date)+'" class="'+(day.awdDry?'awd-dry-day':'')+'"><td>'+escape(day.date)+'</td><td>'+escape(day.age??t.na)+'</td><td>'+escape(day.stage||t.na)+'</td>'+
        [day.et0,day.kc,day.etC,day.rain,day.effectiveRainMm,day.netMm,day.plannedM3].map(v=>'<td>'+mk(v)+'</td>').join('')+
        '<td>'+escape(state)+'</td><td>'+escape(day.climateSource||t.na)+'</td></tr>';
    }).join('');
    const audit=events.length?events.map(e=>escape(e.status)+' · '+escape(e.plannedStart)+'–'+escape(e.plannedEnd)+' · '+escape(e.measurement||t.na)).join(' / '):escape(t.noHistory);
    const foot=consistent===null?t.pending:consistent?t.match:t.mismatch;
    return {farmId:row.farm.id,weekly,dailyTotal,consistent,
      html:'<h2>'+escape(t.title)+'</h2><p><strong>'+escape(t.farm)+'</strong> '+escape(displayName?displayName(row.farm.name):row.farm.name)+' · '+escape(t.week)+' '+(weekIndex+1)+' · '+escape(w.period||t.na)+'</p>'+
      summary+'<p class="portal-hint">'+escape(foot)+'</p><div class="table-wrap"><table class="portal-schedule-table portal-awd-detail-table"><thead><tr>'+
      headings.map(k=>'<th>'+escape(t[k])+'</th>').join('')+'</tr></thead><tbody>'+(daily.length?body:'<tr><td colspan="12">N/A</td></tr>')+'</tbody></table></div>'+
      '<p class="portal-hint">'+escape(t.note)+'</p><h3>'+escape(t.history)+'</h3><p>'+audit+'</p>'};
  }
  function render({rows=[],weekIndex=0,selectedFarmId='',language='ko'}={}){
    if(typeof document==='undefined')return null;
    const parent=document.getElementById('portalScheduleContent');if(!parent)return null;
    let target=document.getElementById('portalAwdDaily');
    if(!target){target=document.createElement('section');target.id='portalAwdDaily';target.className='card portal-awd-daily';target.setAttribute('aria-live','polite');parent.append(target)}
    const result=details({rows,weekIndex,selectedFarmId,language,
      getWeek:(farm,i)=>window.__MEKONG_TEST__?.computeWeek?.(farm,i),
      getHistory:(farm,w)=>window.MekongCloud?.enabled?[]:(window.MekongV61Parity?.snapshot?.()?.awdEvents||[]).filter(e=>e.farmId===farm.id&&e.plannedStart<=new Date(Date.parse(w.period+'T00:00:00Z')+6*86400000).toISOString().slice(0,10)&&e.plannedEnd>=w.period),
      displayName:name=>window.MekongI18n?.displayName?.(name)||name});
    target.innerHTML=result.html;target.hidden=!result.html;
    return result;
  }
  return {details,render};
});
