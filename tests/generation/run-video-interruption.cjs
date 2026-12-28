const assert = require('node:assert/strict');
const { fixture, runFixture } = require('../recipes/backend-fixture.cjs');

Object.assign(process.env, {
    FINALFRAME_RECIPE_ENABLED: 'true',
    FINALFRAME_RECIPE_WORKER_ENABLED: 'true',
    FINALFRAME_GENERATION_WORKER_ENABLED: 'true',
    FINALFRAME_PAID_TEST_RUN: 'recipe-test',
});

async function start() {
    const ctx = fixture();
    await runFixture(ctx, { generation: true });
    await ctx.db.patch('project', { ownerUserId: 'user' });
    const call = (name, args) => ctx.call('generationJobs', name, args);
    const quote = await call('previewShotEstimate', {
        productionId: 'production', shotId: 'shot', provider: 'openrouter',
        model: 'test/reviewed', estimatedCost: 1, idempotencyKey: 'interruption-test',
        request: { qualityTier: 'STANDARD', audioPolicy: 'SILENT' },
    });
    const confirm = () => call('createReviewedTake', { estimateId: quote.estimateId, quoteHash: quote.quoteHash });
    const { _id: jobId } = await confirm();
    const job = () => ctx.rows.get(jobId);
    const claim = async () => {
        const result = await call('claim', { jobId });
        assert.equal(result.claimed, true);
        return { jobId, leaseId: result.leaseId };
    };
    const checkSinglePurchase = () => {
        for (const table of ['generationJobs', 'attempts', 'reservations', 'providerBudgetReservations', 'shotVersions']) {
            assert.equal(ctx.count(table), 1, table);
        }
    };
    const first = await claim();
    const fence = lease => call('fenceSubmission', { ...lease,
        liveCatalogFingerprint: job().request.generationQuoteFingerprint, liveCatalogCheckedAt: Date.now() });
    assert.equal((await fence(first)).allowed, true);
    assert.equal((await fence(first)).allowed, false);
    return { ctx, call, job, jobId, first, checkSinglePurchase, confirm, claim, fence };
}

async function lostReceipt() {
    const { ctx, call, first, job, jobId, confirm, checkSinglePurchase } = await start();
    const hold = ctx.rows.get('budget').reservedMicros;
    assert(hold > 0);
    // The simulated provider accepted the order, but its receipt never arrived.
    await ctx.db.patch(jobId, { leaseExpiresAt: Date.now() - 1 });
    await call('expireLease', first);
    assert.equal(job().executionStage, 'RECONCILIATION_REQUIRED');
    assert.equal((await call('claim', { jobId })).claimed, false);
    assert.equal((await confirm())._id, jobId);
    checkSinglePurchase();
    assert.equal(ctx.rows.get(job().providerBudgetReservationId).status, 'RECONCILIATION_REQUIRED');
    assert.equal(ctx.rows.get('budget').reservedMicros, hold);
    assert.equal(ctx.rows.get('budget').spentMicros, 0);
    console.log('PASS missing receipt stops resubmission, including after a repeated confirmation');
}

async function lostPoll() {
    const { ctx, call, first, job, jobId, claim, fence, checkSinglePurchase } = await start();
    const providerJobId = 'gen-vid-123-abcdefghijklmnopqrst';
    await call('submit', { ...first, providerJobId, actualModel: job().model });
    await call('fail', { ...first, errorCode: 'PROVIDER_TIMEOUT', retryable: true });
    assert.equal(job().status, 'RETRYING');
    assert.equal((await call('claim', { jobId })).claimed, false);
    await ctx.db.patch(jobId, { nextAttemptAt: Date.now() - 1 });
    const second = await claim();
    assert.equal(job().providerJobId, providerJobId);
    assert.equal((await fence(second)).allowed, false);
    await assert.rejects(call('poll', { ...first, done: true }), /lease/i);
    await call('poll', { ...second, done: true, providerCostUsd: 0.01 });
    const storageId = 'offline-mp4';
    ctx.storageObjects.set(storageId, { size: 2048, contentType: 'video/mp4', sha256: 'a'.repeat(64) });
    const { assetId } = await call('recordOutput', { ...second, storageId, contentType: 'video/mp4', byteSize: 2048 });

    // Crash after ingest, before technical checks. Reopen the exact same asset.
    await ctx.db.patch(jobId, { leaseExpiresAt: Date.now() - 1 });
    await call('expireLease', second);
    const third = await claim();
    const input = await call('getWorkerInput', third);
    assert.equal(input.outputAssetId, assetId);
    assert(input.outputUrl.endsWith(storageId));
    assert.equal((await fence(third)).allowed, false);
    const complete = () => call('succeed', { ...third, assetId,
        technicalProbe: { width: 1280, height: 720, durationSeconds: 5 } });
    assert.deepEqual(await complete(), { jobId, assetId });
    assert.deepEqual(await complete(), { jobId, assetId });
    assert.equal(job().executionStage, 'REVIEW_READY');
    assert.equal((await call('claim', { jobId })).claimed, false);
    checkSinglePurchase();
    assert.equal(ctx.rows.get(job().providerBudgetReservationId).status, 'SETTLED');
    assert.equal(ctx.rows.get('budget').reservedMicros, 0);
    assert.equal(ctx.rows.get('budget').spentMicros, 10_000);
    console.log('PASS timed-out poll, stale response, interrupted review and duplicate completion reuse one order');
}

lostReceipt().then(lostPoll).catch(error => { console.error(error); process.exitCode = 1; });
