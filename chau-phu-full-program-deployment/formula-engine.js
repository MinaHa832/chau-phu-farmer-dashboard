(function(root){
'use strict';
const units=['VND','m3','kWh','L','h','1'];
function parse(text,names){
 const tokens=String(text).match(/\s*(?:([A-Za-z_][A-Za-z0-9_]*)|(\d+(?:\.\d+)?)|([()+*/-]))/gy); // Verify that no characters were skipped.
 if(!tokens||tokens.join('').trim()!==String(text).trim())throw Error('허용되지 않은 수식 문자가 있습니다.');
 let i=0;const t=tokens.map(x=>x.trim());
 function atom(){let v=t[i++];if(v==='('){let n=sum();if(t[i++]!==')')throw Error('괄호가 맞지 않습니다.');return n}if(v==='-')return {op:'neg',arg:atom()};if(/^\d/.test(v||''))return {op:'number',value:Number(v)};if(names.includes(v))return {op:'variable',name:v};throw Error('알 수 없는 변수 또는 잘못된 수식: '+v)}
 function product(){let n=atom();while(t[i]==='*'||t[i]==='/'){let op=t[i++];n={op,left:n,right:atom()}}return n}
 function sum(){let n=product();while(t[i]==='+'||t[i]==='-'){let op=t[i++];n={op,left:n,right:product()}}return n}
 let ast=sum();if(i!==t.length)throw Error('수식 끝을 확인하세요.');return ast;
}
function combine(a,b,sign){let out={...a};for(const [k,v] of Object.entries(b))out[k]=(out[k]||0)+sign*v;for(const k of Object.keys(out))if(!out[k])delete out[k];return out}
function same(a,b){return JSON.stringify(Object.entries(a).sort())===JSON.stringify(Object.entries(b).sort())}
function evaluate(ast,schema,values){
 function walk(n){if(n.op==='number')return {value:n.value,dim:{}};if(n.op==='variable'){const def=schema[n.name],value=values[n.name];if(!def||!units.includes(def.unit))throw Error('단위 미확인: '+n.name);if(value===undefined||value===null||value===''||!Number.isFinite(Number(value)))throw Error('입력 누락: '+n.name);return {value:Number(value),dim:def.unit==='1'?{}:{[def.unit]:1}}}if(n.op==='neg'){let a=walk(n.arg);return {value:-a.value,dim:a.dim}}let a=walk(n.left),b=walk(n.right),value,dim;if(n.op==='+'||n.op==='-'){if(!same(a.dim,b.dim))throw Error('더하거나 빼는 단위가 다릅니다.');dim=a.dim;value=n.op==='+'?a.value+b.value:a.value-b.value}else{if(n.op==='/'&&b.value===0)throw Error('0으로 나눌 수 없습니다.');dim=combine(a.dim,b.dim,n.op==='*'?1:-1);value=n.op==='*'?a.value*b.value:a.value/b.value}if(!Number.isFinite(value))throw Error('계산 결과가 유효하지 않습니다.');return {value,dim}}
 return walk(ast);
}
function calculate(formula,values){const names=Object.keys(formula.inputSchema||{});if(!names.length)throw Error('입력 스키마가 없습니다.');let result=evaluate(parse(formula.expression,names),formula.inputSchema,values);const out=formula.outputUnit==='1'?{}:{[formula.outputUnit]:1};if(!units.includes(formula.outputUnit)||!same(result.dim,out))throw Error('출력 단위가 수식 차원과 일치하지 않습니다.');return result.value}
const api={parse,calculate,units};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.MekongFormula=api;
})(typeof window==='undefined'?globalThis:window);
