const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
test('entry offers only farmer and operations, with four staff roles deferred until second step',()=>{
 const entry={innerHTML:'',classList:{toggle(){}}};
 const ctx={window:{MekongI18n:{language:'ko',t:k=>k}},localStorage:{getItem:()=>null},
  document:{getElementById:id=>id==='portalEntry'?entry:null,querySelector:()=>null}};
 vm.runInNewContext(fs.readFileSync(path.join(root,'shared-portal.js'),'utf8'),ctx);
 vm.runInNewContext(fs.readFileSync(path.join(root,'role-portals.js'),'utf8'),ctx);
 const portal=ctx.window.MekongPortal;portal.renderEntry();
 assert.equal((entry.innerHTML.match(/data-enter-role=/g)||[]).length,1);
 assert.match(entry.innerHTML,/data-enter-role="farmer"/);
 assert.match(entry.innerHTML,/data-entry-operators/);
 assert.doesNotMatch(entry.innerHTML,/data-enter-role="(operator|cooperative|platform|manager)"/);
 assert.match(entry.innerHTML,/어떻게 시작하시겠어요\?/);
 assert.match(entry.innerHTML,/href="\.\/\?mode=guest"/);
});
test('Supabase gate uses presentation-only staging but retains server approval and command logic',()=>{
 const source=fs.readFileSync(path.join(root,'shared-portal.js'),'utf8');
 assert.match(source,/gateStage==='choice'/);assert.match(source,/gateStage==='operators'/);
 assert.match(source,/data-cloud-request-role/);
 assert.match(source,/profile\(\)\.role/);
 assert.match(source,/if\(!active\|\|!approved\(\)\)throw/);
});
