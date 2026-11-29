const {test}=require('node:test');const assert=require('node:assert/strict');const x=require('../v61-formula-registry.js');
const draft=()=>({name:'COST_DELTA',version:'1',author:'platform',expression:'C0 - C1',
 inputSchema:{C0:{unit:'VND',source:'baselineCosts'},C1:{unit:'VND',source:'actualCosts'}},outputUnit:'VND'});
test('versioned V61 formula drafts, samples and immutable snapshots do not become payouts',()=>{
 const d=x.register([],draft());assert.equal(d.status,'DRAFT');
 const {formula}=x.testFormula(d,{C0:100,C1:60});assert.equal(formula.status,'TESTED');
 assert.throws(()=>x.approve(formula,'platform'),/SELF_APPROVAL/);
 const approved=x.approve(formula,'manager');assert.equal(approved.status,'APPROVED_DEMO');
 const snap=x.run(approved,{C0:100,C1:60});assert.equal(snap.value,40);assert.equal(snap.notPayable,true);
 assert.equal(snap.formulaSnapshot.status,'APPROVED_DEMO');assert.equal(d.status,'DRAFT');
});
test('missing inputs, wrong units, duplicate versions and duplicate source fields rejected',()=>{
 const d=x.register([],draft());
 assert.throws(()=>x.testFormula(d,{C0:1}),/입력 누락/);
 assert.throws(()=>x.register([d],draft()),/DUPLICATE_FORMULA_VERSION/);
 assert.throws(()=>x.register([],{...draft(),inputSchema:{C0:{unit:'VND',source:'same'},C1:{unit:'VND',source:'same'}}}),/DUPLICATE_INPUT_SOURCE/);
 const wrong=x.register([],{...draft(),inputSchema:{C0:{unit:'VND',source:'base'},C1:{unit:'m3',source:'actual'}}});assert.throws(()=>x.testFormula(wrong,{C0:1,C1:2}),/단위/);
});
test('approved formula cannot be modified via draft test, formula code is restricted',()=>{
 const d=x.register([],draft());const a=x.approve(x.testFormula(d,{C0:10,C1:1}).formula,'manager');
 assert.throws(()=>x.testFormula(a,{C0:10,C1:1}),/READ_ONLY/);
 assert.throws(()=>x.register([],{...draft(),expression:'alert(1)'}),/허용되지 않은|알 수 없는 변수/);
 assert.equal(x.run(a,{C0:10,C1:9}).value,1);
});
