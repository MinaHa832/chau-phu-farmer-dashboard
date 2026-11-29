(function(root,factory){
  const api=factory(typeof module==='object'&&module.exports?require('./formula-engine.js'):root.MekongFormula);
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MekongV61FormulaRegistry=api;
})(typeof window==='undefined'?globalThis:window,function(engine){
  'use strict';
  // The V61 formula lifecycle is a draft/preview registry, not a payment engine.
  if(!engine||typeof engine.calculate!=='function')throw Error('FORMULA_ENGINE_REQUIRED');
  const copy=x=>JSON.parse(JSON.stringify(x));
  const present=x=>x!==null&&x!==undefined&&String(x).trim()!=='';
  const name=x=>typeof x==='string'&&/^[A-Za-z_][A-Za-z0-9_]*$/.test(x);
  function register(existing,draft){
    if(!Array.isArray(existing))throw Error('INVALID_REGISTRY');
    if(!name(draft?.name)||!present(draft.version)||!present(draft.author))throw Error('INVALID_FORMULA_METADATA');
    if(existing.some(x=>x.name===draft.name&&String(x.version)===String(draft.version)))throw Error('DUPLICATE_FORMULA_VERSION');
    const schema=draft.inputSchema||{},keys=Object.keys(schema);
    if(keys.length<2||keys.some(k=>!name(k)||!engine.units.includes(schema[k]?.unit)||!present(schema[k]?.source)))throw Error('INVALID_INPUT_SCHEMA');
    if(new Set(keys.map(k=>schema[k].source)).size!==keys.length)throw Error('DUPLICATE_INPUT_SOURCE');
    if(!engine.units.includes(draft.outputUnit))throw Error('INVALID_OUTPUT_UNIT');
    engine.parse(draft.expression,keys);
    return Object.freeze({id:draft.id||draft.name+'@'+draft.version,name:draft.name,version:String(draft.version),
      author:String(draft.author),expression:draft.expression,inputSchema:copy(schema),outputUnit:draft.outputUnit,
      source:draft.source||'DEMO_ASSUMPTION',scope:'DEMO_ONLY',status:'DRAFT',createdAt:new Date().toISOString()});
  }
  function testFormula(formula,values){
    if(formula.scope==='DEMO_REFERENCE'||formula.status==='APPROVED_DEMO')throw Error('FORMULA_READ_ONLY');
    const result=engine.calculate(formula,values);let missingRejected=false;
    try{engine.calculate(formula,{})}catch(_){missingRejected=true}
    if(!missingRejected)throw Error('MISSING_INPUT_TEST_FAILED');
    return {formula:{...copy(formula),status:'TESTED'},sample:{inputs:copy(values),result,unit:formula.outputUnit,missingRejected}};
  }
  function approve(formula,reviewer){
    if(!present(reviewer)||formula.status!=='TESTED'||formula.scope!=='DEMO_ONLY')throw Error('FORMULA_NOT_TESTED');
    if(String(reviewer)===String(formula.author))throw Error('SELF_APPROVAL_FORBIDDEN');
    return {...copy(formula),status:'APPROVED_DEMO',reviewer:String(reviewer),approvedAt:new Date().toISOString()};
  }
  function run(formula,values){
    if(!['TESTED','APPROVED_DEMO'].includes(formula.status))throw Error('FORMULA_NOT_TESTED');
    const value=engine.calculate(formula,values);
    return {id:formula.id+'-run-'+Date.now(),formulaId:formula.id,version:formula.version,
      formulaSnapshot:copy(formula),inputSnapshot:copy(values),value,unit:formula.outputUnit,
      status:'DEMO_SIMULATED',notPayable:true,at:new Date().toISOString()};
  }
  return {register,testFormula,approve,run};
});
