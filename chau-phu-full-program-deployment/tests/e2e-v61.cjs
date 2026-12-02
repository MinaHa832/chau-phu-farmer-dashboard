'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const {rehearseWorkflow}=require('./rehearsal-browser.cjs');
const {testGuestPlatform}=require('./guest-platform-browser.cjs');
const base='http://127.0.0.1:4173/';
const output=path.join(__dirname,'..','e2e-results');
fs.mkdirSync(output,{recursive:true});
async function run(){
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 let errors=[],page;
 try{
  require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'../scripts/prepare-guest.cjs')]);
  await testGuestPlatform(browser,base);
  await rehearseWorkflow(browser);
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  await context.route('**/api/session**',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({enabled:false,demoAvailable:false})}));
  page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
  try{await page.locator('#portalEntry [data-entry-operators]').waitFor({timeout:60000});}
  catch(err){const state=await page.evaluate(()=>({title:document.title,entry:document.getElementById('portalEntry')?.hidden,entryText:document.getElementById('portalEntry')?.innerText?.slice(0,450),cloudGate:document.getElementById('cloudGate')?.hidden,cloudText:document.getElementById('cloudGate')?.innerText?.slice(0,450),role:document.body.dataset.portalRole,bodyCloudGate:document.body.dataset.cloudGate,entryStyle:getComputedStyle(document.getElementById('portalEntry')).display,choiceStyle:getComputedStyle(document.querySelector('#portalEntry [data-entry-operators]')).display,choiceRect:document.querySelector('#portalEntry [data-entry-operators]').getBoundingClientRect().toJSON(),
      styleChain:(()=>{let el=document.querySelector('#portalEntry [data-entry-operators]'),a=[];for(let i=0;el&&i<8;i++,el=el.parentElement){let cs=getComputedStyle(el);a.push({node:el.tagName,id:el.id,className:String(el.className||'').slice(0,90),display:cs.display,visibility:cs.visibility,opacity:cs.opacity,contentVisibility:cs.contentVisibility,hidden:el.hidden,checkVisibility:el.checkVisibility?.()});}return a})()}));
    console.log('INIT_DIAG',JSON.stringify(state),'PAGEERRORS',JSON.stringify(errors.slice(0,5)));
    throw err;
  }
  assert.equal(await page.locator('#portalEntry [data-enter-role]').count(),1,'first screen must contain only farmer direct role');
  assert.equal(await page.locator('#portalEntry [data-entry-operators]').count(),1,'first screen must contain operations choice');
  await page.screenshot({path:path.join(output,'entry-two-roles.png')});
  await page.locator('#portalEntry [data-enter-role="farmer"]').click();
  await page.waitForFunction(()=>document.body.dataset.portalRole==='farmer');
  assert.ok(await page.locator('[data-portal-page="home"]:visible').count()>=1,'existing farmer home navigation is visible');
  let farms=await page.evaluate(()=>window.__MEKONG_TEST__?.farms?.length||0);
  assert.equal(farms,54,'pilot farm count');
  let count=await page.evaluate(()=>new Set(window.__MEKONG_TEST__.farms.map(f=>f.rmu)).size);
  assert.equal(count,18,'pilot RMU count');
  await page.locator('[data-portal-page="map"]:visible').first().click();
  for(const [control,markers] of [
   ['layerCanals','#atlasHotspots [data-resource-id]'],
   ['layerFarms','#integratedMarkers [data-farm-id]'],
   ['layerZones','#rmuBoundaryOverlay [data-zone-id]'],
   ['layerPumps','#integratedMarkers .pump'],
   ['layerGates','#integratedMarkers .gate']
  ]){
   const visibleCount=await page.locator(markers).count();
   assert.ok(visibleCount>0,control+' initially has markers');
   await page.locator('#'+control).uncheck();
   assert.equal(await page.locator(markers).count(),0,control+' hides its markers');
   await page.locator('#'+control).check();
   assert.equal(await page.locator(markers).count(),visibleCount,control+' restores its markers');
  }
  const wanted=await page.evaluate(()=>window.__MEKONG_TEST__.farms.find(f=>f.crop==='rice'&&f.awd)?.id||window.__MEKONG_TEST__.farms[0].id);
  await page.selectOption('#portalFarmSelect',String(wanted));
  await page.locator('[data-portal-page="schedule"]:visible').first().click();
  await page.locator('#portalScheduleWeek').waitFor();
  await page.locator('#portalAwdDaily [data-awd-daily-date]').first().waitFor({timeout:12000});
  assert.equal(await page.locator('#portalAwdDaily [data-awd-daily-date]').count(),7);
  assert.ok((await page.locator('#portalAwdDaily').innerText()).includes('RMU'),'schedule must show RMU allocation');
  const before=await page.locator('#portalAwdDaily [data-awd-daily-date]').first().getAttribute('data-awd-daily-date');
  await page.selectOption('#portalScheduleWeek','1');
  const after=await page.locator('#portalAwdDaily [data-awd-daily-date]').first().getAttribute('data-awd-daily-date');
  assert.notEqual(before,after,'week change must recalculate daily dates');
  const parity=await page.evaluate(()=>{
   const farm=window.__MEKONG_TEST__.farms.find(f=>f.id===document.querySelector('#portalFarmSelect').value);
   const w=window.__MEKONG_TEST__.computeWeek(farm,1);
   if(!['valid','dry'].includes(w.status))return {status:w.status,daily:null};
   return {status:w.status,weekly:w.volume,daily:w.daily.reduce((s,d)=>s+d.plannedM3,0)};
  });
  if(parity.daily!==null)assert.ok(Math.abs(parity.weekly-parity.daily)<1e-6,'daily sum matches original plan');
  await page.screenshot({path:path.join(output,'farmer-awd-daily.png'),fullPage:true});
  await page.locator('[data-switch-role]').click();
  await page.locator('#portalEntry [data-entry-operators]').click();
  assert.equal(await page.locator('#portalEntry [data-enter-role]').count(),4);
  await page.locator('#portalEntry [data-enter-role="operator"]').click();
  await page.waitForFunction(()=>document.body.dataset.portalRole==='operator');
  await page.locator('[data-portal-page="requests"]:visible').first().click();
  const operatorDiagnostic=await page.evaluate(()=>({v61Loaded:!!window.MekongV61Parity,role:window.MekongPortal?.role,panelParent:document.getElementById('v61ParityPanel')?.parentElement?.id,panelHidden:document.getElementById('v61ParityPanel')?.hidden,scripts:[...document.scripts].filter(x=>/v61-parity/.test(x.src)).map(x=>x.src)}));
  console.log('OPS_DIAG',JSON.stringify(operatorDiagnostic),'ERRORS',JSON.stringify(errors.slice(0,5)));
  await page.locator('#portalRequestsContent #v61ParityPanel').waitFor({timeout:10000});
  await page.locator('[data-portal-page="schedule"]:visible').first().click();
  const awdDetails=page.locator('#v61AwdSchedule details:has(form[data-v61-action="awd"])');
  if(!(await awdDetails.evaluate(el=>el.open)))await awdDetails.locator('summary').click();
  const awdDiag=await awdDetails.evaluate(el=>({open:el.open,hidden:el.hidden,formDisplay:getComputedStyle(el.querySelector('form')).display,rootHidden:document.getElementById('v61AwdSchedule').hidden}));
  console.log('AWD_FORM_DIAG',JSON.stringify(awdDiag));
  await page.locator('#v61AwdSchedule form[data-v61-action="awd"]').waitFor({timeout:7000});
  await page.screenshot({path:path.join(output,'operator-schedule-awd.png'),fullPage:true});
  await page.locator('[data-switch-role]').click();
  await page.locator('#portalEntry [data-entry-operators]').click();
  await page.locator('#portalEntry [data-enter-role="manager"]').click();
  await page.waitForFunction(()=>document.body.dataset.portalRole==='manager');
  await page.locator('[data-portal-page="reports"]:visible').first().click();
  await page.locator('#portalReportsContent #v61ParityPanel').waitFor();
  await page.locator('[data-switch-role]').click();
  await page.locator('#portalEntry [data-entry-operators]').click();
  await page.locator('#portalEntry [data-enter-role="platform"]').click();
  await page.waitForFunction(()=>document.body.dataset.portalRole==='platform');
  await page.locator('[data-portal-page="benefits"]:visible').first().click();
  const formulaDetails=page.locator('#portalBenefitsContent details:has(form[data-v61-action="formula"])');
  if(!(await formulaDetails.evaluate(el=>el.open)))await formulaDetails.locator('summary').click();
  console.log('FORMULA_DIAG',JSON.stringify(await formulaDetails.evaluate(el=>({open:el.open,display:getComputedStyle(el.querySelector('form')).display}))));
  await page.locator('#portalBenefitsContent form[data-v61-action="formula"]').waitFor({timeout:7000});
  await page.screenshot({path:path.join(output,'platform-formula.png')});
  for(const language of ['vi','en','ko']){
   await page.selectOption('#portalAppLanguage',language);
   await page.locator('[data-portal-page="schedule"]:visible').first().click();
   await page.locator('#portalAwdDaily [data-awd-daily-date]').first().waitFor();
   assert.equal(await page.locator('#portalAwdDaily [data-awd-daily-date]').count(),7,'daily row count for '+language);
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('#portalAwdDaily').scrollIntoViewIfNeeded();
  const scroll=await page.locator('#portalAwdDaily .table-wrap').evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth}));
  assert.ok(scroll.client>0&&scroll.scroll>=scroll.client,'mobile details must scroll');
  await page.screenshot({path:path.join(output,'mobile-awd.png'),fullPage:true});
  const cloud=await browser.newContext({viewport:{width:1280,height:800}});
  let demoSignedIn=false;
  await cloud.route('**/api/session**',route=>{
   const action=new URL(route.request().url()).searchParams.get('action');
   if(action==='demo')demoSignedIn=true;
   if(action==='demo-logout')demoSignedIn=false;
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({enabled:true,demoAvailable:true,demoSession:demoSignedIn})});
  });
  await cloud.route('**/api/shared**',route=>route.fulfill({status:demoSignedIn?200:401,contentType:'application/json',body:JSON.stringify(demoSignedIn?{
   profile:{id:'e2e-demo-operator',role:'operator',approved:true,demo:true,rmu:'RMU-01'},
   farms:[],items:[],accounts:[],planning:null,serverTime:'2026-11-30T00:00:00Z'
  }:{error:'AUTH_REQUIRED'})}));
  const live=await cloud.newPage();
  await live.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
  const landing=live.locator('#cloudGate .entry-landing');
  const cards=landing.locator('.entry-landing-card');
  await landing.waitFor({timeout:25000});
  assert.equal(await cards.count(),2,'live gate two initial choices');
  assert.equal(await landing.locator('.entry-landing-mark svg').count(),1,'reuse the existing sprout');
  const guestLink=landing.getByRole('link',{name:'계정 없이 플랫폼 이용',exact:true});
  await guestLink.waitFor();
  assert.equal(await guestLink.getAttribute('href'),'./?mode=guest');
  assert.equal((await cards.first().boundingBox()).y,(await cards.last().boundingBox()).y,'desktop roles share a row');
  const roleGrid=await landing.locator('.entry-landing-roles').boundingBox();
  assert.ok(roleGrid.width>=live.viewportSize().width*.9,'desktop cards span the viewport with side gutters');
  await live.screenshot({path:path.join(output,'entry-landing-desktop.png')});
  for(const [language,title] of [['vi','Bạn muốn bắt đầu như thế nào?'],['en','How would you like to start?'],['ko','어떻게 시작하시겠어요?']]){
   const choice=landing.locator('[data-cloud-language="'+language+'"]');
   await choice.click();
   await landing.getByRole('heading',{name:title,exact:true}).waitFor();
   assert.equal(await choice.getAttribute('aria-pressed'),'true');
  }
  await live.setViewportSize({width:390,height:844});
  assert.ok((await cards.last().boundingBox()).y>(await cards.first().boundingBox()).y,'mobile roles stack');
  assert.ok(await landing.evaluate(node=>node.scrollWidth<=innerWidth),'mobile landing fits its viewport');
  await live.screenshot({path:path.join(output,'entry-landing-mobile.png')});
  await live.setViewportSize({width:1280,height:800});
  await cards.first().click();
  await live.locator('#cloudDemoFarm').waitFor();
  assert.equal(await landing.isVisible(),false,'farmer opens its existing setup screen');
  await live.locator('#cloudGate [data-cloud-stage="back"]').click();
  await live.locator('#cloudGate [data-cloud-stage="operations"]').click();
  assert.equal(await live.locator('#cloudGate [data-cloud-request-role]').count(),4);
  await live.locator('#cloudGate [data-cloud-request-role="operator"]').click();
  await live.locator('#cloudAuthForm, #cloudDemoForm').first().waitFor();
  await live.screenshot({path:path.join(output,'supabase-gate-mocked.png')});
  // Client routing regression only: a successful demo session exit must return
  // to the farmer/operations choices, rather than the previous role's form.
  assert.equal(await live.locator('#cloudGate .cloud-guest-link').getAttribute('href'),'./?mode=guest');
  await live.locator('#cloudDemoForm button[type="submit"]').click();
  await live.locator('#cloudStatus').waitFor({state:'visible',timeout:20000});
  await live.locator('#cloudLogout').click();
  await live.locator('#cloudGate [data-cloud-stage="farmer"]').waitFor({state:'visible',timeout:15000});
  assert.equal(await live.locator('#cloudGate [data-cloud-stage="operations"]').isVisible(),true);
  assert.equal(await live.locator('#cloudDemoForm').isVisible(),false,'switch role must not reopen the old role form');
  await live.screenshot({path:path.join(output,'demo-switch-role-gateway.png')});
  await guestLink.click();
  await live.waitForURL('**/?mode=guest');
  await landing.getByText('입력과 처리 기록은 이 브라우저 작업공간에 저장됩니다.',{exact:false}).waitFor();
  await cards.first().click();
  await live.locator('#cloudDemoFarm').waitFor();
  console.log('ENTRY_LANDING_PASS desktop and mobile, all three languages, farmer setup, operations roles and guest link');
  await cloud.close();
  console.log('CHROMIUM_E2E_PASS farmer-entry, farm/week daily, operator request/schedule, manager reports, platform formula, ko/vi/en, mobile, Supabase-gate UI (status mocked)');
  console.log('WEEK_PARITY '+JSON.stringify(parity));
  console.log('BROWSER_PAGE_ERRORS '+errors.length+' '+JSON.stringify(errors.slice(0,8)));
  await context.close();
 }catch(e){
  console.error('CHROMIUM_E2E_FAIL '+(e.stack||e));
  if(page)try{await page.screenshot({path:path.join(output,'failure.png'),fullPage:true,timeout:5000})}catch(_){}
  throw e;
 }finally{await browser.close()}
}
run().catch(()=>process.exitCode=1);
