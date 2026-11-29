const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const ui=require('../awd-daily-view.js');
const add=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const daysBetween=(a,b)=>Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000);
function fromEmbedded(missing=false){
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const a=html.indexOf('  function dailyProfile(f,dt)'),b=html.indexOf('  // A full period is computed only',a);
 assert.ok(a>0&&b>a,'dailyProfile/computeWeek must remain in current index');
 const ctx={dataset:{meta:{version:'test'}},climateMode:'csv',apiVersion:1,calendarStart:'2024-01-26',
  daysBetween,addDays:add,weekStart:i=>add('2024-01-26',i*7),
  stageFor:(f,age)=>age<0?{status:'pre',label:'파종 전',kc:0}:{status:'active',label:'생육',kc:1},
  weatherFor:d=>missing&&d==='2024-01-30'?null:{et0:5,rain:0},
  weatherStatus:()=> 'SYNTHETIC_TEST_CLIMATE',goodClimate:x=>!!x,
  efficiency:()=>1,conveyance:()=>1,todayVietnam:()=> '2024-01-01',
  monthLast:()=> '2024-01-31'};
 vm.createContext(ctx);vm.runInContext(html.slice(a,b)+'\nthis.computeWeek=computeWeek;',ctx);
 return ctx.computeWeek;
}
test('current AWD weekly formula is unchanged; all seven daily plans sum to same result',()=>{
 const compute=fromEmbedded();const f={id:'F1',crop:'rice',awd:true,start:'2024-01-01',area:2};
 const on=compute(f,0),off=compute({...f,awd:false},0);
 assert.equal(on.daily.length,7);assert.equal(on.daily.filter(x=>x.awdDry).length,4);
 assert.equal(on.volume,300);assert.equal(off.volume,700);assert.equal(on.etc,off.etc);
 assert.equal(on.daily.reduce((s,x)=>s+x.plannedM3,0),on.volume);
 assert.equal(on.daily.filter(x=>x.awdDry).every(x=>x.plannedM3===0),true);
 assert.equal(on.daily[0].climateSource,'SYNTHETIC_TEST_CLIMATE');
 assert.equal(off.daily.reduce((s,x)=>s+x.plannedM3,0),off.volume);
});
test('missing daily weather stays N/A and never turns incomplete weekly plan into zero',()=>{
 const compute=fromEmbedded(true),f={id:'F1',crop:'rice',awd:true,start:'2024-01-01',area:2};
 const w=compute(f,0),row=w.daily.find(x=>x.date==='2024-01-30');
 assert.equal(w.volume,null);assert.equal(row.status,'missing');assert.equal(row.plannedM3,null);
 assert.equal(row.climateStatus,'CLIMATE_MISSING');
 const view=ui.details({rows:[{farm:f,plannedM3:null,actualM3:null}],weekIndex:0,selectedFarmId:f.id,language:'en',getWeek:()=>w});
 assert.equal(view.dailyTotal,null);assert.match(view.html,/Incomplete week/);
});
test('actual schedule detail correctly separates plan, RMU allocation, measured delivery and AWD history',()=>{
 const farm={id:'F1',name:'Farm 1',crop:'rice',awd:true,area:2};
 const daily=Array.from({length:7},(_,i)=>({date:add('2024-01-26',i),age:26+i,stage:'생육',status:'active',et0:5,kc:1,etC:5,rain:0,effectiveRainMm:0,netMm:5,plannedM3:i<4?0:100,awdDry:i<4,climateSource:'TEST'}));
 const week={status:'valid',volume:300,period:'2024-01-26',daily};
 const result=ui.details({rows:[{farm,plannedM3:240,actualM3:null}],selectedFarmId:'F1',language:'ko',getWeek:()=>week,getHistory:()=>[{farmId:'F1',status:'AWD_REVISED',plannedStart:'2024-01-26',plannedEnd:'2024-02-01'}]});
 assert.equal(result.consistent,true);assert.equal(result.dailyTotal,300);
 assert.match(result.html,/240/);assert.match(result.html,/N\/A/);assert.match(result.html,/AWD_REVISED/);
 assert.equal((result.html.match(/data-awd-daily-date=/g)||[]).length,7);
 const hidden=ui.details({rows:[{farm,plannedM3:240,actualM3:null}],selectedFarmId:'F2',language:'en',getWeek:()=>week});
 assert.equal(hidden.farmId,'F1');
});
test('existing renderSchedule uses day detail and calendar has per-farm week link',()=>{
 const role=fs.readFileSync(path.join(root,'role-portals.js'),'utf8');
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert.match(role,/MekongAwdDaily\?\.render\(/);
 assert.match(role,/data-awd-detail-farm/);
 assert.match(role,/dataset\.calendarDayFarm/);
 assert.match(html,/data-calendar-day-farm/);
});
