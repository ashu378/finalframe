// Real estimate, dispatch and canonical admission handlers. No network or paid jobs.
const assert = require('node:assert/strict');
const { fixture, runFixture } = require('./backend-fixture.cjs');
Object.assign(process.env, {
  FINALFRAME_RECIPE_ENABLED: 'true', FINALFRAME_RECIPE_WORKER_ENABLED: 'true',
  FINALFRAME_GENERATION_WORKER_ENABLED: 'true', FINALFRAME_PAID_TEST_RUN: 'recipe-test',
});
const picture = (ctx, id) => ctx.nodes(id).find(node => node.nodeId === 'picture');

async function retake(ctx, idempotencyKey) {
  const { runId } = await ctx.call('recipeRuns', 'createPreview', {
    proposalId: 'proposal', idempotencyKey, regenerateNodeIds: ['picture'],
    regenerationReason: 'Try a closer view of the key going into the pouch.',
  });
  while (ctx.rows.get(runId).status === 'INITIALIZING') await ctx.call('recipeRuns', 'initializeNodes', { runId });
  return runId;
}

async function approveEstimate(ctx, runId) {
  const { inputs, blocked } = await ctx.call('recipeEstimates', 'resolveStage', { runId });
  assert.deepEqual(blocked, []);
  assert.equal(inputs.length, 1);
  const [x] = inputs;
  const quotes = { picture: {
    requestHash: x.requestHash, resolvedRequestHash: x.resolvedRequestHash,
    model: x.bindings.createArgs.model, catalogFingerprint: x.catalogFingerprint,
    baseProviderUsd: x.bindings.createArgs.estimatedProviderCostUsd, providerCeilingMicros: x.providerCeilingMicros,
    creditCeiling: x.credits, checkedAt: Date.now(),
  }};
  const e = await ctx.call('recipeEstimates', 'record', { runId, quotes, blocked });
  await ctx.call('recipeRunner', 'start', {
    runId, estimateId: e.estimateId, quoteHash: e.quoteHash,
    reviewedProviderCeilingMicros: e.cumulativeProviderCeilingMicros, reviewedCreditCeiling: e.cumulativeCreditCeiling,
  });
}

async function dispatch(ctx, runId) {
  ctx.scheduled.length = 0;
  await ctx.call('recipeRunner', 'advance', { runId });
  const work = ctx.scheduled.find(item => item.ref === 'recipeRunner.dispatchNode');
  assert(work);
  await ctx.call('recipeRunner', 'dispatchNode', work.args, false);
}

(async () => {
  const ctx = fixture();
  const { runId } = await runFixture(ctx, { generation: true });
  await ctx.call('recipeEstimates', 'resolveStage', { runId });
  // Historical accepted media appears first in the by_project_request index.
  Object.assign(picture(ctx, runId), { linkedGenerationJobId: 'old', status: 'COMPLETED' });
  ctx.put('generationJobs', {
    _id: 'old', status: 'COMPLETED', projectId: 'project', productionVersionId: 'version',
    shotId: 'shot', shotVersionId: 'take', response: { assetId: 'video' },
  });
  ctx.put('assets', { _id: 'video', projectId: 'project', scope: 'PROJECT', storageId: 'storage', checksum: 'a'.repeat(64), mimeType: 'video/mp4' });
  ctx.storageObjects.set('storage', { size: 100, sha256: 'a'.repeat(64), contentType: 'video/mp4' });
  for (const [resourceType, resourceId] of [['asset','video'], ['shotVersion','take']]) {
    ctx.put('resourceStates', { _id: resourceType + '-approved', projectId: 'project', resourceType, resourceId, state: 'APPROVED' });
  }
  const first = await retake(ctx, 'first-deliberate-retake');
  const concurrent = await retake(ctx, 'concurrent-deliberate-retake');
  await approveEstimate(ctx, first);
  await approveEstimate(ctx, concurrent);
  await dispatch(ctx, first);
  const pendingId = picture(ctx, first).linkedGenerationJobId;
  assert(pendingId && pendingId !== 'old');
  const held = ctx.rows.get('budget').reservedMicros;
  assert(held > 0);
  await dispatch(ctx, concurrent);
  assert.equal(picture(ctx, concurrent).errorCode, 'RECIPE_REUSE_NOW_AVAILABLE');
  for (const status of ['QUEUED', 'SUBMITTED', 'PROCESSING']) {
    ctx.rows.get(pendingId).status = status;
    const next = await retake(ctx, 'next-deliberate-retake-' + status);
    const stage = await ctx.call('recipeEstimates', 'resolveStage', { runId: next });
    assert.deepEqual(stage.blocked, []);
    assert.deepEqual(stage.inputs, []);
    assert.equal(picture(ctx, next).linkedGenerationJobId, pendingId);
  }
  assert.equal(ctx.count('generationJobs'), 2);
  assert.equal(ctx.rows.get('budget').reservedMicros, held);
  console.log('PASS pending work takes priority over an older approved take at both estimate and admission');
})().catch(error => { console.error(error); process.exitCode = 1; });
