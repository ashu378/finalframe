const assert = require('node:assert/strict');
const { fixture, load } = require('../recipes/backend-fixture.cjs');
const { coverageInstructions, coverageProblem, directShots, SHOT_DIRECTION_VERSION } = load('src/lib/production/shot-direction.ts');
const { formatDirection } = load('src/lib/production/format-direction.ts');
const { LEGACY_DIRECTOR_PLAN_SCHEMA } = load('src/lib/production/planning-schema.ts');
const generatedShot = LEGACY_DIRECTOR_PLAN_SCHEMA.schema.properties.sequences.items.properties.scenes.items.properties.shots.items;
const demo = {
    mode: 'AD', videoType: 'PRODUCT_SAAS_LAUNCH',
    creatorIntent: { version:1, path:'CREATE_VIDEO', involvement:'HANDLE_FOR_ME', videoKind:'PRODUCT_DEMO', visualStyle:{id:'REALISTIC'} },
    directionContract: SHOT_DIRECTION_VERSION,
};
const movie = { ...demo, mode:'IDEA', videoType:'CINEMATIC_FILM', creatorIntent:{...demo.creatorIntent,videoKind:'CINEMATIC'} };
const action = (id, text, startSeconds=0, endSeconds=3, subject='Ada') =>
    ({ id, subject, action:text, startSeconds, endSeconds, beforeSeconds:null });
const shot = (orderIndex, storyActions) => ({
    title:'Camera '+orderIndex, orderIndex, storyActions, operation:'GENERATE', durationSeconds:6, audioPolicy:'SILENT',
    prompt:'Show the orange pouch.', requiredAssetIds:[], aspectRatio:'16:9', resourceBindings:[], dialogueSegments:[],
    entrance:orderIndex?'MATCH':'ESTABLISH', closingState:orderIndex?'Pouch in hand':'Closed orange pouch in tote',
    camera:{ angle:'eye_level', movement:'static', lens:'standard' },
});
const use = shot(0,[action('use-keys','Places keys inside the pouch.'),action('use-zip','Closes the zipper.',3,5)]);
const outcome = shot(1,[action('result-retrieve','Retrieves the same zipped pouch.')]);
const film = {
    summary:'Full product demonstration',visualProductionMode:'FOOTAGE',workflow:'BUSINESS_AD',assumptions:[],questions:[],
    bible:{characters:[],locations:[],products:[],style:{},story:{},projectContext:{}},
    sequences:[{orderIndex:0,title:'Morning',description:'Breakfast',scenes:[{
        title:'Bedroom',purpose:'Demonstration',visualDirection:'Daylight from window on left.',orderIndex:0,shots:[outcome,use],
    }]}],
};

assert(generatedShot.required.includes('entrance') && generatedShot.required.includes('closingState'));
const beatId = new RegExp(generatedShot.properties.storyActions.items.properties.id.pattern);
for(const id of ['speech-1','use-keys','link-stairs','reaction-2','result-cut','action-cross']) assert(beatId.test(id));
assert(!beatId.test('title'));
assert.match(formatDirection,/Nigerian and Cameroonian Pidgin/);
assert.match(coverageInstructions(demo),/zip pouch/);
assert.match(coverageInstructions({...movie,creatorIntent:{...movie.creatorIntent,visualStyle:{id:'2D_CARTOON'}}}),/distinct silhouettes/);
const briefWithInstruction = {...demo,prompt:'Private creator data, do not promote to system role.'};
assert(!coverageInstructions(briefWithInstruction).includes(briefWithInstruction.prompt));
const simpleAd = { ...demo, creatorIntent:{...demo.creatorIntent,videoKind:'ADVERTISEMENT'}, prompt:'Make a UGC ad showing how she puts the keys inside the orange pouch and zips it shut.' };
for (const request of [simpleAd, {mode:'IDEA',prompt:simpleAd.prompt}, {mode:'AD',prompt:'She applies the lotion.'}]) {
    assert.match(coverageInstructions(request),/requires FOOTAGE/);
    assert.match(coverageProblem(request,[shot(0,[])],false),/product in use/);
    assert(!coverageProblem(request,[use,outcome],false));
}
for (const prompt of ['Logo and name reveal for a pouch.', 'An app that zips files in one click.', 'Branding only. Show how the brand grew.', 'Show the pouch without demonstrating how she zips it.']) {
    assert(!coverageProblem({...simpleAd,prompt},[],true));
}
assert(!coverageProblem(demo,[use,outcome],false));
assert.match(coverageProblem(demo,[outcome,use],false),/product in use/);
assert.match(coverageProblem(demo,[shot(0,[])],false),/product in use/);
assert.match(coverageProblem(demo,[use,outcome],true),/Graphics/);
assert(!coverageProblem({...demo,mode:'FOOTAGE'},[],false));
assert(!coverageProblem({...demo,videoType:'MOTION_GRAPHICS'},[],true));
console.log('PASS explicit demo needs use followed by result. Source edits and graphics retain their own paths.');

const result = directShots(film,demo);
const [last,first] = result.sequences[0].scenes[0].shots;
assert.match(first.prompt,/Show contact/);
assert.match(first.prompt,/window on left/);
assert.match(last.prompt,/Match this opening state.*Closed orange pouch in tote/);
assert(!first.entrance && !first.closingState);
assert.equal(use.prompt,'Show the orange pouch.');
const moved = structuredClone(film);
const closing = moved.sequences[0].scenes[0].shots[0];
closing.entrance='TRAVEL';
assert.throws(()=>directShots(moved,demo),/between locations/);
closing.storyActions.push(action('link-doorway','Crosses the veranda into the hall.'));
assert.match(directShots(moved,demo).sequences[0].scenes[0].shots[0].prompt,/Track the crossing/);
closing.entrance='CUT';
assert(!directShots(moved,demo).sequences[0].scenes[0].shots[0].prompt.includes('Closed orange pouch in tote'));
console.log('PASS matching cuts carry the previous state in edit order. New setups reset it. Travel requires a visible crossing.');

const talk = {...movie,ugcBrief:{speechMode:'ON_CAMERA'}};
const a = shot(0,[action('speech-1','Says the exact opening line.')]);
const b = shot(1,[action('speech-1','Replies quietly.',0,4,'Kemi')]);
assert.match(coverageProblem(talk,[use],false),/visible performer/);
assert.match(coverageProblem({...movie,ugcBrief:{speechMode:'VOICEOVER'}},[a],false),/voiceover/);
assert.match(coverageProblem(movie,[a],false),/no voice/);
assert.match(coverageProblem(talk,[{...a, dialogueSegments:[{startSeconds:1,durationSeconds:3}]}],false),/entire approved line/);
a.audioPolicy=b.audioPolicy='GENERATE';
assert.match(coverageProblem(movie,[a,b],false),/reaction/);
b.storyActions.push(action('reaction-1','Ada looks down at the bill.',4,5));
assert(!coverageProblem(movie,[a,b],false));
const dialogue = structuredClone(film);
dialogue.bible.characters=[{name:'Ada',description:'Soft Lagos English, blue dress.'},{name:'Chidi',description:'Orange coat.'}];
dialogue.sequences[0].scenes[0].shots=[a,b];
const speech = directShots(dialogue,movie).sequences[0].scenes[0].shots[0].prompt;
assert.match(speech,/Soft Lagos English/);
assert.match(speech,/in sync/);
assert(!speech.includes('Orange coat'));
console.log('PASS visible speech requires a voice path and timed actions. Conversation needs a reaction, with cast notes limited to the relevant shot.');

const rehearsed = structuredClone(dialogue);
const take = rehearsed.sequences[0].scenes[0].shots[0];
take.prompt = 'Ada says “Your turn.”';
take.storyActions = [action('reaction-1','Kemi lowers her eyes.',4,5,'Kemi'),action('speech-1','Your turn.',1,3)];
const staged = directShots(rehearsed,movie).sequences[0].scenes[0].shots[0];
assert.match(staged.prompt,/1s–3s Ada \(speaks\)\n4s–5s Kemi \(reacts\) Kemi lowers her eyes/);
assert.equal(staged.prompt.split('Your turn.').length,2);
assert.deepEqual(take.storyActions,staged.storyActions);
assert.equal(take.prompt,'Ada says “Your turn.”');
assert(!staged.prompt.includes('From 3s to the cut'));
take.audioPolicy = 'SILENT';
take.storyActions = [take.storyActions[1]];
const bound = directShots(rehearsed,movie).sequences[0].scenes[0].shots[0].prompt;
assert.match(bound,/separately prepared speech/);
assert.match(bound,/From 3s to the cut/);
assert(!bound.includes('Record the scripted lines'));
assert.match(first.prompt,/0s–3s Ada \(contact\)/);
assert(!first.prompt.includes('Time the prop sound'));
assert.match(coverageInstructions({...demo,presenter:{}}), /Never substitute/);
console.log('PASS timed direction preserves the creator’s words and assigned voice, including listener reactions.');
(async()=>{
    const ctx=fixture();
    Object.assign(ctx.rows.get('project'), {externalId:'external-project',projectType:'PRODUCT_SAAS_LAUNCH'});
    Object.assign(ctx.rows.get('production'), {externalProjectId:'external-project',outputPreset:'LANDSCAPE'});
    ctx.put('videoModelCatalog',{_id:'catalog',studioExternalId:'studio',provider:'openrouter',modelId:'test/current-video',
        available:true,reviewedAt:Date.now(),lastSeenAt:Date.now(),supportsTextToVideo:true,supportedDurations:[6],
        supportedResolutions:['720p'],supportedAspectRatios:['16:9'],supportedParameters:[],pricingSkus:{'per-video-second':.01}});
    ctx.put('providerTextRequests',{_id:'receipt',projectId:'project',createdByUserId:'user',capability:'STRUCTURED_PLANNING',status:'COMPLETED'});
    const args={studioExternalId:'studio',projectExternalId:'external-project',productionId:'production',workflow:'BUSINESS_AD',
        inputMode:'AD',durationSeconds:12,language:'en',outputPreset:'LANDSCAPE',
        input:{...demo,qualityTier:'STANDARD',inputAssetIds:[],planningReceipt:{requestId:'receipt'}},plan:result,estimate:{}};
    const made=await ctx.call('productions','createPlan',args);
    const stored=[...ctx.rows.values()].find(row=>row._table==='shots'&&row.orderIndex===1);
    assert.equal(stored.prompt,last.prompt);
    const original=stored.metadata.storyActions;
    stored.metadata.storyActions=[];
    await assert.rejects(ctx.call('productions','approvePlan',{planId:made.planId}),/product in use/);
    assert.equal(ctx.rows.get(made.versionId).status,'DRAFT');
    ctx.rows.get(stored._id).metadata.storyActions=original;
    await ctx.call('productions','approvePlan',{planId:made.planId});
    assert.equal(ctx.rows.get(made.versionId).status,'APPROVED');
    assert.equal(ctx.count('providerBudgetReservations'),0);
    assert.equal(ctx.count('generationJobs'),0);
    console.log('PASS canonical approval rechecks edited timing and rejects a deleted outcome, without any media purchases.');
})().catch(error=>{console.error(error);process.exitCode=1;});
