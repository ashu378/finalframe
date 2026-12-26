const assert = require('node:assert/strict');
const h = require('../generation/run-operation-controls.cjs');
const f = require('../generation/run-sfx-contracts.cjs');
const stock = h.compile('src/lib/ai/stock-voices.ts', { './model-registry': h.registry });
const {STOCK_NARRATION_MODELS, STOCK_VOICE_ENGINES, SEED_AUDIO_15, seedAudioContracts} = h.registry;

function preset(engine) {
  const id = STOCK_VOICE_ENGINES[engine], spec = STOCK_NARRATION_MODELS[id];
  const pricing = { prompt: String(spec.usdPerCharacter ?? .00001), completion:'0' };
  const model = { id, canonical_slug:spec.canonicalSlug, name:engine, supported_voices:['george'],
    architecture:{output_modalities:['speech']}, endpoints:['/api/v1/audio/speech'], pricing };
  const endpoint = { name:spec.provider + ' | ' + spec.canonicalSlug, tag:spec.tag, model_id:id, status:0,
    provider_name:spec.provider, supports_voice_cloning:false, pricing:{...pricing,discount:0} };
  const voiceConfigSnapshot = { kind:'STOCK', provider:'openrouter', providerVoiceId:'george', settingsSnapshot:{modelId:id} };
  return {id, spec, model, endpoint, voiceConfigSnapshot};
}

function seed15() {
  const spec = seedAudioContracts(SEED_AUDIO_15).sfx;
  const model = { ...f.model, id:spec.modelId, canonical_slug:spec.canonicalSlug, supported_voices:['Stokie'],
    architecture:{input_modalities:['text','image','audio','video'],output_modalities:['speech']} };
  const endpoint = { ...f.endpoint, name:spec.endpointName, model_id:spec.modelId };
  return {id:model.id, model, endpoint, spec};
}

function catalog({id, model, endpoint}) {
  return async (url, init) => {
    assert.equal(init?.method ?? 'GET','GET');
    assert.match(url,/^https:\/\/openrouter\.ai\/api\/v1\/models/);
    if (url.endsWith('/endpoints')) {
      assert.equal(url,'https://openrouter.ai/api/v1/models/'+id+'/endpoints');
      return Response.json({data:{id,endpoints:[endpoint]}});
    }
    return Response.json({data:[model]});
  };
}

async function send(fixture, input, expected) {
  let fences=0, posts=0;
  const options = {apiKey:'fixture', allowDiscoveredModel:true, maxRetries:0, sfxDeadlineAt:Date.now()+60000,
    beforeMediaSubmit:async()=>{ fences++; },
    fetch:async(url,init)=>{
      if (init.method === 'GET') return catalog(fixture)(url,init);
      assert.equal(init.method,'POST');
      assert.equal(url,'https://openrouter.ai/api/v1/audio/speech');
      assert.equal(fences,1);
      assert.deepEqual(JSON.parse(init.body),expected);
      posts++;
      return f.response();
    }};
  if (!expected) {
    await assert.rejects(f.adapter.synthesizeSpeech(input,options));
    assert.equal(posts,0);
    assert.equal(fences,0);
    return;
  }
  const method=input.prompt ? f.adapter.generateSoundEffect : f.adapter.synthesizeSpeech;
  const result=await method(input,options);
  assert.equal(result.modelUsed,fixture.id);
  assert.equal(fences,1);
  assert.equal(posts,1);
}

const text='[whispers] The room went quiet.';
async function main() {
  const keys = new Set();
  for (const engine of ['ELEVEN','VOXTRAL','ORIGINAL']) {
    const fixture=preset(engine);
    const {id, spec, voiceConfigSnapshot, endpoint}=fixture;
    const list=await stock.discoverStockVoices(catalog(fixture),engine);
    assert.equal(list.modelId,id);
    for (const key of keys) assert.throws(()=>stock.selectStockVoice(list,key));
    keys.add(list.voices[0].selectionKey);
    const input={kind:'NARRATION',text,voiceConfigSnapshot};
    const q=await h.preparation.quotePreparation(input,catalog(fixture));
    assert.equal(q.model,id);
    h.preparation.assertStockVoiceQuote(id,text,q.estimatedProviderCostUsd,q,true);
    if (spec.canonicalSlug) {
      assert.equal(q.estimatedProviderCostUsd,Math.round(spec.usdPerCharacter*1e6)*text.length/1e6);
      for (const patch of [{model:'unknown'},{checkedAt:0},{estimatedProviderCostUsd:0}]) {
        assert.throws(()=>h.preparation.assertStockVoiceQuote(id,text,q.estimatedProviderCostUsd,{...q,...patch},true));
      }
      assert.throws(()=>h.preparation.assertStockVoiceQuote(id,text+'!',q.estimatedProviderCostUsd,q));
      for (const patch of [{status:-1},{name:'changed'},{pricing:{...endpoint.pricing,fee:1}},{pricing:{...endpoint.pricing,prompt:'0.5'}}]) {
        await assert.rejects(h.preparation.quotePreparation(input,catalog({...fixture,endpoint:{...endpoint,...patch}})));
      }
    }
    await send(fixture,{model:id,input:text,voice:'george',responseFormat:'mp3'},
      {model:id,input:text,voice:'george',response_format:'mp3'});
    await send(fixture,{model:id,input:text,voice:'missing'});
  }
  assert.equal(keys.size,3);
  await assert.rejects(stock.discoverStockVoices(()=>assert.fail('invalid engine must not fetch'),'other'));
  const mismatch={...preset('ELEVEN').voiceConfigSnapshot,provider:'other'};
  assert.throws(()=>h.preparation.preparationModel('NARRATION',false,false,{voiceConfigSnapshot:mismatch}));
  assert.throws(()=>h.preparation.preparationModel('NARRATION',true,true,{seedModel:SEED_AUDIO_15}));
  const seed=seed15(), model=seed.id;
  const clone=await h.preparation.quotePreparation({kind:'NARRATION',text,clone:true,seedModel:model},catalog(seed));
  assert.equal(clone.estimatedProviderCostUsd,.9);
  assert.equal(h.preparation.assertReferenceVoiceQuote(clone.referenceVoiceQuote).maxOriginalOutputSeconds,360);
  const url='https://fixture.invalid/one.wav';
  await send(seed,{model,input:text,inputReferences:[{url}],responseFormat:'mp3'},
    {model,input:text,input_references:[{type:'input_audio',input_audio:{url}}],response_format:'mp3'});
  await send(seed,{model,input:'@Audio2',inputReferences:[{url}]});
  await send({...seed,endpoint:{...seed.endpoint,supports_voice_cloning:false}},{model,input:text,inputReferences:[{url}]});
  process.env.FINALFRAME_SFX_PREPARATION_ENABLED='true';
  const sound={kind:'SFX',text:'A glass set gently on wood',seedModel:model};
  const q=await h.preparation.quotePreparation(sound,catalog(seed));
  const cert=h.sfx.assertSfxQuote(q.sfxQuote);
  assert.equal(cert.maximumOriginalSeconds,360);
  assert.equal(cert.baseProviderCeilingUsd,.9);
  assert.equal(cert.reservedProviderUsd,h.contracts.videoBudgetReservationUsd(.9));
  assert.throws(()=>h.sfx.assertSfxConsent(f.consent(sound.text),'production',sound.text,cert));
  for(const patch of [{supported_parameters:['duration']},{pricing:{...seed.endpoint.pricing,fee:1}}]){
    await assert.rejects(h.preparation.quotePreparation(sound,catalog({...seed,endpoint:{...seed.endpoint,...patch}})));
  }
  await send(seed,{model,prompt:sound.text},{model,input:sound.text,response_format:'mp3'});
  const saved={byteSize:512,checksum:Buffer.alloc(32,11).toString('base64')};
  const proof={...saved,hasAudio:true,hasVideo:false,audioCodec:'mp3',audioFormat:'mp3',channels:1,sampleRate:44100,
    durationMeasurement:'DECODED_PCM_SAMPLES_V1',decodedSampleRate:16000,decodedSampleCount:360*16000,durationSeconds:360};
  assert.equal(h.sfx.assertSfxOutputProbe(proof,saved,model),360);
  assert.throws(()=>h.sfx.assertSfxOutputProbe(proof,saved));
  assert.throws(()=>h.sfx.assertSfxOutputProbe({...proof,durationSeconds:361,decodedSampleCount:361*16000},saved,model));
  console.log('PASS stock models, snapshot binding, price drift, consent, 1.5 clone and sound effect dispatch. No network calls.');
}

module.exports={preset,seed15,catalog};
if (require.main===module) main().catch(error=>{console.error(error);process.exitCode=1;}).finally(h.cleanup);
