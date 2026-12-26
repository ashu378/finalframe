const assert=require('node:assert/strict');const h=require('./run-operation-controls.cjs');
const c=h.registry.REVIEWED_OPERATION_CONTRACTS.music;
const model={id:c.modelId,canonical_slug:c.canonicalSlug,description:c.priceEvidencePrefix+' Reviewed local fixture.',architecture:{input_modalities:['text','image'],output_modalities:['text','audio']},supported_voices:null,pricing:{prompt:'0',completion:'0'}};
const endpoint={name:c.endpointName,tag:c.providerTag,provider_name:'Google AI Studio',model_id:c.modelId,status:0,pricing:{prompt:'0',completion:'0',discount:0},supported_parameters:['max_tokens','temperature','top_p','seed','response_format']};
function pricedMusic(contract) {
 const request=String(contract.songUsd);
 const full=contract.nominalDurationSeconds===null;
 const entry={...model,id:contract.modelId,canonical_slug:contract.canonicalSlug,
  description:contract.priceEvidencePrefix+' Original fixture.',
  architecture:{...model.architecture,input_modalities:['text',full?'audio':'image']},pricing:{...model.pricing,request}};
 const route={...endpoint,name:contract.endpointName,model_id:contract.modelId,pricing:{...endpoint.pricing,request}};
 const fetcher=async(url,init)=>{
  assert.equal(init?.method??'GET','GET');
  if(url.endsWith('/endpoints')) {
   assert.equal(url,'https://openrouter.ai/api/v1/models/'+contract.modelId+'/endpoints');
   return Response.json({data:{id:contract.modelId,endpoints:[route]}});
  }
  assert.equal(url,'https://openrouter.ai/api/v1/models?output_modalities=audio');
  return Response.json({data:[entry]});
 };
 return {entry,route,fetcher};
}
function quote(){return h.music.certifyMusicQuote({data:[model]},{data:{id:c.modelId,endpoints:[endpoint]}});}
const types=h.compile('src/lib/ai/types.ts');const capabilities=h.compile('src/lib/ai/capabilities.ts',{'./model-registry':h.registry,'./types':types});
const adapter=h.compile('src/lib/adapters/openrouter-adapter.ts',{'../ai/capabilities':capabilities,'../ai/model-registry':h.registry,'../ai/types':types,'../ai/model-discovery':{discoverOpenRouterVideoModels:()=>{throw Error('No video discovery');},selectOpenRouterModel:()=>{throw Error('No fallback');}}});
const bytes=Buffer.from('ID3-original-synthetic-stream-fixture');const b64=bytes.toString('base64');const id='gen-music-fixture-123';
function events(){return [{id,model:c.modelId,choices:[{index:0,delta:{audio:{data:b64.slice(0,5),transcript:'Original mélodie'}}}]},{id,choices:[{index:0,delta:{audio:{data:b64.slice(5)}}}]},{id,choices:[{index:0,delta:{},finish_reason:'stop'}]},{id,choices:[{index:0,delta:{content:''},finish_reason:'stop'}],usage:{cost:.04}},'[DONE]'];}
function stream(values=events(),headers={},split=7){const raw=': keepalive\r\n\r\n'+values.map(value=>'data: '+(typeof value==='string'?value:JSON.stringify(value))+'\r\n\r\n').join('');const encoded=new TextEncoder().encode(raw);return new Response(new ReadableStream({start(controller){for(let at=0;at<encoded.length;at+=split)controller.enqueue(encoded.slice(at,at+split));controller.close();}}),{headers:{'content-type':'text/event-stream','x-generation-id':id,...headers}});}
let checks=0;async function check(name,run){await run();checks++;console.log('PASS '+name);}
async function main(){
 await check('Lyria 3 and 4 require matching fixed fees in both feeds and reject partial or changed rates',async()=>{
  for (const contract of [c,h.registry.REVIEWED_OPERATION_CONTRACTS.score]) {
   const input={kind:'MUSIC',text:'Original instrumental fixture',selectedModel:contract.modelId};
   const fixture=pricedMusic(contract);
   const q=await h.preparation.quotePreparation(input,fixture.fetcher);
   assert.equal(q.model,contract.modelId);
   assert.equal(q.estimatedProviderCostUsd,contract.reservationUsd);
   assert.equal(h.music.assertMusicQuote(q.musicQuote).nominalDurationSeconds,contract.nominalDurationSeconds);
   for (const edit of [
    f=>delete f.entry.pricing.request,
    f=>delete f.route.pricing.request,
    f=>f.entry.pricing.request='0.12',
    f=>f.route.pricing.request='0.12',
    f=>f.route.pricing.fee='0.001',
    f=>f.route.status=-1,
    f=>f.entry.canonical_slug='changed',
   ]) {
    const bad=pricedMusic(contract);edit(bad);
    await assert.rejects(h.preparation.quotePreparation(input,bad.fetcher),/MUSIC_CATALOG_CHANGED/);
   }
   if (contract.nominalDurationSeconds===null) {
    delete fixture.entry.pricing.request;delete fixture.route.pricing.request;
    await assert.rejects(h.preparation.quotePreparation(input,fixture.fetcher),/MUSIC_CATALOG_CHANGED/);
   }
  }
 });
 await check('Lyria 4 adapter submits the selected score model exactly once and rejects a clip stream',async()=>{
  const contract=h.registry.REVIEWED_OPERATION_CONTRACTS.score;
  let fences=0,posts=0;
  const result=await adapter.generateMusic({model:contract.modelId,prompt:'Original instrumental fixture'},{
   apiKey:'fixture',beforeMediaSubmit:async()=>{fences++;},fetch:async(url,init)=>{
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(init.method,'POST');assert.equal(fences,1);
    const body=JSON.parse(init.body);
    assert.equal(body.model,contract.modelId);
    assert.deepEqual(body.provider,{only:[contract.providerTag],allow_fallbacks:false});
    assert.deepEqual(body.audio,{format:'mp3'});assert.equal(body.stream,true);
    const values=events();values[0].model=contract.modelId;values[3].usage.cost=contract.songUsd;
    posts++;return stream(values);
   },
  });
  assert.equal(posts,1);assert.equal(fences,1);
  assert.equal(result.modelUsed,contract.modelId);
  assert.equal(result.costUsd,contract.songUsd);
  await assert.rejects(h.music.parseMusicStream(stream(),undefined,contract.modelId),/MUSIC_MODEL_CHANGED/);
 });
 await check('fixed-song quote is positive despitezero token metadata and pins exact reviewed version/fee/provider',async()=>{const q=quote();assert.equal(q.advertisedSongUsd,.04);assert.equal(q.reservedProviderUsd,.052);assert.equal(h.music.assertMusicQuote(q).format,'mp3');assert.ok(h.music.sameMusicQuote(q,{...q,checkedAt:q.checkedAt+1}));for(const change of [{status:-5},{tag:'other'},{pricing:{prompt:0,completion:0,discount:0,new_fee:.1}},{pricing:{prompt:null,completion:0,discount:0}}])assert.throws(()=>h.music.certifyMusicQuote({data:[model]},{data:{id:c.modelId,endpoints:[{...endpoint,...change}]}}),/CATALOG_CHANGED/);assert.throws(()=>h.music.certifyMusicQuote({data:[{...model,canonical_slug:'replacement'}]},{data:{id:c.modelId,endpoints:[endpoint]}}));assert.throws(()=>h.music.assertMusicQuote({...q,reservedProviderUsd:0}));assert.throws(()=>h.music.freshMusicQuote({...q,checkedAt:Date.now()-31000}),/STALE/);});
 await check('music quote fetches bounded public metadata only and SFX fails before any fetch',async()=>{let calls=0;const fetcher=async(url,init)=>{calls++;assert.equal(init.redirect,'error');return Response.json(String(url).includes('/endpoints')?{data:{id:c.modelId,endpoints:[endpoint]}}:{data:[model]});};const q=await h.preparation.quotePreparation({kind:'MUSIC',text:'Original instrumental'},fetcher);assert.equal(q.estimatedProviderCostUsd,.052);assert.equal(calls,2);await assert.rejects(h.preparation.quotePreparation({kind:'SFX',text:'A door'},fetcher),/Sound effect/);assert.equal(calls,2);await assert.rejects(h.preparation.quotePreparation({kind:'MUSIC',text:'Tune',durationSeconds:10},fetcher));assert.equal(calls,2);});
 await check('bounded SSE handles splitUTF8/CRLF/comments/base64 and repeated terminalusage accounting',async()=>{const accepted=[];const result=await h.music.parseMusicStream(stream(),async receipt=>accepted.push(receipt));assert.deepEqual(Buffer.from(result.audio),bytes);assert.equal(result.costUsd,.04);assert.equal(result.generatedText,'Original mélodie');assert.deepEqual(accepted,[id]);});
 await check('EOF, errors, wrongmodel/receipt, incompletefinish, invalidbase64 and multiplechoices never become outputs',async()=>{const bads=[events().slice(0,-1),[...events().slice(0,2),{id,error:{code:'server_error'},choices:[{delta:{},finish_reason:'error'}]},'[DONE]'],[{id,model:'other/model',choices:[{delta:{audio:{data:b64}},finish_reason:'stop'}]},'[DONE]'],[{id:'gen-other',choices:[{delta:{},finish_reason:'stop'}]},'[DONE]'],[{id,choices:[{delta:{audio:{data:b64}},finish_reason:'length'}]},'[DONE]'],[{id,choices:[{delta:{audio:{data:'!!=='}},finish_reason:'stop'}]},'[DONE]'],[{id,choices:[{delta:{}},{delta:{}}]},'[DONE]']];for(const value of bads)await assert.rejects(h.music.parseMusicStream(stream(value)));await assert.rejects(h.music.parseMusicStream(new Response('x',{headers:{'content-type':'application/json'}})),/INVALID/);});
 await check('wire/text/output limits stop allocation and cancelthe reader',async()=>{await assert.rejects(h.music.parseMusicStream(stream([{id,choices:[{delta:{audio:{transcript:'x'.repeat(65537)}},finish_reason:'stop'}]},'[DONE]'],{},200000)),/TEXT_TOO_LARGE/);let canceled=false;const huge=new Response(new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(h.music.MUSIC_LIMITS.maxSseBytes+1));},cancel(){canceled=true;}}),{headers:{'content-type':'text/event-stream'}});await assert.rejects(h.music.parseMusicStream(huge),/TOO_LARGE/);assert.equal(canceled,true);});
 await check('DONE terminates an openconnection and payload afterterminalstop is rejected',async()=>{const raw=events().map(value=>'data: '+(typeof value==='string'?value:JSON.stringify(value))+'\n\n').join('');let canceled=false;const response=new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode(raw));},cancel(){canceled=true;}}),{headers:{'content-type':'text/event-stream','x-generation-id':id}});assert.equal((await h.music.parseMusicStream(response)).audio.length,bytes.length);assert.equal(canceled,true);await assert.rejects(h.music.parseMusicStream(stream([events()[0],{id,choices:[{delta:{},finish_reason:'stop'}]},events()[1],'[DONE]'])),/TRAILING/);});
 await check('adapter fences once and submits only the pinned musicSSE contract without voice/fallback/retry',async()=>{let calls=0,fences=0;const result=await adapter.generateMusic({model:c.modelId,prompt:'Original instrumental'},{apiKey:'fixture',beforeMediaSubmit:async()=>{fences++;},fetch:async(url,init)=>{calls++;assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');assert.equal(init.redirect,'error');const body=JSON.parse(init.body);assert.deepEqual(body.audio,{format:'mp3'});assert.equal(body.stream,true);assert.deepEqual(body.provider,{only:['google-ai-studio'],allow_fallbacks:false});assert.equal(body.n,undefined);return stream();}});assert.equal(result.audio.length,bytes.length);assert.equal(calls,1);assert.equal(fences,1);await assert.rejects(adapter.generateMusic({model:c.modelId,prompt:'Tune'},{apiKey:'fixture',beforeMediaSubmit:async()=>{},maxRetries:5,fetch:async()=>{calls++;throw Error('Lost after submit');}}));assert.equal(calls,2);});
 await check('adapter rejects alternatebase/missingfence before purchase and transportabort cannot be mistaken for output',async()=>{let calls=0;const fetch=async()=>{calls++;return stream();};await assert.rejects(adapter.generateMusic({model:c.modelId,prompt:'Tune'},{apiKey:'fixture',fetch}));await assert.rejects(adapter.generateMusic({model:c.modelId,prompt:'Tune'},{apiKey:'fixture',baseUrl:'https://other.example',fetch,beforeMediaSubmit:async()=>{}}));assert.equal(calls,0);});
 console.log(`Music transport/contracts: ${checks} PASS; synthetic SSE and metadata only, no database/network/paid calls.`);
}
module.exports={model,endpoint,quote,adapter,events,stream,id,pricedMusic};if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;}).finally(h.cleanup);
