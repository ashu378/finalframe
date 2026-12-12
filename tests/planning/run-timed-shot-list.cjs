const assert = require('node:assert/strict');
const { load } = require('../recipes/backend-fixture.cjs');
const { timedShotPlan } = load('src/lib/production/timed-shot-list.ts');
const { proposedCast } = load('src/lib/production/cast-requirements.ts');
const { coverageProblem } = load('src/lib/production/shot-direction.ts');
const setup = 'Cast: Ada | An adult woman wearing a red blouse.\nSetting: Lagos café.';
const take = '6s | The call\nSoft window light.\n0-3.5 Ada speaks: “Nkem, I’ve seen it!”\n3.5–6 Ada reacts: Smile fades.';
const intent = {timedShotList:true, mode:'SCRIPT', inputAssetIds:[], creatorIntent:{path:'CREATE_VIDEO',videoKind:'CINEMATIC',visualStyle:{id:'REALISTIC'}},requestedDurationSeconds:60,script:setup + ('\n\n'+take).repeat(10)};
const make = (patch={}) => timedShotPlan({...intent,...patch},'A call','16:9');
const movie = make();
const shots = movie.sequences[0].scenes[0].shots;
assert.equal(shots.reduce((sum,s)=>sum+s.durationSeconds,0),60);
assert.equal(proposedCast(movie)[0].name,'Ada');
assert.equal(shots[0].storyActions[0].action,'“Nkem, I’ve seen it!”');
assert.match(shots[0].prompt,/red blouse/);
assert.match(shots[0].prompt,/in sync/);
assert.equal(shots[0].storyActions[1].id,'reaction-2');
assert.ok(shots.every(s=>s.operation==='GENERATE'&&s.audioPolicy==='GENERATE'&&!s.dialogueSegments.length&&!s.requiredAssetIds.length));
assert.equal(coverageProblem(intent,shots,false),undefined);
const audition = intent.script.replace('Cast:', 'Audition:').replaceAll('\n','\r\n');
const unbound = make({script:audition});
assert.deepEqual(proposedCast(unbound),[]);
assert.match(unbound.summary,/Appearance and voice/);
assert.match(unbound.sequences[0].scenes[0].shots[0].prompt,/original fictional performer.*red blouse/);
for (const patch of [
    {script:audition,continuityBibleId:'locked'},{script:audition,presenter:{}},{inputAssetIds:['filename']},
    {script:intent.script.replace('Setting:','Audition: Leo | Man\nSetting:')},
    {script:intent.script.replace('0-3.5','3.5-3.5')},{script:intent.script.replace('3.5–6','3.5–7')},
    {script:intent.script.replace('Ada speaks','Bob speaks')},{script:intent.script.replace('Setting:','Cast: ada | Duplicate\nSetting:')},
    {requestedDurationSeconds:55},{mode:'IDEA'},{timedShotList:false},{script:setup+'\n\n'+take.replace('6s |','60s |')},
    {script:setup+'\n\n'+take+'\nignored text',requestedDurationSeconds:6},
]) assert.throws(()=>make(patch));
console.log('PASS timed script, original dialogue, actions, cast, audition, duration and invalid input.');
