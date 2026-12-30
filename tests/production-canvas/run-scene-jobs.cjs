// Offline contract checks. No authenticated client, network, or provider SDK.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { test } = require('node:test');

function load(name, dependencies = {}, fetch = () => assert.fail('Unexpected network access')) {
    const file = path.join(__dirname, '../../src/lib/timeline/production', name + '.ts');
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    });
    const exports = {};
    const local = (name) => {
        assert.ok(Object.hasOwn(dependencies, name), 'Unexpected import ' + name);
        return dependencies[name];
    };
    new Function('require', 'exports', 'fetch', 'process', outputText)(local, exports, fetch, {
        env: { NEXT_PUBLIC_CONVEX_URL: 'https://studio.example.test' },
    });
    return exports;
}

const still = {
    kind: 'image',
    title: 'Platform',
    sceneId: 'one',
    prompt: 'Train in sunlight.',
    durationSeconds: 5,
    aspectRatio: '9:16',
};
const hash = 'a'.repeat(64);
const file = new File(['png'], 'train.png', { type: 'image/png' });
const storageUrl = 'https://studio.example.test/api/storage/4bb751e9-8613-43bf-9fa1-1536a01e22f9';
const videoAsset = 'j'.repeat(32);
const videoUrl = '/api/download/asset/' + videoAsset;

function studio(videoRouting = true) {
    const calls = [];
    const episodes = [],
        versions = [],
        approved = new Set();
    const project = { projectId: 'project', externalId: 'project_ext', studioExternalId: 'studio' };
    const api = new Proxy(
        {},
        { get: (_, module) => new Proxy({}, { get: (_, method) => module + '.' + method }) },
    );
    const handlers = {
        'account.current': () => ({ user: { _id: 'user' }, studio: { externalId: 'studio' } }),
        'projects.create': () => project,
        'projects.get': () => ({
            ...project,
            _id: project.projectId,
            ownerUserId: 'user',
            metadata: { contentType: 'CANVAS_SCENES' },
        }),
        'continuity.createBible': () => ({ bibleId: 'settings' }),
        'approvals.get': (args) => ({
            approved: approved.has(args.resourceId),
            currentState: 'DRAFT',
            resource: {
                _id: args.resourceId,
                scope: 'PROJECT',
                projectId: args.resourceId === 'foreign' ? 'other' : 'project',
                storageId: 'file',
                mimeType: 'image/png',
                rights: { status: args.resourceId === 'revoked' ? 'REVOKED' : 'OWNED' },
            },
        }),
        'approvals.submitForReview': () => ({}),
        'approvals.approve': (args) => approved.add(args.resourceId),
        'episodes.list': () => ({ page: episodes, isDone: true }),
        'episodes.create': (args) => {
            assert.equal(args.episodeNumber, episodes.length + 1);
            const row = { ...args, productionId: 'scene-' + args.episodeNumber };
            episodes.push(row);
            return row;
        },
        'productions.createPlan': (args) => {
            const versionId = versions.push(args);
            return { versionId, planId: versionId };
        },
        'productions.approvePlan': () => ({}),
        'scenes.list': (args) => {
            const result = structuredClone(versions[args.productionVersionId - 1].plan.sequences);
            result[0].scenes[0].shots[0]._id = 'shot-' + args.productionVersionId;
            return result;
        },
        'storyboardImages.preview': (args) => ({
            estimateId: 'estimate-' + args.shotId,
            requestHash: hash,
            model: 'image',
            expiresAt: Date.now() + 30000,
            maximumProviderCostUsd: 0.5,
            alternatives: [{}],
        }),
        'storyboardImages.confirm': (args) => {
            if (args.requestHash !== hash) throw Error('STORYBOARD_IMAGE_SHOT_CHANGED');
            return { jobIds: ['job-' + args.estimateId] };
        },
        'generationJobs.get': ({ jobId }) => {
            if (jobId === 'offline') throw Error('sensitive transport details');
            if (jobId === 'failed')
                return { job: { modality: 'IMAGE', status: 'FAILED', errorMessage: 'Image declined.' } };
            if (jobId === 'pending')
                return { job: { modality: 'VIDEO', status: 'PROCESSING', progress: 56 } };
            return {
                job: {
                    modality: jobId,
                    status: 'COMPLETED',
                    assetId: jobId === 'IMAGE' ? 'frame' : videoAsset,
                },
            };
        },
        'assetStorage.resolveAuthorizedMedia': () => ({ url: storageUrl }),
        upload: () => ({ success: true, asset: { id: 'photo' } }),
        previewShotGeneration: () => ({
            success: true,
            quote: {
                estimateId: 'take',
                quoteHash: hash,
                model: 'motion',
                providerHoldMicros: 757500,
                totalCredits: 80,
                expiresAt: Date.now() + 30000,
            },
        }),
        confirmShotGeneration: () => ({ success: true, jobId: 'motion-job' }),
    };
    async function invoke(method, args) {
        calls.push({ method, args });
        return handlers[method](args);
    }
    const client = { query: invoke, mutation: invoke, action: invoke };
    const dependencies = { '../../../../convex/_generated/api': { api } };
    const scenes = load('scenes', {
        '@/lib/config/feature-flags': { isFeatureEnabled: () => videoRouting },
        ...dependencies,
        'server-only': {},
        'node:crypto': require('node:crypto'),
        '../../../../renderer/src/output-presets': {
            OUTPUT_PRESETS: [{ aspectRatio: '9:16', id: 'VERTICAL' }],
        },
        '@/lib/assets/actions': { uploadAsset: (studio, data) => invoke('upload', { studio, data }) },
    });
    const actions = load('actions', {
        ...dependencies,
        './scenes': scenes,
        '@/lib/convex/server': { getAuthenticatedConvexClient: async () => client },
        '@/lib/generation/actions': {
            previewShotGeneration: (args) => invoke('previewShotGeneration', args),
            confirmShotGeneration: (args) => invoke('confirmShotGeneration', args),
        },
    });
    return {
        actions,
        handlers,
        approved,
        episodes,
        versions,
        calls,
        args: (method) => calls.filter((item) => item.method === method).map((item) => item.args),
    };
}

test('three independent estimates share one private project and queue nothing', async () => {
    const s = studio();
    const results = await s.actions.previewCanvasBatch(
        ['one', 'two', 'three'].map((sceneId) => ({ ...still, sceneId })),
    );
    assert.ok(results.every((result) => result.ok && result.quote.projectId === 'project'));
    assert.equal(s.args('projects.create').length, 1);
    assert.equal(s.episodes.length, 3);
    assert.equal(s.args('storyboardImages.preview').length, 3);
    assert.equal(s.args('storyboardImages.confirm').length, 0);
    assert.equal(s.args('confirmShotGeneration').length, 0);
    assert.equal(s.args('productions.approvePlan').length, 0);
    const quotes = results.map((result) => result.quote);
    assert.equal(
        quotes.reduce((a, q) => a + q.credits, 0),
        3,
    );
    assert.equal(
        quotes.reduce((a, q) => a + q.maximumProviderCostUsd, 0),
        1.5,
    );
    const confirmed = await s.actions.confirmCanvasBatch(quotes);
    assert.ok(confirmed.every((result) => result.ok && result.jobId));
    assert.deepEqual(s.args('storyboardImages.confirm')[0], {
        estimateId: quotes[0].estimateId,
        requestHash: hash,
    });
    assert.deepEqual(await s.actions.confirmCanvasGeneration(quotes[0]), confirmed[0]);
    assert.equal(
        (await s.actions.confirmCanvasGeneration({ ...quotes[0], hash: 'b'.repeat(64) })).ok,
        false,
    );
});

test('an uploaded still and its generated image feed the exact first frame of the same scene', async () => {
    const s = studio();
    const image = await s.actions.previewCanvasGeneration({ ...still, referenceFile: file });
    assert.ok(image.ok);
    assert.equal(s.args('upload')[0].data.get('projectId'), 'project_ext');
    assert.deepEqual(s.args('storyboardImages.preview')[0].referenceAssetIds, ['photo']);
    const video = await s.actions.previewCanvasGeneration({
        ...still,
        projectId: image.quote.projectId,
        kind: 'video',
        firstFrameAssetId: 'frame',
    });
    assert.ok(video.ok);
    assert.equal(s.episodes.length, 1);
    assert.ok(s.approved.has('frame'));
    const shot = s.versions[1].plan.sequences[0].scenes[0].shots[0];
    assert.deepEqual(shot.requiredAssetIds, ['frame']);
    assert.equal(shot.metadata.operation, 'FRAME_TO_VIDEO');
    assert.equal(shot.metadata.firstFrameAssetId, 'frame');
    assert.equal(shot.durationSeconds, 5);
    assert.equal(s.args('confirmShotGeneration').length, 0);
    assert.equal(video.quote.credits, 80);
    assert.equal(video.quote.maximumProviderCostUsd, 0.7575);
    assert.equal((await s.actions.confirmCanvasGeneration(video.quote)).jobId, 'motion-job');
    assert.deepEqual(s.args('confirmShotGeneration'), [{ estimateId: 'take', quoteHash: hash }]);
});

test('invalid, unauthorized or off-project requests fail before creating a job', async () => {
    const s = studio();
    for (const changes of [
        { prompt: '' },
        { kind: 'unsupported' },
        { durationSeconds: 0.5 },
        { referenceFile: new File(['x'], 'fake') },
    ]) {
        assert.equal((await s.actions.previewCanvasGeneration({ ...still, ...changes })).ok, false);
    }
    assert.equal(s.calls.length, 0);
    const foreign = await s.actions.previewCanvasGeneration({
        ...still,
        projectId: 'project',
        firstFrameAssetId: 'foreign',
    });
    assert.equal(foreign.ok, false);
    assert.ok(!s.approved.has('foreign'));
    const revoked = await s.actions.previewCanvasGeneration({
        ...still,
        projectId: 'project',
        firstFrameAssetId: 'revoked',
    });
    assert.equal(revoked.ok, false);
    assert.ok(!s.approved.has('revoked'));
    s.handlers['account.current'] = () => ({ user: null });
    assert.match((await s.actions.previewCanvasGeneration(still)).error, /sign in/i);
    assert.equal(s.args('storyboardImages.preview').length, 0);
    assert.equal((await s.actions.confirmCanvasGeneration({ kind: 'video' })).ok, false);
    assert.equal(s.args('confirmShotGeneration').length, 0);
});

test('disabled video routing fails before storing any canvas or reference data', async () => {
    const s = studio(false);
    const price = await s.actions.previewCanvasGeneration({
        ...still,
        kind: 'video',
        referenceFile: file,
    });
    assert.match(price.error, /routing is disabled/);
    assert.equal(s.calls.length, 0);
});

test('resumed jobs distinguish pending, completed, terminal and transport failures', async () => {
    const { actions } = studio();
    const jobs = await actions.pollCanvasBatch(['pending', 'IMAGE', 'VIDEO', 'failed', 'offline']);
    assert.equal(jobs[0].progress, 56);
    assert.equal(jobs[1].url, storageUrl);
    assert.equal(jobs[2].url, videoUrl);
    assert.equal(jobs[3].error, 'Image declined.');
    assert.ok(jobs[4].retryable);
    assert.doesNotMatch(jobs[4].error, /sensitive/);
});

test('downloads only authorized storage images and same-origin Studio clips, preserving MIME types', async () => {
    const { downloadCanvasResult } = load('download', {}, async (url, init) => {
        assert.equal(init.redirect, 'error');
        assert.equal(init.credentials, url === videoUrl ? 'same-origin' : 'omit');
        return new Response('bytes', {
            headers: { 'Content-Type': url === videoUrl ? 'video/mp4' : 'image/png' },
        });
    });
    const image = await downloadCanvasResult(storageUrl, 'image', 'Café');
    assert.equal(image.type, 'image/png');
    assert.equal(image.name, 'Café.png');
    const clip = await downloadCanvasResult(videoUrl, 'video', 'Street');
    assert.equal(clip.name, 'Street.mp4');
    assert.equal(clip.size, 5);
    await assert.rejects(
        downloadCanvasResult('https://example.org/api/storage/untrusted', 'image', 'Street'),
    );
    await assert.rejects(downloadCanvasResult(videoUrl, 'image', 'Street'));
});

test('canonical Studio handlers reject stale inputs, then bind reviewed image and motion jobs without inference', async () => {
    const { fixture, api, load: backend } = require('../recipes/backend-fixture.cjs');
    Object.assign(process.env, {
        FINALFRAME_GENERATION_WORKER_ENABLED: 'true',
        FINALFRAME_PREPARATION_ENABLED: 'true',
        FINALFRAME_PAID_TEST_RUN: 'recipe-test',
        OPENROUTER_STORYBOARD_IMAGE_MODEL: 'qwen/qwen-image-3-pro',
    });
    const db = fixture();
    const project = db.rows.get('project');
    Object.assign(project, {
        ownerUserId: 'user',
        externalId: 'canvas',
        projectType: 'CINEMATIC_FILM',
        metadata: { contentType: 'CANVAS_SCENES' },
    });
    // The recipe fixture has no episode pagination, search index or estimate range.
    const query = db.db.query.bind(db.db);
    db.db.query = (table) => {
        const rows = query(table);
        const indexed = rows.withIndex.bind(rows);
        rows.paginate = async () => ({ page: await rows.collect(), isDone: true });
        rows.withSearchIndex = () => rows; // No saved story memory in this project.
        rows.withIndex = (index, fn) =>
            indexed(index, (q) => {
                q.gt = (key, bound) => {
                    const take = rows.take.bind(rows);
                    rows.take = async (n) =>
                        (await take(1000)).filter((row) => row[key] > bound).slice(0, n);
                    return q;
                };
                fn(q);
            });
        return rows;
    };
    global.fetch = async (url, opts) => {
        assert.equal(opts?.method ?? 'GET', 'GET');
        assert.match(String(url), /\/images\/models\/qwen\/qwen-image-3-pro\/endpoints$/);
        return Response.json({
            id: 'qwen/qwen-image-3-pro',
            endpoints: [
                {
                    supported_parameters: {
                        resolution: { values: ['1K'] },
                        aspect_ratio: { values: ['1:1'] },
                        input_references: { min: 0, max: 3 },
                        n: { min: 1, max: 6 },
                    },
                    pricing: [
                        { billable: 'input_image', unit: 'image', cost_usd: '0.003' },
                        { billable: 'output_image', variant: '1K', unit: 'image', cost_usd: '0.04' },
                    ],
                },
            ],
        });
    };
    async function invoke(name, input) {
        if (name === 'projects.get') return project;
        if (name === 'account.current')
            return { user: db.rows.get('user'), studio: db.rows.get('studio') };
        // Convex transport omits undefined optional fields before hashing.
        return db.runMutation(name, JSON.parse(JSON.stringify(input)));
    }
    const discovery = backend('src/lib/ai/model-discovery.ts');
    const routing = backend('src/lib/ai/video-routing.ts');
    const raw = require('../fixtures/openrouter-video-2026-12-26.json');
    const entry = discovery.normalizeDiscoveredVideoModel(
        raw.find((row) => row.id === 'bytedance/seedance-2.6'),
    );
    const model = {
        ...entry,
        studioExternalId: 'studio',
        provider: 'openrouter',
        modelId: entry.id,
        supportedParameters: entry.allowedPassthroughParameters,
        available: true,
        supportsTextToVideo: true,
        supportsFirstFrame: true,
        supportsAudio: true,
        reviewedOperations: ['GENERATE', 'FRAME_TO_VIDEO'],
        reviewedAt: Date.now(),
        lastSeenAt: Date.now(),
    };
    db.put('videoModelCatalog', {
        ...model,
        _id: 'catalog',
        reviewedCatalogFingerprint: routing.videoCatalogFingerprint(model),
    });
    const presets = backend('renderer/src/output-presets.ts');
    const deps = {
        'node:crypto': require('node:crypto'),
        'server-only': {},
        '../../../../convex/_generated/api': { api },
        '../../../convex/_generated/api': { api },
        '../../../../renderer/src/output-presets': presets,
        '../../../renderer/src/output-presets': presets,
        '@/lib/assets/actions': {},
        '@/lib/config/feature-flags': { isFeatureEnabled: () => true },
        '@/lib/convex/server': {
            getAuthenticatedConvexClient: async () => ({
                query: invoke,
                mutation: invoke,
                action: invoke,
            }),
        },
        '@/lib/ai/capabilities': backend('src/lib/ai/capabilities.ts'),
        '@/lib/ai/video-routing': routing,
        '@/lib/credits/service': { estimateProductionCost: async () => ({ totalCredits: 80 }) },
        './duration-bridge': backend('src/lib/generation/duration-bridge.ts'),
        './finish-options': backend('src/lib/generation/finish-options.ts'),
        '@/lib/ai/model-discovery': { discoverOpenRouterVideoModels: async () => [entry] },
        '@/lib/production/workspace-controls': backend('src/lib/production/workspace-controls.ts'),
    };
    deps['@/lib/generation/actions'] = load('../../generation/actions', deps);
    deps['./scenes'] = load('scenes', deps);
    const actions = load('actions', deps);
    const scene = { ...still, projectId: project._id };
    const expired = await actions.previewCanvasGeneration(scene);
    assert.ok(expired.ok, expired.error);
    db.rows.get(expired.quote.estimateId).expiresAt = Date.now() - 1000;
    assert.equal((await actions.confirmCanvasGeneration(expired.quote)).ok, false);
    const old = await actions.previewCanvasGeneration(scene);
    assert.ok(old.ok, old.error);
    const image = await actions.previewCanvasGeneration({ ...scene, prompt: 'A second train stops.' });
    assert.ok(image.ok, image.error);
    assert.equal((await actions.confirmCanvasGeneration(old.quote)).ok, false);
    assert.equal(db.count('generationJobs'), 0);
    const saved = await actions.confirmCanvasGeneration(image.quote);
    assert.ok(saved.ok, saved.error);
    assert.deepEqual(await actions.confirmCanvasGeneration(image.quote), saved);
    assert.equal(db.count('generationJobs'), 1);
    assert.equal(db.rows.get(saved.jobId).estimatedCost, image.quote.credits);
    db.put('assets', {
        _id: 'photo',
        projectId: project._id,
        studioExternalId: 'studio',
        scope: 'PROJECT',
        source: 'AI_GENERATED',
        storageId: 'file',
        checksum: hash,
        mimeType: 'image/png',
        rights: { status: 'OWNED' },
    });
    db.storageObjects.set('file', { sha256: hash, size: 100, contentType: 'image/png' });
    const video = await actions.previewCanvasGeneration({
        ...scene,
        kind: 'video',
        firstFrameAssetId: 'photo',
    });
    assert.ok(video.ok, video.error);
    assert.equal(
        (await actions.confirmCanvasGeneration({ ...video.quote, hash: '0'.repeat(64) })).ok,
        false,
    );
    assert.equal(db.count('generationJobs'), 1);
    const queued = await actions.confirmCanvasGeneration(video.quote);
    assert.ok(queued.ok, queued.error);
    const job = db.rows.get(queued.jobId);
    assert.equal(job.request.operation, 'FRAME_TO_VIDEO');
    assert.equal(job.request.firstFrameAssetId, 'photo');
    assert.equal(job.request.durationSeconds, scene.durationSeconds);
    assert.equal(job.request.aspectRatio, scene.aspectRatio);
    assert.equal(job.request.requiresAudio, true);
    assert.equal(job.estimatedCost, video.quote.credits);
    assert.equal(job.submissionStartedAt, undefined);
});
