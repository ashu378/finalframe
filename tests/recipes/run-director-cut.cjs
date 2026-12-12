const assert=require('node:assert/strict');
const {fixture,runFixture,load}=require('./backend-fixture.cjs');
Object.assign(process.env,{FINALFRAME_RECIPE_ENABLED:'true',FINALFRAME_RECIPE_WORKER_ENABLED:'true',FINALFRAME_GENERATION_WORKER_ENABLED:'true',FINALFRAME_PAID_TEST_RUN:'recipe-test'});
let checks=0;async function test(name,fn){await fn();checks++;console.log('PASS '+name);}
function retainedPicture(ctx,runId){
 const node=ctx.nodes(runId).find(row=>row.operation==='GENERATION');assert(node);Object.assign(node,{status:'COMPLETED',resultId:'take',linkedGenerationJobId:'retained-job'});
 ctx.put('assets',{_id:'video',projectId:'project',productionId:'production',studioExternalId:'studio',scope:'PROJECT',source:'AI_GENERATED',storageId:'video-storage',checksum:'b'.repeat(64),mimeType:'video/mp4',durationSeconds:4,rights:{status:'OWNED'},metadata:{technicalStatus:'PASS'},provenance:{generationJobId:'retained-job'}});ctx.storageObjects.set('video-storage',{sha256:'b'.repeat(64),size:256,contentType:'video/mp4'});
 ctx.put('shotVersions',{_id:'take',projectId:'project',productionId:'production',productionVersionId:'version',shotId:'shot',versionNumber:1,status:'COMPLETED',assetId:'video',provider:'openrouter',model:'test/reviewed',promptSnapshot:'Original synthetic scene',contextSnapshot:{}});
 ctx.put('generationJobs',{_id:'retained-job',projectId:'project',productionId:'production',productionVersionId:'version',shotId:'shot',shotVersionId:'take',status:'COMPLETED',operation:'SHOT_GENERATION',request:{audioPolicy:ctx.rows.get('shot').metadata.audioPolicy},provider:'openrouter',model:'test/reviewed',createdByUserId:'user',response:{assetId:'video',technicalProbe:{durationSeconds:4,width:1280,height:720,hasAudio:false}}});
 for(const[type,id]of[['asset','video'],['shotVersion','take']])ctx.put('resourceStates',{_id:'state-'+id,projectId:'project',productionId:type==='shotVersion'?'production':undefined,resourceType:type,resourceId:id,state:'DRAFT'});
 return node;
}
async function setup(audioPolicy='SILENT',extraMetadata={}){const ctx=fixture();const{runId}=await runFixture(ctx,{generation:true,shotMetadata:{audioPolicy,...extraMetadata}});retainedPicture(ctx,runId);return{ctx,runId};}
function addNarration(ctx,runId){ctx.rows.get(runId).boundRecipe.narrationStepKey='narration';ctx.put('recipeRunNodes',{_id:'narration-node',runId,projectId:'project',productionId:'production',productionVersionId:'version',nodeId:'narration',orderIndex:80,operation:'NARRATION',status:'COMPLETED',resultId:'audio',linkedGenerationJobId:'narration-job',request:{mode:'GENERATE',text:'Hello welcome',voiceVersionId:'voice-v1',voice:{id:'voice',voiceVersionId:'voice-v1'}},requestHash:'narration-proof'});ctx.put('generationJobs',{_id:'narration-job',projectId:'project',productionId:'production',operation:'PREPARATION',status:'COMPLETED',request:{preparationKind:'NARRATION',text:'Hello welcome',recipeRunNodeId:'narration-node',targetVoiceId:'voice',voiceVersionId:'voice-v1'},response:{assetId:'audio'}});ctx.put('assets',{_id:'audio',projectId:'project',productionId:'production',studioExternalId:'studio',scope:'PROJECT',source:'AI_GENERATED',storageId:'audio-storage',checksum:'d'.repeat(64),mimeType:'audio/wav',provenance:{generationJobId:'narration-job'},metadata:{durationSeconds:1,actualDurationSeconds:1,audioProbe:{durationSeconds:1}}});ctx.storageObjects.set('audio-storage',{sha256:'d'.repeat(64),size:96044,contentType:'audio/wav'});ctx.put('resourceStates',{_id:'state-audio',projectId:'project',resourceType:'asset',resourceId:'audio',state:'DRAFT'});}
const view=(ctx,runId)=>ctx.call('recipeDirector','previewCut',{runId});
const approve=(ctx,runId,contentHash)=>ctx.call('recipeDirector','approveCutMedia',{runId,contentHash,confirmReviewed:true});
(async()=>{
 await test('actual first-cut query is read-only and projects exact saved media, planned timing and safe approval scope',async()=>{
  const{ctx,runId}=await setup(),before=JSON.stringify([...ctx.rows]),cut=await view(ctx,runId);assert.equal(cut.ready,true);assert.equal(cut.canApprove,true);assert.equal(cut.durationSeconds,4);assert.equal(cut.clips.length,1);assert.equal(cut.clips[0].shotVersionId,'take');assert.equal(cut.clips[0].assetId,'video');assert.equal(cut.clips[0].audioPolicy,'MUTE');assert.equal(cut.clips[0].url,'https://fixture.convex.cloud/api/storage/video-storage');assert.equal(JSON.stringify([...ctx.rows]),before);assert.equal(ctx.count('reservations'),0);assert.equal(ctx.rows.get('budget').reservedMicros,0);
  ctx.storage.getUrl=async id=>`https://rotated.fixture.convex.cloud/${id}`;assert.equal((await view(ctx,runId)).contentHash,cut.contentHash,'Ephemeral URLs are not content identity');
 });
 await test('one explicit current-content approval uses canonical transitions and repeats without duplicate approvals or purchases',async()=>{
  const{ctx,runId}=await setup(),cut=await view(ctx,runId),providerJobs=ctx.count('generationJobs');await assert.rejects(approve(ctx,runId,'forged-content-hash'),/REVIEW_CHANGED/);assert.equal(ctx.count('approvals'),0);
  const result=await approve(ctx,runId,cut.contentHash);assert.equal(result.approved,true);assert.equal(result.resourceCount,2);assert.equal(result.providerPurchases,0);assert.equal(ctx.rows.get('state-video').state,'APPROVED');assert.equal(ctx.rows.get('state-take').state,'APPROVED');const events=ctx.count('approvals');assert(events>=2);const finalEvents=[...ctx.rows.values()].filter(row=>row._table==='approvals'&&row.decision!=='DIRECTOR_CUT_REVIEW_REQUESTED');assert.equal(finalEvents.length,2);assert(finalEvents.every(row=>row.decision==='APPROVED'),'Future final approval events must use the canonical assembly-compatible decision');await approve(ctx,runId,cut.contentHash);assert.equal(ctx.count('approvals'),events);assert.equal(ctx.count('generationJobs'),providerJobs);assert.equal(ctx.count('reservations'),0);assert.equal(ctx.rows.get('budget').reservedMicros,0);assert.equal(ctx.rows.get('version').status,'APPROVED');assert.equal(ctx.count('timelines'),0);assert.equal(ctx.count('exports'),0);
 });
 await test('foreign or mismatched linked generation output cannot be reviewed or batch approved as the selected take',async()=>{
  for(const change of[ctx=>ctx.rows.get('retained-job').projectId='foreign',ctx=>ctx.rows.get('retained-job').productionId='other-production',ctx=>ctx.rows.get('retained-job').productionVersionId='other-version',ctx=>ctx.rows.get('retained-job').shotId='other-shot',ctx=>ctx.rows.get('retained-job').response.assetId='different-output',ctx=>{ctx.rows.get('video').mimeType='image/png';ctx.storageObjects.get('video-storage').contentType='image/png';},ctx=>ctx.rows.get('take').projectId='foreign']){
   const{ctx,runId}=await setup();change(ctx);await assert.rejects(view(ctx,runId));assert.equal(ctx.count('approvals'),0);assert.equal(ctx.rows.get('budget').reservedMicros,0);
  }
 });
 await test('first-cut batch preserves the story-action gate and succeeds after an exact visible-action review',async()=>{
  const{ctx,runId}=await setup('SILENT',{storyActions:[{id:'drift',subject:'Red boat',action:'Drifts across the water',startSeconds:0,endSeconds:4,beforeSeconds:null}]});
  const cut=await view(ctx,runId);await assert.rejects(approve(ctx,runId,cut.contentHash),/STORY_ACTION_REVIEW_REQUIRED/);assert.equal(ctx.count('approvals'),0);
  const review=await ctx.call('storyActionReviews','get',{takeId:'take'});
  await ctx.call('storyActionReviews','record',{takeId:'take',requirementKey:review.requirementKey,observations:[{actionId:'drift',result:'PASS',observedStartSeconds:0,observedEndSeconds:3.9,evidence:'Red boat moves steadily across the water throughout the shot.'}]});
  const result=await approve(ctx,runId,cut.contentHash);assert.equal(result.approved,true);assert.equal(ctx.count('generationJobs'),1);assert.equal(ctx.rows.get('budget').reservedMicros,0);
 });
 await test('changed content, cancellation, viewer access, revisions and revoked source deny approval without side effects',async()=>{
  for(const change of[ctx=>ctx.rows.get('video').rights={status:'REVOKED'},ctx=>ctx.rows.get('video').projectId='foreign',ctx=>ctx.rows.get('state-video').state='REVISION_REQUESTED',ctx=>ctx.role='VIEWER',(ctx,runId)=>ctx.rows.get(runId).cancelRequestedAt=Date.now(),ctx=>{ctx.storageObjects.get('video-storage').sha256='c'.repeat(64);ctx.rows.get('video').checksum='c'.repeat(64);}]){
   const{ctx,runId}=await setup(),cut=await view(ctx,runId);change(ctx,runId);await assert.rejects(approve(ctx,runId,cut.contentHash));assert.equal(ctx.count('approvals'),0);assert.equal(ctx.rows.get('budget').reservedMicros,0);
  }
 });
 await test('incomplete picture and graphic-only workflows remain blocked rather than claiming a finished first cut',async()=>{
  const{ctx,runId}=await setup(),node=ctx.nodes(runId).find(row=>row.operation==='GENERATION');node.status='FAILED';const missing=await view(ctx,runId);assert.equal(missing.ready,false);assert(missing.blocked.some(row=>row.code==='PICTURE_NOT_READY'));await assert.rejects(approve(ctx,runId,missing.contentHash),/REVIEW_CHANGED/);
  const graphics=fixture(),made=await runFixture(graphics);const graphic=graphics.nodes(made.runId).find(row=>row.operation==='GRAPHIC');Object.assign(graphic,{status:'COMPLETED',resultId:'graphic-result'});const cut=await view(graphics,made.runId);assert.equal(cut.ready,false);assert(cut.blocked.some(row=>row.code==='GRAPHIC_PREVIEW_REQUIRES_TIMELINE'));assert.equal(graphics.count('approvals'),0);
 });
 await test('a demo with no explicit audio policy approves only the default silent proof and its visible action',async()=>{
  const ctx=fixture(),visualOrder=['detail','wide'];
  const {runId}=await runFixture(ctx,{generation:true,visualOrder,secondShot:{metadata:{}},
   shotMetadata:{storyActions:[{id:'use-zip',subject:'Presenter',action:'Pulls zipper shut',startSeconds:0,endSeconds:4,beforeSeconds:null}]},
   steps:visualOrder.map((key,i)=>({key,operation:'GENERATION',logicalShotKey:'sequence_0_scene_0_shot_'+i,references:[]}))});
  const detail=retainedPicture(ctx,runId);
  assert.equal(detail.request.shot.nativeAudioPolicy,null);
  ctx.rows.get('retained-job').request.audioPolicy='SILENT';
  const cut=await view(ctx,runId);
  assert.equal(cut.proof.key,'detail');
  assert.equal(cut.ready,true);
  assert.equal(cut.clips[0].audioPolicy,'MUTE');
  await assert.rejects(approve(ctx,runId,cut.contentHash),/STORY_ACTION_REVIEW_REQUIRED/);
  const {requirementKey}=await ctx.call('storyActionReviews','get',{takeId:'take'});
  await ctx.call('storyActionReviews','record',{takeId:'take',requirementKey,observations:[{
   actionId:'use-zip',proof:'USE_VISIBLE',result:'PASS',observedStartSeconds:1,observedEndSeconds:3,
   evidence:'The presenter pulls the zipper across the pouch until the opening closes.'}]});
  assert.equal((await approve(ctx,runId,cut.contentHash)).resourceCount,2);
  assert.equal(ctx.count('generationJobs'),1);
  ctx.rows.get('retained-job').request.audioPolicy='GENERATE';
  ctx.rows.get('retained-job').response.technicalProbe.hasAudio=true;
  await assert.rejects(view(ctx,runId),/BINDING_CHANGED/);
 });
 await test('review a later proof take with only its bound line before buying any other shots',async()=>{
  const {ctx,runId}=await setup();
  addNarration(ctx,runId);
  const run=ctx.rows.get(runId);
  delete run.boundRecipe.narrationStepKey;
  run.canonicalContext.proof={key:'picture',title:'Zipper test',reason:'Check grip',dialogueKeys:['narration'],shotCount:2,prerequisites:['narration']};
  run.boundRecipe.visualOrder.unshift('unmade');
  ctx.put('recipeRunNodes',{_id:'earlier',runId,nodeId:'unmade',operation:'GENERATION',status:'PENDING',request:{shot:{durationFrames:150}}});
  ctx.put('recipeRunNodes',{_id:'approve-line',runId,nodeId:'approve:narration',operation:'APPROVAL',status:'PENDING'});
  const timeline=ctx.nodes(runId).find(n=>n.nodeId==='timeline');
  const line={stepKey:'narration',visualStepKey:'picture',shotId:'shot',voiceVersionId:'voice-v1',text:'Hello welcome',startSeconds:5.25,durationSeconds:2};
  timeline.request.dialogueTracks=[{...line,stepKey:'earlier-line',visualStepKey:'unmade',startSeconds:1},line];
  const pending=await view(ctx,runId);
  assert.deepEqual(pending.pendingAudio,[{nodeId:'narration-node',assetId:'audio'}]);
  assert.equal(pending.ready,false);
  ctx.put('verifiedAudioProbes',{_id:'audio-probe',projectId:'project',assetId:'audio',storageId:'audio-storage',checksum:'d'.repeat(64),byteSize:96044,durationSeconds:1.5});
  const proof=await view(ctx,runId);
  assert.equal(proof.proof.title,'Zipper test');
  assert.equal(proof.ready,true);
  assert.equal(proof.durationSeconds,4);
  assert.equal(proof.clips.length,1);
  assert.equal(proof.clips[0].startSeconds,0);
  assert.equal(proof.audio.length,1);
  assert.equal(proof.audio[0].startSeconds,.25);
  assert.equal(proof.audio[0].durationSeconds,1.5);
  for(const change of [{startSeconds:4.5},{visualStepKey:'unmade'},{voiceVersionId:'changed'},{text:'swapped'}]){
   const tracks=()=>ctx.nodes(runId).find(n=>n.nodeId==='timeline').request.dialogueTracks;
   tracks()[1]={...line,...change};
   await assert.rejects(view(ctx,runId),/BINDING_CHANGED/);
   tracks()[1]=line;
  }
  const result=await approve(ctx,runId,proof.contentHash);
  assert.equal(result.resourceCount,3);
  assert.equal(ctx.rows.get('state-audio').state,'APPROVED');
  assert.equal(ctx.rows.get('state-take').state,'APPROVED');
  assert.equal(ctx.rows.get('earlier').status,'PENDING');
  ctx.nodes(runId).find(n=>n.nodeId==='approve:picture').status='COMPLETED';
  assert.equal((await view(ctx,runId)).proof.key,'picture');
  ctx.rows.get('approve-line').status='COMPLETED';
  const full=await view(ctx,runId);
  assert.equal(full.proof,undefined);
  assert.equal(full.durationSeconds,9);
  assert.equal(full.ready,false);
  assert(full.blocked.some(b=>b.nodeId==='unmade'));
  assert.equal(full.audio[0].startSeconds,5.25);
  assert.notEqual(full.contentHash,proof.contentHash);
  await assert.rejects(approve(ctx,runId,proof.contentHash),/REVIEW_CHANGED/);
  assert.equal(ctx.count('generationJobs'),2);
  assert.equal(ctx.count('reservations'),0);
 });
 await test('saved narration needs an exact decoded timing probe; metadata guesses, changed bytes and overflow never approve clipped speech',async()=>{
  const{ctx,runId}=await setup();addNarration(ctx,runId);
  const missing=await view(ctx,runId);assert.equal(missing.ready,false);assert(missing.blocked.some(row=>row.code==='AUDIO_TIMING_REVIEW_REQUIRED'));assert.equal(missing.audio.length,0);
  ctx.put('verifiedAudioProbes',{_id:'audio-probe',projectId:'project',assetId:'audio',storageId:'audio-storage',checksum:'d'.repeat(64),byteSize:96044,durationSeconds:2,durationMeasurement:'DECODED_PCM_SAMPLES_V1',audioCodec:'pcm_s16le',audioFormat:'wav',sampleRate:24000,channels:1,hasVideo:false});
  const exact=await view(ctx,runId);assert.equal(exact.ready,true);assert.equal(exact.audio[0].durationSeconds,2);assert.equal(exact.audio[0].startSeconds,0);assert.equal(exact.audio[0].assetId,'audio');
  for(const patch of[{durationSeconds:5},{byteSize:1},{checksum:'e'.repeat(64)}]){const original=structuredClone(ctx.rows.get('audio-probe'));Object.assign(ctx.rows.get('audio-probe'),patch);const blocked=await view(ctx,runId);assert.equal(blocked.ready,false);assert(blocked.blocked.some(row=>row.code==='AUDIO_TIMING_REVIEW_REQUIRED'));await assert.rejects(approve(ctx,runId,exact.contentHash));Object.assign(ctx.rows.get('audio-probe'),original);assert.equal(ctx.count('approvals'),0);}
  for(const patch of[{projectId:'foreign'},{productionId:'foreign-production'},{response:{assetId:'other-audio'}},{request:{preparationKind:'VOICE_PREVIEW',text:'Hello welcome'}},{request:{...ctx.rows.get('narration-job').request,text:'Different spoken line'}},{request:{...ctx.rows.get('narration-job').request,voiceVersionId:'different-voice'}}]){const original=structuredClone(ctx.rows.get('narration-job'));Object.assign(ctx.rows.get('narration-job'),patch);await assert.rejects(view(ctx,runId));Object.assign(ctx.rows.get('narration-job'),original);}
  const original=structuredClone(ctx.rows.get('narration-node'));Object.assign(ctx.rows.get('narration-node'),{request:{mode:'RECORDING',sourceAssetId:'not-this-recording',startFrame:0,durationFrames:60}});await assert.rejects(view(ctx,runId));Object.assign(ctx.rows.get('narration-node'),original);
 });
 await test('ordinary stock narration uses the frozen run-node voice without losing explicit dialogue or cross-voice checks',async()=>{
  const{ctx,runId}=await setup();addNarration(ctx,runId);
  const node=ctx.rows.get('narration-node');node.voiceVersionId='voice-v1';node.request.voiceId='voice';delete node.request.voiceVersionId;delete node.request.voice.voiceVersionId;
  const before=ctx.count('generationJobs');
  const cut=await view(ctx,runId);assert.equal(cut.ready,false);assert(cut.blocked.some(row=>row.code==='AUDIO_TIMING_REVIEW_REQUIRED'));assert.equal(cut.pendingAudio[0].assetId,'audio');
  node.request.voiceVersionId='different-version';await assert.rejects(view(ctx,runId),/BINDING_CHANGED/);delete node.request.voiceVersionId;
  ctx.rows.get('narration-job').request.voiceVersionId='different-version';await assert.rejects(view(ctx,runId),/BINDING_CHANGED/);ctx.rows.get('narration-job').request.voiceVersionId='voice-v1';
  ctx.rows.get('narration-job').request.targetVoiceId='different-voice';await assert.rejects(view(ctx,runId),/BINDING_CHANGED/);
  assert.equal(ctx.count('generationJobs'),before);assert.equal(ctx.count('approvals'),0);assert.equal(ctx.count('reservations'),0);
 });
 await test('native speech is retained only when the saved job policy and technical output both prove it',async()=>{
  const{ctx,runId}=await setup('GENERATE');const missing=await view(ctx,runId);assert.equal(missing.ready,false);assert(missing.blocked.some(row=>row.code==='NATIVE_AUDIO_REVIEW_REQUIRED'));ctx.rows.get('retained-job').response.technicalProbe.hasAudio=true;const present=await view(ctx,runId);assert.equal(present.ready,true);assert.equal(present.clips[0].audioPolicy,'KEEP_SOURCE');
  const silent=await setup();silent.ctx.nodes(silent.runId).find(row=>row.operation==='GENERATION').request.shot.nativeAudioPolicy='SILENT';silent.ctx.rows.get('retained-job').request.audioPolicy='GENERATE';silent.ctx.rows.get('retained-job').response.technicalProbe.hasAudio=true;await assert.rejects(view(silent.ctx,silent.runId),/BINDING_CHANGED/);
 });
 await test('supplied-speech preview retains its native audio and accepts only the bounded measured frame tail',async()=>{
  const{ctx,runId}=await setup('USE_RECORDING');
  Object.assign(ctx.rows.get('retained-job').request,{operation:'LIP_SYNC',lipSyncSource:{durationSeconds:4}});
  Object.assign(ctx.rows.get('retained-job').response.technicalProbe,{hasAudio:true,durationSeconds:3.96});
  const cut=await view(ctx,runId);assert.equal(cut.ready,true);assert.equal(cut.clips[0].audioPolicy,'KEEP_SOURCE');assert.equal(cut.clips[0].endToleranceSeconds,.05);
  ctx.rows.get('retained-job').response.technicalProbe.durationSeconds=3.8;assert.equal((await view(ctx,runId)).ready,false);
  ctx.rows.get('retained-job').response.technicalProbe.durationSeconds=3.96;ctx.rows.get('retained-job').request.lipSyncSource.durationSeconds=5;assert.equal((await view(ctx,runId)).ready,false);
  ctx.rows.get('retained-job').request.lipSyncSource.durationSeconds=4;ctx.rows.get('retained-job').response.technicalProbe.hasAudio=false;assert.equal((await view(ctx,runId)).ready,false);
 });
 await test('review-only measurement of exact saved draft narration records timing without approval or financial changes',async()=>{
  const{ctx,runId}=await setup();addNarration(ctx,runId);const missing=await view(ctx,runId);assert.deepEqual(missing.pendingAudio,[{nodeId:'narration-node',assetId:'audio'}]);
  const before={jobs:ctx.count('generationJobs'),approvals:ctx.count('approvals'),reservations:ctx.count('reservations'),budget:structuredClone(ctx.rows.get('budget')),audio:structuredClone(ctx.rows.get('audio'))};
  const selected=await ctx.call('recipeInputs','sourceContext',{nodeId:'narration-node',assetId:'audio'});assert.equal(selected.projectId,'project');assert.equal(selected.kind,'audio');assert.equal(selected.storageId,'audio-storage');assert.equal(selected.storageChecksum,'d'.repeat(64));
  await ctx.call('recipeInputs','recordProbe',{nodeId:'narration-node',assetId:'audio',storageId:'audio-storage',checksum:'d'.repeat(64),byteSize:96044,probe:{checksum:'d'.repeat(64),byteSize:96044,durationSeconds:2,hasVideo:false,hasAudio:true,durationMeasurement:'DECODED_PCM_SAMPLES_V1',decodedSampleRate:16000,decodedSampleCount:32000,audioCodec:'pcm_s16le',audioFormat:'wav',sampleRate:24000,channels:1}});
  assert.equal((await view(ctx,runId)).ready,true);assert.equal(ctx.rows.get('state-audio').state,'DRAFT');assert.equal(ctx.count('approvals'),before.approvals);assert.equal(ctx.count('generationJobs'),before.jobs);assert.equal(ctx.count('reservations'),before.reservations);assert.deepEqual(ctx.rows.get('budget'),before.budget);assert.deepEqual(ctx.rows.get('audio'),before.audio);
  for(const change of[ctx=>delete ctx.rows.get('narration-node').linkedGenerationJobId,ctx=>ctx.rows.get('audio').projectId='foreign',ctx=>ctx.rows.get('audio').rights={status:'REVOKED'},ctx=>ctx.rows.get('narration-job').status='FAILED',ctx=>ctx.role='VIEWER']){const saved={node:structuredClone(ctx.rows.get('narration-node')),asset:structuredClone(ctx.rows.get('audio')),job:structuredClone(ctx.rows.get('narration-job')),role:ctx.role};change(ctx);await assert.rejects(ctx.call('recipeInputs','sourceContext',{nodeId:'narration-node',assetId:'audio'}));ctx.rows.set('narration-node',structuredClone(saved.node));ctx.rows.set('audio',structuredClone(saved.asset));ctx.rows.set('narration-job',structuredClone(saved.job));ctx.role=saved.role;}
  ctx.put('assets',{...structuredClone(ctx.rows.get('audio')),_id:'random-audio'});await assert.rejects(ctx.call('recipeInputs','sourceContext',{nodeId:'narration-node',assetId:'random-audio'}),/SOURCE_NOT_SELECTED/);assert.equal(ctx.count('approvals'),0);
 });

 await test('an approved performance cannot lose the demonstration in editing or bypass new evidence on a saved manifest',async()=>{
  const action={id:'use-zip',subject:'Creator',action:'Closes the pouch zipper',startSeconds:0,endSeconds:4,beforeSeconds:null};
  const {ctx,runId}=await setup('SILENT',{storyActions:[action]});
  ctx.rows.get('take').studioExternalId='studio';
  const cut=await view(ctx,runId);
  const {requirementKey}=await ctx.call('storyActionReviews','get',{takeId:'take'});
  const proof={actionId:action.id,result:'PASS',observedStartSeconds:1,observedEndSeconds:3,evidence:'She draws the pull across the pouch, closing the zip.'};
  const review={takeId:'take',requirementKey,observations:[proof]};
  await assert.rejects(ctx.call('storyActionReviews','record',review),/interaction/);
  proof.proof='USE_VISIBLE';
  await ctx.call('storyActionReviews','record',review);
  await approve(ctx,runId,cut.contentHash);
  ctx.put('timelines',{_id:'review-timeline',projectId:'project',productionId:'production',studioExternalId:'studio',versionNumber:1,tracks:{productionVersionId:'version',metadata:{}},durationSeconds:4,outputPreset:'LANDSCAPE'});
  ctx.put('timelineTracks',{_id:'picture-track',timelineId:'review-timeline',studioExternalId:'studio',kind:'VIDEO',orderIndex:0});
  ctx.put('timelineClips',{_id:'picture-clip',timelineId:'review-timeline',studioExternalId:'studio',assetId:'video',shotVersionId:'take',trackId:'picture-track',startSeconds:0,durationSeconds:2,trimStartSeconds:0,volume:0,metadata:{audio:{muted:true}}});
  ctx.put('resourceStates',{_id:'state-review-timeline',projectId:'project',productionId:'production',resourceType:'timeline',resourceId:'review-timeline',state:'LOCKED'});
  const assemble=()=>ctx.call('assembly','createJob',{productionId:'production',timelineId:'review-timeline',idempotencyKey:'test-assembly'});
  await assert.rejects(assemble(),/STORY_ACTION_EDIT_REQUIRED/);
  assert.equal(ctx.count('manifests'),0);
  ctx.rows.get('picture-clip').durationSeconds=4;
  const {manifestId}=await assemble();
  const finalReview=await ctx.call('reviewExport','requestReview',{productionId:'production',manifestId,idempotencyKey:'test-review'});
  await ctx.call('reviewExport','approve',{reviewId:finalReview._id});
  ctx.put('storyActionChecks',{_id:'later-concern',takeId:'take',projectId:'project',requirementKey,observations:[{...proof,result:'UNCERTAIN'}],completedAt:Date.now()+1});
  await assert.rejects(approve(ctx,runId,cut.contentHash),/STORY_ACTION_REVIEW_REQUIRED/);
  await assert.rejects(ctx.call('reviewExport','requestExport',{productionId:'production',manifestId,reviewId:finalReview._id,idempotencyKey:'test-export'}),/STORY_ACTION_REVIEW_REQUIRED/);
  assert.equal(ctx.count('renderJobs'),0);
  assert.equal(ctx.count('exports'),0);
 });
 await test('actual canonical assembly retains historical Director approvals but rejects wrong, foreign and revoked review proof',async()=>{
  async function readyAssembly(){
   const{ctx,runId}=await setup();ctx.rows.get('take').studioExternalId='studio';const cut=await view(ctx,runId);await approve(ctx,runId,cut.contentHash);
   ctx.put('timelines',{_id:'review-timeline',projectId:'project',productionId:'production',studioExternalId:'studio',versionNumber:1,tracks:{productionVersionId:'version',metadata:{}},durationSeconds:4,outputPreset:'LANDSCAPE'});
   ctx.put('timelineTracks',{_id:'picture-track',timelineId:'review-timeline',studioExternalId:'studio',kind:'VIDEO',orderIndex:0});
   ctx.put('timelineClips',{_id:'picture-clip',timelineId:'review-timeline',studioExternalId:'studio',assetId:'video',shotVersionId:'take',trackId:'picture-track',startSeconds:0,durationSeconds:4,trimStartSeconds:0,volume:0,metadata:{audio:{muted:true}}});
   ctx.put('resourceStates',{_id:'state-review-timeline',projectId:'project',productionId:'production',resourceType:'timeline',resourceId:'review-timeline',state:'LOCKED'});
   const event=[...ctx.rows.values()].find(row=>row._table==='approvals'&&row.resourceType==='shotVersion'&&row.resourceId==='take'&&row.decision==='APPROVED');assert(event);event.decision='DIRECTOR_CUT_MEDIA_APPROVED';
   return{ctx,eventId:event._id};
  }
  for(const decision of ['APPROVED','DIRECTOR_CUT_MEDIA_APPROVED']){
   const{ctx,eventId}=await readyAssembly();ctx.rows.get(eventId).decision=decision;
   const before={jobs:ctx.count('generationJobs'),reservations:ctx.count('reservations'),budget:structuredClone(ctx.rows.get('budget'))};
   const result=await ctx.call('assembly','createJob',{productionId:'production',timelineId:'review-timeline',idempotencyKey:'first-cut-'+decision});
   assert(result.manifestId);assert.equal(result.manifest.shots[0].shotVersionId,'take');assert.equal(result.manifest.shots[0].assetId,'video');assert.equal(ctx.count('generationJobs'),before.jobs);assert.equal(ctx.count('reservations'),before.reservations);assert.deepEqual(ctx.rows.get('budget'),before.budget);
  }
  for(const change of[(ctx,id)=>ctx.rows.get(id).decision='DIRECTOR_CUT_REVIEW_REQUESTED',(ctx,id)=>ctx.rows.get(id).productionId='foreign-production',(ctx,id)=>ctx.rows.get(id).resourceId='foreign-take',ctx=>ctx.rows.get('state-take').state='REVISION_REQUESTED',ctx=>ctx.rows.get('state-video').state='REVISION_REQUESTED',ctx=>ctx.rows.get('video').rights={status:'REVOKED'},ctx=>ctx.rows.get('take').productionId='foreign-production']){
   const{ctx,eventId}=await readyAssembly();change(ctx,eventId);const before=JSON.stringify([...ctx.rows]);await assert.rejects(ctx.call('assembly','createJob',{productionId:'production',timelineId:'review-timeline',idempotencyKey:'denied-first-cut'}));assert.equal(JSON.stringify([...ctx.rows]),before);assert.equal(ctx.count('manifests'),0);assert.equal(ctx.count('assemblyJobs'),0);assert.equal(ctx.count('reservations'),0);
  }
 });
 console.log('Director first cut: '+checks+' PASS; actual recipe scope, canonical approvals and isolated retained media; no database/provider/render calls.');
})().catch(error=>{console.error(error);process.exitCode=1;});
