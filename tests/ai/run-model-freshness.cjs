const assert = require('node:assert/strict');
const monitor = require('../../scripts/release/model-freshness.cjs');
const pins = require('../../scripts/release/model-freshness-pins.json');
const registry = require('../../src/lib/ai/model-registry.ts');

const requirements = monitor.requiredModels();
function required(model) {
    const entry = requirements.find(row => row.model === model);
    assert.ok(entry, 'Missing required route ' + model);
    return entry;
}

async function main() {
    for (const config of Object.values(registry.MODEL_REGISTRY))
        for (const id of [config.id, ...(config.fallbackIds ?? [])]) required(id);
    for (const contract of Object.values(registry.REVIEWED_OPERATION_CONTRACTS))
        assert.ok(required(contract.modelId).requiredSlugs.has(contract.canonicalSlug));
    for (const entry of Object.values(registry.PREPARATION_MODELS)) required(entry.id);
    for (const id of [...Object.keys(registry.SEED_AUDIO_MODELS), ...Object.values(registry.PREPARATION_CHOICES),
        ...Object.values(registry.STOCK_VOICE_ENGINES), ...Object.keys(registry.REVIEWED_STORYBOARD_IMAGE_MODELS),
        'runway/aleph-2', 'black-forest-labs/flux-video-edit', 'black-forest-labs/flux-video-upscale',
        'black-forest-labs/flux-3-video', 'meta/muse-video-2', 'black-forest-labs/flux-3-1-video']) required(id);
    for (const entry of requirements) {
        assert.ok(pins[entry.model]?.slug, 'Missing review baseline ' + entry.model);
        assert.equal(monitor.checkModel(entry, { [entry.catalog]: [] }).changed, true);
    }

    const fallback = required('anthropic/claude-fable-5.2');
    assert.ok(fallback.roles.includes('STRUCTURED_PLANNING.fallback'));
    const baseline = pins[fallback.model];
    const current = { id:fallback.model, raw:{canonical_slug:baseline.slug, pricing:baseline.pricing, endpoints:baseline.controls},
        inputModalities:baseline.inputs, outputModalities:baseline.outputs, supportedParameters:baseline.requiredParameters };
    const inspect = row => monitor.checkModel(fallback, { chat:[row] });
    assert.equal(inspect(current).changed,false);
    assert.equal(inspect({...current,raw:{...current.raw,canonical_slug:undefined}}).changed,true);
    assert.equal(inspect({...current,supportedParameters:[]}).changed,true);
    assert.equal(inspect({...current,raw:{...current.raw,pricing:{...baseline.pricing,prompt:'1'}}}).changed,true);
    assert.equal(monitor.checkModel(fallback,{chat:[current]},{}).changed,true);

    const actor = required('heygen/heygen-avatar-6');
    const pin = pins[actor.model];
    const row = {id:actor.model, canonicalSlug:pin.slug,raw:{},supportedDurations:[],supportedAspectRatios:[],
        supportedResolutions:['2K','1080p'], allowedPassthroughParameters:['motion_expressiveness'],pricingSkus:pin.pricing };
    assert.equal(monitor.checkModel(actor, {video:[row]}).changed,false);
    assert.equal(monitor.videoQuotes(row,'avatar6')['1080p'],.6);
    const changed = {...row, pricingSkus:{ ...pin.pricing, duration_seconds_1080p:1 }};
    assert.equal(monitor.checkModel(actor,{video:[changed]}).changed,true);
    assert.throws(()=>monitor.videoQuotes(changed,'avatar6'),/certified price/);

    let requests = 0;
    const publicGet = monitor.catalogReader(async (url, init) => {
        requests++;
        assert.equal(init.method, 'GET');
        assert.equal(init.headers, undefined);
        assert.equal(init.redirect, 'error');
        return Response.json({data:[]});
    });
    const models = 'https://openrouter.ai/api/v1/models';
    const a = await publicGet(models,{headers:{Authorization:'unused'}});
    const b = await publicGet(models);
    assert.deepEqual(await a.json(),await b.json());
    await assert.rejects(publicGet(models,{method:'POST'}));
    await assert.rejects(publicGet('https://openrouter.ai/api/v1/videos'));
    await assert.rejects(publicGet('https://example.org/api/v1/models'));
    assert.equal(requests,1);
    const failed = await monitor.review(publicGet);
    assert.equal(failed.failed,true);
    assert.ok(failed.operations.length && failed.operations.every(entry => entry.changed));
    console.log('PASS model freshness covers primary, fallback and operation drift. All catalog requests were simulated.');
}
main().catch(error => {console.error(error);process.exitCode=1;});
