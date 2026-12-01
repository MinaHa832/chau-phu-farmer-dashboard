const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {planningEngine}=require('./helpers/planning-engine.cjs');
const flow=require('../water-flow');
const farms=require('../supabase/pilot-farms.json');
const fixed=['03','06','09','12','15','18'].map(n=>'DEMO-RMU-'+n+'-C');

test('repair only the six authorized fictional crops; preserve all 54 IDs and farm inputs',()=>{
 assert.equal(farms.length,54);assert.equal(new Set(farms.map(f=>f.rmu)).size,18);
 const kept=farms.map(farm=>{
  if(!fixed.includes(farm.id))return farm;
  assert.equal(farm.crop,'mango');assert.equal(farm.previousDemoCrop,'jackfruit');
  const {crop,variety,demoCropRevision,previousDemoCrop,...inputs}=farm;return inputs;
 });
 // Baseline from the integrated main: every unaffected property is preserved.
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(kept)).digest('hex'),'6a409c01e6f51537f53f57b50783f259facb437193f13c9facc218be9a6592ee');
});

const scenarios=new Map();
function scenario(stage=1.5){
 if(scenarios.has(stage))return scenarios.get(stage);
 const models=flow.scenarioModels(1.5); // Keep the curve fixed as stage changes.
 flow.validateSharedSources(models);
 const engine=planningEngine();
 const records=models.flatMap(model=>{
  const result=flow.estimate(model,{stationId:model.stationId,stageM:stage,observedAt:new Date().toISOString()},{allowScenario:true});
  return Array.from({length:16},(_,i)=>({weekStart:engine.weekStart(i),rmu:model.rmu,availableM3:result.availableM3,method:'calibrated_stage',stageScenario:true}));
 });
 const calc=planningEngine(records),demand=farms.map(farm=>({farm,values:Array.from({length:16},(_,i)=>calc.computeWeek(farm,i))}));
 const output={calc,records,demand,plans:calc.simulateBalanceAllocation(demand)};
 scenarios.set(stage,output);return output;
}

test('the six C farms calculate throughout the season without inventing any jackfruit Kc',()=>{
 const {calc,demand,plans}=scenario();
 for(const f of demand.filter(x=>fixed.includes(x.farm.id)))for(const v of f.values){assert.equal(v.status,'valid');assert.ok(Number.isFinite(v.volume));}
 for(const rmu of fixed.map(x=>x.slice(5,-2)))assert.ok(plans.some(p=>!p.incompleteGroups.includes(rmu)));
 assert.deepEqual(JSON.parse(JSON.stringify(calc.BALANCE_WEIGHTS)),{risk:.45,wait:.30,equity:.15,effective:.10});
 assert.equal(calc.stageFor({...farms[8],crop:'jackfruit'},14,'2026-05-01').status,'nocrop');
 assert.equal(calc.stageFor({...farms[8],crop:'jackfruit'},14,'2026-01-01').kc,1.29);
 assert.equal(demand[0].values[0].status,'dry');assert.equal(demand[0].values[0].volume,0);
 assert.equal(plans[0].incompleteGroups.length,0);
});

test('rain credit is deducted once and every allocation obeys both demand and stage-derived RMU supply',()=>{
 const {records,demand,plans}=scenario();let rainCredit=0,allocated=0;
 for(const {values} of demand)for(const v of values)if(['valid','dry'].includes(v.status)){
  assert.ok(v.volume>=0);assert.ok(Math.abs(v.grossPlannedM3-v.effectiveRainCreditM3-v.volume)<1e-7);rainCredit+=v.effectiveRainCreditM3;
 }
 assert.ok(rainCredit>0);
 for(const [i,p] of plans.entries()){
  for(const row of p.rows){assert.ok(row.allocated>=0);assert.ok(row.allocated<=row.request+1e-7);allocated+=row.allocated;}
  for(const r of p.allocationByRmu){
   const s=records.find(x=>x.rmu===r.rmu&&x.weekStart===scenarioDate(i));
   assert.ok(r.allocated<=s.availableM3+1e-6);assert.ok(r.allocated<=r.requested+1e-6);
  }
 }
 assert.ok(allocated>0);
});
function scenarioDate(i){return new Date(Date.parse('2026-05-01T00:00:00Z')+i*7*86400000).toISOString().slice(0,10);}

test('a lower stage on the same curve lowers supply and propagates to allocation',()=>{
 const low=scenario(.8),high=scenario(1.5);
 const sum=xs=>xs.reduce((n,x)=>n+x,0);
 assert.ok(sum(low.records.map(x=>x.availableM3))<sum(high.records.map(x=>x.availableM3)));
 assert.ok(sum(low.plans.flatMap(x=>x.rows.map(r=>r.allocated)))<sum(high.plans.flatMap(x=>x.rows.map(r=>r.allocated))));
});
