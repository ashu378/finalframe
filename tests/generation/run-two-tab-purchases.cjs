const assert = require('node:assert/strict');
const { fixture, runFixture } = require('../recipes/backend-fixture.cjs');

Object.assign(process.env, {
    FINALFRAME_RECIPE_ENABLED: 'true',
    FINALFRAME_RECIPE_WORKER_ENABLED: 'true',
    FINALFRAME_GENERATION_WORKER_ENABLED: 'true',
    FINALFRAME_PAID_TEST_RUN: 'recipe-test',
});
(async () => {
    const ctx = fixture();
    await runFixture(ctx, { generation: true });
    const preview = (idempotencyKey) =>
        ctx.call('generationJobs', 'previewShotEstimate', {
            productionId: 'production',
            shotId: 'shot',
            provider: 'openrouter',
            model: 'test/reviewed',
            estimatedCost: 1,
            idempotencyKey,
            request: { qualityTier: 'STANDARD', audioPolicy: 'SILENT' },
        });
    const confirm = ({ estimateId, quoteHash }) =>
        ctx.call('generationJobs', 'createReviewedTake', { estimateId, quoteHash });
    const counts = () =>
        ['generationJobs', 'reservations', 'providerBudgetReservations', 'shotVersions'].map((t) =>
            ctx.count(t),
        );
    const a = await preview('test-first-browser-tab');
    const b = await preview('test-second-browser-tab');
    assert(a.baseProviderUsd > 0 && a.providerHoldMicros >= a.baseProviderUsd * 1e6);
    assert.deepEqual(counts(), [0, 0, 0, 0]);
    const job = await confirm(a);
    assert.equal((await confirm(a))._id, job._id);
    await assert.rejects(confirm(b), /SHOT_ESTIMATE_NEW_TAKE/);
    assert.deepEqual(counts(), [1, 1, 1, 1]);
    console.log('PASS two independent quotes, one charge, one job and same-key response recovery');
    const id = job._id;
    for (const status of ['QUEUED', 'PROCESSING', 'SUBMITTED', 'PENDING', 'RETRYING']) {
        await ctx.db.patch(id, { status });
        await assert.rejects(
            confirm(await preview('fresh-estimate-' + status)),
            /SHOT_ESTIMATE_IN_FLIGHT/,
        );
        assert.deepEqual(counts(), [1, 1, 1, 1]);
    }
    console.log('PASS fresh estimates cannot rebuy an identical unfinished shot');
    const pending = await preview('quoted-while-running');
    await ctx.db.patch(id, { status: 'COMPLETED' });
    await ctx.db.patch(ctx.rows.get(id).shotVersionId, {
        status: 'COMPLETED',
        assetId: 'saved-video',
    });
    await assert.rejects(confirm(pending), /SHOT_ESTIMATE_NEW_TAKE/);
    const next = await preview('deliberate-retake');
    assert.equal(next.savedTakeNumber, 1);
    assert.deepEqual(counts(), [1, 1, 1, 1]);
    await confirm(next);
    assert.deepEqual(counts(), [2, 2, 2, 2]);
    console.log('PASS completed take surfaced for free reuse before intentional retake');
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
