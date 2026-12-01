// Exercise the shipping functions and embedded archive, not copies of formulas.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const embedded=id=>html.match(new RegExp('<script id="'+id+'"[^>]*>([\\s\\S]*?)</script>'))[1];
function section(from,to){const start=html.indexOf(from),end=html.indexOf(to,start+from.length);if(start<0||end<0)throw Error('Shipping function boundary changed: '+from);return html.slice(start,end);}
function planningEngine(supplyRecords=[]){
 const context={TextDecoder,Uint8Array,Intl,Date,Map,Set,atob:s=>Buffer.from(s,'base64').toString('binary'),
  $:id=>({textContent:embedded(id)}),dataset:JSON.parse(embedded('built-in-data')),
  number:Number,calendarStart:'2026-05-01',WEEK_COUNT:16,DAY:86400000,WEEK_CACHE:new Map(),
  RMUS:Array.from({length:18},(_,i)=>({id:'RMU-'+String(i+1).padStart(2,'0')})),
  window:{MekongWeeklySupply:{isDemoMode:()=>true,get:(weekStart,rmu)=>supplyRecords.find(x=>x.weekStart===weekStart&&x.rmu===rmu)}}};
 // Explicit boundaries keep transport/UI setup out of this pure calculation VM.
 const climate=section('  const LIVE_LAT=','  function recordDiagnostic(');
 const core=section('  function getParam(', '  // A full period');
 return vm.runInNewContext(
  section('  const utc=','  function normalizeFarmRecord(')+
  climate+section('  function parseCSV(', '  function convertCSV(')+core+
  section('  const BALANCE_WEIGHTS=', '  function renderBalanceAllocation(')+
  ';loadEmbeddedClimateArchive();({computeWeek,stageFor,simulateBalanceAllocation,BALANCE_WEIGHTS,dataset,weekStart});',context);
}
module.exports={planningEngine};
