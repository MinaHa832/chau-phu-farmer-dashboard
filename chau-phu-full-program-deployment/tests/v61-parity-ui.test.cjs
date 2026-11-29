const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..');
test('V61 UI is additive to existing role portal; live cloud mode disables unpersisted edits',()=>{
 const src=fs.readFileSync(path.join(root,'v61-parity-ui.js'),'utf8');
 let box=null;const listeners={};
 const parent={append(el){box=el;}};
 const document={
   readyState:'complete',head:{append(){}},getElementById(id){return ['portalBenefitsContent','portalRequestsContent','portalReportsContent','portalScheduleContent'].includes(id)?parent:id==='v61ParityPanel'?box:null;},
   createElement(tag){return {tagName:tag,innerHTML:'',hidden:false,addEventListener(name,fn){this['on'+name]=fn}};},
   addEventListener(name,fn){listeners[name]=fn;},
 };
 const window={
   MekongV61Supervision:require('../v61-supervision.js'),
   MekongV61FormulaRegistry:require('../v61-formula-registry.js'),
   MekongCloud:{enabled:true},
   MekongPortal:{role:'farmer',scopeFarms:()=>[],allows:()=>false},
   __MEKONG_TEST__:{farms:[]},addEventListener(name,fn){listeners[name]=fn},
 };
 const ctx={window,document,localStorage:{getItem(){return null},setItem(){}},setTimeout(){}};
 vm.runInNewContext(src,ctx);
 assert.ok(box);assert.match(box.innerHTML,/Supabase/);
 assert.doesNotMatch(box.innerHTML,/data-v61-action=/);
 window.MekongCloud.enabled=false;window.MekongV61Parity.render();
 assert.match(box.innerHTML,/data-v61-action="open"/);
 assert.match(box.innerHTML,/DEMO|시연/);
});
test('original benefit and water/allocation logic not replaced by V61 bridge',()=>{
 const benefit=fs.readFileSync(path.join(root,'benefit-workflow.js'),'utf8');
 assert.match(benefit,/script\.dataset\.v61Parity = file/);
 assert.match(benefit,/function calculate\(record\)/);
 for(const file of ['formula-engine.js','v61-supervision.js','v61-formula-registry.js','v61-parity-ui.js'])assert.ok(benefit.includes(file));
 const core=fs.readFileSync(path.join(root,'water-flow.js'),'utf8');
 assert.match(core,/function scenarioModels/);
});
