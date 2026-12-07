const assert=require('node:assert/strict');
const {load,fixture}=require('../recipes/backend-fixture.cjs');
const {ACTION_CHECK_VERSION,validateActionCheck,quoteActionCheck,actionRepairPrompt}=load('src/lib/production/story-action-check.ts');
const {resolveStoryRepair}=load('convex/storyActionRepairs.ts');
const {requireStoryActionsPassed}=load('convex/storyActionReviews.ts');
const action={id:'chew',subject:'Man',action:'Chew before the question',startSeconds:4,endSeconds:6,beforeSeconds:5};
const fail={actionId:'chew',result:'FAIL',observedStartSeconds:null,observedEndSeconds:null,evidence:'No repeated jaw movement is visible before the question.'};
const pass={...fail,result:'PASS',observedStartSeconds:4.2,observedEndSeconds:4.8,evidence:'Repeated cheek and jaw movement is visible before the question.'};
function setup(){const c=fixture();c.put('productionVersions',{_id:'version',productionId:'production',status:'APPROVED'});c.put('shots',{_id:'shot',projectId:'project',productionId:'production',productionVersionId:'version',durationSeconds:8,prompt:'Biscuit gag',metadata:{storyActions:[action]}});c.put('assets',{_id:'asset',projectId:'project',scope:'PROJECT',checksum:'hash',storageId:'storage',mimeType:'video/mp4'});c.storageObjects.set('storage',{size:100,sha256:'hash',contentType:'video/mp4'});c.put('shotVersions',{_id:'take',projectId:'project',productionId:'production',productionVersionId:'version',shotId:'shot',assetId:'asset',status:'COMPLETED'});return c;}
(async()=>{
 assert.equal(validateActionCheck([action],{observations:[fail]})[0].result,'FAIL');assert.equal(validateActionCheck([action],{observations:[{...fail,result:'UNCERTAIN'}]})[0].result,'UNCERTAIN');
 for (const [performance, expected] of [['AS_DIRECTED','PASS'], ['STILL_OR_CAMERA_ONLY','FAIL'], ['DETACHED_PATCH','FAIL'], ['WRONG_OR_MISSING_ACTION','FAIL'], ['UNCLEAR','UNCERTAIN']]) {
   const [result]=validateActionCheck([action],{observations:[{...pass, performance}]},8,ACTION_CHECK_VERSION);
   assert.equal(result.result,expected);assert.equal(result.performance,performance);
 }
 assert.throws(()=>validateActionCheck([action],{observations:[pass]},8,ACTION_CHECK_VERSION),/INVALID_RESULT/);
 assert.throws(()=>validateActionCheck([action],{observations:[pass]},8,'performance-check-v2'),/INVALID_RESULT/);
 assert.equal(validateActionCheck([action],{observations:[pass]},8)[0].result,'PASS');
 console.log('PASS a moving face patch, camera-only shot or unclear performance cannot earn an AI pass; completed legacy receipts remain readable');
 const late={...fail,observedStartSeconds:6.4,observedEndSeconds:7.2,evidence:'Chewing starts at 6.4 seconds, after the question and required window.'};
 assert.deepEqual(validateActionCheck([action],{observations:[late]},8),[late]);
 assert.throws(()=>validateActionCheck([action],{observations:[{...late,result:'PASS'}]},8));
 assert.throws(()=>validateActionCheck([action],{observations:[late]},6));
 assert.throws(()=>validateActionCheck([action],{observations:[{...late,observedEndSeconds:6.1}]},8));
 console.log('PASS late failure evidence retained; late passes, reversed and out-of-shot times rejected');
 assert.throws(()=>validateActionCheck([action],{observations:[{...pass,observedStartSeconds:5.2}]}));assert.throws(()=>validateActionCheck([action],{observations:[{...pass,actionId:'other'}]}));assert.throws(()=>validateActionCheck([action],{observations:[{...fail,observedStartSeconds:-1}]}));console.log('PASS strict visual observations, uncertainty and late-action rejection');
 const model={inputModalities:['video'],outputModalities:['text'],supportedParameters:['structured_outputs'],contextLength:1000000,pricing:{input:.000001,output:.000004},raw:{pricing:{prompt:'0.000001',completion:'0.000004'}}};
 assert.equal(quoteActionCheck(model).maximumCostUsd,1.016384);assert.throws(()=>quoteActionCheck({...model,inputModalities:['text']}));assert.throws(()=>quoteActionCheck({...model,raw:{pricing:{audio:'3'}}}));console.log('PASS full-context maximum and unsupported input/billing rejection');
 const c=setup();const context=await c.call('storyActionChecks','context',{takeId:'take'});assert.equal(context.checksum,'hash');c.role='VIEWER';await assert.rejects(c.call('storyActionChecks','context',{takeId:'take'}),/denied/);c.role='OWNER';c.denied=true;await assert.rejects(c.call('storyActionChecks','context',{takeId:'take'}),/denied/);c.denied=false;console.log('PASS check authorization and private media binding');
 const reference=await c.call('storyActionRepairs','sourceApproval',{takeId:'take'});assert.equal(reference.assetId,'asset');assert.equal(reference.state,'DRAFT');assert.equal(c.count('storyActionReviews'),0);c.role='VIEWER';await assert.rejects(c.call('storyActionRepairs','sourceApproval',{takeId:'take'}),/denied/);c.role='OWNER';console.log('PASS repair reference approval is explicit and project authorized');
 const quote={projectId:'project',takeId:'take',requirementKey:context.requirementKey,requestKey:'test-check',model:'reviewed/vision',maximumCostUsd:.1,priceCeiling:{prompt:1,completion:4}};
 const id=await c.call('storyActionChecks','saveQuote',quote);assert.equal(await c.call('storyActionChecks','saveQuote',quote),id);assert.equal(c.count('storyActionChecks'),1);console.log('PASS duplicate check estimate is idempotent');
 c.put('providerTextRequests',{_id:'receipt',projectId:'project',requestKey:'test-check',status:'COMPLETED',content:JSON.stringify({observations:[fail]})});await c.call('storyActionChecks','bindReceipt',{checkId:id,receiptId:'receipt'});await c.call('storyActionChecks','complete',{checkId:id});assert.equal((await c.call('storyActionChecks','get',{takeId:'take'})).observations[0].result,'FAIL');assert.equal(c.count('storyActionReviews'),0);await assert.rejects(requireStoryActionsPassed(c,'take'));console.log('PASS persisted AI result never impersonates human approval');
 const before=JSON.stringify(c.rows.get('take'));const repair=await resolveStoryRepair(c,'take','shot');assert.deepEqual(repair.proof.failedActionIds,['chew']);assert.equal(repair.assetId,'asset');assert.equal(JSON.stringify(c.rows.get('take')),before);assert.match(repair.prompt,/Original voices/);assert.match(actionRepairPrompt([action]),/every character/);await assert.rejects(resolveStoryRepair(c,'take','unrelated'),/WRONG_SHOT/);console.log('PASS targeted repair pins exact source and preserves old take');
 c.rows.get('take').contextSnapshot={request:{storyRepair:{failedActionIds:['chew']}}};const revised=await resolveStoryRepair(c,'take','shot');assert.equal(revised.proof.approachVersion,'timed-action-emphasis-v2');assert.match(revised.prompt,/Do not preserve their original still pose/);c.rows.get('take').contextSnapshot.request.storyRepair.approachVersion='timed-action-emphasis-v2';await assert.rejects(resolveStoryRepair(c,'take','shot'),/NEEDS_NEW_APPROACH/);delete c.rows.get('take').contextSnapshot;console.log('PASS a failed repair cannot start an identical paid repair chain');
 c.rows.get('asset').checksum='changed';await assert.rejects(c.call('storyActionChecks','quoteContext',{checkId:id}),/CHANGED/);await assert.rejects(resolveStoryRepair(c,'take','shot'),/missing action/);console.log('PASS stale visual evidence cannot authorize repair');
 const d=setup();const dctx=await d.call('storyActionChecks','context',{takeId:'take'});d.put('storyActionReviews',{_id:'review',takeId:'take',requirementKey:dctx.requirementKey,observations:[pass],passed:true,createdAt:1});d.put('storyActionChecks',{_id:'check',takeId:'take',requirementKey:dctx.requirementKey,observations:[fail],completedAt:2});await assert.rejects(requireStoryActionsPassed(d,'take'));d.rows.get('review').createdAt=3;await requireStoryActionsPassed(d,'take');console.log('PASS newer AI concern requires explicit subsequent human review');
 const humanFailed=setup();const hfctx=await humanFailed.call('storyActionChecks','context',{takeId:'take'});
 humanFailed.put('storyActionReviews',{_id:'review',takeId:'take',requirementKey:hfctx.requirementKey,observations:[fail],passed:false,createdAt:1});
 humanFailed.put('storyActionChecks',{_id:'check',projectId:'project',takeId:'take',requirementKey:hfctx.requirementKey,observations:[pass],completedAt:2});
 await assert.rejects(requireStoryActionsPassed(humanFailed,'take'));
 assert.deepEqual((await resolveStoryRepair(humanFailed,'take','shot')).proof.failedActionIds,['chew']);
 humanFailed.rows.get('check').observations=[{...fail,result:'UNCERTAIN'}];
 assert.deepEqual((await resolveStoryRepair(humanFailed,'take','shot')).proof.failedActionIds,['chew']);
 Object.assign(humanFailed.rows.get('review'),{observations:[pass],passed:true,createdAt:3});
 await requireStoryActionsPassed(humanFailed,'take');
 await assert.rejects(resolveStoryRepair(humanFailed,'take','shot'),/missing action/);
 Object.assign(humanFailed.rows.get('check'),{observations:[fail],completedAt:4});
 await assert.rejects(requireStoryActionsPassed(humanFailed,'take'));
 assert.deepEqual((await resolveStoryRepair(humanFailed,'take','shot')).proof.failedActionIds,['chew']);
 console.log('PASS AI pass or uncertainty cannot hide human failure; newer human review clears it and later AI failure remains actionable');
 for(const errorCode of ['ACTION_CHECK_HTTP_400','ACTION_CHECK_HTTP_503','ACTION_CHECK_FAILED','TIMEOUT']){
  const g=setup(),size=19_000_000,checksum='b'.repeat(64);
  Object.assign(g.rows.get('asset'),{byteSize:size,checksum});Object.assign(g.storageObjects.get('storage'),{size,sha256:checksum});
  const {requirementKey}=await g.call('storyActionChecks','context',{takeId:'take'});
  const oldKey='old-url';const old=await g.call('storyActionChecks','saveQuote',{...quote,requirementKey,requestKey:oldKey});
  g.put('providerTextRequests',{_id:'old-receipt',projectId:'project',requestKey:oldKey,status:'RECONCILIATION_REQUIRED',errorCode,reservationId:'old-hold'});
  await g.call('storyActionChecks','bindReceipt',{checkId:old,receiptId:'old-receipt'});
  const fresh={...quote,requirementKey,requestKey:'picture-grids-v1:reviewed'};
  assert.equal((await g.call('storyActionChecks','get',{takeId:'take'})).canRetryWithFrames,errorCode==='ACTION_CHECK_HTTP_400');
  if(errorCode!=='ACTION_CHECK_HTTP_400'){await assert.rejects(g.call('storyActionChecks','saveQuote',fresh),/saved or pending/);continue;}
  process.env.FINALFRAME_PAID_TEST_RUN='recipe-test';
  const id=await g.call('storyActionChecks','saveQuote',fresh);
  assert.notEqual(id,old);assert.equal((await g.call('storyActionChecks','reserveGrid',{checkId:id})).created,true);
  assert.equal((await g.call('storyActionChecks','reserveGrid',{checkId:id})).created,false);
  await assert.rejects(g.call('storyActionChecks','saveQuote',{...fresh,requestKey:'picture-grids-v1:different-model'}),/saved or pending/);
  assert.equal(g.rows.get('old-receipt').status,'RECONCILIATION_REQUIRED');assert.equal(g.rows.get('old-receipt').reservationId,'old-hold');
 }
 console.log('PASS only definitive legacy HTTP 400 enables a separately approved grid check; prior hold, timeouts, model changes and concurrent reservations protected');
 const e=setup();e.rows.get('asset').projectId='other';await assert.rejects(e.call('storyActionChecks','context',{takeId:'take'}),/unavailable/);console.log('PASS cross-project check source denied');
})().catch(e=>{console.error(e);process.exitCode=1});
// The export fence must run even when no audio-restoration marker was supplied.
(async()=>{const {validateSourceAudioManifest}=load('convex/sourceAudioContracts.ts');const c=setup();c.rows.get('take').contextSnapshot={request:{storyRepair:{sourceTakeId:'original'}}};await assert.rejects(validateSourceAudioManifest(c,'project',{items:[{kind:'video',shotVersionId:'take'}]},'user','version'),/original recording/);console.log('PASS repair export cannot omit the original-recording restoration gate');})().catch(e=>{console.error(e);process.exitCode=1});
