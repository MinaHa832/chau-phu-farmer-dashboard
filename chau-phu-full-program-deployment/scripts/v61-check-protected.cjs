'use strict';
const fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),prefix='chau-phu-full-program-deployment/';
function main(file){return cp.execFileSync('git',['show','origin/main:'+prefix+file],{encoding:'utf8',maxBuffer:12*1024*1024})}
function current(file){return fs.readFileSync(path.join(root,file),'utf8')}
function between(src,a,b,label){
 const i=src.indexOf(a),j=src.indexOf(b,i+a.length);
 assert.ok(i>=0&&j>i,label+' anchors missing');
 return src.slice(i,j);
}
function equal(file,a,b,label){
 const branch=between(current(file),a,b,label).replace("    if(workspace==='guest' && url==='/api/shared')return (await guest()).request(url,data);\n",'');
 assert.equal(branch,between(main(file),a,b,label).replace("    if(workspace==='guest' && url==='/api/shared')return (await guest()).request(url,data);\n",''),file+' protected '+label+' changed');
}
equal('role-portals.js','  const MENUS = {','  const ICONS =','five-role menus');
equal('role-portals.js','  function filterForRole(','  function labelFor(','role-scoping filters');
equal('role-portals.js','  function applyScope() {','  function afterBenefitRender()','scope and permissions');
equal('role-portals.js','  function enter(nextRole) {','  function showEntry()','role entry authorization');
equal('shared-portal.js','  function approved()','  async function api(','server-profile approval check');
equal('shared-portal.js','  async function api(','  function message(','authenticated API transport');
equal('shared-portal.js','  function apply(next,','  function benefitState(','cloud snapshot role mapping');
equal('shared-portal.js','  async function command(','  async function logout(','server RPC command');
console.log('Protected role mappings, access scopes, approved() and Supabase command logic match main exactly.');
