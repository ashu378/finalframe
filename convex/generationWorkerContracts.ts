import { PREPARATION_CHOICES } from '../src/lib/ai/model-registry';
/** Pure worker policy shared by Convex mutations and executable contract tests. */
export const GENERATION_TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELED']);
export const GENERATION_MAX_ATTEMPTS = 3;
export const GENERATION_LEASE_MS = 5 * 60 * 1000;
export const GENERATION_POLL_MS = 10_000;
export const GENERATION_MAX_MEDIA_BYTES = 64 * 1024 * 1024;

/** Catalog prices can exclude small prompt/token charges. Hold a margin before
 * submission; settlement still records the exact provider receipt. */
export function videoBudgetReservationUsd(estimate: number, authorizationUsd = 0): number {
  if (!Number.isFinite(estimate) || estimate <= 0) throw new Error('A positive provider estimate is required.');
  if (!Number.isFinite(authorizationUsd) || authorizationUsd < 0) throw new Error('A nonnegative provider authorization is required.');
  return Math.max(authorizationUsd, Math.ceil((estimate * 1.05 + 0.01) * 1_000_000) / 1_000_000);
}

export function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
/** Database metadata must never contain a provider body, base64 media, URLs,
 * prompts or arbitrary nested receipt objects. */
export function boundedProviderUsage(value: unknown) {
  const usage=object(value);
  return Object.fromEntries(['promptTokens','completionTokens','totalTokens','inputTokens','outputTokens','cachedTokens','reasoningTokens','seconds','costUsd','cost','prompt_tokens','completion_tokens','total_tokens','input_tokens','output_tokens'].filter(key=>typeof usage[key]==='number'&&Number.isFinite(usage[key])&&Number(usage[key])>=0).map(key=>[key,usage[key]]));
}

export function workerEnabled() {
  return process.env.FINALFRAME_GENERATION_WORKER_ENABLED === 'true';
}

/** A submission fence without an accepted ID is deliberately not replayable. */
export function recoveryStage(job: { providerJobId?: string; submissionStartedAt?: number; executionStage?: string }): 'POLL' | 'SUBMIT' | 'RECONCILIATION_REQUIRED' {
  if (job.providerJobId) return 'POLL';
  return job.submissionStartedAt ? 'RECONCILIATION_REQUIRED' : 'SUBMIT';
}

export function canClaim(job: { status: string; executionStage?: string; leaseExpiresAt?: number; nextAttemptAt?: number; nextPollAt?: number }, timestamp: number) {
  if (GENERATION_TERMINAL.has(job.status) || job.executionStage === 'RECONCILIATION_REQUIRED') return false;
  if (job.nextAttemptAt && job.nextAttemptAt > timestamp) return false;
  if (job.nextPollAt && job.nextPollAt > timestamp) return false;
  return !job.leaseExpiresAt || job.leaseExpiresAt <= timestamp;
}

export function safeGenerationError(code: string, preparation = false, active = false): string {
  if (code === 'CONTENT_POLICY') return 'The provider declined this scene or reference under its content rules. Your saved work is unchanged. It will not be submitted again automatically.';
  if (preparation) {
    if(code.startsWith('SFX_'))return 'The saved sound effect needs an administrator check. It will not be purchased again automatically.';
    if (['MUSIC_OUTPUT_INVALID','MUSIC_OUTPUT_CHANGED','MUSIC_DURATION_REVIEW_REQUIRED','MUSIC_QC_INVALID_RESPONSE','MUSIC_QC_AUTHORITY_DENIED','MUSIC_OUTPUT_REVIEW_REQUIRED'].includes(code)) return 'The saved music needs an administrator check. It will not be purchased again automatically.';
    if (code === 'RECONCILIATION_REQUIRED') return 'This preparation needs an administrator check. It will not be purchased again automatically.';
    if (code === 'MISSING_API_KEY' || code === 'WORKER_DISABLED') return 'Media preparation is not configured yet.';
    return 'This preparation could not finish. Your project and existing media are safe.';
  }
  if (['RECIPE_CAST_REFERENCES_REQUIRED','RECIPE_CAST_BINDING_CHANGED','RECIPE_CAST_RESOURCE_UNAVAILABLE'].includes(code)) return 'This character needs approved project references. Open character setup, bind the draft to those references, and review it before creating a new take.';
  if (code === 'MISSING_API_KEY' || code === 'WORKER_DISABLED') return 'Video generation is not configured yet.';
  if (code === 'PROVIDER_RATE_LIMIT') return 'The video provider is busy. FinalFrame will check again shortly.';
  if (code === 'PROVIDER_PAYMENT_REQUIRED') return 'The provider could not reserve credits. Wait for other jobs to finish, then check the studio balance and spending limit before trying again.';
  if (code === 'RECONCILIATION_REQUIRED') return 'This submission needs an administrator check before it can continue. It will not be submitted again automatically.';
  if (code.startsWith('ACTION_WINDOW_')) return code==='ACTION_WINDOW_WORKER_UNAVAILABLE' ? 'The shot repair is saved. Its finishing service is temporarily unavailable; resume this same job when it is ready.' : 'This localized repair could not preserve the source timing or picture safely. The original take and voices are retained; it will not be purchased again automatically.';
  if (code === 'MEDIA_VALIDATION_FAILED') return 'The generated video did not pass its technical checks. Your other takes are unchanged.';
  if (code === 'MEDIA_PROBE_BUSY' || code === 'MEDIA_PROBE_UNAVAILABLE') {
    if (!active) return 'Automatic media checks paused. Resume this saved take to try again.';
    return code === 'MEDIA_PROBE_BUSY'
      ? 'Your video is saved. FinalFrame will check it when the renderer is free.'
      : 'Your video is saved. FinalFrame will retry its technical checks shortly.';
  }
  if (code === 'REFERENCE_POLICY_REJECTED') return 'The video provider rejected a face in this reference image. This can also affect fictional characters. Your image and plan are saved; this route will not retry automatically. A compatible reference route needs review.';
  if (code === 'INVALID_REQUEST') return 'This take’s media or settings could not be submitted. Review the inputs before creating another take.';
  return 'This take could not finish. Your project and approved takes are safe.';
}

export function validateMediaProbe(value: unknown, request: Record<string, unknown>, expectedModelId?: string) {
  const probe = object(value);
  const duration = Number(probe.durationSeconds);
  const width = Number(probe.width);
  const height = Number(probe.height);
  const expectedDuration = Number(request.duration);
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || typeof probe.videoCodec !== 'string' || !probe.videoCodec) throw new Error('MEDIA_VALIDATION_FAILED');
  if (Number.isFinite(expectedDuration) && Math.abs(duration - expectedDuration) > Math.max(1, expectedDuration * 0.2)) throw new Error('MEDIA_VALIDATION_FAILED');
  if (request.plannedUseDurationSeconds !== undefined && (typeof request.plannedUseDurationSeconds !== 'number' || !Number.isFinite(request.plannedUseDurationSeconds) || request.plannedUseDurationSeconds <= 0 || typeof request.generationDurationSeconds !== 'number' || request.generationDurationSeconds !== expectedDuration || request.plannedUseDurationSeconds >= expectedDuration || duration + 0.000001 < request.plannedUseDurationSeconds)) throw new Error('MEDIA_VALIDATION_FAILED');
  const [x, y] = String(request.ratio || '16:9').split(':').map(Number);
  if (!x || !y || Math.abs(width / height - x / y) > 0.08) throw new Error('MEDIA_VALIDATION_FAILED');
  const constraints = { ...request, ...object(request.constraints) };
  let portraitShortEdge = 0;
  if (request.operation === 'LIP_SYNC') {
    const source = object(request.lipSyncSource); const quote = object(request.lipSyncQuote);
    if (quote.version === 'AVATAR_6_PORTRAIT_SECONDS_V1') {
      if (!expectedModelId || quote.modelId !== expectedModelId || quote.motionExpressiveness !== 'less' || quote.resolution !== constraints.resolution || !['1080p','2K'].includes(String(quote.resolution))) throw new Error('MEDIA_VALIDATION_FAILED');
      // HeyGen defines its 2K portrait tier by a 1620-pixel short edge.
      portraitShortEdge = quote.resolution === '2K' ? 1620 : 1080;
      if (Math.min(width, height) !== portraitShortEdge) throw new Error('MEDIA_VALIDATION_FAILED');
    } else if (quote.version !== 'AVATAR_SUPPLIED_AUDIO_SOURCE_SECONDS_V1') throw new Error('MEDIA_VALIDATION_FAILED');
    if (!Number.isFinite(Number(source.durationSeconds)) || Math.abs(duration - Number(source.durationSeconds)) > .100001 || probe.hasAudio !== true) throw new Error('MEDIA_VALIDATION_FAILED');
  }
  const resolution = typeof constraints.resolution === 'string' ? constraints.resolution.toLowerCase() : '';
  const dimensions = /^(\d+)x(\d+)$/.exec(resolution);
  const expectedShortEdge = portraitShortEdge || (dimensions ? Math.min(Number(dimensions[1]), Number(dimensions[2])) : ({ '4k': 2160, '2k': 1440 } as Record<string, number>)[resolution] || (/^\d+p$/.test(resolution) ? Number.parseInt(resolution, 10) : 0));
  const motionQuote = object(request.motionQuote);
  const motion = request.operation === 'PERFORMANCE_TRANSFER';
  if (motion && (motionQuote.version !== 'SEEDANCE_PROMPT_LED_VIDEO_REFERENCE_V1' || !expectedModelId || motionQuote.modelId !== expectedModelId || motionQuote.outputSeconds !== 5 || motionQuote.outputWidth !== 854 || motionQuote.outputHeight !== 480 || motionQuote.outputFps !== 24 || Math.abs(duration - 5) > .1 || width !== 854 || height !== 480)) throw new Error('MEDIA_VALIDATION_FAILED');
  const nativeOutput = object(request.expectedNativeOutput);
  if (request.expectedNativeOutput !== undefined) {
    // The certificate is persisted by the canonical quote, never reconstructed
    // from today's catalog after a provider has already accepted a job.
    if ((!['GENERATE','FRAME_TO_VIDEO'].includes(String(request.operation || request.task)) && !motion) ||
      (motion && (nativeOutput.canonicalSlug !== motionQuote.canonicalSlug || nativeOutput.catalogQuoteFingerprint !== motionQuote.catalogQuoteFingerprint)) ||
      nativeOutput.version !== 'NATIVE_VIDEO_OUTPUT_V1' || !expectedModelId || nativeOutput.modelId !== expectedModelId ||
      typeof nativeOutput.canonicalSlug !== 'string' || !nativeOutput.canonicalSlug ||
      typeof nativeOutput.catalogQuoteFingerprint !== 'string' || !nativeOutput.catalogQuoteFingerprint ||
      nativeOutput.requestedAspectRatio !== request.ratio || nativeOutput.resolution !== request.resolution ||
      !Number.isInteger(nativeOutput.width) || !Number.isInteger(nativeOutput.height) ||
      nativeOutput.width !== width || nativeOutput.height !== height) throw new Error('MEDIA_VALIDATION_FAILED');
  } else if (expectedShortEdge && Math.abs(Math.min(width, height) - expectedShortEdge) > Math.max(8, expectedShortEdge * 0.05)) throw new Error('MEDIA_VALIDATION_FAILED');
  if (request.operation === 'UPSCALE') {
    const source = object(request.upscaleSource);
    const quote = object(request.upscaleQuote);
    const sourceWidth = Number(source.width); const sourceHeight = Number(source.height); const factor = Number(request.upscaleFactor);
    const maximumPixels = Number(quote.maximumOutputPixels);
    if (typeof source.hasAudio === 'boolean' && source.hasAudio !== probe.hasAudio) throw new Error('MEDIA_VALIDATION_FAILED');
    if (!Number.isFinite(factor) || factor < 1 || factor > (quote.creativity === 1 ? 5 : 3) || !Number.isFinite(maximumPixels) || maximumPixels !== 13_750_000 || width * height > maximumPixels || !sourceWidth || !sourceHeight) throw new Error('MEDIA_VALIDATION_FAILED');
    const expectedFactor = Math.min(factor, Math.sqrt(maximumPixels / (sourceWidth * sourceHeight)));
    // This technical tolerance accommodates encoded dimension grids; it is
    // not a provider promise of exact pixel rounding. Cost uses the hard cap.
    const expectedWidth = sourceWidth * expectedFactor; const expectedHeight = sourceHeight * expectedFactor;
    if (Math.abs(width - expectedWidth) > Math.max(16, expectedWidth * .03) || Math.abs(height - expectedHeight) > Math.max(16, expectedHeight * .03) || (factor === 1 ? width !== sourceWidth || height !== sourceHeight : width <= sourceWidth || height <= sourceHeight) || Math.abs(duration - Number(source.durationSeconds)) > Math.max(.25, Number(source.durationSeconds) * .02)) throw new Error('MEDIA_VALIDATION_FAILED');
  }
  if (object(request.editQuote).version === 'ALEPH_SOURCE_VIDEO_EDIT_V1') {
    const source = object(request.editSource);
    const sourceDuration = Number(source.durationSeconds);
    const sourceRatio = Number(source.width) / Number(source.height);
    if (expectedModelId !== 'runway/aleph-2' || source.hasAudio !== false || probe.hasAudio !== false ||
        !Number.isFinite(sourceDuration) || !Number.isFinite(sourceRatio) || sourceDuration < 2 || sourceDuration > 15 ||
        Math.abs(width / height - sourceRatio) > .03 || Math.abs(duration - sourceDuration) > Math.max(.25, sourceDuration * .02) ||
        Math.max(width, height) > 1920 || Math.min(width, height) > 1080) throw new Error('MEDIA_VALIDATION_FAILED');
  }
  if (object(request.editQuote).version === 'FLUX_SOURCE_VIDEO_EDIT_V1') {
    const source = object(request.editSource);
    const sourceWidth = Number(source.width); const sourceHeight = Number(source.height); const sourceDuration = Number(source.durationSeconds);
    // Some source edits normalize an already-small input by one 16px codec
    // block (observed 864x496 -> 864x480). Admit that bounded normalization,
    // retaining actual dimensions for review; do not permit a different canvas
    // or weaken exact native-generation certificates above.
    const smallGridNormalization = Math.min(sourceWidth, sourceHeight) >= 480
      && Math.min(sourceWidth, sourceHeight) <= 720
      && width % 16 === 0 && height % 16 === 0
      && Math.abs(width - sourceWidth) <= 16 && Math.abs(height - sourceHeight) <= 16;
    // Source aspect ratio/duration are preserved. 720p is an output ceiling,
    // not an exact dimension promise for already smaller source media.
    if (!sourceWidth || !sourceHeight || !Number.isFinite(sourceDuration) || Math.min(width, height) > 736 || width > sourceWidth + 16 || height > sourceHeight + 16 || (!smallGridNormalization && Math.abs(width / height - sourceWidth / sourceHeight) > .03) || Math.abs(duration - sourceDuration) > Math.max(.25, sourceDuration * .02) || (source.hasAudio === true && probe.hasAudio !== true)) throw new Error('MEDIA_VALIDATION_FAILED');
  }
  if ((constraints.requiresAudio === true || constraints.requiresSourceAudioPreservation === true) && probe.hasAudio !== true) throw new Error('MEDIA_VALIDATION_FAILED');
  return { durationSeconds: duration, width, height, videoCodec: probe.videoCodec, hasAudio: probe.hasAudio === true, ...(typeof probe.audioCodec === 'string' ? { audioCodec: probe.audioCodec } : {}) };
}

export function publicJob(job: Record<string, unknown>) {
  const request = object(job.request);
  const status = String(job.status || 'QUEUED');
  const diagnostic=object(object(job.response).submissionDiagnostic);
  const paymentIssue=status==='FAILED' && job.errorCode==='PROVIDER_PAYMENT_REQUIRED' && diagnostic.httpStatus===402
    ? diagnostic.paymentReason==='IN_FLIGHT' ? 'OpenRouter has funds reserved for other requests. Wait for those jobs to finish before trying again.'
      : diagnostic.paymentReason==='KEY_LIMIT' ? 'OpenRouter reported a key spending limit. Check the key budget before trying again.'
      : 'OpenRouter declined the credit hold. Its temporary hold can be higher than the estimated render price. Check available credits and pending jobs before trying again.'
    : undefined;
  const referencePolicyRejected=status==='FAILED'&&job.operation==='SHOT_GENERATION'&&job.errorCode==='INVALID_REQUEST'&&diagnostic.version===1&&[400,422].includes(Number(diagnostic.httpStatus))&&diagnostic.rejectionCategory==='REFERENCE_PERSON_RESTRICTED';
  const keys = ['_id', 'shotId', 'shotVersionId', 'productionId', 'projectId', 'status', 'executionStage', 'progress', 'provider', 'model', 'modelVersion', 'estimatedCost', 'estimatedProviderCostUsd', 'providerCostUsd', 'attemptCount', 'createdAt', 'updatedAt', 'completedAt', 'correlationId', 'providerJobId', 'providerRequestId', 'latencyMs', 'operation', 'capability', 'modality'];
  return {
    _id: job._id,
    shotId: job.shotId,
    ...Object.fromEntries(keys.filter((key) => job[key] !== undefined).map((key) => [key, job[key]])),
    ...(typeof job.estimatedProviderCostUsd === 'number' ? { estimatedProviderCostUsd: job.estimatedProviderCostUsd } : {}),
    ...(typeof job.providerCostUsd === 'number' ? { providerCostUsd: job.providerCostUsd } : {}),
    status,
    progress: typeof job.progress === 'number' ? job.progress : 0,
    model: typeof job.model === 'string' ? job.model : '',
    errorCode: status !== 'COMPLETED' && typeof job.errorCode === 'string' ? job.errorCode : undefined,
    errorMessage: status !== 'COMPLETED' && typeof job.errorCode === 'string' ? paymentIssue ?? safeGenerationError(referencePolicyRejected?'REFERENCE_POLICY_REJECTED':job.errorCode, job.operation === 'PREPARATION', !GENERATION_TERMINAL.has(status)) : undefined,
    ...(request.preparationKind==='MUSIC'&&typeof object(job.response).actualDurationSeconds==='number'?{actualDurationSeconds:Number(object(job.response).actualDurationSeconds),nominalDurationSeconds:object(job.response).nominalDurationSeconds??null}:{}),
    ...(request.preparationKind==='SFX'&&typeof object(job.response).actualDurationSeconds==='number'?{actualDurationSeconds:Number(object(job.response).actualDurationSeconds)}:{}),
    assetId: typeof object(job.response).assetId === 'string' ? String(object(job.response).assetId) : undefined,
    transcriptText: job.operation === 'PREPARATION' && request.preparationKind === 'TRANSCRIPT' && typeof object(job.response).text === 'string' ? String(object(job.response).text) : undefined,
    ...(job.operation === 'PREPARATION' && request.preparationKind === 'TRANSCRIPT' && status === 'COMPLETED' ? { transcriptAlignmentStatus: ['TIMED_SEGMENTS','NO_SPEECH'].includes(String(object(object(job.response).transcriptAlignment).status)) ? String(object(object(job.response).transcriptAlignment).status) : 'TEXT_ONLY' } : {}),
    request: { operation: request.operation, preparationKind: request.preparationKind, videoType: request.videoType, task: request.task, qualityTier: request.qualityTier, routeReason: request.routeReason, path: request.path },
  };
}

export function hasStoredMusicOutput(job:{operation?:string;request?:unknown;response?:unknown;model?:string;submissionStartedAt?:number;providerRequestId?:string}){const output=object(object(job.response).audioOutput);return job.operation==='PREPARATION'&&object(job.request).preparationKind==='MUSIC'&&Boolean(job.submissionStartedAt)&&output.streamCompleted===true&&typeof output.storageId==='string'&&typeof output.checksum==='string'&&Number.isSafeInteger(output.byteSize)&&Number(output.byteSize)>0&&Number(output.byteSize)<=(job.model===PREPARATION_CHOICES.SCORE?13:3)*1024*1024&&output.contentType==='audio/mpeg'&&output.model===job.model&&typeof output.providerRequestId==='string'&&output.providerRequestId===job.providerRequestId;}
export function hasStoredImageOutput(job:{operation?:string;request?:unknown;response?:unknown;model?:string;submissionStartedAt?:number;providerRequestId?:string}) {
  const saved=object(object(job.response).imageOutput);
  return job.operation==='PREPARATION' && object(job.request).preparationKind==='CHARACTER_REFERENCE' && Boolean(job.submissionStartedAt) && saved.completed===true && saved.model===job.model && typeof saved.storageId==='string' && typeof saved.checksum==='string' && Number.isSafeInteger(saved.byteSize) && Number(saved.byteSize)>0 && Number(saved.byteSize)<=15*1024*1024 && ['image/png','image/jpeg','image/webp'].includes(String(saved.contentType)) && saved.providerRequestId===job.providerRequestId;
}

export function hasStoredSfxOutput(job:{operation?:string;request?:unknown;response?:unknown;model?:string;submissionStartedAt?:number;providerRequestId?:string}) {
 const saved=object(object(job.response).sfxOutput);
 return job.operation==='PREPARATION'&&object(job.request).preparationKind==='SFX'&&Boolean(job.submissionStartedAt)&&saved.completed===true&&saved.model===job.model&&typeof saved.storageId==='string'&&typeof saved.checksum==='string'&&Number.isSafeInteger(saved.byteSize)&&Number(saved.byteSize)>0&&Number(saved.byteSize)<=8*1024*1024&&saved.contentType==='audio/mpeg'&&saved.providerRequestId===job.providerRequestId;
}
