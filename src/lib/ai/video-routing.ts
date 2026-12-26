import type { QualityTier } from '../types/database';
import { getModelForCapability, reviewedAvatar6, REVIEWED_OPERATION_CONTRACTS, getReviewedVideoReferenceContract, getReviewedVideoOutputGrid, type VideoReferenceContract } from './model-registry';
import { normalizeSha256 } from '../../../renderer/src/media/sha256';
import { quotePromptMotionTransfer, type MotionSourceCertificate, type MotionQuoteCertificate } from './video-reference-contracts';
export { quotePromptMotionTransfer, type MotionSourceCertificate, type MotionQuoteCertificate } from './video-reference-contracts';

export const VIDEO_TYPES = [
    'ANIMATED_COMEDY_2D',
    'REALISTIC_SKIT_UGC',
    'PRODUCT_SAAS_LAUNCH',
    'MOTION_GRAPHICS',
    'EXPLAINER_STORY',
    'CINEMATIC_FILM',
    'MUSIC_VIDEO',
    'SOCIAL_CUTDOWN',
] as const;

export type VideoType = (typeof VIDEO_TYPES)[number];
export type VideoTask = 'GENERATE' | 'EDIT' | 'EXTEND' | 'FRAME_TO_VIDEO';
export const VIDEO_OPERATIONS = ['GENERATE', 'FRAME_TO_VIDEO', 'EDIT', 'APPEARANCE_EDIT', 'OBJECT_REPLACE', 'PERFORMANCE_TRANSFER', 'EXTEND', 'LIP_SYNC', 'UPSCALE'] as const;
export type VideoOperation = typeof VIDEO_OPERATIONS[number];
export type VideoAudioPolicy = 'KEEP_SOURCE' | 'USE_RECORDING' | 'GENERATE' | 'SILENT';
export type VideoProductionPath = 'AI_VIDEO' | 'MOTION_GRAPHICS' | 'COMPOSITED';

export const VIDEO_TYPE_LABELS: Record<VideoType, string> = {
    ANIMATED_COMEDY_2D: '2D comedy and character animation',
    REALISTIC_SKIT_UGC: 'Realistic skits and UGC',
    PRODUCT_SAAS_LAUNCH: 'Product and SaaS launch ads',
    MOTION_GRAPHICS: 'Motion graphics',
    EXPLAINER_STORY: 'Explainers and narrated stories',
    CINEMATIC_FILM: 'Cinematic shorts and films',
    MUSIC_VIDEO: 'Music videos',
    SOCIAL_CUTDOWN: 'Social cutdowns and repurposing',
};

export interface VideoModelCapabilities {
    provider: string;
    modelId: string;
    canonicalSlug?: string;
    available: boolean;
    supportsTextToVideo: boolean;
    supportsImageReferences: boolean;
    supportsVideoReferences: boolean;
    supportsFirstFrame: boolean;
    supportsLastFrame: boolean;
    supportsVideoEdit: boolean;
    supportsVideoExtension: boolean;
    supportsAudio: boolean;
    supportsAudioReferences?: boolean;
    supportsPerformanceTransfer?: boolean;
    supportsLipSync?: boolean;
    supportsUpscale?: boolean;
    upscaleFactor?: { min: number; max: number };
    creativityLevels?: number[];
    supportsSourceAudioPreservation?: boolean;
    supportsCombinedFrameReferences?: boolean;
    /** Advanced operations require explicit endpoint review; catalog presence is insufficient. */
    reviewedOperations?: readonly VideoOperation[];
    supportedDurations: number[];
    supportedResolutions: string[];
    supportedAspectRatios: string[];
    supportedSizes?: string[];
    estimatedCostPerSecond?: number;
    pricingSkus?: Record<string, number>;
    supportedParameters: string[];
}

export interface VideoRoutingRequest {
    videoType: VideoType;
    task: VideoTask;
    operation?: VideoOperation;
    audioPolicy?: VideoAudioPolicy;
    previousJobId?: string;
    previousModelId?: string;
    requiresSourceAudioPreservation?: boolean;
    requiresMask?: boolean;
    upscaleFactor?: number;
    creativity?: number;
    upscaleSource?: UpscaleSourceCertificate;
    editSource?: VideoEditSourceCertificate;
    sourceRepair?: boolean;
    lipSyncSource?: LipSyncAudioCertificate;
    lipSyncPortrait?: LipSyncPortraitCertificate;
    avatarPerformance?: AvatarPerformance;
    motionSource?: MotionSourceCertificate;
    qualityTier: QualityTier;
    durationSeconds: number;
    aspectRatio: string;
    resolution?: string;
    hasImageReferences?: boolean;
    hasVideoReference?: boolean;
    hasAudioReference?: boolean;
    imageReferenceCount?: number;
    /** Server-derived from approved project cast; never a browser assertion. */
    externalHumanPortraitAssetIds?: readonly string[];
    videoReferenceCount?: number;
    requiresFirstFrame?: boolean;
    requiresLastFrame?: boolean;
    /** Set by the canonical job only after checking the approved repair frames. */
    certifiedActionMotionRepair?: boolean;
    requiresAudio?: boolean;
    maximumCostUsd?: number;
}

export interface VideoRoutePolicy {
    videoType: VideoType;
    qualityTier: QualityTier;
    path: VideoProductionPath;
    preferredModelIds: string[];
    maxCostUsd?: number;
    updatedAt?: number;
    updatedBy?: string;
}

export interface VideoRouteSelection {
    provider: string;
    modelId: string;
    path: VideoProductionPath;
    routeReason: string;
    estimatedCostUsd?: number;
    resolution?: string;
    policyVersion?: number;
    referenceContract?: VideoReferenceContract;
    expectedNativeOutput?: NativeVideoOutputCertificate;
    generationQuoteFingerprint?: string;
    upscaleQuote?: UpscaleQuoteCertificate;
    editQuote?: VideoEditQuoteCertificate;
    continuationQuote?: ContinuationQuoteCertificate;
    lipSyncQuote?: LipSyncQuoteCertificate;
    motionQuote?: MotionQuoteCertificate;
}

/** Frozen before purchase. Nominal resolution labels are not pixel dimensions:
 * a provider's square 480p output can legitimately be 640x640. */
export interface NativeVideoOutputCertificate {
    version: 'NATIVE_VIDEO_OUTPUT_V1';
    modelId: string;
    canonicalSlug: string;
    catalogQuoteFingerprint: string;
    requestedAspectRatio: string;
    resolution: string;
    width: number;
    height: number;
}

export function buildVideoRouteMetadata(
    request: VideoRoutingRequest,
    selection: VideoRouteSelection,
    options: { modelVersion?: string; referenceAssetIds?: string[]; audioAssetIds?: string[]; costCeilingUsd?: number } = {},
) {
    return {
        ...request,
        routingMode: 'dynamic' as const,
        path: selection.path,
        routeReason: selection.routeReason,
        provider: selection.provider,
        model: selection.modelId,
        policyVersion: selection.policyVersion,
        ...(selection.referenceContract ? {referenceContract:selection.referenceContract} : {}),
        ...(selection.expectedNativeOutput ? {expectedNativeOutput:selection.expectedNativeOutput} : {}),
        ...(selection.generationQuoteFingerprint ? {generationQuoteFingerprint:selection.generationQuoteFingerprint} : {}),
        modelVersion: options.modelVersion,
        estimatedProviderCostUsd: selection.estimatedCostUsd,
        ...(selection.upscaleQuote ? { upscaleQuote: selection.upscaleQuote } : {}),
        ...(selection.editQuote ? { editQuote: selection.editQuote } : {}),
        ...(selection.continuationQuote ? { continuationQuote: selection.continuationQuote } : {}),
        ...(selection.lipSyncQuote ? { lipSyncQuote: selection.lipSyncQuote } : {}),
        ...(selection.motionQuote ? { motionQuote: selection.motionQuote } : {}),
        maximumCostUsd: options.costCeilingUsd,
        referenceAssetIds: options.referenceAssetIds || [],
        audioAssetIds: options.audioAssetIds || [],
    };
}

export function normalizeVideoType(value: unknown): VideoType {
    if (typeof value === 'string' && (VIDEO_TYPES as readonly string[]).includes(value)) return value as VideoType;
    const legacy = String(value || '').toLowerCase();
    if (legacy.includes('comedy') || legacy.includes('cartoon')) return 'ANIMATED_COMEDY_2D';
    if (legacy.includes('ugc') || legacy.includes('skit') || legacy.includes('avatar')) return 'REALISTIC_SKIT_UGC';
    if (legacy.includes('motion')) return 'MOTION_GRAPHICS';
    if (legacy.includes('explain') || legacy.includes('voiceover') || legacy.includes('story')) return 'EXPLAINER_STORY';
    if (legacy.includes('film') || legacy.includes('cinematic')) return 'CINEMATIC_FILM';
    if (legacy.includes('music')) return 'MUSIC_VIDEO';
    if (legacy.includes('social') || legacy.includes('short')) return 'SOCIAL_CUTDOWN';
    if (legacy.includes('product') || legacy.includes('saas') || legacy.includes('commercial') || legacy.includes('business_ad')) return 'PRODUCT_SAAS_LAUNCH';
    return 'SOCIAL_CUTDOWN';
}

export function defaultVideoProductionPath(videoType: VideoType): VideoProductionPath {
    if (videoType === 'MOTION_GRAPHICS') return 'MOTION_GRAPHICS';
    if (videoType === 'PRODUCT_SAAS_LAUNCH' || videoType === 'EXPLAINER_STORY' || videoType === 'MUSIC_VIDEO') return 'COMPOSITED';
    return 'AI_VIDEO';
}

/** Certified against the provider's OpenAPI and OpenRouter's output-MP-second
 * SKUs. Sources checked 2026-11-02: https://api.bfl.ai/openapi.json and
 * https://openrouter.ai/api/v1/videos/models . This is a billing contract,
 * not a preferred generation route. */
export const UPSCALE_BILLING_VERSION = 'FLUX_OUTPUT_MEGAPIXEL_SECOND_V1' as const;
export const UPSCALE_MAX_OUTPUT_PIXELS = 13_750_000;
export interface UpscaleSourceCertificate {
    assetId: string;
    storageId: string;
    checksum: string;
    byteSize: number;
    width: number;
    height: number;
    durationSeconds: number;
    fps?: number;
    hasAudio?: boolean;
}
export interface UpscaleQuoteCertificate {
    version: typeof UPSCALE_BILLING_VERSION;
    catalogFingerprint: string;
    source: UpscaleSourceCertificate;
    factor: number;
    creativity: number;
    maximumOutputPixels: number;
    billableDurationSeconds: number;
    sku: string;
    rateUsdPerMegapixelSecond: number;
    costUsd: number;
}

export const VIDEO_EDIT_BILLING_VERSION = 'FLUX_SOURCE_VIDEO_EDIT_V1' as const;
const ALEPH_EDIT_BILLING_VERSION = 'ALEPH_SOURCE_VIDEO_EDIT_V1' as const;
function sourceEditModel(id: string): boolean {
    return id === 'black-forest-labs/flux-video-edit' || id === 'runway/aleph-2';
}
export interface LipSyncAudioCertificate { assetId: string; storageId: string; checksum: string; byteSize: number; durationSeconds: number; audioCodec: string; audioFormat?: string; durationMeasurement?: 'DECODED_PCM_SAMPLES_V1'; sampleRate: number; channels: number; hasVideo: boolean }
export interface LipSyncPortraitCertificate { assetId: string; storageId: string; checksum: string; byteSize: number; width: number; height: number; imageCodec: string; mimeType: string }
export interface AvatarPerformance {
    profile: 'avatar6' | 'avatar6Turbo';
    resolution: '1080p' | '2K';
    permissionConfirmed: true;
    motionPrompt?: string;
    portraitAssetId: string;
    recordingAssetId: string;
}
export interface LipSyncQuoteCertificate {
    version: string;
    canonicalSlug: string;
    catalogFingerprint: string;
    endpointFingerprint: string;
    source: LipSyncAudioCertificate;
    portrait: LipSyncPortraitCertificate;
    billableDurationSeconds: number;
    sku: string;
    rateUsdPerSecond: number;
    costUsd: number;
    resolution?: AvatarPerformance['resolution'];
    modelId?: string;
    motionExpressiveness?: 'less';
}

const avatarIV = REVIEWED_OPERATION_CONTRACTS.suppliedAudioAvatar;
type AvatarContract = typeof avatarIV | NonNullable<ReturnType<typeof reviewedAvatar6>>;
function avatarInputModalities(c: AvatarContract) {
    return 'rates' in c ? ['audio', 'image', 'text', 'video'] : ['audio', 'image', 'text'];
}
function avatarEndpointFingerprint(c: AvatarContract) {
    return JSON.stringify([c.version, c.canonicalSlug, c.endpointName, c.providerTag, c.modelId, 0,
        [['completion', 0], ['discount', 0], ['prompt', 0]], [false, false, false, false], avatarInputModalities(c), ['video']]);
}
export function certifyAvatarEndpointCatalog(value: unknown, expectedModelId?: string): string {
    const root = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const catalog = root.data && typeof root.data === 'object' ? root.data as Record<string, unknown> : root;
    const id = typeof catalog.id === 'string' ? catalog.id : '';
    const contract = id === avatarIV.modelId ? avatarIV : reviewedAvatar6(id);
    if (!contract || expectedModelId && id !== expectedModelId) throw new Error('Avatar model changed.');
    const endpoints = Array.isArray(catalog.endpoints) ? catalog.endpoints : [];
    const endpoint = endpoints[0] as Record<string, unknown> | undefined; const prices = endpoint?.pricing as Record<string, unknown> | undefined;
    const architecture = catalog.architecture && typeof catalog.architecture === 'object' ? catalog.architecture as Record<string, unknown> : {};
    if (JSON.stringify(Array.isArray(architecture.input_modalities) ? [...architecture.input_modalities].sort() : []) !== JSON.stringify(avatarInputModalities(contract)) || JSON.stringify(architecture.output_modalities) !== JSON.stringify(['video'])) throw new Error('Avatar source modalities changed.');
    if (endpoints.length !== 1 || endpoint?.name !== contract.endpointName || endpoint.tag !== contract.providerTag || endpoint.model_id !== contract.modelId || endpoint.status !== 0 || !prices || Object.keys(prices).length !== 3 || Object.keys(prices).some(key => !['prompt','completion','discount'].includes(key) || prices[key] !== 0 && prices[key] !== '0') || ['supports_voice_cloning','supports_multiple_audio_references','supports_image_reference','supports_diarization'].some(key=>endpoint[key] !== false)) throw new Error('Avatar endpoint version, provider or controls changed.');
    return avatarEndpointFingerprint(contract);
}
export function avatarPortraitMatchesRatio(portrait: LipSyncPortraitCertificate, ratio: string): boolean {
    // The portrait controls framing. Allow only rounding to the nearest pixel.
    const [w, h] = ratio.split(':').map(Number);
    return /^\d+:\d+$/.test(ratio) && w > 0 && h > 0 &&
        Math.abs(portrait.width * h - portrait.height * w) <= Math.max(w, h);
}
export function quoteSuppliedAudioAvatar(model: VideoModelCapabilities, request: VideoRoutingRequest): LipSyncQuoteCertificate | undefined {
    const profile = request.avatarPerformance;
    const contract = profile === undefined ? avatarIV :
        profile?.profile === 'avatar6' || profile?.profile === 'avatar6Turbo' ? REVIEWED_OPERATION_CONTRACTS[profile.profile] : undefined;
    const source = request.lipSyncSource, portrait = request.lipSyncPortrait;
    if (!contract || (request.operation || request.task) !== 'LIP_SYNC' || model.provider !== 'openrouter' || model.modelId !== contract.modelId || model.canonicalSlug !== contract.canonicalSlug || request.audioPolicy !== 'USE_RECORDING' || !request.hasImageReferences || request.imageReferenceCount !== 1 || !request.hasAudioReference || request.hasVideoReference || request.requiresFirstFrame || request.requiresLastFrame || request.requiresAudio || request.requiresMask || request.previousJobId || request.upscaleFactor !== undefined || request.creativity !== undefined) return undefined;
    // Use the existing measured-file limits for every supported presenter.
    if (!source || !source.assetId || !source.storageId || !normalizeSha256(source.checksum) || !Number.isSafeInteger(source.byteSize) || source.byteSize <= 0 || source.byteSize > avatarIV.maxSourceBytes || !Number.isFinite(source.durationSeconds) || source.durationSeconds <= 0 || source.durationSeconds > avatarIV.maxSourceSeconds || source.hasVideo !== false || !Number.isInteger(source.sampleRate) || source.sampleRate <= 0 || !Number.isInteger(source.channels) || source.channels <= 0 || !(avatarIV.audioCodecs as readonly string[]).includes(source.audioCodec)) return undefined;
    if (source.durationMeasurement !== 'DECODED_PCM_SAMPLES_V1' || !(source.audioFormat === 'wav' && source.audioCodec.startsWith('pcm_') || source.audioFormat === 'mp3' && source.audioCodec === 'mp3')) return undefined;
    if (source.durationSeconds > avatarIV.applicationMaxSourceSeconds) return undefined;
    if (!portrait || !portrait.assetId || !portrait.storageId || !normalizeSha256(portrait.checksum) || !Number.isSafeInteger(portrait.byteSize) || portrait.byteSize <= 0 || portrait.byteSize > avatarIV.maxPortraitBytes || !Number.isInteger(portrait.width) || portrait.width <= 0 || portrait.width >= avatarIV.maxPortraitDimension || !Number.isInteger(portrait.height) || portrait.height <= 0 || portrait.height >= avatarIV.maxPortraitDimension || !(portrait.mimeType === 'image/png' && portrait.imageCodec === 'png' || portrait.mimeType === 'image/jpeg' && portrait.imageCodec === 'mjpeg')) return undefined;
    if (model.supportedDurations.length || JSON.stringify([...model.supportedParameters].sort()) !== JSON.stringify([...contract.passthrough].sort())) return undefined;
    const prices = model.pricingSkus || {};
    let sku: string, rateUsdPerSecond: number;
    if ('rates' in contract) {
        if (profile?.motionPrompt !== undefined && (typeof profile.motionPrompt !== 'string' || profile.motionPrompt.length > 600)) return undefined;
        if (!profile || profile.permissionConfirmed !== true || profile.portraitAssetId !== portrait.assetId || profile.recordingAssetId !== source.assetId) return undefined;
        if (!['1080p','2K'].includes(profile.resolution) || request.resolution !== undefined && request.resolution !== profile.resolution) return undefined;
        if (model.supportedAspectRatios.length || model.supportedSizes?.length || JSON.stringify([...model.supportedResolutions].sort()) !== JSON.stringify(['1080p','2K'])) return undefined;
        if (!avatarPortraitMatchesRatio(portrait, request.aspectRatio) || Object.keys(prices).length !== 2 ||
            Object.entries(contract.rates).some(([key, rate]) => prices[key] !== rate)) return undefined;
        sku = profile.resolution === '2K' ? 'duration_seconds_2k' : 'duration_seconds_1080p';
        rateUsdPerSecond = prices[sku];
    } else {
        if (Object.keys(prices).length !== 1 || prices[contract.sku] !== contract.rateUsdPerSecond || JSON.stringify([...model.supportedResolutions].sort()) !== JSON.stringify(['1080p','720p']) || JSON.stringify([...model.supportedAspectRatios].sort()) !== JSON.stringify(['16:9','1:1','9:16'].sort())) return undefined;
        sku = contract.sku;
        rateUsdPerSecond = contract.rateUsdPerSecond;
    }
    // Playback keeps the exact decoded duration. A separate one-sample upper
    // bound accounts for 16 kHz resampling before whole-second rounding.
    const billableDurationSeconds = Math.ceil(source.durationSeconds + 1 / 16000);
    return { version: contract.version, canonicalSlug: contract.canonicalSlug, catalogFingerprint: videoCatalogFingerprint(model),
        endpointFingerprint: avatarEndpointFingerprint(contract), source, portrait, billableDurationSeconds, sku, rateUsdPerSecond,
        // Multiply the pinned, whole-microdollar rate before converting back
        // to dollars. A floating-point ceiling can reject an exact spending cap.
        costUsd: billableDurationSeconds * Math.round(rateUsdPerSecond * 1e6) / 1e6,
        ...('rates' in contract ? { resolution: profile!.resolution, modelId: model.modelId, motionExpressiveness: contract.motionExpressiveness } : {}) };
}
/** Provider mode limits narrow a generic model catalog only for that operation.
 * OpenRouter advertises FLUX3's aggregate5..20s; native v2v is5..15s. */
export const REVIEWED_VIDEO_OPERATION_DURATION_BOUNDS = [{
    provider: 'openrouter', modelId: 'black-forest-labs/flux-3-video', operation: 'EXTEND',
    minimumSeconds: 5, maximumSeconds: 15,
    evidence: ['https://api.bfl.ai/openapi.json#/components/schemas/Flux3VideoV2VInputs', 'https://docs.bfl.ai/flux_3/flux3_overview#specifications'],
}] as const;
export function videoOperationDurationBounds(provider: string, modelId: string, operation: VideoOperation | VideoTask) {
    return REVIEWED_VIDEO_OPERATION_DURATION_BOUNDS.find(bound => bound.provider === provider && bound.modelId === modelId && bound.operation === operation);
}
/** Reusable by routing and any catalog-backed authoring controls. Preserve the
 * catalog's order and every unrelated model/operation's advertised durations. */
export function supportedVideoOperationDurations(model: Pick<VideoModelCapabilities, 'provider' | 'modelId' | 'supportedDurations'>, operation: VideoOperation | VideoTask): number[] {
    const bound = videoOperationDurationBounds(model.provider, model.modelId, operation);
    return model.supportedDurations.filter(duration => !bound || Number.isInteger(duration) && duration >= bound.minimumSeconds && duration <= bound.maximumSeconds);
}
export const CONTINUATION_BILLING_VERSION = 'OPENROUTER_CONTINUATION_OUTPUT_SECOND_V1' as const;
export interface ContinuationQuoteCertificate {
    version: typeof CONTINUATION_BILLING_VERSION; sourceProviderJobId: string; sourceModelId: string;
    catalogFingerprint: string; sku: string; rateUsdPerSecond: number; billableDurationSeconds: number; costUsd: number;
}
export function quoteVideoContinuation(model: VideoModelCapabilities, request: VideoRoutingRequest): ContinuationQuoteCertificate | undefined {
    if ((request.operation || request.task) !== 'EXTEND' || !request.previousJobId || !/^gen-vid-\d+-[0-9A-Za-z]{20}$/.test(request.previousJobId) || request.previousModelId !== model.modelId || !Number.isInteger(request.durationSeconds) || request.durationSeconds <= 0 || request.hasImageReferences || request.hasVideoReference || request.hasAudioReference || request.requiresFirstFrame || request.requiresLastFrame) return undefined;
    if (videoOperationDurationBounds(model.provider, model.modelId, 'EXTEND') && !supportedVideoOperationDurations(model, 'EXTEND').includes(request.durationSeconds)) return undefined;
    const entries = Object.entries(model.pricingSkus || {});
    if (!entries.length || entries.some(([sku, price]) => !/^cents_per_second_(?:output|video_continuation)(?:_(?:720p|1080p|2k|4k))?$/i.test(sku) || !Number.isFinite(price) || price < 0)) return undefined;
    const resolution = request.resolution?.toLowerCase();
    const rates = entries.filter(([sku]) => resolution ? sku.toLowerCase() === `cents_per_second_video_continuation_${resolution}` : /^cents_per_second_video_continuation(?:_(?:720p|1080p|2k|4k))?$/i.test(sku));
    if (!rates.length || rates.some(([, price]) => price <= 0)) return undefined;
    const [sku, cents] = [...rates].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0];
    return { version: CONTINUATION_BILLING_VERSION, sourceProviderJobId: request.previousJobId, sourceModelId: request.previousModelId, catalogFingerprint: videoCatalogFingerprint(model), sku, rateUsdPerSecond: cents / 100, billableDurationSeconds: request.durationSeconds, costUsd: Math.ceil(cents * request.durationSeconds / 100 * 1_000_000) / 1_000_000 };
}
export interface VideoEditSourceCertificate extends UpscaleSourceCertificate { hasAudio: boolean }
export interface VideoEditQuoteCertificate {
    version: typeof VIDEO_EDIT_BILLING_VERSION | typeof ALEPH_EDIT_BILLING_VERSION;
    minimumCostUsd?: number;
    catalogFingerprint: string;
    source: VideoEditSourceCertificate;
    billableDurationSeconds: number;
    sku: 'cents_per_second_output';
    rateUsdPerSecond: number;
    costUsd: number;
}
export function isSourceVideoEdit(operation: unknown): boolean { return ['EDIT', 'APPEARANCE_EDIT', 'OBJECT_REPLACE'].includes(String(operation)); }
export function validVideoEditSource(source: VideoEditSourceCertificate | undefined): source is VideoEditSourceCertificate {
    return Boolean(source && source.assetId && source.storageId && source.checksum && Number.isSafeInteger(source.byteSize) && source.byteSize > 0 && source.byteSize <= 50 * 1024 * 1024 && Number.isInteger(source.width) && source.width > 0 && Number.isInteger(source.height) && source.height > 0 && Number.isFinite(source.durationSeconds) && source.durationSeconds > 0 && source.durationSeconds <= 15 && typeof source.hasAudio === 'boolean');
}
/** OpenRouter's FLUX Edit contract preserves full source duration, framing and
 * audio. The documented 15s/50MiB bounds and output-second SKU are separate
 * from the null generation-duration/resolution lists in its live catalog. */
export function quoteVideoEdit(model: VideoModelCapabilities, request: VideoRoutingRequest): VideoEditQuoteCertificate | undefined {
    if (!sourceEditModel(model.modelId) || !isSourceVideoEdit(request.operation || request.task) || !validVideoEditSource(request.editSource) || request.audioPolicy !== 'KEEP_SOURCE' || !request.hasVideoReference || request.hasImageReferences || request.hasAudioReference || request.requiresFirstFrame || request.requiresLastFrame || request.requiresAudio || request.resolution || request.requiresMask || request.previousJobId || request.upscaleFactor !== undefined || request.creativity !== undefined) return undefined;
    const entries = Object.entries(model.pricingSkus || {});
    if (model.modelId === 'runway/aleph-2') {
        // No source-audio guarantee for Aleph. Limit it to silent, full-clip
        // edits within our shared 15s envelope. Repair windows remain on FLUX.
        const source = request.editSource;
        const { cents_per_second_output: cents, minimum_cents_per_generation: minimum } = model.pricingSkus ?? {};
        if (model.provider !== 'openrouter' || model.canonicalSlug !== 'runway/aleph-2-20260729' ||
            request.sourceRepair || request.requiresSourceAudioPreservation || source.hasAudio ||
            (request.videoReferenceCount ?? 1) !== 1 || source.durationSeconds < 2 ||
            Math.max(source.width, source.height) > 1920 || Math.min(source.width, source.height) > 1080 ||
            !model.supportedAspectRatios.some(ratio => {
                const [x, y] = ratio.split(':').map(Number);
                return x > 0 && y > 0 && x * source.height === y * source.width;
            }) || entries.length !== 2 || !Number.isFinite(cents) || !Number.isFinite(minimum) ||
            !(cents > 0) || !(minimum > 0)) return undefined;
        const billableDurationSeconds = Math.ceil(source.durationSeconds);
        const costUsd = Math.ceil(Math.max(minimum, cents * billableDurationSeconds) * 10_000) / 1_000_000;
        if (!Number.isFinite(costUsd)) return undefined;
        return { version: ALEPH_EDIT_BILLING_VERSION, catalogFingerprint: videoCatalogFingerprint(model),
            source: { ...source }, billableDurationSeconds, sku: 'cents_per_second_output',
            rateUsdPerSecond: cents / 100, minimumCostUsd: minimum / 100, costUsd };
    }
    if (entries.length !== 1 || entries[0][0] !== 'cents_per_second_output' || !Number.isFinite(entries[0][1]) || entries[0][1] <= 0) return undefined;
    const billableDurationSeconds = Math.ceil(request.editSource.durationSeconds);
    const rateUsdPerSecond = entries[0][1] / 100;
    return { version: VIDEO_EDIT_BILLING_VERSION, catalogFingerprint: videoCatalogFingerprint(model), source: { ...request.editSource }, billableDurationSeconds, sku: 'cents_per_second_output', rateUsdPerSecond, costUsd: Math.ceil(billableDurationSeconds * rateUsdPerSecond * 1_000_000) / 1_000_000 };
}

export function validUpscaleSource(source: UpscaleSourceCertificate | undefined): source is UpscaleSourceCertificate {
    return Boolean(source && typeof source.assetId === 'string' && source.assetId && typeof source.storageId === 'string' && source.storageId && typeof source.checksum === 'string' && source.checksum && Number.isSafeInteger(source.byteSize) && source.byteSize > 0 && source.byteSize <= 50_000_000 && Number.isInteger(source.width) && Number.isInteger(source.height) && source.width > 0 && source.height > 0 && Math.max(source.width, source.height) <= 2560 && Math.min(source.width, source.height) <= 1440 && source.width * source.height <= 2560 * 1440 && Number.isFinite(source.durationSeconds) && source.durationSeconds > 0 && source.durationSeconds <= 60);
}

export const VIDEO_CATALOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function videoCatalogFingerprint(model: { provider: string; modelId: string; canonicalSlug?: string; supportedDurations: number[]; supportedResolutions: string[]; supportedAspectRatios: string[]; supportedSizes?: string[]; supportedParameters: string[]; upscaleFactor?: { min: number; max: number }; creativityLevels?: number[]; pricingSkus?: Record<string, number> }) {
    const controls = [model.provider, model.modelId, [...model.supportedDurations].sort((a, b) => a - b), [...model.supportedResolutions].sort(), [...model.supportedAspectRatios].sort(), [...(model.supportedSizes || [])].sort(), [...model.supportedParameters].sort()];
    // These source/continuation contracts depend on the upstream version as
    // well as controls/prices. Preserve unrelated models' historical fingerprints.
    const versionedControls = ['black-forest-labs/flux-3-video', 'black-forest-labs/flux-video-edit', 'black-forest-labs/flux-video-upscale', 'runway/aleph-2'].includes(model.modelId) ? [...controls, model.canonicalSlug ?? null] : controls;
    if (seedance26.has(model.modelId) || generatedSoundtrack.has(model.modelId)) {
        return JSON.stringify([...controls, model.canonicalSlug ?? null, Object.entries(model.pricingSkus ?? {}).sort(([a], [b]) => a.localeCompare(b))]);
    }
    const avatar = model.modelId === avatarIV.modelId ? avatarIV : reviewedAvatar6(model.modelId);
    if (avatar) return JSON.stringify([...controls, model.canonicalSlug ?? null, Object.entries(model.pricingSkus || {}).sort(([a],[b])=>a.localeCompare(b)), avatar.version]);
    if (sourceEditModel(model.modelId)) return JSON.stringify([...versionedControls, Object.entries(model.pricingSkus || {}).sort(([a], [b]) => a.localeCompare(b)), model.modelId === 'runway/aleph-2' ? ALEPH_EDIT_BILLING_VERSION : VIDEO_EDIT_BILLING_VERSION]);
    if (model.modelId === 'black-forest-labs/flux-3-video' || Object.keys(model.pricingSkus || {}).some(sku => sku.includes('video_continuation'))) return JSON.stringify([...versionedControls, Object.entries(model.pricingSkus || {}).sort(([a], [b]) => a.localeCompare(b)), CONTINUATION_BILLING_VERSION]);
    return JSON.stringify(model.upscaleFactor || model.creativityLevels ? [...versionedControls, model.upscaleFactor ? [model.upscaleFactor.min, model.upscaleFactor.max] : null, [...(model.creativityLevels || [])].sort(), Object.entries(model.pricingSkus || {}).sort(([a], [b]) => a.localeCompare(b)), UPSCALE_BILLING_VERSION] : versionedControls);
}

/** Compare the live quote with the reviewed row without invalidating older
 * persisted review fingerprints or operation certificates. */
export function videoCatalogQuoteFingerprint(model: Parameters<typeof videoCatalogFingerprint>[0]): string {
    return JSON.stringify([
        videoCatalogFingerprint(model), model.canonicalSlug ?? null,
        Object.entries(model.pricingSkus ?? {}).sort(([left], [right]) => left.localeCompare(right)),
    ]);
}

export function quoteVideoUpscale(model: VideoModelCapabilities, request: VideoRoutingRequest): UpscaleQuoteCertificate | undefined {
    if ((request.operation || request.task) !== 'UPSCALE' || model.provider !== 'openrouter' || model.modelId !== 'black-forest-labs/flux-video-upscale' || !validUpscaleSource(request.upscaleSource)) return undefined;
    // V2 retains the original slug and output pixel ceiling. Its aggregate
    // range includes Creative settings that Precise does not accept.
    // https://docs.bfl.ai/api-reference/models/upscale-a-video-with-flux-3-v2
    const range = model.upscaleFactor;
    if (!range) return undefined;
    const legacy = range.min === 1.5 && range.max === 3 && request.upscaleSource.durationSeconds <= 20;
    const v2 = range.min === 1 && range.max === 5 && model.canonicalSlug === 'black-forest-labs/flux-video-upscale-20260819';
    const fps = request.upscaleSource.fps;
    if (v2 && (typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0 || fps > 30 ||
        typeof request.upscaleSource.hasAudio !== 'boolean' ||
        request.upscaleSource.hasAudio && (request.audioPolicy !== 'KEEP_SOURCE' || !model.supportsSourceAudioPreservation))) return undefined;
    if ((!legacy && !v2) || !Array.isArray(model.creativityLevels) || model.creativityLevels.length !== 2 || !model.creativityLevels.includes(0) || !model.creativityLevels.includes(1)) return undefined;
    const factor = request.upscaleFactor;
    const creativity = request.creativity;
    if (!Number.isFinite(factor) || factor! < range.min || factor! > range.max || (creativity === 0 && factor! > 3) || (creativity !== 0 && creativity !== 1)) return undefined;
    const expectedSkus = ['cents_per_megapixel_second_precise', 'cents_per_megapixel_second_creative'];
    const prices = model.pricingSkus || {};
    if (Object.keys(prices).length !== expectedSkus.length || expectedSkus.some(sku => !Number.isFinite(prices[sku]) || prices[sku] <= 0) || Object.keys(prices).some(sku => !expectedSkus.includes(sku))) return undefined;
    const sku = expectedSkus[creativity];
    const rateUsdPerMegapixelSecond = prices[sku] / 100;
    // The source, not the shot's requested trim, determines billed duration.
    // No output alignment rule is documented. Use the hard 13.75MP output cap
    // rather than assuming width*factor is an exact billed pixel count.
    const billableDurationSeconds = Math.ceil(request.upscaleSource.durationSeconds);
    const costUsd = Math.ceil(UPSCALE_MAX_OUTPUT_PIXELS * billableDurationSeconds * prices[sku] / 100) / 1_000_000;
    if (!Number.isFinite(costUsd) || costUsd <= 0) return undefined;
    return { version: UPSCALE_BILLING_VERSION, catalogFingerprint: videoCatalogFingerprint(model), source: { ...request.upscaleSource }, factor: factor!, creativity, maximumOutputPixels: UPSCALE_MAX_OUTPUT_PIXELS, billableDurationSeconds, sku, rateUsdPerMegapixelSecond, costUsd };
}

const seedance26 = new Set(['bytedance/seedance-2.6', 'bytedance/seedance-2.6-flash']);
const generatedSoundtrack = new Set(['meta/muse-video-2', 'black-forest-labs/flux-3-1-video']);

function requiresLiveGenerationQuote(model: VideoModelCapabilities, request: VideoRoutingRequest): boolean {
    if (!['GENERATE', 'FRAME_TO_VIDEO'].includes(request.operation ?? request.task)) return false;
    return seedance26.has(model.modelId) || generatedSoundtrack.has(model.modelId) ||
        (model.modelId === 'bytedance/seedance-2.5' && request.resolution === '1080p');
}

export function videoModelSupportsRequest(model: VideoModelCapabilities, request: VideoRoutingRequest): boolean {
    if (!model.available) return false;
    const operation = request.operation || request.task;
    if (requiresLiveGenerationQuote(model, request)) {
        if (request.audioPolicy === 'SILENT' && request.requiresAudio) return false;
        if (operation === 'FRAME_TO_VIDEO' && !request.requiresFirstFrame) return false;
        if (request.requiresLastFrame && !request.requiresFirstFrame) return false;
    }
    if (generatedSoundtrack.has(model.modelId) && (!request.requiresAudio || request.audioPolicy === 'SILENT')) return false;
    if (model.modelId === 'meta/muse-video-2' && (request.requiresFirstFrame || request.requiresLastFrame || operation !== 'GENERATE')) return false;
    if (model.modelId === 'black-forest-labs/flux-3-1-video' && (request.requiresLastFrame || request.hasAudioReference)) return false;
    if (operation !== 'LIP_SYNC' && (model.modelId === avatarIV.modelId || reviewedAvatar6(model.modelId))) return false;
    // The reviewed Seedance first/last-frame route is scoped to cartoon repair.
    // Existing text and reference-image generation keep their own capabilities.
    if (model.modelId === 'bytedance/seedance-2.5' && (operation === 'FRAME_TO_VIDEO' || request.requiresFirstFrame || request.requiresLastFrame)) {
        if (request.certifiedActionMotionRepair !== true || operation !== 'FRAME_TO_VIDEO' || !request.requiresFirstFrame || !request.requiresLastFrame || !model.reviewedOperations?.includes('FRAME_TO_VIDEO')) return false;
    }
    if (request.externalHumanPortraitAssetIds?.length && getReviewedVideoReferenceContract(model.modelId, model.canonicalSlug)?.humanPortraitPolicy?.mode === 'TRUSTED_PROVIDER_ASSET_REQUIRED') return false;
    const sourceEdit = isSourceVideoEdit(operation) && sourceEditModel(model.modelId);
    // Flags alone cannot certify a motion reference, its decoded source bounds,
    // full input billing, or a supplied-audio output-duration billing bound.
    if (operation === 'PERFORMANCE_TRANSFER' && (!model.supportsPerformanceTransfer || !quotePromptMotionTransfer(model,request,videoCatalogQuoteFingerprint(model))) || operation === 'LIP_SYNC' && (!model.supportsLipSync || !quoteSuppliedAudioAvatar(model, request)) || isSourceVideoEdit(operation) && !sourceEdit) return false;
    if (!Number.isFinite(request.durationSeconds) || (operation === 'LIP_SYNC' || operation === 'UPSCALE' || sourceEdit ? request.durationSeconds <= 0 : request.durationSeconds < 1)) return false;
    if (request.maximumCostUsd !== undefined && (!Number.isFinite(request.maximumCostUsd) || request.maximumCostUsd < 0)) return false;
    if (!(VIDEO_OPERATIONS as readonly string[]).includes(operation)) return false;
    // The portable API has no mask contract. Never silently drop a requested mask.
    if (request.requiresMask) return false;
    if (operation !== 'GENERATE' && operation !== 'FRAME_TO_VIDEO' && !model.reviewedOperations?.includes(operation)) return false;
    if (operation === 'GENERATE' && !model.supportsTextToVideo) return false;
    if (operation === 'FRAME_TO_VIDEO' && !model.supportsFirstFrame) return false;
    if (['EDIT', 'APPEARANCE_EDIT', 'OBJECT_REPLACE'].includes(operation) && (!model.supportsVideoEdit || !request.hasVideoReference)) return false;
    if (operation === 'EXTEND' && (!model.supportsVideoExtension || !request.previousJobId || request.previousModelId !== model.modelId)) return false;
    if (operation === 'UPSCALE' && (!model.supportsUpscale || !request.hasVideoReference || !quoteVideoUpscale(model, request))) return false;
    if (request.hasAudioReference && !model.supportsAudioReferences) return false;
    if (request.requiresSourceAudioPreservation && !model.supportsSourceAudioPreservation) return false;
    // Several endpoints give frame_images precedence and ignore all references.
    if ((request.requiresFirstFrame || request.requiresLastFrame) && (request.hasImageReferences || request.hasVideoReference || request.hasAudioReference) && (!model.supportsCombinedFrameReferences || !getReviewedVideoReferenceContract(model.modelId,model.canonicalSlug)?.combinedFrameReferences)) return false;
    if (request.hasImageReferences && !model.supportsImageReferences) return false;
    if ((request.hasImageReferences || request.hasAudioReference) && operation !== 'LIP_SYNC') {
        const contract = getReviewedVideoReferenceContract(model.modelId, model.canonicalSlug);
        if (!contract || contract.referenceDurations && !contract.referenceDurations.includes(request.durationSeconds)) return false;
        if (request.hasImageReferences && (contract.imageMode !== 'SUBJECT_GUIDANCE' || !Number.isSafeInteger(request.imageReferenceCount ?? 1) || (request.imageReferenceCount ?? 1) < 1 || (request.imageReferenceCount ?? 1) > contract.maxImageReferences)) return false;
        if (request.hasAudioReference && !contract.supportsAudioReferences) return false;
    }
    if (request.hasVideoReference && !model.supportsVideoReferences) return false;
    if (request.requiresFirstFrame && !model.supportsFirstFrame) return false;
    if (request.requiresLastFrame && !model.supportsLastFrame) return false;
    if (request.requiresAudio && !model.supportsAudio) return false;
    if (operation === 'UPSCALE') {
        // This operation inherits duration/framing from its single certified
        // source. Null generation catalog lists are not unsupported controls.
        if (request.resolution || request.requiresFirstFrame || request.requiresLastFrame || request.hasImageReferences || request.hasAudioReference || request.requiresAudio) return false;
    } else if (operation === 'LIP_SYNC') {
        // Avatar 6 inherits shape from the measured portrait, checked in its quote.
        if (request.resolution && !model.supportedResolutions.includes(request.resolution)) return false;
        if (!request.avatarPerformance && !model.supportedAspectRatios.includes(request.aspectRatio)) return false;
    } else if (sourceEdit) {
        if (!quoteVideoEdit(model, request)) return false;
    } else {
        if (!supportedVideoOperationDurations(model, operation).includes(request.durationSeconds)) return false;
        if (request.resolution && !model.supportedResolutions.includes(request.resolution)) return false;
        if (!model.supportedAspectRatios.includes(request.aspectRatio)) return false;
        const durationGrid=getReviewedVideoOutputGrid(model.modelId,model.canonicalSlug)?.durationsByResolution;
        if(durationGrid){const resolution=request.resolution??defaultResolution(model,request.aspectRatio);if(!resolution||!durationGrid[resolution]?.includes(request.durationSeconds))return false;}
    }
    const estimatedCostUsd = estimateVideoCost(model, request);
    if (estimatedCostUsd === undefined || !Number.isFinite(estimatedCostUsd) || estimatedCostUsd < 0) return false;
    if (request.maximumCostUsd !== undefined && estimatedCostUsd > request.maximumCostUsd) return false;
    return true;
}

/** Use a reviewed published grid, or an unambiguous exact nominal short edge.
 * Never choose a neighboring HEIGHT, or assume array order proves a label. */
export function resolveVideoOutputSize(model: Pick<VideoModelCapabilities, 'modelId' | 'canonicalSlug' | 'supportedSizes' | 'supportedResolutions' | 'supportedAspectRatios'>, aspectRatio: string, resolution?: string) {
    if (!model.supportedAspectRatios.includes(aspectRatio)) return undefined;
    const ratio = aspectRatio.split(':').map(Number);
    if (ratio.length !== 2 || ratio.some(value => !Number.isFinite(value) || value <= 0)) return undefined;
    const labels = model.supportedResolutions.map(label => {
        const match = /^(\d+)(p|k)$/i.exec(label);
        return match ? { label, rank: Number(match[1]) * (match[2].toLowerCase() === 'k' ? 1000 : 1) } : null;
    });
    if (!labels.length || labels.some(label => !label) || new Set(labels.map(label => label!.rank)).size !== labels.length) return undefined;
    const ordered = labels.filter((label): label is {label: string; rank: number} => label !== null).sort((a,b) => a.rank-b.rank);
    const selected = resolution === undefined ? ordered[0] : ordered.find(item => item.label.toLowerCase() === resolution.toLowerCase());
    if (!selected) return undefined;
    const reviewed = getReviewedVideoOutputGrid(model.modelId, model.canonicalSlug);
    if (reviewed) {
        const label=reviewed.sizes[selected.label]?.[reviewed.aspectRatios.indexOf(aspectRatio)];
        if (!label || !model.supportedSizes?.includes(label)) return undefined;
        const [width,height]=label.split('x').map(Number);
        return {width,height,resolution:selected.label};
    }
    const sizes = [...new Set(model.supportedSizes ?? [])].map(label => {
        const match = /^(\d+)x(\d+)$/i.exec(label);
        return match && Number(match[1]) > 0 && Number(match[2]) > 0 ? {width:Number(match[1]),height:Number(match[2])} : null;
    }).filter((size): size is {width:number;height:number} => size !== null)
        .filter(size => Math.abs(size.width / size.height - ratio[0] / ratio[1]) < .02)
        .sort((a,b) => a.width*a.height-b.width*b.height);
    const exact = sizes.filter(size => /^\d+p$/i.test(selected.label) && Math.min(size.width,size.height) === selected.rank);
    if (exact.length !== 1) return undefined;
    return {...exact[0],resolution:selected.label};
}

export function certifyNativeVideoOutput(model: VideoModelCapabilities, request: VideoRoutingRequest): NativeVideoOutputCertificate | undefined {
    const operation = request.operation || request.task;
    if ((!['GENERATE', 'FRAME_TO_VIDEO'].includes(operation) && !(operation === 'PERFORMANCE_TRANSFER' && quotePromptMotionTransfer(model,request,videoCatalogQuoteFingerprint(model)))) || !model.canonicalSlug) return undefined;
    const size = resolveVideoOutputSize(model, request.aspectRatio, request.resolution);
    if (!size) return undefined;
    return { version: 'NATIVE_VIDEO_OUTPUT_V1', modelId: model.modelId, canonicalSlug: model.canonicalSlug,
        catalogQuoteFingerprint: videoCatalogQuoteFingerprint(model), requestedAspectRatio: request.aspectRatio, ...size };
}

export function estimateVideoCost(model: VideoModelCapabilities, request: VideoRoutingRequest): number | undefined {
    if ((request.operation || request.task) === 'PERFORMANCE_TRANSFER') return quotePromptMotionTransfer(model,request,videoCatalogQuoteFingerprint(model))?.estimatedCostUsd;
    if ((request.operation || request.task) === 'LIP_SYNC') return quoteSuppliedAudioAvatar(model, request)?.costUsd;
    if ((request.operation || request.task) === 'UPSCALE') return quoteVideoUpscale(model, request)?.costUsd;
    if (sourceEditModel(model.modelId)) return quoteVideoEdit(model, request)?.costUsd;
    if ((request.operation || request.task) === 'EXTEND') {
        return quoteVideoContinuation(model, request)?.costUsd;
    }
    // Reference video can bill full input plus output duration and a separate
    // minimum-token floor. Only the measured source contracts above bound it;
    // a catalog video-input SKU or an output-only estimate is insufficient.
    if (request.hasVideoReference) return undefined;
    if (!model.supportedAspectRatios.includes(request.aspectRatio) || request.resolution && !model.supportedResolutions.some(resolution => resolution.toLowerCase() === request.resolution!.toLowerCase())) return undefined;
    const durationGrid=getReviewedVideoOutputGrid(model.modelId,model.canonicalSlug)?.durationsByResolution;
    if(durationGrid){const resolution=request.resolution??defaultResolution(model,request.aspectRatio);if(!resolution||!durationGrid[resolution]?.includes(request.durationSeconds))return undefined;}
    if (model.supportedSizes?.length && !resolveVideoOutputSize(model, request.aspectRatio, request.resolution)) return undefined;
    const skus = Object.entries(model.pricingSkus || {}).filter(([, value]) => Number.isFinite(value) && value >= 0);
    // https://openrouter.ai/api/v1/videos/models publishes dedicated SKUs for
    // these routes. An old estimate or generic per-second rate cannot price them.
    if (generatedSoundtrack.has(model.modelId)) {
        if (!request.requiresAudio || request.audioPolicy === 'SILENT') return undefined;
        const tier = (request.resolution ?? defaultResolution(model, request.aspectRatio))?.toLowerCase();
        if (model.provider !== 'openrouter' || !getReviewedVideoReferenceContract(model.modelId, model.canonicalSlug) ||
            !tier || !model.supportedDurations.includes(request.durationSeconds)) return undefined;
        const prices = model.pricingSkus ?? {};
        if (Object.values(prices).some(rate => !Number.isFinite(rate) || rate <= 0)) return undefined;
        if (model.modelId === 'meta/muse-video-2') {
            if (tier !== '720p' || request.requiresFirstFrame || request.requiresLastFrame ||
                Object.keys(prices).length !== 2 || !prices.video_input_seconds || !prices.video_output_seconds_720p) return undefined;
            // Video inputs need separately measured seconds and were rejected above.
            return request.durationSeconds * prices.video_output_seconds_720p;
        }
        if (request.hasAudioReference || request.requiresLastFrame ||
            Object.keys(prices).length !== 16 || Object.keys(prices).some(sku => !/^cents_per_second_(output|reference)_(high|low)_(720p|1080p|2k|4k)$/.test(sku))) return undefined;
        // FLUX 3.1 defaults to high quality. Reserve the reference tier even
        // for first-frame inputs to bound the full submission.
        const mode = request.hasImageReferences || request.requiresFirstFrame || request.task === 'FRAME_TO_VIDEO' ? 'reference' : 'output';
        const cents = prices[`cents_per_second_${mode}_high_${tier}`];
        return cents > 0 ? cents * request.durationSeconds / 100 : undefined;
    }
    const seed26 = seedance26.has(model.modelId);
    const seedHD = model.modelId === 'bytedance/seedance-2.5' && request.resolution?.toLowerCase() === '1080p';
    if (seed26 || seedHD) {
        if (model.provider !== 'openrouter' || !getReviewedVideoOutputGrid(model.modelId, model.canonicalSlug) ||
            !model.supportedSizes?.length || !model.supportedDurations.includes(request.durationSeconds) ||
            !skus.length || skus.length !== Object.keys(model.pricingSkus ?? {}).length ||
            skus.some(([key, price]) => price <= 0 || !/^video_tokens(?:_without_audio|(?:_(?:1080p|4k))?(?:_with_video_input)?)$/.test(key))) return undefined;
    }
    const resolution = request.resolution?.toLowerCase();
    const taskPrefix = request.task === 'FRAME_TO_VIDEO' ? 'image_to_video_' : request.task === 'GENERATE' ? 'text_to_video_' : '';
    const audioMarker = request.requiresAudio ? 'with_audio' : 'without_audio';
    const find = (keys: string[]) => {
        for (const key of keys) {
            const match = skus.find(([sku]) => sku.toLowerCase() === key.toLowerCase());
            if (match) return { key: match[0], value: match[1] };
        }
        return undefined;
    };

    // OpenRouter's live video catalog has several valid SKU conventions. Prefer
    // the task, audio, and resolution-specific rate, then use the documented
    // generic per-second rate when the catalog only exposes one.
    const rate = find([
        ...(resolution ? [
            `${taskPrefix}duration_seconds_${resolution}`,
            `duration_seconds_${audioMarker}_${resolution}`,
            `duration_seconds_${resolution}_${audioMarker}`,
            `duration_seconds_${resolution}`,
            `per-video-second-${resolution}`,
            `cents_per_video_output_second_${resolution}`,
            `cents_per_second_output_${resolution}`,
        ] : []),
        ...(request.requiresAudio ? [`${taskPrefix}duration_seconds_with_audio`, 'duration_seconds_with_audio'] : []),
        ...(request.requiresAudio ? [] : [`${taskPrefix}duration_seconds_without_audio`, 'duration_seconds_without_audio']),
        `${taskPrefix}duration_seconds`,
        'duration_seconds',
        ...(resolution ? [`per-video-second-${resolution}`] : []),
        'per-video-second',
        ...(resolution ? [`cents_per_video_output_second_${resolution}`, `cents_per_second_output_${resolution}`] : []),
        'cents_per_video_output_second',
        'cents_per_second_output',
    ]);

    let videoCost: number | undefined;
    if (rate) {
        const centsSku = rate.key.toLowerCase().startsWith('cents_');
        videoCost = rate.value * request.durationSeconds / (centsSku ? 100 : 1);
    } else {
        // Token-priced models publish output sizes; OpenRouter documents video
        // tokens as (width × height × seconds × 24 fps) / 1024.
        const selectedSize = resolveVideoOutputSize(model, request.aspectRatio, request.resolution);
        const tier = selectedSize?.resolution.toLowerCase();
        // Both audio choices share the published per-resolution rate. Never
        // fall back to a base 720p price when the higher tier is missing.
        const highTier = model.modelId.startsWith('bytedance/seedance-') && (tier === '1080p' || tier === '4k');
        const tokenPrice = highTier ? find([`video_tokens_${tier}`]) : find(request.requiresAudio
            ? ['video_tokens', 'video_tokens_with_audio', 'per-video-token']
            : ['video_tokens_without_audio', 'video_tokens', 'per-video-token']);
        if ((seed26 || highTier) && (!tokenPrice || tokenPrice.value <= 0 || !selectedSize)) return undefined;
        if (tokenPrice && model.supportedSizes?.length) {
            if (!selectedSize) return undefined;
            const videoTokens = (selectedSize.width * selectedSize.height * request.durationSeconds * 24) / 1024;
            videoCost = tokenPrice.value * videoTokens;
        } else {
            videoCost = model.estimatedCostPerSecond === undefined ? undefined : model.estimatedCostPerSecond * request.durationSeconds;
        }
    }
    if (videoCost === undefined) return undefined;

    const referenceCount = Math.max(0, Math.floor(request.imageReferenceCount ?? (request.hasImageReferences ? 1 : 0)));
    const imageKeys = ['cents_per_image_input', 'reference_images', 'image_input'];
    // Unknown reference-input units cannot be bounded from an output-only
    // duration. Audio duration/token billing needs a separate measured route.
    if (referenceCount && skus.some(([key, value]) => value > 0 && /image/i.test(key) && !imageKeys.includes(key.toLowerCase()) && !/^image_to_video_duration_seconds(?:_(?:\d+p|\d+k|with_audio|without_audio))?$/i.test(key))) return undefined;
    const knownOutputAudioUnit=/^(?:video_tokens_(?:with|without)_audio|(?:(?:text|image)_to_video_)?duration_seconds_(?:(?:with|without)_audio(?:_(?:\d+p|\d+k))?|(?:\d+p|\d+k)_(?:with|without)_audio))$/i;
    if ((request.hasAudioReference || request.requiresAudio) && skus.some(([key,value]) => value > 0 && /audio/i.test(key) && !knownOutputAudioUnit.test(key))) return undefined;
    const imageRates = skus.filter(([key]) => imageKeys.includes(key.toLowerCase())).map(([key,value]) => value/(key.toLowerCase().startsWith('cents_')?100:1));
    if (referenceCount && imageRates.length) videoCost += imageRates.reduce((sum,rate)=>sum+rate,0) * referenceCount;
    return videoCost;
}

function nominalShortEdge(resolution?: string): number {
    const label = resolution?.toLowerCase();
    if (label === '2k') return 1440;
    if (label === '4k') return 2160;
    return label && /^\d+p$/.test(label) ? Number.parseInt(label, 10) : 0;
}

function defaultResolution(model: VideoModelCapabilities, aspectRatio: string): string | undefined {
    if (model.supportedSizes?.length) return resolveVideoOutputSize(model, aspectRatio)?.resolution;
    const requestedRatio = aspectRatio.split(':').map(Number);
    if (requestedRatio.length !== 2 || requestedRatio.some((value) => !Number.isFinite(value) || value <= 0)) return undefined;
    // A bare parseInt would rank 2K below 720p, unexpectedly charging a
    // high-resolution rate for a preview on models without an exact size grid.
    return model.supportedResolutions.filter(label => nominalShortEdge(label) > 0)
        .sort((a, b) => nominalShortEdge(a) - nominalShortEdge(b))[0];
}

export class VideoRouteCapError extends Error {
    constructor() {
        super('The highest-ranked compatible video model exceeds the spending cap. Review the shot estimate or select another finish before proceeding.');
    }
}

/** Use the finish target for new footage. Never change a user-specified
 * resolution or infer dimensions for a source-dependent operation. */
function routeResolution(model: VideoModelCapabilities, request: VideoRoutingRequest): string | undefined {
    const operation = request.operation || request.task;
    if (operation === 'LIP_SYNC' && request.avatarPerformance) return request.resolution ?? request.avatarPerformance.resolution;
    if (request.resolution || operation === 'UPSCALE' || sourceEditModel(model.modelId)) return request.resolution;
    if (request.qualityTier !== 'ECONOMY' && (operation === 'GENERATE' || operation === 'FRAME_TO_VIDEO')) {
        const targets = request.qualityTier === 'PREMIUM' ? ['1080p', '720p'] : ['720p'];
        const grid = getReviewedVideoOutputGrid(model.modelId, model.canonicalSlug)?.durationsByResolution;
        for (const target of targets) {
            if (!model.supportedResolutions.includes(target)) continue;
            if (grid && !grid[target]?.includes(request.durationSeconds)) continue;
            if (!model.supportedSizes?.length || resolveVideoOutputSize(model, request.aspectRatio, target)) return target;
        }
    }
    return defaultResolution(model, request.aspectRatio);
}

export function selectVideoRoute(
    request: VideoRoutingRequest,
    models: readonly VideoModelCapabilities[],
    policy?: VideoRoutePolicy,
): VideoRouteSelection {
    const path = policy?.path || defaultVideoProductionPath(request.videoType);
    if (path === 'MOTION_GRAPHICS') {
        return { provider: 'internal', modelId: 'renderer/motion-graphics', path, routeReason: 'This style is built from deterministic motion-graphics templates.' };
    }

    const preferred = policy?.preferredModelIds || [];
    const maximumCostUsd = policy?.maxCostUsd === undefined ? request.maximumCostUsd
        : request.maximumCostUsd === undefined ? policy.maxCostUsd : Math.min(policy.maxCostUsd, request.maximumCostUsd);
    const checkedRequest = { ...request, maximumCostUsd };
    if (request.qualityTier === 'PREMIUM' && preferred.length === 0) throw new Error('An administrator must set a preferred premium model before premium video generation is available.');
    if (request.qualityTier === 'PREMIUM' && maximumCostUsd === undefined) throw new Error('An administrator must set a premium spending cap before premium video generation is available.');
    // Capability and continuity constraints are absolute. A spending cap can
    // stop the top route, but must never buy a different performance instead.
    const requests = models.map(model => ({
        model,
        request: { ...checkedRequest, resolution: routeResolution(model, checkedRequest), maximumCostUsd: undefined },
    }));
    const capable = requests.filter(({ model, request: candidate }) => videoModelSupportsRequest(model, candidate));
    if (!capable.length && request.externalHumanPortraitAssetIds?.length && requests.some(({model, request: candidate}) => videoModelSupportsRequest(model, {...candidate, externalHumanPortraitAssetIds: []}))) throw new Error('RECIPE_HUMAN_REFERENCE_ROUTE_UNAVAILABLE');
    if (!capable.length) throw new Error('No available video model supports all requested video controls and limits.');

    const eligible = request.qualityTier === 'PREMIUM'
        ? capable.filter(({ model }) => preferred.includes(model.modelId)) : capable;
    if (!eligible.length) throw new Error('No administrator-approved premium model supports all requested controls.');

    // A studio can rank its own takes for each genre and finish. Otherwise use
    // the qualified release order. An unranked model cannot win on price alone
    // over a preferred model or a verifiable higher-resolution native output.
    const profile = getModelForCapability(request.qualityTier === 'ECONOMY' ? 'VIDEO_PREVIEW' : 'VIDEO_FINAL');
    const order = [...new Set([...preferred, profile.id, ...(profile.fallbackIds || [])])];
    const ranked = eligible.map(({ model, request: candidate }) => {
        const position = order.indexOf(model.modelId);
        const output = certifyNativeVideoOutput(model, candidate);
        const shortEdge = output ? Math.min(output.width, output.height)
            : nominalShortEdge(candidate.resolution);
        return {
            model, candidate, output, shortEdge,
            rank: position < 0 ? order.length : position,
            cost: estimateVideoCost(model, candidate)!,
        };
    });
    ranked.sort((a, b) => a.rank - b.rank
        || b.shortEdge - a.shortEdge
        || Number(Boolean(b.output)) - Number(Boolean(a.output))
        || a.cost - b.cost
        || (a.model.modelId < b.model.modelId ? -1 : a.model.modelId > b.model.modelId ? 1 : 0));
    const { model: selected, candidate: selectedRequest, rank, cost, output: expectedNativeOutput } = ranked[0];
    if (maximumCostUsd !== undefined && (!Number.isFinite(maximumCostUsd) || cost > maximumCostUsd)) throw new VideoRouteCapError();
    const preference = preferred.includes(selected.modelId) ? 'studio quality ranking'
        : rank < order.length ? 'configured finish preference' : 'compatible output quality, with cost breaking ties';
    return {
        provider: selected.provider,
        modelId: selected.modelId,
        path,
        routeReason: (selectedRequest.operation || selectedRequest.task) === 'PERFORMANCE_TRANSFER' ? `Selected by ${preference}; prompt-led source-motion guidance requires output review and does not guarantee frame-exact transfer or original voice.` : `Selected by ${preference}; required controls are supported.`,
        estimatedCostUsd: cost,
        resolution: selectedRequest.resolution,
        policyVersion: policy?.updatedAt,
        ...(selectedRequest.hasImageReferences || selectedRequest.hasAudioReference ? {referenceContract:getReviewedVideoReferenceContract(selected.modelId,selected.canonicalSlug)} : {}),
        ...(expectedNativeOutput ? {expectedNativeOutput} : {}),
        ...(requiresLiveGenerationQuote(selected, selectedRequest) ? {generationQuoteFingerprint: videoCatalogQuoteFingerprint(selected)} : {}),
        ...(selectedRequest.operation === 'UPSCALE' ? { upscaleQuote: quoteVideoUpscale(selected, selectedRequest) } : {}),
        ...(sourceEditModel(selected.modelId) ? { editQuote: quoteVideoEdit(selected, selectedRequest) } : {}),
        ...((selectedRequest.operation || selectedRequest.task) === 'EXTEND' ? { continuationQuote: quoteVideoContinuation(selected, selectedRequest) } : {}),
        ...((selectedRequest.operation || selectedRequest.task) === 'LIP_SYNC' ? { lipSyncQuote: quoteSuppliedAudioAvatar(selected, selectedRequest) } : {}),
        ...((selectedRequest.operation || selectedRequest.task) === 'PERFORMANCE_TRANSFER' ? { motionQuote: quotePromptMotionTransfer(selected, selectedRequest,videoCatalogQuoteFingerprint(selected)) } : {}),
    };
}
