// Public catalog checks only. Reuse production parsers, billing and media certificates.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { isDeepStrictEqual } = require('node:util');
require.extensions['.ts'] = (mod, f) => mod._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, f);

const registry = require('../../src/lib/ai/model-registry.ts');
const { discoverOpenRouterModels, discoverOpenRouterVideoModels } = require('../../src/lib/ai/model-discovery.ts');
const { quotePreparation } = require('../../src/lib/ai/preparation.ts');
const { quoteSfx } = require('../../src/lib/ai/sfx.ts');
const { discoverStockVoices } = require('../../src/lib/ai/stock-voices.ts');
const { certifyStoryboardImageQuote } = require('../../src/lib/ai/storyboard-image.ts');
const video = require('../../src/lib/ai/video-routing.ts');
const pins = require('./model-freshness-pins.json');

const base = 'https://openrouter.ai/api/v1';
const contracts = registry.REVIEWED_OPERATION_CONTRACTS;
const videoRoles = {
    generation: ['bytedance/seedance-2.5', 'bytedance/seedance-2.6', 'bytedance/seedance-2.6-flash',
        'meta/muse-video-2', 'black-forest-labs/flux-3-1-video', 'black-forest-labs/flux-3-video'],
    edit: ['black-forest-labs/flux-video-edit', 'runway/aleph-2'],
    upscale: ['black-forest-labs/flux-video-upscale'],
    continuation: video.REVIEWED_VIDEO_OPERATION_DURATION_BOUNDS.map(entry => entry.modelId),
    actionRepair: [registry.getActionRepairModel()],
    motionRepair: [registry.getActionMotionRepairModel()],
};
const catalogs = {
    IMAGE_ENGINE: 'image', IMAGE_GENERATION: 'image', TEXT_TO_SPEECH: 'speech', TRANSCRIPTION: 'transcription',
    MUSIC_GENERATION: 'audio', SFX_GENERATION: 'speech', VIDEO_ENGINE: 'video', VIDEO_PREVIEW: 'video',
    VIDEO_FINAL: 'video', VIDEO_GENERATION: 'video',
};

// Deduplicate public GETs. Never forward runtime credentials, bodies, or redirects.
// A single read gives quote checks and drift checks the same catalog snapshot.
function catalogReader(transport) {
    const cache = new Map();
    return async (url, init = {}) => {
        const u = new URL(url);
        if (u.origin !== 'https://openrouter.ai' || u.username || u.password ||
            !/^\/api\/v1\/(?:(?:images|videos)\/)?models(?:\/[\w.-]+\/[\w.-]+\/endpoints)?$/.test(u.pathname) ||
            (u.search && !/^\?output_modalities=(?:audio|speech|transcription|image)$/.test(u.search)) ||
            (init.method ?? 'GET') !== 'GET' || init.body != null) throw Error('Only public OpenRouter model GETs are permitted.');
        if (!cache.has(u.href)) cache.set(u.href, (async () => {
            const res = await transport(u.href, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(25000) });
            if (!res.ok) throw Error('Catalog GET failed (' + res.status + ') for ' + u.pathname);
            return res.arrayBuffer();
        })());
        return new Response(await cache.get(u.href), { headers: { 'content-type': 'application/json' } });
    };
}

function requiredModels() {
    const required = new Map();
    function add(catalog, id, role, canonical) {
        const key = catalog + ':' + id;
        if (!required.has(key)) required.set(key, { catalog, model: id, roles: [], requiredSlugs: new Set() });
        const row = required.get(key);
        row.roles.push(role);
        if (canonical) row.requiredSlugs.add(canonical);
    }
    for (const [key, config] of Object.entries(registry.MODEL_REGISTRY)) {
        const catalog = catalogs[key] || 'chat';
        add(catalog, config.id, key);
        for (const id of config.fallbackIds || []) add(catalog, id, key + '.fallback');
    }
    for (const [key, config] of Object.entries(registry.PREPARATION_MODELS))
        add(catalogs[config.capability], config.id, 'preparation.' + key);
    for (const id of Object.keys(registry.REVIEWED_STORYBOARD_IMAGE_MODELS)) add('image', id, 'storyboard');
    for (const [id, meta] of Object.entries(registry.STOCK_NARRATION_MODELS)) add('speech', id, 'stockVoice', meta.canonicalSlug);
    for (const [id, meta] of Object.entries(registry.SEED_AUDIO_MODELS))
        for (const [role, config] of Object.entries(meta)) add('speech', id, 'seed.' + role, config.canonicalSlug);
    for (const [choice, id] of Object.entries(registry.PREPARATION_CHOICES))
        add([contracts.music.modelId, contracts.score.modelId].includes(id) ? 'audio' : 'transcription', id, 'choice.' + choice);
    for (const [role, contract] of Object.entries(contracts)) {
        const catalog = ['sfx','referenceVoice'].includes(role) ? 'speech' : ['music','score'].includes(role) ? 'audio' : 'video';
        add(catalog, contract.modelId, role, contract.canonicalSlug);
    }
    for (const [role, models] of Object.entries(videoRoles)) for (const id of models) add('video', id, role);
    return [...required.values()];
}

async function readCatalogs(get) {
    const opts = { force: true, staleIfError: false, fetch: get, apiKey: null, baseUrl: base };
    const entries = await Promise.all(['chat','image','speech','transcription','audio','video','imageControls'].map(async key => {
        if (key === 'imageControls') return [key, (await (await get(base + '/images/models')).json()).data];
        const rows = key === 'video' ? await discoverOpenRouterVideoModels(opts)
            : await discoverOpenRouterModels({ ...opts, outputModality: key === 'chat' ? undefined : key });
        return [key, rows];
    }));
    return Object.fromEntries(entries);
}

function observation(catalog, row, data) {
    const slug = row.canonicalSlug ?? row.raw.canonical_slug ?? null;
    if (catalog === 'video') {
        const sorted = array => [...(array ?? [])].sort();
        return { slug, pricing: row.pricingSkus, controls: {
            resolutions: sorted(row.supportedResolutions), durations: sorted(row.supportedDurations),
            ratios: sorted(row.supportedAspectRatios), sizes: sorted(row.supportedSizes),
            parameters: sorted(row.allowedPassthroughParameters), qualities: sorted(row.raw.supported_qualities),
            upscale: row.upscaleFactor ?? null, creativity: sorted(row.creativityLevels),
        } };
    }
    const controls = catalog === 'image'
        ? Object.keys(data.imageControls.find(entry => entry.id === row.id)?.supported_parameters ?? {}).sort()
        : [...(row.raw.endpoints ?? [])].sort();
    const structured = catalog === 'chat'
        ? { requiredParameters: row.supportedParameters.filter(value => ['structured_outputs','response_format','tools'].includes(value)).sort() } : {};
    return { slug, pricing: row.raw.pricing ?? null, controls, ...structured,
        inputs: [...row.inputModalities].sort(), outputs: [...row.outputModalities].sort() };
}

function checkModel(requirement, data, baseline = pins) {
    const { model, catalog, roles, requiredSlugs } = requirement;
    const matches = data[catalog].filter(row => row.id === model);
    const pinned = baseline[model];
    const current = matches.length === 1 ? observation(catalog, matches[0], data) : null;
    const issues = [];
    if (!current) issues.push(matches.length > 1 ? 'duplicate catalog row' : 'model missing');
    if (!pinned) issues.push('missing review baseline');
    if (!current?.slug || [...requiredSlugs].some(slug => current.slug !== slug)) issues.push('permanent version missing or changed');
    if (catalog === 'video' && !registry.videoModelEnabled(model)) issues.push('retired video route');
    if (catalog === 'image' && !current?.controls.length) issues.push('image generation endpoint missing');
    if (current && pinned) for (const field of Object.keys(pinned))
        if (!isDeepStrictEqual(current[field], pinned[field])) issues.push(field + ' changed');
    return { catalog, model, roles, listed: !!current, pinned: pinned?.slug ?? null, observed: current?.slug ?? null,
        pricing: current?.pricing, changed: issues.length > 0, issues, ...(issues.length ? { expected: pinned, current } : {}) };
}

// Synthetic measurement metadata is used only for in-memory cost calculations.
// Nothing from the project, user or probe is sent to a generation endpoint.
const source = { assetId: 'source', storageId: 'storage', checksum: '1'.repeat(64), byteSize: 100000,
    width: 1280, height: 720, fps: 24, durationSeconds: 3, hasAudio: false };
const actorSource = { ...source, durationSeconds: 5.25, audioCodec: 'pcm_s16le', audioFormat: 'wav',
    durationMeasurement: 'DECODED_PCM_SAMPLES_V1', sampleRate: 48000, channels: 1, hasVideo: false };
const actorPortrait = { ...source, assetId: 'portrait', storageId: 'image', imageCodec: 'png', mimeType: 'image/png' };

function videoQuotes(row, role) {
    const model = { ...row, provider: 'openrouter', modelId: row.id, supportedParameters: row.allowedPassthroughParameters };
    const common = { aspectRatio: '16:9', durationSeconds: 5, resolution: '720p', task: 'GENERATE', audioPolicy: 'GENERATE', requiresAudio: true };
    const quote = request => video.estimateVideoCost(model, request);
    let costs;
    switch (role) {
        case 'edit': case 'actionRepair':
            costs = Object.fromEntries(['EDIT','OBJECT_REPLACE','APPEARANCE_EDIT'].map(operation => [operation, quote({
                operation, task: 'EDIT', audioPolicy: 'KEEP_SOURCE', hasVideoReference: true, sourceRepair:role === 'actionRepair',
                editSource: { ...source, hasAudio:role === 'actionRepair' },
            })]));
            break;
        case 'upscale':
            costs = { precise: quote({ operation: 'UPSCALE', upscaleSource: source, upscaleFactor: 2, creativity: 0 }),
                creative: quote({ operation:'UPSCALE', upscaleSource: source, upscaleFactor: 5, creativity: 1 }) };
            break;
        case 'continuation':
            costs = { extend: quote({ ...common, task:'EXTEND', previousJobId:'gen-vid-1-01234567890123456789', previousModelId: row.id }) };
            break;
        case 'promptMotion': {
            const c = contracts.promptMotion;
            costs = { motion: quote({ ...common, operation: 'PERFORMANCE_TRANSFER', task: 'EDIT', requiresAudio: false, audioPolicy: 'SILENT',
                durationSeconds: c.outputSeconds, resolution: c.outputResolution, aspectRatio: c.outputAspectRatio,
                hasVideoReference: true, videoReferenceCount: 1, hasImageReferences: true, imageReferenceCount: 1, motionSource: {
                    ...source, mimeType:'video/mp4', videoCodec:'h264', videoTiming: { version: 'DECODED_VIDEO_FRAMES_V1',
                        frameCount: 72, fpsNumerator: 24, fpsDenominator: 1, durationSeconds: 3, firstFrameSeconds: 0 },
                } }) };
            break;
        }
        case 'avatar6': case 'avatar6Turbo': case 'suppliedAudioAvatar':
            costs = Object.fromEntries(row.supportedResolutions.map(resolution => [resolution, quote({
                operation:'LIP_SYNC', task:'EDIT', hasImageReferences:true, imageReferenceCount:1, hasAudioReference:true,
                audioPolicy:'USE_RECORDING', aspectRatio:'16:9', durationSeconds:actorSource.durationSeconds, resolution,
                lipSyncSource:actorSource, lipSyncPortrait:actorPortrait,
                ...(role === 'suppliedAudioAvatar' ? {} : { avatarPerformance:{ profile:role, resolution, permissionConfirmed:true,
                    portraitAssetId:actorPortrait.assetId, recordingAssetId:actorSource.assetId } }),
            })]));
            break;
        case 'motionRepair':
            costs = { frames: quote({ ...common, resolution:'480p', durationSeconds:4, aspectRatio:'1:1', task:'FRAME_TO_VIDEO',
                requiresFirstFrame:true, requiresLastFrame:true, requiresAudio:false, audioPolicy:'SILENT' }) };
            break;
        default:
            costs = Object.fromEntries(row.supportedResolutions.map(resolution => [resolution, quote({ ...common, resolution })]));
    }
    if (!Object.keys(costs).length || Object.values(costs).some(cost => !Number.isFinite(cost) || cost <= 0))
        throw Error('No certified price for ' + role);
    return costs;
}

async function probeOperations(data, models, get) {
    const operations = [];
    const json = async suffix => (await get(base + suffix)).json();
    async function probe(operation, model, check) {
        const entry = models.find(row => row.model === model);
        const result = { operation, model, pinned: entry?.pinned, observed: entry?.observed ?? null,
            listed: !!entry?.listed, changed: entry?.changed ?? true };
        try {
            if (!entry?.listed) throw Error('Required model is missing');
            result.estimateUsd = await check();
            if (!Object.values(result.estimateUsd).length || Object.values(result.estimateUsd).some(n => !Number.isFinite(n) || n <= 0))
                throw Error('No finite positive estimate');
        } catch (error) { result.changed = true; result.error = error.message; }
        operations.push(result);
    }
    async function prepare(model, input) {
        const quote = await quotePreparation(input, get);
        if (quote.model !== model) throw Error('Preparation chose a different model');
        return { estimate: quote.estimatedProviderCostUsd };
    }
    for (const model of models.filter(entry => entry.catalog === 'video')) {
        const roles = model.roles.filter(role => Object.hasOwn(videoRoles, role) || Object.hasOwn(contracts, role));
        if (model.roles.some(role => role.startsWith('VIDEO_')) && !roles.includes('generation')) roles.push('generation');
        for (const role of roles) await probe(role, model.model, async () => {
            if (role === 'suppliedAudioAvatar' || registry.reviewedAvatar6(model.model))
                video.certifyAvatarEndpointCatalog(await json('/models/' + model.model + '/endpoints'), model.model);
            return videoQuotes(data.video.find(row => row.id === model.model), role);
        });
    }
    for (const [key, model] of Object.entries(registry.STOCK_VOICE_ENGINES)) {
        await probe('stockVoice.' + key, model, async () => {
            const stock = await discoverStockVoices(get, key);
            const voice = stock.voices[0];
            if (!voice || stock.modelId !== model) throw Error('No verified stock voice');
            return prepare(model, { kind: 'NARRATION', text: 'Catalog check', voiceConfigSnapshot: {
                kind: 'STOCK', provider: 'openrouter', providerVoiceId: voice.providerVoiceId, settingsSnapshot: { modelId: model },
            } });
        });
    }
    for (const model of Object.keys(registry.SEED_AUDIO_MODELS)) {
        await probe('referenceVoice', model, () => prepare(model, { kind: 'NARRATION', text: 'Catalog check', clone: true, seedModel: model }));
        await probe('sfx', model, async () => ({ maximum: (await quoteSfx(get, model)).reservedProviderUsd }));
    }
    for (const [key, model] of Object.entries(registry.PREPARATION_CHOICES)) {
        if ([contracts.music.modelId, contracts.score.modelId].includes(model))
            await probe(model === contracts.music.modelId ? 'music' : 'score', model, () => prepare(model, { kind: 'MUSIC', selectedModel: model, text: 'Catalog check' }));
        else await probe('transcription.' + key, model, () => prepare(model, { kind: 'TRANSCRIPT', selectedModel: model, durationSeconds: 5.25, durationMeasurement: 'DECODED_PCM_SAMPLES_V1' }));
    }
    await probe('characterReference', registry.PREPARATION_MODELS.image.id, () => prepare(registry.PREPARATION_MODELS.image.id, { kind:'CHARACTER_REFERENCE' }));
    for (const [model, limit] of Object.entries(registry.REVIEWED_STORYBOARD_IMAGE_MODELS))
        await probe('storyboard', model, async () => {
            const endpoint = await json('/images/models/' + model + '/endpoints');
            const tokens = model === registry.NANO_BANANA_3 ? (await json('/models/' + model + '/endpoints')).data : undefined;
            const quote = certifyStoryboardImageQuote(endpoint, limit.maxReferences, tokens);
            return { maximum: quote.maximumProviderCostUsd };
        });
    return operations;
}

async function review(transport = fetch) {
    const get = catalogReader(transport);
    const data = await readCatalogs(get);
    const models = requiredModels().map(requirement => checkModel(requirement, data));
    // Keep the benchmark input compatible. Alternatives are suggestions for trials only.
    const routes = Object.entries(registry.LOGICAL_CAPABILITY_REGISTRY).map(([capability, { model: config, resolvesTo }]) => {
        const catalog = catalogs[resolvesTo] || 'chat';
        const rows = data[catalog];
        const active = models.find(entry => entry.model === config.id && entry.catalog === catalog);
        const alternatives = rows.filter(row => row.id !== config.id && (catalog === 'video' ? registry.videoModelEnabled(row.id)
            && row.supportedDurations.length && row.supportedResolutions.length
            : config.inputModalities.every(input => row.inputModalities.includes(input)) &&
                config.outputModalities.every(output => row.outputModalities.includes(output))))
            .sort((a, b) => Number(b.raw?.created || 0) - Number(a.raw?.created || 0)).slice(0, 8).map(row => row.id);
        const current = rows.find(row => row.id === config.id);
        return { capability, model: config.id, listed: active.listed, changed: active.changed, pricing: current?.pricing ?? current?.pricingSkus,
            fallbacks: config.fallbackIds ?? [], alternatives };
    });
    const operations = await probeOperations(data, models, get);
    const failed = models.some(row => row.changed) || operations.some(row => row.changed);
    return { checkedAt: new Date().toISOString(), routes, models, operations, failed };
}

module.exports = { catalogReader, requiredModels, readCatalogs, observation, checkModel, videoQuotes, probeOperations, review };
if (require.main === module) (async () => {
    let report;
    try { report = await review(); }
    catch (error) { report = { checkedAt: new Date().toISOString(), failed: true, error: error.message, routes: [], models: [], operations: [] }; }
    if (process.argv[2]) fs.writeFileSync(path.resolve(process.argv[2]), JSON.stringify(report, null, 2) + '\n');
    console.log(report.models.length + ' primary, fallback and operation models checked. ' + report.operations.length + ' local quote checks.');
    if (report.failed) {
        if (report.error) console.error(report.error);
        for (const item of report.models.filter(row => row.changed)) console.error(item.model, item.issues.join(', '));
        for (const item of report.operations.filter(row => row.error)) console.error(item.operation, item.model, item.error);
        process.exitCode = 1;
    }
})().catch(error => { console.error('Model catalog check failed', error.message); process.exitCode = 1; });
