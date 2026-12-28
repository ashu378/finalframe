const assert = require('node:assert/strict');
const { compile, api } = require('./run-operation-controls.cjs');
const { v } = require('convex/values');
const actions = { action: (a) => a, query: (q) => q };
let price = 0.015,
    model = 'test/voice',
    version = 'one';
const prep = compile('convex/preparation.ts', {
    './_generated/server': actions,
    './_generated/api': { internal: api },
    'convex/values': { v },
    '../src/lib/ai/model-registry': { seedAudioModel: () => undefined },
    '../src/lib/ai/preparation': {
        quotePreparation: async () => ({
            model,
            checkedAt: Date.now(),
            estimatedProviderCostUsd: price,
        }),
    },
});
Object.assign(process.env, {
    FINALFRAME_PREPARATION_ENABLED: 'true',
    FINALFRAME_MUSIC_PREPARATION_ENABLED: 'true',
});
let queued = 0;
const ctx = {
    runQuery: async (_, args) => {
        if (args.productionId !== 'production') throw Error('access denied');
        return { voice: args.voiceId ? { voiceConfigHash: version } : undefined };
    },
    runMutation: async () => {
        queued++;
        return { _id: 'job' };
    },
};
(async () => {
    for (const kind of ['NARRATION', 'VOICE_PREVIEW', 'MUSIC']) {
        queued = 0;
        const request = {
            kind,
            productionId: 'production',
            text: 'A local test',
            idempotencyKey: 'audio-review-test',
            ...(kind !== 'MUSIC' ? { voiceId: 'approved-voice' } : {}),
        };
        const preview = (a) => prep.previewAudio.handler(ctx, a);
        const create = (a) => prep.create.handler(ctx, a);
        await assert.rejects(preview({ ...request, productionId: 'other' }), /access denied/);
        await assert.rejects(create(request), /AUDIO_ESTIMATE_REVIEW_REQUIRED/);
        const quote = await preview(request);
        assert.equal(quote.maximumProviderCostUsd, price);
        const confirm = (patch) => create({ ...request, audioEstimateConsent: quote, ...patch });
        for (const changed of [
            { text: 'Unreviewed text' },
            { idempotencyKey: 'other-key' },
            { audioEstimateConsent: { ...quote, expiresAt: Date.now() - 1 } },
            { audioEstimateConsent: { ...quote, maximumProviderCostUsd: 999 } },
        ])
            await assert.rejects(confirm(changed), /AUDIO_ESTIMATE_REVIEW_REQUIRED/);
        if (request.voiceId) {
            version = 'two';
            await assert.rejects(confirm(), /AUDIO_ESTIMATE_REVIEW_REQUIRED/);
            version = 'one';
        }
        price = 0.018;
        await assert.rejects(confirm(), /AUDIO_ESTIMATE_REVIEW_REQUIRED/);
        price = 0.015;
        model = 'test/different';
        await assert.rejects(confirm(), /AUDIO_ESTIMATE_REVIEW_REQUIRED/);
        model = 'test/voice';
        assert.equal(queued, 0);
        await confirm();
        assert.equal(queued, 1);
        console.log('PASS', kind, 'requires the reviewed request, source, model and amount');
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
