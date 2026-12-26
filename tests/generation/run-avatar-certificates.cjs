const assert = require('node:assert/strict');
const h = require('./run-operation-controls.cjs');
const v = new Proxy({}, { get: () => () => ({}) });
const definitions = Object.fromEntries(['query','mutation','action','internalAction','internalQuery','internalMutation'].map(name=>[name,value=>value]));
const contract = h.registry.REVIEWED_OPERATION_CONTRACTS.suppliedAudioAvatar;
const model = { ...h.model,modelId:contract.modelId,canonicalSlug:contract.canonicalSlug,supportedDurations:[],supportedResolutions:['720p','1080p'],supportedAspectRatios:['16:9','9:16','1:1'],supportedParameters:[...contract.passthrough],pricingSkus:{duration_seconds:.05},reviewedOperations:['LIP_SYNC'] };
const source = {assetId:'audio',storageId:'audio-storage',checksum:Buffer.alloc(32,1).toString('base64'),byteSize:512,durationSeconds:8.125,audioCodec:'pcm_s16le',audioFormat:'wav',durationMeasurement:'DECODED_PCM_SAMPLES_V1',sampleRate:48000,channels:1,hasVideo:false};
const portrait = {assetId:'image',storageId:'image-storage',checksum:Buffer.alloc(32,2).toString('base64'),byteSize:256,width:512,height:512,imageCodec:'png',mimeType:'image/png'};
const request = {videoType:'SOCIAL_CUTDOWN',task:'EDIT',operation:'LIP_SYNC',audioPolicy:'USE_RECORDING',qualityTier:'STANDARD',durationSeconds:source.durationSeconds,aspectRatio:'16:9',hasImageReferences:true,imageReferenceCount:1,hasAudioReference:true,lipSyncSource:source,lipSyncPortrait:portrait};
const endpoint = {data:{id:contract.modelId,architecture:{input_modalities:['text','image','audio'],output_modalities:['video']},endpoints:[{name:contract.endpointName,tag:'heygen',model_id:contract.modelId,status:0,pricing:{prompt:'0',completion:'0',discount:0},supports_voice_cloning:false,supports_multiple_audio_references:false,supports_image_reference:false,supports_diarization:false}]}};
function actorScenario(profile, resolution = '1080p') {
  const contract = h.registry.REVIEWED_OPERATION_CONTRACTS[profile];
  const actor = { ...model, modelId: contract.modelId, canonicalSlug: contract.canonicalSlug,
    supportedParameters:['motion_expressiveness'], supportedResolutions:['1080p','2K'], supportedAspectRatios:[],
    pricingSkus:profile==='avatar6'?{duration_seconds_1080p:.10,duration_seconds_2k:.145}:{duration_seconds_1080p:.05,duration_seconds_2k:.0875} };
  const performance = { profile, resolution, motionPrompt:'Smile at the close.', permissionConfirmed:true, portraitAssetId:'image', recordingAssetId:'audio' };
  const measuredPortrait = { ...portrait, width:1280, height:720 };
  const actorEndpoint = structuredClone(endpoint);
  actorEndpoint.data.id = actor.modelId;
  actorEndpoint.data.architecture.input_modalities.push('video');
  Object.assign(actorEndpoint.data.endpoints[0], { name:contract.endpointName, model_id:actor.modelId });
  return { model:actor, portrait:measuredPortrait, endpoint:actorEndpoint, performance, request:{ ...request, lipSyncPortrait:measuredPortrait, avatarPerformance:performance } };
}
const legacy = { model, portrait, endpoint };
function fixture({model,portrait,endpoint,performance} = legacy) {
  const dependencies = {
    resourceStates:{ensureResourceState:async()=>{},getEffectiveResourceState:async()=>({currentState:'DRAFT'}),
      requireApprovedResource: async (ctx,projectId,kind,id) => {
        if (kind!=='asset' || projectId!=='project' || (await ctx.db.get(id)).unapproved) throw Error('Resource approval revoked.');
      }},
    voices:{resolveFrozenVoiceSynthesisInput: async (_, args) => {
      assert.equal(args.use,'AVATAR_LIPSYNC'); assert.equal(args.voiceVersionId,'frozen-voice');
      throw Error('VOICE_CONSENT_REQUIRED');
    }}
  };
  const state = h.backendFixture({operation:'LIP_SYNC',audioPolicy:'USE_RECORDING',...(performance?{avatarPerformance:performance,resolution:performance.resolution}:{})},['image','audio'],(state,ctx,auth)=>{
    const imports = {'./_generated/server':definitions,'./_generated/api':{internal:h.api},'convex/values':{v},'./authorization':{requireProjectRole:auth,requireMember:auth,requireAdmin:auth},'./generationWorkerContracts':h.contracts,'./generationContinuity':{resolveGenerationContinuity:async(_,args)=>({referenceAssetIds:args.referenceAssetIds})},'../src/lib/ai/model-registry':h.registry};
    dependencies.audio = h.compile('convex/audioCertificates.ts',{...imports,'./voices':{}});
    dependencies.image = h.compile('convex/imageCertificates.ts',imports);
    return h.compile('convex/videoRouting.ts',{...imports,'../src/lib/ai/video-routing':h.routing});
  },dependencies);
  state.rows.get('audio').storageId=source.storageId; state.rows.get('image').storageId=portrait.storageId;
  state.media=new Map([[source.storageId,{sha256:source.checksum,size:source.byteSize,contentType:'audio/wav'}],[portrait.storageId,{sha256:portrait.checksum,size:portrait.byteSize,contentType:'image/png'}]]);
  state.ctx.db.system.get=async(_,id)=>state.media.get(id);
  state.rows.set('catalog',{...structuredClone(model),_id:'catalog',table:'videoModelCatalog',studioExternalId:'studio',lastSeenAt:Date.now(),reviewedAt:Date.now(),reviewedCatalogFingerprint:h.routing.videoCatalogFingerprint(model)});
  state.rows.set('policy',{_id:'policy',table:'videoRoutePolicies',studioExternalId:'studio',videoType:'SOCIAL_CUTDOWN',qualityTier:'STANDARD',path:'AI_VIDEO',preferredModelIds:[model.modelId],maxCostUsd:10,updatedAt:1});
  const create=state.create;state.create=args=>create({model:model.modelId,...args});
  state.certify=async()=>{
    await dependencies.audio.recordProbe.handler(state.ctx,{productionId:'production',shotId:'shot',assetId:'audio',storageId:source.storageId,checksum:source.checksum,byteSize:source.byteSize,probe:{...source,hasAudio:true,decodedSampleCount:source.durationSeconds*16000,decodedSampleRate:16000}});
    await dependencies.image.recordProbe.handler(state.ctx,{productionId:'production',shotId:'shot',assetId:'image',storageId:portrait.storageId,checksum:portrait.checksum,byteSize:portrait.byteSize,probe:{...portrait,frameCount:1}});
  };
  state.live=()=>({liveCatalogFingerprint:h.routing.videoCatalogFingerprint(state.rows.get('catalog')),liveCatalogCheckedAt:Date.now(),liveEndpointFingerprint:h.routing.certifyAvatarEndpointCatalog(endpoint)});
  return state;
}
let checks=0;async function check(name,run){await run();checks++;console.log('PASS '+name);}
async function main(){
  await check('reviewed permanent Avatar source contract bills full ceil audio and accepts null generation durations',()=>{
    const quote=h.routing.quoteSuppliedAudioAvatar(model,request);assert.equal(quote.costUsd,.45);assert.equal(quote.billableDurationSeconds,9);const exact=h.routing.quoteSuppliedAudioAvatar(model,{...request,lipSyncSource:{...source,durationSeconds:2}});assert.equal(exact.source.durationSeconds,2);assert.equal(exact.billableDurationSeconds,3,'one-sample safety belongs only to the billing ceiling, never playback length');assert.equal(h.routing.videoModelSupportsRequest(model,request),true);assert.equal(h.routing.selectVideoRoute(request,[model]).lipSyncQuote.canonicalSlug,contract.canonicalSlug);
    for(const patch of [{canonicalSlug:undefined},{canonicalSlug:'new-version'},{pricingSkus:{duration_seconds:.051}},{pricingSkus:{duration_seconds:.05,unknown_input:1}},{supportedParameters:[]}])assert.equal(h.routing.quoteSuppliedAudioAvatar({...model,...patch},request),undefined);
    for(const patch of [{audioPolicy:'SILENT'},{hasVideoReference:true},{imageReferenceCount:2},{requiresFirstFrame:true},{requiresAudio:true},{requiresMask:true},{lipSyncPortrait:{...portrait,width:2000}},{lipSyncSource:{...source,durationSeconds:60.001}},{lipSyncSource:{...source,durationSeconds:600.01}},{lipSyncSource:{...source,byteSize:32000001}},{lipSyncSource:{...source,audioFormat:'aiff'}},{lipSyncSource:{...source,durationMeasurement:undefined}}])assert.equal(h.routing.quoteSuppliedAudioAvatar(model,{...request,...patch}),undefined);
    assert.throws(()=>h.routing.certifyAvatarEndpointCatalog({data:{...endpoint.data,endpoints:[{...endpoint.data.endpoints[0],name:'HeyGen | new-version'}]}}));
  });
  await check('public action measures canonical audio and portrait and exposes full-source cost',async()=>{
    const action=h.publicActionFixture({operation:'LIP_SYNC',audioPolicy:'USE_RECORDING'},['image','audio']);action.model=model;action.actionSources={'audioCertificates.prepareSource':source,'imageCertificates.prepareSource':portrait};
    // Public discovery fixture needs the exact permanent version too.
    action.rawCatalog={};const result=await action.run();assert.equal(result.success,true);assert.equal(action.mutations[0].args.estimatedProviderCostUsd,.45);assert.equal(action.estimates[0].videoSeconds,9);
  });
  await check('canonical create ignores forged certificates and demands actual internally measured audio/image bytes',async()=>{
    const state=fixture();await assert.rejects(state.create(),/Measure/);assert.equal(state.writes.length,0);await state.certify();const made=await state.create({request:{ratio:'16:9',lipSyncSource:{durationSeconds:.1},lipSyncQuote:{costUsd:.01}}});
    const job=state.rows.get(made._id);assert.deepEqual(job.request.lipSyncSource,source);assert.deepEqual(job.request.lipSyncPortrait,portrait);assert.equal(job.request.duration,source.durationSeconds);assert.equal(job.estimatedProviderCostUsd,.45);assert.equal(job.estimatedCost,144);assert.equal(state.creditEstimates[0].durationSeconds,source.durationSeconds);assert.equal(state.creditReservations[0].amount,144);assert.equal((await state.fence(made._id,state.live())).allowed,true);
  });
  await check('submission fence checks current source/portrait/price/version and fresh endpoint proof before purchase',async()=>{
    for(const change of [s=>s.media.get(source.storageId).sha256='c'.repeat(64),s=>s.media.get(portrait.storageId).size++,s=>s.rows.get('image').projectId='foreign',s=>s.rows.get('catalog').canonicalSlug='new-version',s=>s.rows.get('catalog').pricingSkus.duration_seconds=.06]){
      const state=fixture();await state.certify();const made=await state.create();change(state);await assert.rejects(state.fence(made._id,state.live()),error=>error.code==='ROUTE_CHANGED');assert.equal(state.rows.get(made._id).submissionStartedAt,undefined);
    }
    for(const proof of [{liveEndpointFingerprint:'wrong'},{liveCatalogCheckedAt:Date.now()-31000}]){const state=fixture();await state.certify();const made=await state.create();await assert.rejects(state.fence(made._id,{...state.live(),...proof}));}
  });
  await check('actual worker omits duration/generated audio/frames and checks live endpoint before one submit',async()=>{
    for(const scenario of [legacy,actorScenario('avatar6'),actorScenario('avatar6Turbo','2K')]) {
      const {model,endpoint}=scenario;
      const state=fixture(scenario);await state.certify();const made=await state.create();let posts=0;let captured;const oldFetch=global.fetch;const oldKey=process.env.OPENROUTER_API_KEY;process.env.OPENROUTER_API_KEY='fixture-only';
      global.fetch=async url=>{assert.equal(url,`https://openrouter.ai/api/v1/models/${model.modelId}/endpoints`);return Response.json(endpoint);};
      const worker=h.compile('convex/generationWorker.ts',{'./_generated/server':definitions,'./_generated/api':{internal:h.api},'convex/values':{v},'../src/lib/ai/video-routing':h.routing,'./preparationWorker':{},'./generationWorkerContracts':{...h.contracts,workerEnabled:()=>true},'../src/lib/ai/model-discovery':{discoverOpenRouterVideoModels:async()=>[{id:model.modelId,...model,allowedPassthroughParameters:model.supportedParameters}]},'../src/lib/adapters/openrouter-adapter':{buildVideoGenerationRequest:()=>{},generateVideo:async(input,options)=>{captured=input;await options.beforeMediaSubmit();posts++;return{id:'accepted',modelUsed:model.modelId};},pollVideo:async()=>({status:'pending'})}});
      const job=state.rows.get(made._id);
      try{await worker.run.handler({runQuery:async()=>({job,request:job.request,references:[{assetId:'image',kind:'image',url:'https://fixture.convex.cloud/api/storage/image'},{assetId:'audio',kind:'audio',url:'https://fixture.convex.cloud/api/storage/audio'}]}),runMutation:async(ref,args)=>ref==='generationJobs.claim'?{claimed:true,leaseId:'lease'}:ref==='generationJobs.fenceSubmission'?state.fence(made._id,args):{}},{jobId:made._id});}finally{global.fetch=oldFetch;if(oldKey===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=oldKey;}
      assert.equal(posts,1);for(const key of ['duration','generateAudio','frameImages'])assert.equal(captured[key],undefined);assert.equal(captured.inputReferences.length,2);
      if (scenario.performance) {
        assert.equal(captured.aspectRatio,undefined);assert.equal(captured.resolution,scenario.performance.resolution);
        const body=require('../recipes/backend-fixture.cjs').load('src/lib/adapters/openrouter-adapter.ts').buildVideoGenerationRequest(captured,{allowDiscoveredModel:true});
        assert.equal(body.provider.options.heygen.motion_expressiveness,'less');
        assert.deepEqual(body.input_references.map(ref=>ref.type),['image_url','audio_url']);
        continue;
      }
      assert.equal(captured.aspectRatio,'16:9');
      const probe={durationSeconds:source.durationSeconds,width:1280,height:720,videoCodec:'h264',hasAudio:true};assert.doesNotThrow(()=>h.contracts.validateMediaProbe(probe,job.request));assert.throws(()=>h.contracts.validateMediaProbe({...probe,hasAudio:false},job.request));assert.throws(()=>h.contracts.validateMediaProbe({...probe,durationSeconds:source.durationSeconds+.2},job.request));
    }
  });
  await check('Avatar 6 and Turbo require matching explicit permission, approved framing, exact SKU and endpoint',()=>{
    for (const name of ['avatar6','avatar6Turbo']) for (const tier of ['1080p','2K']) {
      const { model:actor, performance, request:input, endpoint:manifest } = actorScenario(name,tier);
      const selected = h.routing.selectVideoRoute(input,[model,actor]);
      const quote = selected.lipSyncQuote;
      assert.equal(selected.modelId,actor.modelId); assert.equal(selected.resolution,tier);
      assert.equal(quote.endpointFingerprint,h.routing.certifyAvatarEndpointCatalog(manifest,actor.modelId));
      if (name==='avatar6' && tier==='1080p') {
        const exactCap = {...input, maximumCostUsd:.6, durationSeconds:5.25, lipSyncSource:{...source,durationSeconds:5.25}};
        assert.equal(h.routing.selectVideoRoute(exactCap,[actor]).estimatedCostUsd,.6);
      }
      assert.equal(quote.costUsd,Number((9 * actor.pricingSkus[tier==='2K'?'duration_seconds_2k':'duration_seconds_1080p']).toFixed(6)));
      assert.throws(()=>h.routing.certifyAvatarEndpointCatalog(manifest,model.modelId));
      assert.throws(()=>h.routing.selectVideoRoute({...input,maximumCostUsd:.01},[model,actor]),/cap/);
      for(const patch of [{avatarPerformance:undefined},{hasVideoReference:true},{lipSyncPortrait:portrait},{resolution:'720p'},
        ...[{permissionConfirmed:false},{portraitAssetId:'swapped'},{recordingAssetId:'swapped'},{motionPrompt:'x'.repeat(601)}].map(value=>({avatarPerformance:{...performance,...value}}))])
        assert.equal(h.routing.quoteSuppliedAudioAvatar(actor,{...input,...patch}),undefined);
      for (const patch of [{pricingSkus:{...actor.pricingSkus,duration_seconds_2k:1}},{supportedParameters:[]},{canonicalSlug:'other'}])
        assert.equal(h.routing.quoteSuppliedAudioAvatar({...actor,...patch},input),undefined);
      const controls = {operation:'LIP_SYNC',audioPolicy:'USE_RECORDING',referenceAssetIds:['image','audio'],avatarPerformance:performance};
      const assets = [{id:'image',mimeType:'image/png'},{id:'audio',mimeType:'audio/wav'}];
      assert.deepEqual(h.controls.validateShotOperationControls(controls, assets),['image','audio']);
      assert.throws(()=>h.controls.validateShotOperationControls({...controls,avatarPerformance:{...performance,permissionConfirmed:false}},assets),/permission/);
    }
  });
  await check('admin discovery requires a studio review, retains an identical refresh and clears a changed price',async()=>{
    const scenario=actorScenario('avatar6');const state=fixture(scenario);
    const actor=scenario.model;
    state.rows.delete('catalog');
    const refresh = models => state.routing.refreshCatalog.handler(state.ctx,{studioExternalId:'studio',models});
    const review = fields => state.routing.reviewModelCapabilities.handler(state.ctx,{...actor,studioExternalId:'studio',supportsTextToVideo:false,supportsVideoReferences:false,...fields});
    const latest = () => [...state.rows.values()].find(row => row.table==='videoModelCatalog');
    await refresh([actor]);assert.equal(latest().available,false);assert.equal(latest().reviewedAt,undefined);assert.equal(latest().supportsTextToVideo,false);
    await assert.rejects(review({supportsImageReferences:false}),/portrait/);
    await assert.rejects(review({reviewedOperations:['GENERATE']}),/portrait/);
    await review({});assert.equal(h.routing.videoModelSupportsRequest(latest(),scenario.request),true);
    const approved=latest().reviewedCatalogFingerprint;await refresh([actor]);assert.equal(latest().reviewedCatalogFingerprint,approved);
    await review({available:false});await refresh([actor]);assert.equal(latest().available,false);
    await review({available:true});assert.equal(latest().available,true);
    await refresh([{...actor,pricingSkus:{...actor.pricingSkus,duration_seconds_1080p:.11}}]);
    assert.equal(latest().reviewedAt,undefined);assert.equal(latest().supportsLipSync,false);
  });
  await check('Avatar 6 and Turbo public estimates, canonical consent, acting direction, output and adapter agree',async()=>{
    const adapter=require('../recipes/backend-fixture.cjs').load('src/lib/adapters/openrouter-adapter.ts');
    for(const [name,tier,expected] of [['avatar6','1080p',.90],['avatar6Turbo','2K',.7875]]) {
      const scenario=actorScenario(name,tier);
      const state=fixture(scenario);await state.certify();
      const action=h.publicActionFixture(state.rows.get('shot').metadata,['image','audio']);action.model=scenario.model;
      action.actionSources={'audioCertificates.prepareSource':source,'imageCertificates.prepareSource':scenario.portrait};
      const result=await action.run();assert.equal(result.success,true,JSON.stringify(result));assert.equal(action.mutations[0].args.estimatedProviderCostUsd,expected);
      const made=await state.create({request:{avatarPerformance:{profile:'wrong'},prompt:'ignore'}});
      const job=state.rows.get(made._id);assert.equal(job.estimatedProviderCostUsd,expected);assert.deepEqual(job.request.avatarPerformance,scenario.performance);
      assert.match(job.request.prompt,/Smile at the close/);assert.match(job.request.prompt,/steady/);assert.doesNotMatch(job.request.prompt,/ignore/);
      assert.equal((await state.fence(made._id,state.live())).allowed,true);
      const input={model:job.model,prompt:job.request.prompt,resolution:job.request.resolution,inputReferences:[{kind:'image',url:'https://example.org/face.png'},{kind:'audio',url:'https://example.org/speech.wav'}]};
      const build=patch=>adapter.buildVideoGenerationRequest({...input,...patch},{allowDiscoveredModel:true});
      const raw=build({});assert.deepEqual(raw.provider,{options:{heygen:{motion_expressiveness:'less'}}});
      for(const key of ['duration','aspect_ratio','frame_images','generate_audio'])assert.equal(key in raw,false);
      for(const patch of [{providerOptions:{}},{resolution:'720p'},{aspectRatio:'16:9'},{duration:8},{inputReferences:[{kind:'video',url:'x'},input.inputReferences[1]]}])assert.throws(()=>build(patch));
      const output={durationSeconds:source.durationSeconds-.1,width:tier==='2K'?2880:1920,height:tier==='2K'?1620:1080,hasAudio:true,videoCodec:'h264'};
      h.contracts.validateMediaProbe(output,job.request,job.model);
      for(const patch of [{hasAudio:false},{width:2560,height:1440},{durationSeconds:7}])assert.throws(()=>h.contracts.validateMediaProbe({...output,...patch},job.request,job.model));
    }
  });
  await check('Avatar 6 blocks revoked assets, changed direction or grants and synthesized speech lacking avatar permission',async()=>{
    for(const change of [s=>s.rows.get('image').rights={status:'REVOKED'},s=>s.rows.get('audio').unapproved=true,s=>s.rows.get('shot').metadata.avatarPerformance={...s.rows.get('shot').metadata.avatarPerformance,permissionConfirmed:false}]){
      const state=fixture(actorScenario('avatar6'));await state.certify();const made=await state.create();change(state);
      await assert.rejects(state.fence(made._id,state.live()),error=>error.code==='ROUTE_CHANGED');assert.equal(state.rows.get(made._id).submissionStartedAt,undefined);
    }
    const state=fixture(actorScenario('avatar6'));await state.certify();
    Object.assign(state.rows.get('audio'),{source:'AI_GENERATED',metadata:{generationJobId:'speech',targetVoiceId:'speaker'}});
    state.rows.set('speech',{status:'COMPLETED',projectId:'project',operation:'PREPARATION',response:{assetId:'audio'},request:{targetVoiceId:'speaker',voiceVersionId:'frozen-voice',voiceConfigHash:'hash',voiceConfigSnapshot:{}}});
    await assert.rejects(state.create(),/VOICE_CONSENT_REQUIRED/);assert.equal(state.creditReservations.length,0);
  });
  console.log(`Avatar certificates: PASS (${checks}); actual handlers/worker with isolated storage and mocked HTTP only. No paid or database calls.`);
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(h.cleanup);
