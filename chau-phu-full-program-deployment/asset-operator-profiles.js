'use strict';
// Reuses #atlasInspection and the existing __MEKONG_INTEGRATED__ selection API.
// Synthetic directory only: not linked to auth, Supabase, settlement or pump commands.
(function(root){
 const model=root.MekongWaterAssetProfileModel;
 if(!model||typeof document==='undefined')return;
 const T={
  ko:{heading:'수자원 담당 운영자',demo:'[가상 프로필] 시연용 가상 인명·일러스트',
   asset:'선택 자원',type:'자원 유형',operator:'담당 운영자',role:'담당 업무',
   region:'담당 시연 구역',status:'확인 상태',map:'지도 위치',request:'급수 요청·신고하기',
   close:'운영자 프로필 닫기',unknown:'담당 운영자 정보 확인 전',
   unsupported:'실제 운영자·담당관계 미검증',photo:'시연용 합성 일러스트',
   geography:'기존 지도 표식은 참고용이며 실제 GPS·시설 위치가 아닙니다.',
   group:'이 RMU에 연결한 시연 자원',noAssets:'자원 연결 목록 미확인',
   waterway:'수로·하천',pump:'펌프 후보',gate:'수문·암거',intake:'취수구',rmu:'RMU 구역',
   case:'과거 사례',waterAssetOperator:'펌프·수로·수문 운영 담당',
   loading:'가상 운영자 연결정보 조회 중',error:'프로필 파일 확인 필요',
   notAssigned:'외부 본류·과거 사례에는 지역 펌프 담당자를 임의 배정하지 않습니다.',
   navigation:'이동: 기존 급수 요청·신고 화면',data:'시연 가정 · 실제 인력 및 관할·수로 연결 검증 전'},
  vi:{heading:'Người phụ trách tài nguyên nước',demo:'[Hồ sơ giả định] Tên và hình minh họa hư cấu',
   asset:'Tài nguyên đã chọn',type:'Loại tài nguyên',operator:'Người phụ trách',
   role:'Nhiệm vụ',region:'Khu vực mô phỏng',status:'Tình trạng xác minh',
   map:'Vị trí bản đồ',request:'Yêu cầu/báo cáo cấp nước',close:'Đóng hồ sơ',
   unknown:'Chưa xác minh người phụ trách',unsupported:'Chưa xác minh người và phân công thực tế',
   photo:'Ảnh minh họa tổng hợp giả định',
   geography:'Vị trí trên bản đồ chỉ để tham khảo, không phải tọa độ GPS đã khảo sát.',
   group:'Tài nguyên mô phỏng liên kết với RMU này',noAssets:'Chưa xác minh danh mục liên kết',
   waterway:'Kênh/sông',pump:'Bơm dự kiến',gate:'Cống',intake:'Cửa lấy nước',rmu:'Khu RMU',
   case:'Trường hợp lịch sử',waterAssetOperator:'Phụ trách bơm, kênh và cống',
   loading:'Đang tải hồ sơ mô phỏng',error:'Cần kiểm tra tệp hồ sơ',
   notAssigned:'Không gán tùy tiện người vận hành địa phương cho sông chính hoặc tư liệu lịch sử.',
   navigation:'Đi đến trang yêu cầu/báo cáo cấp nước',
   data:'Giả định mô phỏng · Chưa xác minh nhân sự, quyền quản lý hoặc kết nối thủy lợi'},
  en:{heading:'Water asset operator',demo:'[Fictional profile] Synthetic name and illustrated avatar',
   asset:'Selected asset',type:'Asset type',operator:'Assigned operator',
   role:'Responsibility',region:'Demo service area',status:'Verification',
   map:'Map location',request:'Request/report water delivery',close:'Close profile',
   unknown:'Operator information not yet verified',unsupported:'Real assignment and operator unverified',
   photo:'Fictional illustrated avatar',
   geography:'Map markers are illustrative and not surveyed GPS facility locations.',
   group:'Demo assets associated with this RMU',noAssets:'No verified asset connection list',
   waterway:'Canal/river',pump:'Pump candidate',gate:'Gate/culvert',intake:'Intake',rmu:'RMU zone',
   case:'Historical case',waterAssetOperator:'Demo pump, canal and gate operator',
   loading:'Loading fictional profile directory',error:'Profile directory could not be verified',
   notAssigned:'No local pump operator is inferred for external waterways or historical reports.',
   navigation:'Open the existing water delivery request/report page',
   data:'Demo assumption · Actual staff, jurisdictions and hydraulic connections unverified'}
 };
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const lang=()=>['ko','vi','en'].includes(root.MekongI18n?.language)?root.MekongI18n.language:'ko';
 let directory=null,loadError=null,initDone=false,closedKey=null,previousKey='',observer=null;
 function snapshot(){
  const map=root.__MEKONG_INTEGRATED__;
  return map?{selected:map.selected,resources:map.resources,zones:map.zones}:null;
 }
 async function getJson(uri){
  const response=await fetch(uri,{credentials:'same-origin',cache:'no-store'});
  if(!response.ok)throw Error('PROFILE_DATA_UNAVAILABLE:'+response.status);
  const data=await response.json();
  if(!data||typeof data!=='object')throw Error('PROFILE_DATA_INVALID');
  return data;
 }
 function publicDirectory(){
  const a=document.getElementById('water-atlas-data'),g=document.getElementById('rmu-geometry');
  if(!a||!g)throw Error('EXISTING_MAP_DATA_REQUIRED');
  return {atlas:JSON.parse(a.textContent),geometry:JSON.parse(g.textContent)};
 }
 async function load(){
  try{
   const [profiles,assignments]=await Promise.all([
    getJson('./data/demo-operator-profiles.json'),
    getJson('./data/demo-water-asset-assignments.json')]);
   const p=publicDirectory();
   const candidate=model.createDirectory({...p,profiles,assignments});
   const report=model.coverage(candidate);
   if(report.issues.length||report.totalRmus!==18||report.totalAtlasAssets!==36)
     throw Error('MAPPING_VALIDATION_FAILED');
   directory=candidate;loadError=null;refresh(true);
  }catch(error){loadError=String(error?.message||error);directory=null;refresh(true);}
 }
 function matchesSelection(asset){
  return asset?.type==='rmu'||asset?.type==='waterway'||asset?.type==='pump'||
   asset?.type==='gate'||asset?.type==='intake'||asset?.type==='case';
 }
 function assetTypeText(type,tr){return tr[type]||type;}
 function profileHtml(selection,tr){
  if(!directory)return '<div class="asset-operator-info" aria-live="polite"><p>'+
   esc(loadError?tr.error:tr.loading)+'</p><small>'+esc(tr.unsupported)+'</small></div>';
  const resolved=model.resolve(directory,selection.id);
  const asset=resolved.asset;
  if(!asset||!matchesSelection(asset))return '';
  const rows=(labels)=>labels.map(([key,value])=>
    '<div class="asset-operator-row"><dt>'+esc(key)+'</dt><dd>'+esc(value)+'</dd></div>').join('');
  const base='<div class="asset-operator-meta"><dl>'+rows([
   [tr.asset,asset.name+' ('+asset.id+')'],[tr.type,assetTypeText(asset.type,tr)],
   [tr.status,tr.unsupported]])+'</dl></div>';
  const operator=resolved.operator;
  const photo=model.FALLBACK_AVATAR;
  const media=operator?'<div class="asset-operator-person"><img class="asset-operator-avatar" width="104" height="125" loading="lazy" '+
    'src="'+esc(resolved.photoUrl)+'" alt="'+esc(tr.photo)+'" data-asset-profile-avatar>'+
    '<div><strong>'+esc(operator.displayName)+'</strong><p>'+esc(tr.waterAssetOperator)+'</p><small>'+
    esc(operator.assignedRmuIds.join(', '))+'</small></div></div>':
    '<div class="asset-operator-person"><img class="asset-operator-avatar" width="104" height="125" src="'+esc(photo)+
    '" alt="'+esc(tr.unknown)+'" data-asset-profile-avatar><p>'+esc(tr.unknown)+'</p></div>';
  let listing='';
  if(asset.type==='rmu'){
   const rowsForZone=model.assetsForRmu(directory,asset.id);
   listing='<div class="asset-operator-assetlist"><h5>'+esc(tr.group)+'</h5>'+
     (rowsForZone.length?rowsForZone.map(x=>'<button type="button" data-resource-id="'+
       esc(x.asset.id)+'">'+esc(x.asset.id)+' · '+esc(x.asset.name)+
       ' <span class="asset-operator-unverified">[DEMO]</span></button>').join(''):
       '<p>'+esc(tr.noAssets)+'</p>')+'</div>';
  }
  const message=operator?tr.data:tr.notAssigned;
  return '<div class="asset-operator-info"><span class="asset-operator-demo">'+esc(tr.demo)+'</span>'+
   media+base+'<p class="asset-operator-warning">'+esc(message)+'</p>'+
   '<p class="asset-operator-warning">'+esc(tr.geography)+'</p>'+listing+
   '<div class="asset-operator-actions"><button type="button" class="btn btn-primary" data-asset-profile-request>'+
   esc(tr.request)+'</button></div></div>';
 }
 function keyFor(selected){return (selected?.kind||'unknown')+':'+(selected?.id||'')+':'+lang();}
 function refresh(force=false){
  const state=snapshot(),inspection=document.getElementById('atlasInspection');
  if(!inspection||!state)return;
  const sel=state.selected,key=keyFor(sel);
  if(previousKey!==key){previousKey=key;closedKey=null;}
  const old=inspection.querySelector('[data-asset-operator-profile]');
  if(!sel||!['resource','zone'].includes(sel.kind)){
   if(old)old.remove();return;
  }
  if(closedKey===key){if(old)old.remove();return;}
  if(!force&&old&&old.dataset.assetProfileKey===key&&old.dataset.profileLoaded===String(!!directory))return;
  if(old)old.remove();
  const tr=T[lang()];
  const section=document.createElement('section');
  section.className='asset-operator-card';
  section.dataset.assetOperatorProfile='true';
  section.dataset.assetProfileKey=key;
  section.dataset.profileLoaded=String(!!directory);
  section.setAttribute('aria-label',tr.heading);
  section.innerHTML='<div class="asset-operator-cardhead"><h4>'+esc(tr.heading)+'</h4>'+
   '<button type="button" data-asset-profile-close aria-label="'+esc(tr.close)+'" title="'+esc(tr.close)+'">×</button></div>'+
   profileHtml({id:sel.id},tr);
  if(section.querySelector('.asset-operator-info')){
   inspection.append(section);
   section.querySelectorAll('[data-asset-profile-avatar]').forEach(img=>{
    img.addEventListener('error',()=>{if(img.dataset.fallbackApplied==='true')return;
      img.dataset.fallbackApplied='true';img.src=model.FALLBACK_AVATAR;});
   });
  }
 }
 function attach(){
  if(initDone)return;initDone=true;
  if(!document.querySelector('link[data-asset-operator-style]')){
   const css=document.createElement('link');css.rel='stylesheet';
   css.href='./asset-operator-profiles.css';css.dataset.assetOperatorStyle='true';document.head.append(css);
  }
  const inspection=document.getElementById('atlasInspection');
  if(inspection){
   observer=new MutationObserver(()=>refresh());
   observer.observe(inspection,{childList:true,subtree:false});
  }
  document.addEventListener('click',event=>{
   const close=event.target.closest('[data-asset-profile-close]');
   if(close){
    event.preventDefault();event.stopPropagation();closedKey=keyFor(snapshot()?.selected);
    inspection?.querySelector('[data-asset-operator-profile]')?.remove();
    const selected=snapshot()?.selected;
    const buttons=Array.from(document.querySelectorAll('#waterResourceAtlas [data-resource-id],#rmuBoundaryOverlay [data-zone-id]'));
    const previous=buttons.find(b=>b.dataset.resourceId===selected?.id||b.dataset.zoneId===selected?.id);
    previous?.focus();return;
   }
   const btn=event.target.closest('[data-asset-profile-request]');
   if(btn){event.preventDefault();event.stopPropagation();
    if(root.MekongPortal?.navigate)root.MekongPortal.navigate('requests');
    return;}
  });
  document.addEventListener('change',event=>{
   if(event.target.matches('[data-portal-language],[data-benefit-language],[data-portal-lang],#langSelect'))
     requestAnimationFrame(()=>refresh(true));
  });
  root.addEventListener('focus',()=>refresh());
  root.addEventListener('mekong:language-changed',()=>refresh(true));
  refresh(true);load();
 }
 function waitForMap(){
  if(document.getElementById('atlasInspection')&&root.__MEKONG_INTEGRATED__){attach();return;}
  if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',waitForMap,{once:true});return;}
  // A late map integration may load asynchronously; no replacement map is constructed.
  root.addEventListener('load',waitForMap,{once:true});
 }
 root.MekongAssetOperatorProfiles={refresh,getDirectory:()=>directory,
  getCoverage:()=>directory?model.coverage(directory):null,
  lookup:id=>directory?model.resolve(directory,id):null,
  openAsset:id=>root.__MEKONG_INTEGRATED__?.selectResource(id),
  openZone:id=>root.__MEKONG_INTEGRATED__?.selectZone(id)};
 waitForMap();
})(window);
