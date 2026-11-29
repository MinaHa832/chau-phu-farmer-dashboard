'use strict';
// Synthetic map directory. Never grants roles or changes service allocations.
// UMD for browser + Node tests; actual profiles require a separate server approval path.
(function(root,factory){
 const api=factory();
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 if(root)root.MekongWaterAssetProfileModel=api;
})(typeof window!=='undefined'?window:undefined,function(){
 const TYPES=new Set(['waterway','pump','gate','intake','rmu','case']);
 const LOCAL_AVATAR=/^\.\/data\/demo-operator-avatars\/[a-z0-9-]+\.svg$/;
 const FALLBACK_AVATAR='./data/demo-operator-avatars/default.svg';
 const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const list=x=>Array.isArray(x)?x:[];
 function records(d,key){return Array.isArray(d)?d:list(d?.[key]);}
 function indexBy(list,key){
  const map=new Map();
  for(const row of list){if(!isObject(row)||typeof row[key]!=='string'||!row[key].trim()||map.has(row[key]))throw Error('DUPLICATE_OR_INVALID_ID:'+key);map.set(row[key],row);}
  return map;
 }
 function createDirectory({atlas,geometry,profiles,assignments}={}){
  if(!isObject(atlas)||!Array.isArray(atlas.resources)||!isObject(geometry)||!Array.isArray(geometry.features))
   throw Error('ATLAS_SOURCE_REQUIRED');
  const resources=indexBy(atlas.resources,'id');
  const zones=indexBy(geometry.features.map(f=>({id:f?.properties?.id})), 'id');
  const people=indexBy(records(profiles,'profiles'),'operatorId');
  const links=indexBy(records(assignments,'assignments'),'assetId');
  return {resources,zones,people,links,atlas,geometry,profiles,assignments};
 }
 function getAsset(directory,assetId){
  const resource=directory.resources.get(assetId);
  if(resource)return {id:resource.id,type:resource.type,name:resource.name,
    geometryStatus:resource.geometry_status||'UNVERIFIED',source:'EXISTING_WATER_ATLAS'};
  if(directory.zones.has(assetId))return {id:assetId,type:'rmu',name:assetId,
    geometryStatus:'PHOTO_TRANSCRIBED_ESTIMATE_NOT_SURVEYED',source:'EXISTING_RMU_GEOMETRY'};
  return null;
 }
 function fallback(asset,status='UNASSIGNED'){
  return {asset,assignment:null,operator:null,displayStatus:'OPERATOR_UNVERIFIED',
    assignmentStatus:status,verified:false,photoUrl:FALLBACK_AVATAR};
 }
 function resolve(directory,assetId){
  const asset=getAsset(directory,assetId);
  if(!asset)return fallback(null,'ASSET_NOT_FOUND');
  const assignment=directory.links.get(assetId);
  if(!assignment)return fallback(asset,'ASSIGNMENT_NOT_FOUND');
  if(assignment.assetId!==asset.id||assignment.assetType!==asset.type||
     !Array.isArray(assignment.rmuIds)||!TYPES.has(assignment.assetType))
   return fallback(asset,'INVALID_ASSIGNMENT');
  const opId=assignment.operatorId;
  if(!opId)return {...fallback(asset,assignment.assignmentStatus||'NOT_ASSIGNED'),assignment};
  const operator=directory.people.get(opId);
  if(!operator)return {...fallback(asset,'OPERATOR_ID_NOT_FOUND'),assignment};
  if(operator.profileSource!=='DEMO_SYNTHETIC'||operator.verificationStatus!=='demo'||
    !Array.isArray(operator.assignedAssetIds)||!operator.assignedAssetIds.includes(assetId)||
    !Array.isArray(operator.assignedRmuIds)||
    !assignment.rmuIds.every(x=>operator.assignedRmuIds.includes(x)))
   return {...fallback(asset,'PROFILE_SCOPE_OR_PROVENANCE_MISMATCH'),assignment};
  const publicOperator={
   operatorId:operator.operatorId,displayName:operator.displayName,
   roleLabel:operator.roleLabel,roleKey:operator.roleKey,
   assignedRmuIds:operator.assignedRmuIds.slice(),
   assignedAssetIds:operator.assignedAssetIds.slice(),
   profileSource:operator.profileSource,verificationStatus:'demo',
   photoUrl:LOCAL_AVATAR.test(operator.photoUrl||'')?operator.photoUrl:FALLBACK_AVATAR,
   updatedAt:operator.updatedAt
  };
  return {asset,assignment,operator:publicOperator,photoUrl:publicOperator.photoUrl,
    displayStatus:'DEMO_SYNTHETIC_UNVERIFIED',assignmentStatus:assignment.assignmentStatus,
    verified:false};
 }
 function assetsForRmu(directory,rmuId){
  if(!directory.zones.has(rmuId))return [];
  return [...directory.resources.keys()].filter(id=>{
    const a=directory.links.get(id);
    return a?.rmuIds?.includes(rmuId)&&a.operatorId;
  }).map(id=>resolve(directory,id));
 }
 function coverage(directory){
  const atlasAssets=[...directory.resources.keys()],rmus=[...directory.zones.keys()];
  const assetIds=[...atlasAssets,...rmus],issues=[];
  for(const id of assetIds){
   const assignment=directory.links.get(id);
   if(!assignment){issues.push({assetId:id,issue:'ASSIGNMENT_ROW_MISSING'});continue;}
   const resolved=resolve(directory,id);
   if(resolved.assignmentStatus==='OPERATOR_ID_NOT_FOUND'||resolved.assignmentStatus==='INVALID_ASSIGNMENT'||
      resolved.assignmentStatus==='PROFILE_SCOPE_OR_PROVENANCE_MISMATCH')issues.push({assetId:id,issue:resolved.assignmentStatus});
   if(assignment.verifiedFacilityLocation===true||assignment.operatingResponsibilityVerified===true)
     issues.push({assetId:id,issue:'UNSUPPORTED_REAL_WORLD_VERIFICATION_CLAIM'});
  }
  for(const id of directory.links.keys())if(!assetIds.includes(id))issues.push({assetId:id,issue:'ORPHAN_ASSIGNMENT'});
  const all=assetIds.map(id=>{const item=resolve(directory,id);return {
    assetId:id,assetType:item.asset?.type||'unknown',assetName:item.asset?.name||'UNKNOWN',
    operatorId:item.operator?.operatorId||null,assignmentStatus:item.assignmentStatus,
    geometryStatus:item.asset?.geometryStatus||'UNKNOWN',profileSource:item.operator?.profileSource||null
  }});
  return {totalAtlasAssets:atlasAssets.length,totalRmus:rmus.length,total:assetIds.length,
    assignedDemo:all.filter(x=>x.operatorId!==null).length,
    explicitlyUnassigned:all.filter(x=>!x.operatorId).length,
    issues,records:all};
 }
 function createVerifiedProfileProposal(input,approval){
  if(!isObject(input)||!isObject(approval)||approval.serverAttested!==true||
     approval.status!=='APPROVED'||typeof approval.approvalId!=='string'||
     approval.approvalId.length<8||!Array.isArray(approval.evidenceIds)||approval.evidenceIds.length<1||
     typeof approval.actorId!=='string'||approval.actorId.length<3)
   throw Error('SERVER_APPROVAL_AND_EVIDENCE_REQUIRED');
  if(!input.operatorId||!input.displayName||!Array.isArray(input.assignedRmuIds)||
     !Array.isArray(input.assignedAssetIds)||!input.profilePhotoConsentVerified||
     !input.assignmentVerified)
   throw Error('REAL_PROFILE_REQUIRES_VERIFIED_CONSENT_AND_ASSIGNMENT');
  // Proposal only; the browser cannot persist identities or change original settlement snapshots.
  return {status:'SERVER_REVIEWED_PROPOSAL_ONLY',profileVersion:input.profileVersion,
    operatorId:input.operatorId,approvalId:approval.approvalId,
    publicFields:{displayName:input.displayName,roleLabel:input.roleLabel,
      assignedRmuIds:input.assignedRmuIds.slice(),assignedAssetIds:input.assignedAssetIds.slice()},
    historicalRecordsRemainImmutable:true,serverPersistenceRequired:true};
 }
 return {TYPES,FALLBACK_AVATAR,createDirectory,getAsset,resolve,assetsForRmu,coverage,
   createVerifiedProfileProposal};
});
