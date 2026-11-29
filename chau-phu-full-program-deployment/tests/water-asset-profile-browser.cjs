'use strict';
// Explicit Chromium integration suite. Not included in npm test (requires Playwright).
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html;charset=utf-8','.js':'application/javascript;charset=utf-8',
 '.css':'text/css;charset=utf-8','.json':'application/json;charset=utf-8',
 '.svg':'image/svg+xml','.geojson':'application/geo+json'};
let server,browser,page,baseUrl;const failures=[];
const screenshotDir=path.join(root,'artifacts');
function fromDisk(req,res){
 let reqpath;try{reqpath=decodeURIComponent(new URL(req.url,'http://localhost').pathname);}
 catch{res.writeHead(400);res.end();return;}
 // Emulate an explicitly disabled *server*, so the existing offline demo role
 // gate is tested. All write/auth API calls remain unavailable (503).
 const params=new URL(req.url,'http://localhost').searchParams;
 if(reqpath==='/api/session'&&params.get('action')==='status'){
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({enabled:false,demoAvailable:false}));return;
 }
 if(reqpath.startsWith('/api/')){res.writeHead(503,{'Content-Type':'application/json'});
  res.end(JSON.stringify({code:'BROWSER_QA_OFFLINE_MODE'}));return;}
 const file=path.resolve(root,'.'+(reqpath==='/'?'/index.html':reqpath));
 if(file!==path.join(root,'index.html')&&!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 fs.readFile(file,(error,buf)=>{
  if(error){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream',
    'Cache-Control':'no-store'});res.end(buf);
 });
}
async function assetCard(){
 await page.waitForSelector('#atlasInspection [data-asset-operator-profile]',{state:'visible'});
 return page.locator('#atlasInspection [data-asset-operator-profile]');
}
async function selectAsset(id){
 await page.evaluate(id=>window.__MEKONG_INTEGRATED__.selectResource(id),id);
 return assetCard();
}
async function selectZone(id){
 await page.evaluate(id=>window.__MEKONG_INTEGRATED__.selectZone(id),id);
 return assetCard();
}
before(async()=>{
 fs.mkdirSync(screenshotDir,{recursive:true});
 server=http.createServer(fromDisk);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 baseUrl='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});
 page.on('pageerror',e=>failures.push(String(e)));
 // Final V6.1 UI uses a two-step entry gate. Select farmer through the
 // actual visible first-screen control; no bypass or scripted role assignment.
 await page.goto(baseUrl+'/index.html',{waitUntil:'domcontentloaded'});
 await page.locator('#portalEntry [data-enter-role="farmer"]:visible').click({timeout:45000});
 await page.waitForFunction(()=>!!window.__MEKONG_INTEGRATED__&&
   window.MekongPortal?.role==='farmer',{timeout:30000});
 await page.evaluate(()=>window.MekongPortal.navigate('map'));
 await page.waitForFunction(()=>window.MekongAssetOperatorProfiles?.getCoverage()?.total===54,{timeout:30000});
});
after(async()=>{await page?.close();await browser?.close();await new Promise(resolve=>server?.close(resolve));});
test('1. Existing farmer entry and atlas stay visible and resource-count invariant',async()=>{
 assert.equal(await page.evaluate(()=>window.MekongPortal.role),'farmer');
 assert.equal(await page.locator('#waterResourceAtlas').count(),1);
 const info=await page.evaluate(()=>({n:window.__MEKONG_INTEGRATED__.resources.length,
  zones:window.__MEKONG_INTEGRATED__.zones.length}));
 assert.deepEqual(info,{n:36,zones:18});
});
test('2. RMU-01 displays its synthetic operator and icon without nonpublic fields',async()=>{
 const card=await selectZone('RMU-01');
 await card.getByText('Nguyễn Văn An',{exact:false}).waitFor();
 assert.match(await card.innerText(),/가상 프로필/);
 assert.match(await card.innerText(),/실제.*미검증/);
 const text=await card.innerText();
 for(const privateName of ['loginEmail','personalPhone','disciplinaryMemo'])
  assert.ok(!text.includes(privateName));
 await page.screenshot({path:path.join(screenshotDir,'farmer-rmu01-desktop.png'),fullPage:true});
});
test('3. Switching to RMU-02 changes operator, never copies RMU-01 operator',async()=>{
 const card=await selectZone('RMU-02');
 assert.match(await card.innerText(),/Trần Minh Đức/);
 assert.doesNotMatch(await card.innerText(),/Nguyễn Văn An/);
});
test('4. Actual canal map marker click opens source C02 profile',async()=>{
 await page.locator('#atlasHotspots [data-resource-id="C02"]').click();
 const card=await assetCard();
 assert.match(await card.innerText(),/C02/);
 assert.match(await card.innerText(),/가상/);
});
test('5. Pump P1 and gate G207 profiles refer to original atlas resources',async()=>{
 for(const id of ['P1','G207']){
  const card=await selectAsset(id);
  const text=await card.innerText();assert.ok(text.includes(id),text);
  assert.match(text,/운영자/);
 }
});
test('6. Unsurveyed facilities are accessible by RMU asset list, not invented GPS points',async()=>{
 const card=await selectZone('RMU-01');
 const items=card.locator('[data-resource-id]');
 assert.ok(await items.count()>0);
 const id=await items.first().getAttribute('data-resource-id');
 await items.first().click();
 const active=await assetCard();
 assert.match(await active.innerText(),new RegExp(id));
});
test('7. External waterway C01 has no assigned local operator',async()=>{
 const card=await selectAsset('C01');
 assert.match(await card.innerText(),/담당 운영자 정보 확인 전/);
 assert.doesNotMatch(await card.innerText(),/Nguyễn Văn An/);
});
test('8. Missing avatar image swaps to the generic SVG fallback',async()=>{
 await page.route('**/data/demo-operator-avatars/operator-01.svg',route=>route.abort());
 const card=await selectZone('RMU-01');
 await page.waitForFunction(()=>document.querySelector('#atlasInspection .asset-operator-avatar')?.getAttribute('src')?.endsWith('/default.svg'));
 const src=await card.locator('img.asset-operator-avatar').getAttribute('src');
 assert.match(src,/default\.svg$/);
 await page.unroute('**/data/demo-operator-avatars/operator-01.svg');
});
test('9. Profile requests lead to existing request/report page and do not mutate atlas records',async()=>{
 await selectAsset('P1');
 const beforeState=await page.evaluate(()=>JSON.stringify(window.__MEKONG_INTEGRATED__.resources));
 await page.locator('#atlasInspection [data-asset-profile-request]').click();
 assert.equal(await page.evaluate(()=>document.body.dataset.portalPage),'requests');
 assert.ok(await page.locator('#benefitRequestForm').count()>0);
 const afterState=await page.evaluate(()=>JSON.stringify(window.__MEKONG_INTEGRATED__.resources));
 assert.equal(afterState,beforeState);
});
test('10. Mobile view, native keyboard RMU selection and close button work',async()=>{
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>window.MekongPortal.navigate('map'));
 const zone=page.locator('#rmuBoundaryOverlay [data-zone-id="RMU-01"]').first();
 await zone.focus();await zone.press('Enter');
 const card=await assetCard();
 assert.match(await card.innerText(),/Nguyễn Văn An/);
 await page.screenshot({path:path.join(screenshotDir,'farmer-rmu01-mobile.png'),fullPage:true});
 await card.locator('[data-asset-profile-close]').click();
 assert.equal(await page.locator('#atlasInspection [data-asset-operator-profile]').count(),0);
 await selectZone('RMU-02');
 assert.equal(await page.locator('#atlasInspection [data-asset-operator-profile]').count(),1);
});
test('11. KO/VI/EN labels switch but synthetic name never auto-translates',async()=>{
 await selectZone('RMU-01');
 await page.evaluate(()=>window.MekongI18n.setLanguage('vi'));
 let t=await (await assetCard()).innerText();
 assert.match(t,/Người phụ trách tài nguyên nước/);
 assert.match(t,/Nguyễn Văn An/);
 await page.screenshot({path:path.join(screenshotDir,'farmer-profile-vi.png'),fullPage:true});
 await page.evaluate(()=>window.MekongI18n.setLanguage('en'));
 t=await (await assetCard()).innerText();
 assert.match(t,/Water asset operator/);assert.match(t,/Nguyễn Văn An/);
 await page.screenshot({path:path.join(screenshotDir,'farmer-profile-en.png'),fullPage:true});
 await page.evaluate(()=>window.MekongI18n.setLanguage('ko'));
});
test('12. No JavaScript page errors were raised during atlas/profile interactions',()=>{
 assert.deepEqual(failures,[]);
});
