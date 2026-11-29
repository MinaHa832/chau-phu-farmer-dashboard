// One-time, idempotent surgical update of the large embedded index.html.
// Run on the integration branch only; never replace the original computeWeek formula.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const file=path.join(__dirname,'..','index.html');
let html=fs.readFileSync(file,'utf8');
function replaceOnce(before,after,label){
  const parts=html.split(before);
  if(parts.length!==2)throw Error('Unexpected index source at '+label+' (found '+(parts.length-1)+')');
  html=parts.join(after);
}
if(html.includes('v61-daily-parity: daily output without changing weekly formulas')){
  console.log('Already patched; leaving index unchanged');process.exit(0);
}
replaceOnce("grossPlannedM3:0,effectiveRainCreditM3:0,days:7,activeDays:0,dryDays:0,climateDays:0,missingDays:0,",
"grossPlannedM3:0,effectiveRainCreditM3:0,days:7,activeDays:0,dryDays:0,climateDays:0,missingDays:0,daily:[],",
'daily output field');
replaceOnce("const dt=addDays(out.period,d),p=dailyProfile(f,dt);",
`const dt=addDays(out.period,d),p=dailyProfile(f,dt);
      // v61-daily-parity: daily output without changing weekly formulas.
      const dailyRow={date:dt,age:p.age,stage:p.stage,status:p.status,
        et0:p.et0,kc:p.kc,etC:p.etC,rain:p.rain??null,effectiveRainMm:null,
        netMm:null,plannedM3:null,awdDry:false,
        climateSource:null,climateStatus:p.status==='missing'?'CLIMATE_MISSING':p.status,
        finalWeekStatus:null};
      out.daily.push(dailyRow);`,
'daily row initialization');
replaceOnce("sources.add(weatherStatus(dt));","sources.add(weatherStatus(dt));dailyRow.climateSource=weatherStatus(dt);dailyRow.climateStatus='CLIMATE_AVAILABLE';",'daily climate provenance');
replaceOnce("etc+=p.etC;const dailyNet=Math.max(0,p.etC-pe);net+=dailyNet;",
"etc+=p.etC;const dailyNet=Math.max(0,p.etC-pe);net+=dailyNet;dailyRow.effectiveRainMm=pe;dailyRow.netMm=dailyNet;",
'daily net without duplicate rain subtraction');
replaceOnce("if(dry){dryDays++;continue}","dailyRow.awdDry=dry;if(dry){dryDays++;dailyRow.plannedM3=0;continue}",'AWD plan zero only');
replaceOnce("planned+=(dailyNet*volumeFactor);}","planned+=(dailyNet*volumeFactor);dailyRow.plannedM3=dailyNet*volumeFactor;}",'daily planned volume using original factor');
replaceOnce("    WEEK_CACHE.set(key,out);return out;",
`    // Keep daily values provisional when the existing weekly gate is incomplete.
    out.daily.forEach(day=>{day.finalWeekStatus=out.status;if(['pre','ended'].includes(day.status))day.plannedM3=0;});
    WEEK_CACHE.set(key,out);return out;`,
'preserve original weekly finalization');
replaceOnce("values.map(v=>cellHTML(v,field)).join('')",
`values.map((v,i)=>cellHTML(v,field).replace('</td>','<button type="button" class="btn btn-secondary btn-small" data-calendar-day-farm="'+escapeHTML(farm.id)+'" data-calendar-day-week="'+i+'">일별</button></td>')).join('')`,
'calendar day detail link');
fs.writeFileSync(file,html);
console.log('Patched daily[] (without replacing current computeWeek) and calendar daily links');
