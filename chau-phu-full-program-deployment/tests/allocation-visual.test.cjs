const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const source=html.slice(html.indexOf('  function renderAllocationVisual('),html.indexOf('  function renderCalendar('));
test('allocation cards render on first boot before the translation module loads',()=>{
 const elements={allocationVisualWeek:{value:'0'},rmuAllocationChart:{},allocationVisualCaption:{}};
 const context={window:{},$:id=>elements[id],asNumber:String,escapeHTML:String,weekStart:()=> '2026-05-01',dateShort:x=>x};
 const render=vm.runInNewContext(source+';renderAllocationVisual',context);
 render([{allocationByRmu:[{rmu:'RMU-09',requested:178.6,available:386.8,allocated:178.6,known:true,held:false}]}]);
 assert.match(elements.rmuAllocationChart.innerHTML,/공급 한도/);assert.match(elements.rmuAllocationChart.innerHTML,/배분 계획/);
 render([{allocationByRmu:[{rmu:'RMU-09',requested:178.6,available:386.8,allocated:0,known:true,held:true,demandIssues:[{name:'C',reason:'해당 월 Kc 미확보'}]}]}]);
 assert.match(elements.rmuAllocationChart.innerHTML,/산출된 일부 수요/);assert.match(elements.rmuAllocationChart.innerHTML,/C: 해당 월 Kc 미확보/);
});
