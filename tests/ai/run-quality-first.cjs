// Real recipe quote and server-side revalidation. All data is in-memory.
const assert = require('node:assert/strict');
const { fixture, runFixture, load } = require('../recipes/backend-fixture.cjs');
const { validateReviewedVideoJob } = load('convex/videoRouting.ts');
const { VideoRouteCapError } = load('src/lib/ai/video-routing.ts');
const { selectGenerationDuration } = load('src/lib/generation/duration-bridge.ts');
Object.assign(process.env, {
  FINALFRAME_RECIPE_ENABLED: 'true', FINALFRAME_RECIPE_WORKER_ENABLED: 'true',
  FINALFRAME_GENERATION_WORKER_ENABLED: 'true', FINALFRAME_PAID_TEST_RUN: 'recipe-test',
});

async function stage(maxCostUsd) {
  const ctx = fixture();
  const { runId } = await runFixture(ctx, { generation: true });
  const cheaper = ctx.rows.get('catalog');
  const best = { ...cheaper, _id: 'best', modelId: 'test/ranked-first', pricingSkus: { 'per-video-second': 0.1 } };
  ctx.put('videoModelCatalog', best);
  ctx.put('videoRoutePolicies', {
    _id: 'policy', studioExternalId: 'studio', videoType: 'CINEMATIC_FILM', qualityTier: 'STANDARD',
    path: 'AI_VIDEO', preferredModelIds: [best.modelId, cheaper.modelId], maxCostUsd,
  });
  const result = await ctx.call('recipeEstimates', 'resolveStage', { runId });
  const args = {
    studioExternalId: 'studio', productionVersionId: 'version', shotId: 'shot',
    request: { videoType: 'CINEMATIC_FILM', qualityTier: 'STANDARD', task: 'GENERATE', durationSeconds: 4, aspectRatio: '16:9' },
  };
  if (maxCostUsd < 0.4) {
    assert.equal(result.inputs.length, 0);
    assert.deepEqual(result.blocked.map(item => item.reason), ['RECIPE_ROUTE_CAP_EXCEEDED']);
    await assert.rejects(validateReviewedVideoJob(ctx, { ...args, modelId: cheaper.modelId }), VideoRouteCapError);
  } else {
    assert.deepEqual(result.blocked, []);
    assert.equal(result.inputs[0].bindings.createArgs.model, best.modelId);
    const server = await validateReviewedVideoJob(ctx, { ...args, modelId: best.modelId });
    assert.equal(server.estimatedCostUsd, 0.4);
    await assert.rejects(validateReviewedVideoJob(ctx, { ...args, modelId: cheaper.modelId }), /Refresh the reviewed/);
  }
  for (const table of ['generationJobs', 'providerBudgetReservations', 'reservations']) assert.equal(ctx.count(table), 0);
}

(async () => {
  await stage(1);
  await stage(0.2);
  // A policy cap must stop both an exact native duration and an optional
  // silent edit handle. Switching to a longer cheaper route is a downgrade.
  const model = {
    modelId: 'bytedance/seedance-2.5', canonicalSlug: 'bytedance/seedance-2.5-20260807',
    provider: 'openrouter', available: true, supportsTextToVideo: true, supportsImageReferences: true,
    supportedDurations: [6], supportedResolutions: ['720p'], supportedAspectRatios: ['16:9'],
    supportedParameters: [], supportedSizes: ['1280x720'], estimatedCostPerSecond: 0.2,
  };
  const alternative = {
    ...model, modelId: 'google/veo-3.1-fast', canonicalSlug: 'google/veo-3.1-fast-20260320',
    supportedDurations: [8], estimatedCostPerSecond: 0.01,
  };
  for (const durationSeconds of [5, 6]) {
    assert.throws(() => selectGenerationDuration({
      videoType: 'CINEMATIC_FILM', task: 'GENERATE', operation: 'GENERATE', aspectRatio: '16:9',
      qualityTier: 'STANDARD', audioPolicy: 'SILENT', hasImageReferences: true, imageReferenceCount: 1,
      maximumCostUsd: 1, durationSeconds,
    }, [alternative, model]), VideoRouteCapError);
  }
  console.log('PASS quality-first recipe estimates, canonical rechecks, no silent cost or duration downgrade');
})().catch(error => { console.error(error); process.exitCode = 1; });
