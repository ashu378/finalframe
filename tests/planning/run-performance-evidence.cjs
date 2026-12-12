const assert = require('node:assert/strict');
const { load, fixture } = require('../recipes/backend-fixture.cjs');
const { actionProofRule, cutRetainsActions, validateStoryActionObservations } = load('src/lib/production/story-actions.ts');
const { validateActionCheck, ACTION_CHECK_VERSION } = load('src/lib/production/story-action-check.ts');
const { requireStoryActionsPassed } = load('convex/storyActionReviews.ts');

const use = {id:'use-keys', subject:'Creator', action:'Puts keys in the pouch', startSeconds:0, endSeconds:2, beforeSeconds:null};
const result = {...use, id:'result-found', action:'Finds the orange pouch in the tote', startSeconds:2, endSeconds:4};
const observed = [
  {actionId:use.id, proof:'USE_VISIBLE', result:'PASS', observedStartSeconds:.5, observedEndSeconds:1.5, evidence:'The keys leave her fingers and go inside the orange pouch.'},
  {actionId:result.id, proof:'RESULT_VISIBLE', result:'PASS', observedStartSeconds:2.5, observedEndSeconds:3, evidence:'The orange pouch stands out when she opens the black tote.'},
];
const item = {kind:'video', assetId:'asset', shotVersionId:'take', startFrame:0, durationInFrames:96, trimStartInFrames:0};
function ai(id, proof, sampled=false) {
  const action = {...use, id};
  const row = {...observed[0], actionId:id, proof, performance:'AS_DIRECTED'};
  return validateActionCheck([action], {observations:[row]}, 4, ACTION_CHECK_VERSION, sampled)[0];
}

(async()=>{
  assert.equal(validateStoryActionObservations([use,result], observed),true);
  for (const proof of [undefined, 'RESULT_VISIBLE', 'OTHER']) {
    assert.throws(()=>validateStoryActionObservations([use], [{...observed[0],proof}]), /interaction/);
  }
  assert.throws(()=>validateStoryActionObservations([use,result], [observed[0],{...observed[1],evidence:observed[0].evidence.toUpperCase()}]),/distinct/);
  for(const id of ['speech-line','reaction-smile','link-kitchen','use-switch','result-lit']){
    const rule = actionProofRule(id);
    assert.equal(ai(id, rule.proof).result, 'PASS');
    assert.equal(ai(id, 'OTHER').result, 'UNCERTAIN');
    assert.equal(ai(id, 'UNCLEAR').result, 'UNCERTAIN');
  }
  for (const proof of ['GRAPHIC_SUBSTITUTE','OUTCOME_ONLY','BROKEN_CONTACT','CONTINUITY_BREAK','UNNATURAL_ACTING','SPEECH_MISMATCH']) {
    const o = ai('use-keys', proof);
    assert.equal(o.result, 'FAIL');
    assert.equal(o.performance, 'WRONG_OR_MISSING_ACTION');
  }
  assert.equal(ai('speech-line','SPEECH_ALIGNED',true).result,'UNCERTAIN');
  assert.equal(ai('use-switch','USE_VISIBLE',true).result,'PASS');
  console.log('PASS wrong evidence, graphic substitutes, missing contact, sampled lip sync and continuity defects never earn an advisory pass');

  const keeps = items => cutRetainsActions(observed,items,'asset',24);
  assert(keeps([item]));
  const split = [{...item,durationInFrames:24},{...item,startFrame:24,durationInFrames:72,trimStartInFrames:24}];
  assert(keeps(split));
  for(const change of [{durationInFrames:70},{trimStartInFrames:14},{kind:'motion-graphics'},{opacity:0},{assetId:'other'},{holdAfterFrame:64}]) {
    assert(!keeps([{...item,...change}]));
  }
  assert(!keeps([split[0],{...split[1],startFrame:25}]));
  assert(!keeps([{...item,durationInFrames:48,trimStartInFrames:48},{...item,startFrame:48,durationInFrames:48}]));
  console.log('PASS trims, substitutions, holds, hidden layers and reversed actions block the edit while seamless splits survive');

  const speech = [{...observed[0], actionId:'speech-line',proof:'SPEECH_ALIGNED'}];
  const talk = (native, volume, tracks=[]) => cutRetainsActions(speech,[{...item,volume}],'asset',24,{native,tracks});
  const voice = {role:'dialogue',startFrame:12,durationInFrames:24,volume:1};
  assert(talk(true,1));
  assert(talk(false,0,[voice]));
  assert(!talk(true,0));
  for (const change of [{role:'music'},{volume:0},{startFrame:13},{durationInFrames:22}]) {
    assert(!talk(false,0,[{...voice,...change}]));
  }
  console.log('PASS native speech or timed dialogue required under the full witnessed speaking range');

  const c=fixture();
  const scope={projectId:'project',productionId:'production',productionVersionId:'version'};
  c.put('productionVersions',{_id:'version',...scope,status:'APPROVED'});
  c.put('shots',{_id:'shot',...scope,durationSeconds:4,prompt:'Pouch demo',metadata:{storyActions:[use,result]}});
  c.put('assets',{_id:'asset',projectId:'project',checksum:'checksum',scope:'PROJECT'});
  c.put('shotVersions',{_id:'take',...scope,shotId:'shot',assetId:'asset',status:'COMPLETED'});
  const ref={takeId:'take'};
  const {requirementKey}=await c.call('storyActionReviews','get',ref);
  const review={...ref,requirementKey,observations:observed};
  await c.call('storyActionReviews','record',review);
  await requireStoryActionsPassed(c,'take');
  const current=[...c.rows.values()].find(r=>r._table==='storyActionReviews');
  current.createdAt=1;
  c.put('storyActionChecks',{...ref,_id:'failed',requirementKey,observations:[{...observed[0],result:'FAIL'}],completedAt:2});
  c.put('storyActionChecks',{...ref,_id:'later',requirementKey,observations:observed,completedAt:3});
  c.put('storyActionChecks',{...ref,_id:'estimate',requirementKey});
  await assert.rejects(requireStoryActionsPassed(c,'take'),/STORY_ACTION_REVIEW_REQUIRED/);
  await c.call('storyActionReviews','record',review);
  await requireStoryActionsPassed(c,'take');
  assert.equal(c.count('generationJobs'),0);
  console.log('PASS new quotes and advisory passes cannot hide a failure, creator re-review recovers without generation');
})().catch(e=>{console.error(e);process.exitCode=1;});
