const assert = require('node:assert/strict');
const { fixture, load, runFixture } = require('../recipes/backend-fixture.cjs');
const routing = load('src/lib/ai/video-routing.ts');
const discovery = load('src/lib/ai/model-discovery.ts');
const { validateMediaProbe } = load('convex/generationWorkerContracts.ts');
const raw = require('../fixtures/openrouter-video-2026-12-26.json');
const models = raw.map(entry => {
  const { id, allowedPassthroughParameters, name, description, raw, ...facts } = discovery.normalizeDiscoveredVideoModel(entry);
  return { provider: 'openrouter', modelId: id, supportedParameters: allowedPassthroughParameters, ...facts };
});
function reviewed(id) {
  const row = models.find(model => model.modelId === id);
  assert(row);
  return { ...row, available: true, supportsTextToVideo: true, supportsVideoReferences: true,
    supportsImageReferences: true, supportsAudioReferences: true, supportsAudio: true,
    supportsFirstFrame: true, supportsLastFrame: true, supportsUpscale: true, supportsVideoEdit: true,
    supportsPerformanceTransfer: true, reviewedOperations: ['GENERATE', 'FRAME_TO_VIDEO', 'UPSCALE', 'EDIT', 'PERFORMANCE_TRANSFER'] };
}
const old = reviewed('bytedance/seedance-2.5');
const full = reviewed('bytedance/seedance-2.6');
const flash = reviewed('bytedance/seedance-2.6-flash');
const flux = reviewed('black-forest-labs/flux-3-1-video');
const muse = reviewed('meta/muse-video-2');
const aleph = reviewed('runway/aleph-2');
const upscale = reviewed('black-forest-labs/flux-video-upscale');
const req = { videoType: 'CINEMATIC_FILM', task: 'GENERATE', operation: 'GENERATE', qualityTier: 'STANDARD',
  resolution: '720p', durationSeconds: 8, aspectRatio: '16:9', requiresAudio: true, audioPolicy: 'GENERATE' };
const source = { assetId: 'v', storageId: 's', checksum: 'a'.repeat(64), byteSize: 100, width: 1280,
  height: 720, mimeType: 'video/mp4', videoCodec: 'h264', durationSeconds: 3, hasAudio: false };
const edit = { ...req, task: 'EDIT', operation: 'EDIT', hasVideoReference: true, videoReferenceCount: 1,
  durationSeconds: source.durationSeconds, requiresAudio: false, audioPolicy: 'KEEP_SOURCE', resolution: undefined };
function cost(model, request, expected) {
  const selected = routing.selectVideoRoute(request, [model]);
  assert(Math.abs(selected.estimatedCostUsd - expected) < 1e-8, model.modelId + ' ' + request.resolution);
  assert.equal(selected.generationQuoteFingerprint, routing.videoCatalogQuoteFingerprint(model));
  assert.equal(routing.videoModelSupportsRequest(model, { ...request, maximumCostUsd: expected - .0001 }), false);
}
function unsupported(model, request, patches) {
  for (const patch of patches) assert.equal(routing.videoModelSupportsRequest(model, { ...request, ...patch }), false, JSON.stringify(patch));
}
async function main() {
  const ctx = fixture();
  const refresh = models => ctx.call('videoRouting', 'refreshCatalog', { studioExternalId: 'studio', models });
  assert.equal((await refresh(models)).count, 8);
  assert.equal(reviewed('alibaba/happywan').supportedDurations.length, 44);
  await assert.rejects(refresh([{ ...models[0], supportedDurations: Array(65).fill(4) }]), /allowed size/);
  const getFull = () => [...ctx.rows.values()].find(row => row.modelId === full.modelId);
  const getAdminFull = async () => (await ctx.call('videoRouting', 'listForAdmin', { studioExternalId: 'studio' })).catalog.find(row => row.modelId === full.modelId);
  assert(!getFull().reviewedAt);
  await ctx.call('videoRouting', 'reviewModelCapabilities', { studioExternalId: 'studio', modelId: full.modelId,
    available: true, supportsTextToVideo: true, supportsAudio: true, supportsImageReferences: true,
    supportsFirstFrame: true, supportsLastFrame: true, reviewedOperations: ['GENERATE', 'FRAME_TO_VIDEO'] });
  assert(getFull().reviewedAt);
  const setEnabled = available => ctx.call('videoRouting', 'reviewModelCapabilities', { studioExternalId: 'studio', modelId: full.modelId,
    available, supportsTextToVideo: true, supportsAudio: true, supportsImageReferences: true,
    supportsFirstFrame: true, supportsLastFrame: true, reviewedOperations: ['GENERATE', 'FRAME_TO_VIDEO'] });
  await setEnabled(false);
  await refresh(models);
  assert.equal(getFull().available, false);
  await refresh(models.filter(row => row.modelId !== full.modelId));
  await assert.rejects(setEnabled(true), /Refresh/);
  await refresh(models);
  assert.equal(getFull().available, false);
  await setEnabled(true);
  assert.equal(getFull().available, true);
  assert.equal((await getAdminFull()).rankable, true);
  getFull().reviewedCatalogFingerprint = 'stale';
  assert.equal((await getAdminFull()).rankable, false);
  await assert.rejects(ctx.call('videoRouting', 'savePolicy', { studioExternalId: 'studio', videoType: req.videoType,
    qualityTier: 'STANDARD', path: 'AI_VIDEO', preferredModelIds: [full.modelId] }), /refreshed/);
  await setEnabled(true);
  await refresh(models.map(row => row.modelId === full.modelId ? { ...row, pricingSkus: { ...row.pricingSkus, video_tokens: .02 } } : row));
  assert(!getFull().reviewedAt);
  for (const row of raw.filter(row => row.id !== 'alibaba/happywan')) {
    assert.equal(discovery.normalizeDiscoveredVideoModel({ ...row, pricing_skus: { ...row.pricing_skus, unknown: 'bad' } }), null);
  }
  console.log('PASS full duration lists, bounded refresh, administrator review and pricing drift');

  const hd = { ...req, resolution: '1080p' };
  const ultra = { ...req, resolution: '4K' };
  cost(old, hd, 4.54896);
  cost(full, req, 2.02176);
  cost(full, hd, 4.97664);
  cost(full, ultra, 8.08704);
  cost(flash, hd, 1.63296);
  cost(full, { ...hd, requiresAudio: false, audioPolicy: 'SILENT' }, 4.97664);
  assert.equal(routing.selectVideoRoute(req, [flash, old, full]).modelId, old.modelId);
  assert.equal(routing.selectVideoRoute(req, [flash, full]).modelId, full.modelId);
  assert.equal(routing.selectVideoRoute({ ...req, qualityTier: 'ECONOMY' }, [flash, full]).modelId, flash.modelId);
  for (const model of [old, full, flash]) {
    const { video_tokens_1080p, ...pricingSkus } = model.pricingSkus;
    for (const changed of [{ pricingSkus }, { canonicalSlug: 'unreviewed' }, { supportedSizes: [] },
      { pricingSkus: { ...model.pricingSkus, charge_per_input: 9 } }]) {
      assert.equal(routing.estimateVideoCost({ ...model, ...changed }, hd), undefined);
    }
  }
  unsupported(full, req, [{ externalHumanPortraitAssetIds: ['person'] }, { durationSeconds: 31 },
    { hasVideoReference: true }, { hasImageReferences: true, imageReferenceCount: 31 },
    { requiresFirstFrame: true, hasImageReferences: true }, { operation: 'FRAME_TO_VIDEO' }]);
  unsupported(flash, req, [{ resolution: '4K' }, { hasImageReferences: true, imageReferenceCount: 11 }]);
  const staged = routing.selectVideoRoute({ ...ultra, task: 'FRAME_TO_VIDEO', operation: 'FRAME_TO_VIDEO',
    requiresFirstFrame: true, requiresLastFrame: true, durationSeconds: 30, aspectRatio: '9:16' }, [full]);
  assert.equal(staged.expectedNativeOutput.height, 3840);
  assert.equal(staged.expectedNativeOutput.width, 2160);
  console.log('PASS reviewed Seedance tiers, references, 30-second native output, cost caps and quality preferences');

  const motionSource = { ...source, videoTiming: { version: 'DECODED_VIDEO_FRAMES_V1', frameCount: 72, fpsNumerator: 24,
    fpsDenominator: 1, firstFrameSeconds: 0, durationSeconds: 3 } };
  const motion = { ...edit, operation: 'PERFORMANCE_TRANSFER', audioPolicy: 'SILENT', resolution: '480p',
    durationSeconds: 5, motionSource, hasImageReferences: true, imageReferenceCount: 1 };
  assert(routing.selectVideoRoute(motion, [old]).motionQuote.estimatedInputVideoTokens > 0);
  assert.equal(routing.videoModelSupportsRequest({ ...old, pricingSkus: { ...old.pricingSkus, video_tokens_1080p: 1 } }, motion), false);
  unsupported(full, motion, [{}]);
  console.log('PASS motion pricing recognizes the additional HD SKUs without widening the reviewed operation');

  cost(flux, req, .96);
  const preview = routing.selectVideoRoute({ ...req, resolution: undefined, qualityTier: 'ECONOMY' }, [flux]);
  assert.equal(preview.resolution, '720p');
  assert.equal(preview.estimatedCostUsd, .96);
  cost(flux, { ...req, resolution: '2K' }, 2.24);
  cost(flux, { ...ultra, hasImageReferences: true, imageReferenceCount: 8 }, 3.52);
  cost(flux, { ...hd, task: 'FRAME_TO_VIDEO', operation: 'FRAME_TO_VIDEO', requiresFirstFrame: true }, 1.84);
  cost(muse, { ...req, durationSeconds: 30, hasImageReferences: true, imageReferenceCount: 20 }, 2.4);
  for (const model of [flux, muse]) {
    unsupported(model, req, [{ hasVideoReference: true }, { requiresLastFrame: true }, { requiresAudio: false, audioPolicy: 'SILENT' }]);
    assert.equal(routing.estimateVideoCost({ ...model, pricingSkus: { ...model.pricingSkus, unknown: 1 } }, req), undefined);
  }
  unsupported(flux, req, [{ hasImageReferences: true, imageReferenceCount: 9 }, { hasAudioReference: true }, { durationSeconds: 21 }]);
  unsupported(muse, req, [{ requiresFirstFrame: true }, { resolution: '1080p' }, { hasImageReferences: true, imageReferenceCount: 21 }]);
  console.log('PASS FLUX 3.1 high-quality output and reference rates, Muse generation and audio constraints');

  const upscaleRequest = { ...edit, operation: 'UPSCALE', upscaleFactor: 1, creativity: 0, durationSeconds: 60,
    upscaleSource: { ...source, durationSeconds: 60, fps: 30 } };
  const precise = routing.selectVideoRoute(upscaleRequest, [upscale]).upscaleQuote;
  assert.equal(precise.costUsd, 28.875);
  assert.equal(routing.selectVideoRoute({ ...upscaleRequest, creativity: 1, upscaleFactor: 5 }, [upscale]).estimatedCostUsd, 41.25);
  unsupported(upscale, upscaleRequest, [{ upscaleFactor: 3.01 }, { creativity: 1, upscaleFactor: 5.01 }, { upscaleFactor: .99 },
    { upscaleSource: source }, { upscaleSource: { ...source, fps: 60 } }, { upscaleSource: { ...source, durationSeconds: 60.01, fps: 30 } }]);
  const withSound = { ...upscaleRequest, upscaleSource: { ...upscaleRequest.upscaleSource, hasAudio: true } };
  const preservesSound = { ...upscale, supportsSourceAudioPreservation: true };
  assert.equal(routing.videoModelSupportsRequest(preservesSound, withSound), true);
  unsupported(preservesSound, withSound, [{ audioPolicy: 'SILENT' }]);
  const upscaleProbe = { ...source, durationSeconds: 60 };
  validateMediaProbe(upscaleProbe, { ...upscaleRequest, duration: 60, ratio: '16:9', upscaleQuote: precise }, upscale.modelId);
  assert.throws(() => validateMediaProbe({ ...upscaleProbe, hasAudio: true }, { ...upscaleRequest, duration: 60,
    ratio: '16:9', upscaleQuote: precise }, upscale.modelId), /MEDIA_VALIDATION_FAILED/);
  assert.equal(routing.quoteVideoUpscale({ ...upscale, canonicalSlug: 'future' }, upscaleRequest), undefined);
  console.log('PASS FLUX V2 upscale modes, source ceiling, 1x restoration and conservative reservation');

  const editRequest = { ...edit, editSource: source };
  const editQuote = routing.selectVideoRoute(editRequest, [aleph]).editQuote;
  assert.equal(editQuote.costUsd, .84);
  assert.equal(editQuote.minimumCostUsd, .56);
  assert.equal(routing.quoteVideoEdit(aleph, { ...editRequest, editSource: { ...source, durationSeconds: 3.1 } }).costUsd, 1.12);
  assert.equal(routing.quoteVideoEdit({ ...aleph, pricingSkus: { ...aleph.pricingSkus, minimum_cents_per_generation: 100 } }, editRequest).costUsd, 1);
  unsupported(aleph, editRequest, [{ sourceRepair: true }, { editSource: { ...source, hasAudio: true } },
    { editSource: { ...source, width: 1270 } }, { editSource: { ...source, durationSeconds: 1.99 } }, { requiresMask: true }]);
  const output = { ...editRequest, duration: 3, ratio: '16:9', editQuote };
  validateMediaProbe(source, output, aleph.modelId);
  assert.throws(() => validateMediaProbe({ ...source, hasAudio: true }, output, aleph.modelId), /MEDIA_VALIDATION_FAILED/);
  assert.throws(() => validateMediaProbe({ ...source, durationSeconds: 3.5 }, output, aleph.modelId), /MEDIA_VALIDATION_FAILED/);
  console.log('PASS silent full-source Aleph edits, minimum price, framing and output validation');

  const adapter = load('src/lib/adapters/openrouter-adapter.ts');
  const build = (model, patch) => adapter.buildVideoGenerationRequest({ model: model.modelId, prompt: 'Test route', ...patch },
    { allowDiscoveredModel: true });
  const approved = { generateAudio: true, duration: 8, aspectRatio: '16:9', resolution: '720p' };
  assert.equal(build(flux, approved).quality, 'high');
  assert.equal(build(full, approved).generate_audio, true);
  assert.equal(build(flash, { ...approved, generateAudio: false }).generate_audio, false);
  for (const model of [flux, muse]) {
    assert.equal(build(model, approved).generate_audio, undefined);
    assert.throws(() => build(model, { ...approved, generateAudio: false }), /soundtrack/);
  }
  const sourceMedia = { inputReferences: [{ kind: 'video', url: 'https://fixture.invalid/video.mp4' }] };
  assert.equal(build(aleph, sourceMedia).input_references[0].type, 'video_url');
  assert.throws(() => build(aleph, { ...sourceMedia, duration: 5 }), /Source-derived/);
  assert.equal(build(upscale, { ...sourceMedia, upscaleFactor: 5, creativity: 1 }).upscale_factor, 5);
  assert.throws(() => build(upscale, { ...sourceMedia, upscaleFactor: 5, creativity: 0 }), /upscale/);
  console.log('PASS transport bodies match source controls, quality and audio constraints');

  Object.assign(process.env, { FINALFRAME_RECIPE_ENABLED: 'true', FINALFRAME_RECIPE_WORKER_ENABLED: 'true',
    FINALFRAME_GENERATION_WORKER_ENABLED: 'true', FINALFRAME_PAID_TEST_RUN: 'recipe-test' });
  const jobs = fixture();
  await runFixture(jobs, { generation: true, shotMetadata: { aspectRatio: '16:9', operation: 'GENERATE', audioPolicy: 'SILENT' } });
  Object.assign(jobs.rows.get('project'), { ownerUserId: 'user' });
  Object.assign(jobs.rows.get('production'), { projectType: 'CINEMATIC_FILM' });
  Object.assign(jobs.rows.get('catalog'), full, { reviewedAt: Date.now(), lastSeenAt: Date.now(),
    reviewedCatalogFingerprint: routing.videoCatalogFingerprint(full) });
  const intent = { productionId: 'production', shotId: 'shot',
    provider: 'openrouter', model: full.modelId, estimatedCost: 1, idempotencyKey: 'video-generation-pricing',
    request: { qualityTier: 'STANDARD', generationResolution: '4K', generationQuoteFingerprint: 'forged' } };
  jobs.rows.get('shot').metadata.generateAudio = true;
  await assert.rejects(jobs.call('generationJobs', 'previewShotEstimate', intent), /silent footage/);
  assert.equal(jobs.count('generationJobs'), 0);
  jobs.rows.get('shot').metadata.generateAudio = false;
  const estimate = await jobs.call('generationJobs', 'previewShotEstimate', intent);
  const made = await jobs.call('generationJobs', 'createReviewedTake', { estimateId: estimate.estimateId, quoteHash: estimate.quoteHash });
  const job = jobs.rows.get(made._id);
  assert.equal(job.request.requiresAudio, false);
  assert.equal(job.request.generationQuoteFingerprint, routing.videoCatalogQuoteFingerprint(full));
  Object.assign(job, { leaseId: 'lease', leaseExpiresAt: Date.now() + 60000 });
  const fence = (fingerprint, checkedAt = Date.now()) => jobs.call('generationJobs', 'fenceSubmission', {
    jobId: job._id, leaseId: 'lease', liveCatalogFingerprint: fingerprint, liveCatalogCheckedAt: checkedAt });
  await assert.rejects(fence('forged'), error => error.code === 'ROUTE_CHANGED');
  await assert.rejects(fence(job.request.generationQuoteFingerprint, Date.now() - 60000), error => error.code === 'ROUTE_CHANGED');
  assert.equal(jobs.rows.get(job._id).submissionStartedAt, undefined);
  assert.equal((await fence(job.request.generationQuoteFingerprint)).allowed, true);
  console.log('PASS canonical shot estimate and submission fence reject stale or forged live prices before purchase');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
