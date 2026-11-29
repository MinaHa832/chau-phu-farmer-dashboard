'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const model=require('../water-asset-profile-model');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const embedded=id=>{
 const match=html.match(new RegExp('<script id="'+id+'" type="application/json">([\\s\\S]*?)<\\/script>'));
 assert.ok(match,'Missing existing embedded data: '+id);
 return JSON.parse(match[1]);
};
const atlas=embedded('water-atlas-data'),geometry=embedded('rmu-geometry');
const profiles=require('../data/demo-operator-profiles.json');
const assignments=require('../data/demo-water-asset-assignments.json');
const directory=model.createDirectory({atlas,geometry,profiles,assignments});
const res=id=>model.resolve(directory,id);
test('same 36 map IDs and 18 RMUs; 54 coverage records, no fabricated mapping row',()=>{
 const c=model.coverage(directory);assert.equal(c.totalAtlasAssets,36);assert.equal(c.totalRmus,18);
 assert.equal(c.total,54);assert.equal(c.records.length,54);assert.deepEqual(c.issues,[]);
 const ids=new Set([...atlas.resources.map(x=>x.id),...geometry.features.map(x=>x.properties.id)]);
 assert.deepEqual(new Set(assignments.assignments.map(x=>x.assetId)),ids);
});
test('all RMU-01..18 records resolve a unique fictional operator and no auth user',()=>{
 const zones=geometry.features.map(x=>x.properties.id);
 assert.equal(new Set(zones).size,18);
 assert.equal(profiles.profiles.length,18);
 for(const zone of zones){const o=res(zone);assert.ok(o.operator);assert.deepEqual(o.operator.assignedRmuIds,[zone]);
  assert.equal(o.operator.profileSource,'DEMO_SYNTHETIC');assert.equal(o.operator.verificationStatus,'demo');
  assert.equal(o.verified,false);assert.match(o.operator.displayName,/\S/);
  assert.ok(!('email' in o.operator));assert.ok(!('phone' in o.operator));}
});
test('map waterway C02, pump P1 and gate G207 use their original source IDs',()=>{
 for(const [id,type] of [['C02','waterway'],['P1','pump'],['G207','gate']]){
  const o=res(id);assert.equal(o.asset.id,id);assert.equal(o.asset.type,type);
  assert.ok(o.operator);assert.equal(o.assignment.source,'DEMO_ASSUMPTION');
  assert.equal(o.assignment.operatingResponsibilityVerified,false);
 }
});
test('all 8 pumps, 5 gates and 22 waterways are explicitly inspected',()=>{
 const rows=model.coverage(directory).records;
 for(const [type,n] of [['waterway',22],['pump',8],['gate',5],['case',1],['rmu',18]])
  assert.equal(rows.filter(x=>x.assetType===type).length,n);
 for(const x of atlas.resources)assert.ok(assignments.assignments.find(y=>y.assetId===x.id));
});
test('Hau River mainstem C01 and historical D01 never receive an invented local operator',()=>{
 for(const id of ['C01','D01']){
  const o=res(id);assert.equal(o.operator,null);assert.equal(o.displayStatus,'OPERATOR_UNVERIFIED');
  assert.equal(o.photoUrl,model.FALLBACK_AVATAR);
 }
});
test('unknown ID and unassigned asset do not fall back to the wrong operator',()=>{
 for(const id of ['MISSING','P999','RMU-99']){
  const o=res(id);assert.equal(o.operator,null);assert.equal(o.assignmentStatus,'ASSET_NOT_FOUND');
 }
});
test('missing operatorId does not silently pick a default person',()=>{
 const a=JSON.parse(JSON.stringify(assignments));
 a.assignments.find(x=>x.assetId==='P1').operatorId='OP-DEMO-DOES-NOT-EXIST';
 const d=model.createDirectory({atlas,geometry,profiles,assignments:a});
 assert.equal(model.resolve(d,'P1').operator,null);
 assert.equal(model.resolve(d,'P1').assignmentStatus,'OPERATOR_ID_NOT_FOUND');
});
test('profile wrong RMU or missing asset affiliation is rejected',()=>{
 const p=JSON.parse(JSON.stringify(profiles)),id=res('P1').operator.operatorId;
 p.profiles.find(x=>x.operatorId===id).assignedAssetIds=[];
 const d=model.createDirectory({atlas,geometry,profiles:p,assignments});
 assert.equal(model.resolve(d,'P1').operator,null);
 assert.equal(model.resolve(d,'P1').assignmentStatus,'PROFILE_SCOPE_OR_PROVENANCE_MISMATCH');
});
test('no precise fabricated facility coordinates or false jurisdiction flags',()=>{
 for(const a of assignments.assignments){
  assert.ok(!('latitude' in a));assert.ok(!('longitude' in a));assert.ok(!('point' in a));
  assert.equal(a.verifiedFacilityLocation,false);assert.equal(a.operatingResponsibilityVerified,false);
  assert.notEqual(a.assignmentStatus,'VERIFIED');
 }
});
test('every fictional avatar file and default avatar SVG exist with correct local path',()=>{
 for(const p of profiles.profiles){
  assert.match(p.photoUrl,/^\.\/data\/demo-operator-avatars\/operator-\d{2}\.svg$/);
  const f=path.join(root,p.photoUrl.slice(2));assert.ok(fs.existsSync(f),f);
  assert.match(fs.readFileSync(f,'utf8'),/<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
 }
 assert.ok(fs.existsSync(path.join(root,model.FALLBACK_AVATAR.slice(2))));
});
test('bad remote/unsafe avatar URL is never opened; local default substituted',()=>{
 const p=JSON.parse(JSON.stringify(profiles));
 p.profiles[0].photoUrl='https://social.example/photo.jpg';
 const d=model.createDirectory({atlas,geometry,profiles:p,assignments});
 const out=model.resolve(d,'RMU-01');assert.equal(out.photoUrl,model.FALLBACK_AVATAR);
});
test('RMU resource directory is demonstrative and omits mainstem C01',()=>{
 const list=model.assetsForRmu(directory,'RMU-01');
 assert.ok(list.length>0);
 assert.ok(list.every(x=>x.assignment.rmuIds.includes('RMU-01')));
 assert.ok(!list.some(x=>x.asset.id==='C01'));
});
test('no profile data includes login, private contact or disciplinary information',()=>{
 const source=JSON.stringify(profiles);
 for(const field of ['loginEmail','personalPhone','salary','incidentText','password',
   'supabaseUserId','disciplinaryMemo'])assert.ok(!source.includes('"'+field+'"'));
});
test('duplicate IDs and unknown/orphan assignment are rejected or audited',()=>{
 const copy=JSON.parse(JSON.stringify(profiles));copy.profiles.push(copy.profiles[0]);
 assert.throws(()=>model.createDirectory({atlas,geometry,profiles:copy,assignments}),/DUPLICATE_OR_INVALID_ID/);
 const a=JSON.parse(JSON.stringify(assignments));
 a.assignments.push({assetId:'FICTITIOUS',assetType:'pump',operatorId:'OP-DEMO-RMU-01',rmuIds:['RMU-01']});
 const d=model.createDirectory({atlas,geometry,profiles,assignments:a});
 assert.ok(model.coverage(d).issues.some(x=>x.issue==='ORPHAN_ASSIGNMENT'));
});
test('real-person replacement needs server authorization, photo consent and audited version',()=>{
 assert.throws(()=>model.createVerifiedProfileProposal({operatorId:'x'},{}),/SERVER_APPROVAL/);
 const approval={serverAttested:true,status:'APPROVED',approvalId:'APPROVAL-123',
   evidenceIds:['verified-document'],actorId:'profile-admin'};
 assert.throws(()=>model.createVerifiedProfileProposal({operatorId:'x',displayName:'x',
  assignedRmuIds:['RMU-01'],assignedAssetIds:['P1']},approval),/VERIFIED_CONSENT/);
 const proposed=model.createVerifiedProfileProposal({operatorId:'OPA',displayName:'Approved Person',
  assignedRmuIds:['RMU-01'],assignedAssetIds:['P1'],roleLabel:'operator',
  profileVersion:2,profilePhotoConsentVerified:true,assignmentVerified:true},approval);
 assert.equal(proposed.serverPersistenceRequired,true);
 assert.equal(proposed.historicalRecordsRemainImmutable,true);
 assert.equal(res('P1').operator.profileSource,'DEMO_SYNTHETIC');
});
test('trilingual panel, keyboard and existing request route are wired without data mutation',()=>{
 const panel=fs.readFileSync(path.join(root,'asset-operator-profiles.js'),'utf8');
 const workspace=fs.readFileSync(path.join(root,'workspace-features.js'),'utf8');
 assert.match(panel,/ko:\{/);assert.match(panel,/vi:\{/);assert.match(panel,/en:\{/);
 assert.match(panel,/__MEKONG_INTEGRATED__/);
 assert.match(panel,/MutationObserver/);
 assert.match(panel,/MekongPortal\.navigate\('requests'\)/);
 assert.match(panel,/data-asset-profile-close/);
 assert.match(workspace,/water-asset-profile-model\.js/);
 assert.match(workspace,/asset-operator-profiles\.js/);
 for(const name of ['weekly-supply.js','benefit-settlement.js','delivery-compliance.js'])
  assert.ok(fs.existsSync(path.join(root,name)));
});
