const assert = require('node:assert/strict');
const {fixture} = require('./backend-fixture.cjs');
const ids = ['image','b'];
const args = {
  studioExternalId:'studio',projectExternalId:'external',productionId:'production',workflow:'REALISTIC_AI_SKIT',
  inputMode:'VOICE',durationSeconds:9.6,language:'en',outputPreset:'VERTICAL',estimate:{source:'MANUAL'},
  input:{continuityBibleId:'guide',onlyIfEmpty:true,inputAssetIds:ids,qualityTier:'STANDARD'},
  plan:{sequences:[{title:'Presenter',scenes:[{title:'Direct address',shots:[{
    title:'To camera',prompt:'Speak directly to camera.',durationSeconds:9.6,requiredAssetIds:ids,
    metadata:{operation:'LIP_SYNC',audioPolicy:'USE_RECORDING',videoTask:'EDIT',aspectRatio:'9:16',resolution:'1080p',
      avatarPerformance:{profile:'avatar6',portraitAssetId:'image',recordingAssetId:'b',resolution:'1080p',permissionConfirmed:true},
      referenceBindings:[{assetId:'image',alias:'speaker',role:'IDENTITY'},{assetId:'b',alias:'speech',role:'RECORDING'}]}
  }]}]}]},
};
async function check(input) {
  const c=fixture();
  Object.assign(c.rows.get('production'),{currentVersionId:undefined,externalProjectId:'external'});
  c.rows.get('project').externalId='external';
  for(const id of ids) c.put('assets',{_id:id,projectId:'project',scope:'PROJECT',mimeType:id==='image'?'image/jpeg':'audio/wav'});
  const create = a=>c.call('productions','createPlan',a);
  c.put('episodes',{_id:'episode',projectId:'project',productionId:'production',episodeNumber:1,continuityStatus:'CURRENT'});
  c.put('continuityBibles',{_id:'guide',projectId:'project',state:'APPROVED',status:'APPROVED',versionNumber:1,snapshot:{resourceBindings:[],rules:[],story:'Test',visualStyle:''}});
  const query=c.db.query;
  c.db.query=table=>table==='projectMemoryFacts'?{...query(table),withSearchIndex:()=>({take:async()=>[]})}:query(table);
  await assert.rejects(create({...input,input:{...input.input,continuityBibleId:undefined}}),/Choose an approved project continuity/);
  const first=await create(input);
  assert.equal(c.rows.get(first.versionId).planningContextSnapshot.continuityBibleId,'guide');
  assert.equal(c.rows.get(first.versionId).status,'DRAFT');
  const shot=[...c.rows.values()].find(r=>r._table==='shots');
  assert.deepEqual(shot.requiredAssetIds,ids);
  assert.equal(shot.metadata.avatarPerformance.recordingAssetId,'b');
  assert.equal((await create(input)).versionId,first.versionId);
  await assert.rejects(create({...input,idempotencyKey:'concurrent-creation'}),/PRESENTER_PLAN_EXISTS/);
  assert.equal(c.rows.get('production').currentPlanId,first.planId);
  assert.equal(c.count('shots'),1);
  assert.equal(c.count('generationJobs'),0);
  const saved=c.rows.get(first.planId);
  assert.equal(saved.input.onlyIfEmpty,undefined);
  // Existing approved presenter drafts still contain the old guard.
  saved.input.onlyIfEmpty=true;
  saved.status='APPROVED';
  c.rows.get(first.versionId).status='APPROVED';
  c.rows.get('production').currentVersionId=first.versionId;
  const revise=()=>c.call('productions','copyApprovedToDraft',{productionId:'production',sourceVersionId:first.versionId});
  const second=await revise();
  assert.notEqual(second.versionId,first.versionId);
  assert.equal(c.rows.get(second.planId).input.onlyIfEmpty,undefined);
  assert.equal(c.rows.get(second.versionId).status,'DRAFT');
  assert.equal(c.rows.get('production').currentVersionId,first.versionId);
  assert.equal((await revise()).versionId,second.versionId);
  await assert.rejects(create(input),/PRESENTER_PLAN_EXISTS/);
  assert.equal(c.count('generationJobs'),0);
  console.log('PASS single presenter draft, repeat submission, competing plan and zero generation jobs');
}
check(process.argv[2]?require(process.argv[2]):args).catch(e=>{console.error(e);process.exitCode=1});
