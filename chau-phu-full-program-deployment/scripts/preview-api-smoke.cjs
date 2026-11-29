'use strict';
// Read-only HTTP smoke test for the exact PR Preview URL. Never sends credentials
// or attempts a mutation. A successful deployment build is not an API PASS.
const fs=require('node:fs');
const {URL}=require('node:url');
const target=process.env.MEKONG_PREVIEW_URL;
if(!target)throw Error('MEKONG_PREVIEW_URL_REQUIRED');
const origin=new URL(target);
if(origin.protocol!=='https:'||!origin.hostname.endsWith('.vercel.app')||
 origin.pathname!=='/'||origin.search||origin.hash)throw Error('INVALID_PREVIEW_HOST');
const tests=[
 {id:'session',path:'/api/session?action=status',validate:d=>
  d&&typeof d.enabled==='boolean'&&d.enabled===true&&typeof d.demoAvailable==='boolean'},
 {id:'mrc',path:'/api/mrc',validate:d=>
  d&&Array.isArray(d.stations)&&d.stations.length>0&&
  typeof d.source==='string'&&!Number.isNaN(Date.parse(d.fetchedAt||''))},
 {id:'history',path:'/api/history',validate:d=>
  d&&Array.isArray(d.readings)&&d.readings.length>0&&
  typeof d.source==='string'&&!Number.isNaN(Date.parse(d.fetchedAt||''))},
 {id:'weather',path:'/api/weather',validate:d=>
  d&&typeof d.current==='object'&&d.current!==null&&
  typeof d.timezone==='string'&&d.timezone.length>0},
 {id:'weather-history',path:'/api/weather-history',validate:d=>
  d&&Array.isArray(d.hourly?.time)&&d.hourly.time.length>0&&
  typeof d.source==='string'&&typeof d.archiveStart==='string'&&typeof d.archiveEnd==='string'}
];
async function run(check){
 const url=new URL(check.path,origin);
 let res,json,contentType='';
 try{
  const headers={accept:'application/json'};
  // Optional restricted staging CI secret. Never log its value, URL or headers.
  if(process.env.VERCEL_AUTOMATION_BYPASS_SECRET){
   headers['x-vercel-protection-bypass']=process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  }
  res=await fetch(url,{method:'GET',redirect:'manual',
   headers,signal:AbortSignal.timeout(12000)});
  contentType=res.headers.get('content-type')||'';
  if(res.status!==200)return {id:check.id,status:'UNVERIFIED',http:res.status,
   reason:res.status>=300&&res.status<400?'REDIRECT_OR_DEPLOYMENT_PROTECTION':
   res.status===401||res.status===403?'AUTH_OR_DEPLOYMENT_PROTECTION':'HTTP_NOT_200'};
  if(!contentType.includes('application/json'))return {id:check.id,status:'FAIL',
   http:200,reason:'NON_JSON_RESPONSE'};
  json=await res.json();
  const valid=check.validate(json);
  if(!valid)return {id:check.id,status:'FAIL',http:200,reason:'SCHEMA_OR_SERVER_AUTH_INVALID'};
  return {id:check.id,status:'PASS',http:200,
   recordCount:check.id==='mrc'?json.stations.length:
     check.id==='history'?json.readings.length:
     check.id==='weather-history'?json.hourly?.time?.length:undefined,
   fetchedAt:check.id==='mrc'||check.id==='history'?json.fetchedAt:undefined,
   archiveEnd:check.id==='weather-history'?json.archiveEnd:undefined};
 }catch(e){
  return {id:check.id,status:'UNVERIFIED',http:res?.status??null,
   reason:e?.name==='TimeoutError'?'TIMEOUT':'NETWORK_OR_JSON_ERROR',errorType:e?.name||'Error'};
 }
}
(async()=>{
 const results=await Promise.all(tests.map(run));
 const summary=['## Preview API pre-merge smoke (READ ONLY)',
  'Target: '+origin.origin,
  'No private credentials used; this does not prove five-role authentication or DB persistence.',
  '',
  '| Endpoint | Result | HTTP | Detail |',
  '|---|---|---|---|',
  ...results.map(x=>`| ${x.id} | ${x.status} | ${x.http??'—'} | ${x.reason||('records '+(x.recordCount??'schema valid'))} |`),
  '',
  'A non-PASS result blocks declaring API verification complete. This job never writes to Supabase or deploys to production.'].join('\n');
 fs.mkdirSync('artifacts',{recursive:true});
 fs.writeFileSync('artifacts/preview-api-smoke.json',JSON.stringify({
  previewOrigin:origin.origin,checkedAt:new Date().toISOString(),results},null,2));
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+'\n');
 console.log(summary);
 if(results.some(x=>x.status!=='PASS'))process.exitCode=1;
})().catch(err=>{console.error('PREVIEW_SMOKE_ERROR',err?.name);process.exitCode=1;});
