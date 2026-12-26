/**
 * The only place where OpenRouter model identifiers are configured.
 *
 * Callers select a capability. They never need to know which provider model
 * currently fulfils it. Deployments can pin a model with the environment
 * variables below without changing application code.
 */
// Maintained by the measured-model release workflow.
const releasedPins: Record<string, { previous: string; model: string }> = {};


import type { AIProvider, CapabilityId } from './types';

export type AICapability =
    | 'AI_BRAIN'
    | 'IMAGE_ENGINE'
    | 'VIDEO_ENGINE'
    | 'VALIDATOR_ENGINE'
    | 'STRUCTURED_PLANNING'
    | 'VALIDATION';

/** Product-facing capability names. Provider and model IDs stay hidden. */
export type LogicalCapabilityId =
    | 'planner'
    | 'writer'
    | 'director'
    | 'orchestrator'
    | 'validator'
    | 'vision_qc'
    | 'video_preview'
    | 'video_final'
    | 'tts'
    | 'stt'
    | 'image'
    | 'music'
    | 'sfx';

export type ExecutionProfile =
    | 'FAST_SOCIAL'
    | 'COMMERCIAL'
    | 'CINEMATIC'
    | 'PREMIUM';

export interface AIModelConfig {
    id: string;
    provider: AIProvider;
    capability: CapabilityId;
    contextWindow: number;
    description: string;
    costTier: 'low' | 'standard' | 'premium';
    inputModalities: readonly string[];
    outputModalities: readonly string[];
    maxTokens?: number;
    /** Models to try after this configured model on a transient failure. */
    fallbackIds?: readonly string[];
    /** Media capabilities may choose a verified catalog model for this entry. */
    selectFromCatalog?: boolean;
}

/** Endpoint semantics reviewed against primary documentation, independently
 * of a catalog saying only that a model accepts images. Admin preferences
 * cannot turn an initial-frame input into subject/identity conditioning. */
export interface VideoReferenceContract {
    version: 'VIDEO_REFERENCE_SEMANTICS_V1';
    modelId: string;
    canonicalSlug: string;
    imageMode: 'SUBJECT_GUIDANCE' | 'FRAME_ONLY';
    maxImageReferences: number;
    referenceDurations?: readonly number[];
    /** Direct external photoreal human references are not a supported input. */
    humanPortraitPolicy?: { mode: 'TRUSTED_PROVIDER_ASSET_REQUIRED'; documentationUrl: string };
    supportsAudioReferences: boolean;
    combinedFrameReferences: boolean;
    documentationUrl: string;
    reviewedOn: string;
}
const VIDEO_REFERENCE_CONTRACTS: readonly VideoReferenceContract[] = [
    { version: 'VIDEO_REFERENCE_SEMANTICS_V1', modelId: 'bytedance/seedance-2.5', canonicalSlug: 'bytedance/seedance-2.5-20260807', imageMode: 'SUBJECT_GUIDANCE', maxImageReferences: 30, humanPortraitPolicy: { mode: 'TRUSTED_PROVIDER_ASSET_REQUIRED', documentationUrl: 'https://docs.byteplus.com/en/docs/modelark/seedance-portrait-asset-guide' }, supportsAudioReferences: true, combinedFrameReferences: false, documentationUrl: 'https://openrouter.ai/blog/insights/seedance-2-5-review/', reviewedOn: '2026-11-05' },
    ...([
        ['bytedance/seedance-2.6', '20261218', 30],
        ['bytedance/seedance-2.6-flash', '20261222', 10],
    ] as const).map(([modelId, version, maxImageReferences]): VideoReferenceContract => ({
        version: 'VIDEO_REFERENCE_SEMANTICS_V1', modelId, canonicalSlug: modelId + '-' + version,
        imageMode: 'SUBJECT_GUIDANCE', maxImageReferences, supportsAudioReferences: true, combinedFrameReferences: false,
        humanPortraitPolicy: { mode: 'TRUSTED_PROVIDER_ASSET_REQUIRED', documentationUrl: 'https://docs.byteplus.com/en/docs/modelark/seedance-portrait-asset-guide' },
        documentationUrl: 'https://docs.byteplus.com/en/docs/modelark/seedance-2-6', reviewedOn: '2026-12-26',
    })),
    { version: 'VIDEO_REFERENCE_SEMANTICS_V1', modelId: 'meta/muse-video-2', canonicalSlug: 'meta/muse-video-2-20261216',
        imageMode: 'SUBJECT_GUIDANCE', maxImageReferences: 20, supportsAudioReferences: true, combinedFrameReferences: false,
        documentationUrl: 'https://openrouter.ai/meta/muse-video-2', reviewedOn: '2026-12-26' },
    { version: 'VIDEO_REFERENCE_SEMANTICS_V1', modelId: 'black-forest-labs/flux-3-1-video', canonicalSlug: 'black-forest-labs/flux-3-1-video-20261209',
        imageMode: 'SUBJECT_GUIDANCE', maxImageReferences: 8, supportsAudioReferences: false, combinedFrameReferences: false,
        documentationUrl: 'https://openrouter.ai/black-forest-labs/flux-3-1-video', reviewedOn: '2026-12-26' },
    { version: 'VIDEO_REFERENCE_SEMANTICS_V1', modelId: 'google/veo-3.1', canonicalSlug: 'google/veo-3.1-20260320', imageMode: 'SUBJECT_GUIDANCE', maxImageReferences: 3, referenceDurations: [8], supportsAudioReferences: false, combinedFrameReferences: false, documentationUrl: 'https://ai.google.dev/gemini-api/docs/veo', reviewedOn: '2026-11-05' },
    { version: 'VIDEO_REFERENCE_SEMANTICS_V1', modelId: 'google/veo-3.1-fast', canonicalSlug: 'google/veo-3.1-fast-20260320', imageMode: 'SUBJECT_GUIDANCE', maxImageReferences: 3, referenceDurations: [8], supportsAudioReferences: false, combinedFrameReferences: false, documentationUrl: 'https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/video/generate-videos-from-references', reviewedOn: '2026-11-11' },
    { version: 'VIDEO_REFERENCE_SEMANTICS_V1', modelId: 'google/veo-3.1-lite', canonicalSlug: 'google/veo-3.1-lite-20260331', imageMode: 'FRAME_ONLY', maxImageReferences: 0, supportsAudioReferences: false, combinedFrameReferences: false, documentationUrl: 'https://ai.google.dev/gemini-api/docs/veo', reviewedOn: '2026-11-05' },
];
export function getReviewedVideoReferenceContract(modelId: string, canonicalSlug?: string): VideoReferenceContract | undefined {
    return VIDEO_REFERENCE_CONTRACTS.find(contract => contract.modelId === modelId && contract.canonicalSlug === canonicalSlug);
}

/** Exact published resolution groups. These are not inferred by nearest size:
 * e.g. Seedance's nominal720p square is960x960, not720x720. */
const seedAspectRatios = ['16:9','4:3','1:1','3:4','9:16','21:9'];
const seedHDSizes = {
    '720p': ['1280x720','1112x834','960x960','834x1112','720x1280','1470x630'],
    '1080p': ['1920x1080','1440x1080','1080x1080','1080x1440','1080x1920','2520x1080'],
};
const VIDEO_OUTPUT_GRIDS: Readonly<Record<string, {canonicalSlug: string; aspectRatios: readonly string[]; sizes: Readonly<Record<string, readonly string[]>>; durationsByResolution?: Readonly<Record<string, readonly number[]>>}>> = {
    'bytedance/seedance-2.5': { canonicalSlug:'bytedance/seedance-2.5-20260807', aspectRatios:seedAspectRatios, sizes:{
        '480p':['854x480','752x560','640x640','560x752','480x854','992x432'],
        ...seedHDSizes,
    } },
    'bytedance/seedance-2.6-flash': { canonicalSlug: 'bytedance/seedance-2.6-flash-20261222', aspectRatios: seedAspectRatios, sizes: seedHDSizes },
    'bytedance/seedance-2.6': { canonicalSlug: 'bytedance/seedance-2.6-20261218', aspectRatios: seedAspectRatios, sizes: {
        ...seedHDSizes,
        '4K': ['3840x2160','2880x2160','2160x2160','2160x2880','2160x3840','5040x2160'],
    } },
    'google/veo-3.1-lite': {canonicalSlug:'google/veo-3.1-lite-20260331',aspectRatios:['16:9','9:16'],durationsByResolution:{'720p':[4,6,8],'1080p':[8]},sizes:{'720p':['1280x720','720x1280'],'1080p':['1920x1080','1080x1920']}},
    'google/veo-3.1': {canonicalSlug:'google/veo-3.1-20260320',aspectRatios:['16:9','9:16'],durationsByResolution:{'720p':[4,6,8],'1080p':[8],'4K':[8]},sizes:{'720p':['1280x720','720x1280'],'1080p':['1920x1080','1080x1920'],'4K':['3840x2160','2160x3840']}},
    // Vertex's exact reference contract includes Fast at720p/1080p. Its4K
    // reference option is explicitly full Veo only; an aggregate catalog list
    // or administrator flag cannot widen that reviewed capability.
    'google/veo-3.1-fast': {canonicalSlug:'google/veo-3.1-fast-20260320',aspectRatios:['16:9','9:16'],durationsByResolution:{'720p':[4,6,8],'1080p':[8]},sizes:{'720p':['1280x720','720x1280'],'1080p':['1920x1080','1080x1920']}},
};
export function getReviewedVideoOutputGrid(modelId: string, canonicalSlug?: string) {
    const grid=VIDEO_OUTPUT_GRIDS[modelId];
    return grid?.canonicalSlug===canonicalSlug ? grid : undefined;
}

// These IDs were the previous deployment defaults. Keep them here so an old
// Vercel/Coolify environment variable cannot silently put production back on
// the retired routing set after this registry is updated.
const RETIRED_MODEL_IDS = new Set([
    'google/gemini-2.5-flash',
    'google/gemini-2.5-flash-lite',
    'openai/gpt-4o-mini',
    'openai/sora-2-pro', // Absent from the dedicated video catalog.
    'google/veo-3.1-fast',
    'bytedance/seedance-2.0-fast',
]);

const retiredVideoRoutes = new Set(['kwaivgi/kling-v3.0-pro', 'kwaivgi/kling-v3.0-std']);
export function videoModelEnabled(modelId: string): boolean {
    return !retiredVideoRoutes.has(modelId.trim()) && !/^(?:google(?:-vertex)?\/)?veo(?:[-_.:/\d]|$)/i.test(modelId.trim());
}

function configuredModel(name: string, fallback: string): string {
    // A release can supply the pin manifest emitted by the benchmark comparison.
    // A stale comparison cannot supersede a newly configured baseline.
    const shipped = releasedPins[name];
    let evaluated = shipped?.previous === fallback ? shipped.model : undefined;
    const evidence = process.env.FINALFRAME_QUALIFIED_MODEL_PINS;
    if (evidence) {
        try {
            const pin = JSON.parse(evidence)?.[name];
            if (pin?.previous === (evaluated || fallback) && typeof pin.model === 'string') evaluated = pin.model;
        } catch { /* Keep the existing baseline if release metadata is incomplete. */ }
    }
    const value = process.env[name]?.trim() || evaluated;
    // OpenRouter's auto router cannot guarantee strict structured output and
    // must never be used for a capability that declares a schema.
    return value && !isUnsafeAutoModel(value) && !RETIRED_MODEL_IDS.has(value) && videoModelEnabled(value) ? value : fallback;
}

function configuredFallbacks(name: string, defaults: readonly string[] = []): string[] {
    const configured = (process.env[name] || '')
        .split(',')
        .map((value) => value.trim())
        .filter((value) => value && !isUnsafeAutoModel(value) && !RETIRED_MODEL_IDS.has(value) && videoModelEnabled(value));
    return configured.length ? configured : [...defaults];
}

function isUnsafeAutoModel(value: string): boolean {
    return value === 'auto' || value === 'openrouter/auto' || value === 'openrouter/auto-beta';
}

export const NANO_BANANA_3 = 'google/gemini-nano-banana-3';
const mainImageModel = configuredModel('OPENROUTER_IMAGE_MODEL', NANO_BANANA_3);
const imageFallbacks = configuredFallbacks('OPENROUTER_IMAGE_FALLBACK_MODELS', ['openai/gpt-image-2.6-sunburst', 'openai/gpt-image-2.6-flare', 'black-forest-labs/flux-3-1-image', 'sourceful/riverflow-v2.7-pro', 'openai/gpt-image-2']);

/**
 * Capability model registry. Keep all model IDs, including fallback IDs,
 * inside this module.
 */
export const MODEL_REGISTRY: Record<CapabilityId, AIModelConfig> = {
    AI_BRAIN: {
        id: configuredModel('OPENROUTER_AI_BRAIN_MODEL', 'openai/gpt-6.2-astra-pro'),
        provider: 'openrouter',
        capability: 'AI_BRAIN',
        contextWindow: 1050000,
        description: 'General-purpose reasoning, planning and scripting',
        costTier: 'premium', inputModalities: ['text', 'image', 'file'], outputModalities: ['text'],
        fallbackIds: configuredFallbacks('OPENROUTER_AI_BRAIN_FALLBACK_MODELS', ['openai/gpt-6.3-astra', 'anthropic/claude-opus-5.6', 'openai/gpt-6.2-astra', 'google/gemini-3.8-flash']),
    },
    IMAGE_ENGINE: {
        id: mainImageModel,
        provider: 'openrouter',
        capability: 'IMAGE_ENGINE',
        contextWindow: 131072,
        description: 'Image understanding and image-generation routing',
        costTier: 'standard', inputModalities: ['text', 'image'], outputModalities: ['image', 'text'],
        fallbackIds: imageFallbacks,
        selectFromCatalog: false,
    },
    VIDEO_ENGINE: {
        // Full Seedance is the general final-video preference. Project policies
        // and reviewed endpoint controls govern each individual operation.
        id: configuredModel('OPENROUTER_VIDEO_MODEL', 'bytedance/seedance-2.5'),
        provider: 'openrouter',
        capability: 'VIDEO_ENGINE',
        contextWindow: 128000,
        description: 'Asynchronous video-generation routing',
        costTier: 'standard', inputModalities: ['text', 'image', 'video'], outputModalities: ['video'],
        fallbackIds: configuredFallbacks('OPENROUTER_VIDEO_FALLBACK_MODELS', ['bytedance/seedance-2.6']),
        selectFromCatalog: false,
    },
    VIDEO_PREVIEW: {
        id: configuredModel('OPENROUTER_VIDEO_PREVIEW_MODEL', 'bytedance/seedance-2.0-mini'),
        provider: 'openrouter',
        capability: 'VIDEO_PREVIEW',
        contextWindow: 128000,
        description: 'Fast, low-cost preview video generation',
        costTier: 'standard', inputModalities: ['text', 'image', 'video'], outputModalities: ['video'],
        fallbackIds: configuredFallbacks('OPENROUTER_VIDEO_PREVIEW_FALLBACK_MODELS', ['bytedance/seedance-2.6-flash']),
        selectFromCatalog: false,
    },
    VIDEO_FINAL: {
        id: configuredModel('OPENROUTER_VIDEO_FINAL_MODEL', configuredModel('OPENROUTER_VIDEO_MODEL', 'bytedance/seedance-2.5')),
        provider: 'openrouter',
        capability: 'VIDEO_FINAL',
        contextWindow: 128000,
        description: 'High-quality final video generation',
        costTier: 'premium', inputModalities: ['text', 'image', 'video'], outputModalities: ['video'],
        fallbackIds: configuredFallbacks('OPENROUTER_VIDEO_FINAL_FALLBACK_MODELS', ['bytedance/seedance-2.6']),
        selectFromCatalog: false,
    },
    VALIDATOR_ENGINE: {
        id: configuredModel('OPENROUTER_VALIDATOR_MODEL', 'google/gemini-4-carbon'),
        provider: 'openrouter',
        capability: 'VALIDATOR_ENGINE',
        contextWindow: 1000000,
        description: 'Structured validation and quality gates',
        costTier: 'standard', inputModalities: ['text', 'image', 'audio', 'video', 'file'], outputModalities: ['text'],
        fallbackIds: configuredFallbacks('OPENROUTER_VALIDATOR_FALLBACK_MODELS', ['google/gemini-helium', 'google/gemini-3.8-flash']),
    },
    STRUCTURED_PLANNING: {
        // The planner verifies structured output and current pricing before reserving;
        // every fallback also advertises structured_outputs in OpenRouter's
        // live model catalog.
        id: configuredModel('OPENROUTER_PLANNER_MODEL', 'openai/gpt-6.2-astra-pro'),
        provider: 'openrouter',
        capability: 'STRUCTURED_PLANNING',
        contextWindow: 1050000,
        description: 'Strict structured production planning',
        costTier: 'premium', inputModalities: ['text', 'image', 'file'], outputModalities: ['text'],
        fallbackIds: configuredFallbacks('OPENROUTER_PLANNER_FALLBACK_MODELS', ['openai/gpt-6.3-astra', 'anthropic/claude-opus-5.6', 'openai/gpt-6.2-astra', 'anthropic/claude-fable-5.2', 'google/gemini-3.8-flash']),
    },
    VALIDATION: {
        id: configuredModel('OPENROUTER_VALIDATION_MODEL', configuredModel('OPENROUTER_VALIDATOR_MODEL', 'google/gemini-4-carbon')),
        provider: 'openrouter',
        capability: 'VALIDATION',
        contextWindow: 1000000,
        description: 'Strict multimodal and production quality validation',
        costTier: 'standard', inputModalities: ['text', 'image', 'audio', 'video', 'file'], outputModalities: ['text'],
        fallbackIds: configuredFallbacks('OPENROUTER_VALIDATION_FALLBACK_MODELS', ['google/gemini-helium', 'google/gemini-3.8-flash']),
    },
    IMAGE_GENERATION: {
        id: mainImageModel,
        provider: 'openrouter',
        capability: 'IMAGE_GENERATION',
        contextWindow: 131072,
        description: 'Image generation',
        costTier: 'standard', inputModalities: ['text', 'image'], outputModalities: ['image'],
        fallbackIds: imageFallbacks,
        selectFromCatalog: false,
    },
    VIDEO_GENERATION: {
        id: configuredModel('OPENROUTER_VIDEO_MODEL', 'bytedance/seedance-2.5'),
        provider: 'openrouter',
        capability: 'VIDEO_GENERATION',
        contextWindow: 128000,
        description: 'Video generation',
        costTier: 'standard', inputModalities: ['text', 'image', 'video'], outputModalities: ['video'],
        fallbackIds: configuredFallbacks('OPENROUTER_VIDEO_FALLBACK_MODELS', ['bytedance/seedance-2.6']),
        selectFromCatalog: false,
    },
    TEXT_TO_SPEECH: {
        id: configuredModel('OPENROUTER_TTS_MODEL', 'google/gemini-3.8-flash-tts'),
        provider: 'openrouter',
        capability: 'TEXT_TO_SPEECH',
        contextWindow: 32768,
        description: 'Text-to-speech generation',
        costTier: 'standard', inputModalities: ['text'], outputModalities: ['audio'],
        fallbackIds: configuredFallbacks('OPENROUTER_TTS_FALLBACK_MODELS', ['x-ai/grok-voice-tts-1.0', 'microsoft/mai-voice-2']),
        selectFromCatalog: false,
    },
    SFX_GENERATION: {id:configuredModel('OPENROUTER_SFX_MODEL','bytedance-seed/seed-audio-1-0'),provider:'openrouter',capability:'SFX_GENERATION',contextWindow:0,description:'Reviewed variable-length sound-effect generation',costTier:'low',inputModalities:['text'],outputModalities:['audio'],fallbackIds:[],selectFromCatalog:false},
    MUSIC_GENERATION: {id:configuredModel('OPENROUTER_MUSIC_MODEL','google/lyria-3-clip-preview'),provider:'openrouter',capability:'MUSIC_GENERATION',contextWindow:1048576,description:'Reviewed thirty-second music generation',costTier:'low',inputModalities:['text'],outputModalities:['audio','text'],fallbackIds:[],selectFromCatalog:false},
    TRANSCRIPTION: {
        id: configuredModel('OPENROUTER_TRANSCRIPTION_MODEL', 'openai/gpt-transcribe'),
        provider: 'openrouter',
        capability: 'TRANSCRIPTION',
        contextWindow: 32000,
        description: 'Audio transcription',
        costTier: 'low', inputModalities: ['audio'], outputModalities: ['transcription'],
        fallbackIds: configuredFallbacks('OPENROUTER_TRANSCRIPTION_FALLBACK_MODELS', ['elevenlabs/scribe-v3', 'mistralai/voxtral-small-transcribe-3-1', 'microsoft/mai-transcribe-2', 'x-ai/grok-stt-2.0', 'deepgram/nova-3']),
        selectFromCatalog: false,
    },
};

export interface LogicalCapabilityConfig {
    key: LogicalCapabilityId;
    resolvesTo: CapabilityId;
    model: AIModelConfig;
}

const logicalCapability = (key: LogicalCapabilityId, resolvesTo: CapabilityId): LogicalCapabilityConfig => ({
    key,
    resolvesTo,
    model: MODEL_REGISTRY[resolvesTo],
});

/** One stable vocabulary for product workflows and operational reporting. */
export const LOGICAL_CAPABILITY_REGISTRY: Record<LogicalCapabilityId, LogicalCapabilityConfig> = {
    planner: logicalCapability('planner', 'STRUCTURED_PLANNING'),
    writer: logicalCapability('writer', 'AI_BRAIN'),
    director: logicalCapability('director', 'STRUCTURED_PLANNING'),
    orchestrator: logicalCapability('orchestrator', 'AI_BRAIN'),
    validator: logicalCapability('validator', 'VALIDATOR_ENGINE'),
    vision_qc: logicalCapability('vision_qc', 'VALIDATION'),
    video_preview: logicalCapability('video_preview', 'VIDEO_PREVIEW'),
    video_final: logicalCapability('video_final', 'VIDEO_FINAL'),
    tts: logicalCapability('tts', 'TEXT_TO_SPEECH'),
    stt: logicalCapability('stt', 'TRANSCRIPTION'),
    image: logicalCapability('image', 'IMAGE_GENERATION'),
    music:logicalCapability('music','MUSIC_GENERATION'),
    sfx:logicalCapability('sfx','SFX_GENERATION'),
};

export function getModelForCapability(capability: CapabilityId): AIModelConfig {
    const config = MODEL_REGISTRY[capability];
    if (!config) {
        throw new Error(`No model is assigned for capability: ${capability}`);
    }
    return config;
}

export function getFallbackModelsForCapability(capability: CapabilityId): readonly string[] {
    return getModelForCapability(capability).fallbackIds || [];
}

export function getModelForLogicalCapability(capability: LogicalCapabilityId): AIModelConfig {
    const config = LOGICAL_CAPABILITY_REGISTRY[capability];
    if (!config?.model) throw new Error(`No model is assigned for logical capability: ${capability}`);
    return config.model;
}

export function getFallbackModelsForLogicalCapability(capability: LogicalCapabilityId): readonly string[] {
    return getModelForLogicalCapability(capability).fallbackIds || [];
}

export function isCatalogSelectionModel(capability: CapabilityId, model: string): boolean {
    const config = getModelForCapability(capability);
    return Boolean(config.selectFromCatalog && model === config.id);
}

export function getRegisteredModelIds(): string[] {
    return Array.from(new Set([
        ...Object.values(MODEL_REGISTRY).flatMap((config) => [config.id, ...(config.fallbackIds || [])]),
        REVIEWED_OPERATION_CONTRACTS.score.modelId,
    ]));
}

/**
 * Registry membership is checked before a caller-supplied model can be used.
 * Catalog-selected models are resolved by model-discovery and validated again
 * against the live catalog before the provider request is sent.
 */
export function isRegisteredModelId(model: string): boolean {
    return getRegisteredModelIds().includes(model);
}


/** Production preparation uses conservative, documented billing units. Model
 * overrides remain central; unsupported model/unit combinations fail closed. */
export const REVIEWED_STORYBOARD_IMAGE_MODELS: Readonly<Record<string, { maxReferences: number }>> = {
    [NANO_BANANA_3]: { maxReferences: 4 },
    'qwen/qwen-image-2.1-pro': { maxReferences: 4 },
    'qwen/qwen-image-3-pro': { maxReferences: 3 },
};
const storyboardImageModel = configuredModel('OPENROUTER_STORYBOARD_IMAGE_MODEL', NANO_BANANA_3);

// Stock profiles store the selected model and preset together. Never remap an
// approved voice to a different model merely because its name also exists there.
export const STOCK_VOICE_ENGINES = {
    ELEVEN: 'elevenlabs/eleven-v4',
    VOXTRAL: 'mistralai/voxtral-mini-tts-3-1',
    ORIGINAL: 'mistralai/voxtral-mini-tts-3-0',
} as const;
export type StockVoiceEngine = keyof typeof STOCK_VOICE_ENGINES;
export const STOCK_NARRATION_MODELS = {
    [STOCK_VOICE_ENGINES.ELEVEN]: { label: 'ElevenLabs · Eleven v4', canonicalSlug: 'elevenlabs/eleven-v4-20260930', provider: 'ElevenLabs', tag: 'elevenlabs', usdPerCharacter: .00008 },
    [STOCK_VOICE_ENGINES.VOXTRAL]: { label: 'Mistral · Voxtral Mini 3.1', canonicalSlug: 'mistralai/voxtral-mini-tts-3-1-20261221', provider: 'Mistral', tag: 'mistral/zdr', usdPerCharacter: .000013 },
    [STOCK_VOICE_ENGINES.ORIGINAL]: { label: 'Mistral · Voxtral Mini 3.0', canonicalSlug: undefined, provider: 'Mistral', tag: undefined, usdPerCharacter: undefined },
} as const;
export function isStockNarrationModel(model: unknown): model is keyof typeof STOCK_NARRATION_MODELS {
    return typeof model === 'string' && Object.prototype.hasOwnProperty.call(STOCK_NARRATION_MODELS, model);
}
export const SEED_AUDIO_10 = 'bytedance-seed/seed-audio-1-0';
export const SEED_AUDIO_15 = 'bytedance-seed/seed-audio-1-5';
export type SeedAudioVersion = '1.0' | '1.5';
export function seedAudioModel(version?: SeedAudioVersion) {
    return version === '1.5' ? SEED_AUDIO_15 : version === '1.0' ? SEED_AUDIO_10 : undefined;
}
const configuredStockVoice = configuredModel('OPENROUTER_NARRATION_MODEL', STOCK_VOICE_ENGINES.ORIGINAL);
const configuredClone = configuredModel('OPENROUTER_REFERENCE_VOICE_MODEL', SEED_AUDIO_10);
const configuredSfx = getModelForCapability('SFX_GENERATION').id;
export const PREPARATION_MODELS = {
    sfx: { id: configuredSfx, capability: 'SFX_GENERATION' as const, billing: 'REVIEWED_ORIGINAL_AUDIO_SECONDS' as const, certifiedModel: configuredSfx === SEED_AUDIO_15 ? SEED_AUDIO_15 : SEED_AUDIO_10 },
    music:{id:configuredModel('OPENROUTER_MUSIC_MODEL','google/lyria-3-clip-preview'),capability:'MUSIC_GENERATION' as const,billing:'REVIEWED_FIXED_SONG' as const,certifiedModel:'google/lyria-3-clip-preview'},
    storyboard: { id: storyboardImageModel, capability: 'IMAGE_GENERATION' as const, billing: 'REVIEWED_IMAGE_REFERENCE_SKUS' as const, certifiedModel: Object.prototype.hasOwnProperty.call(REVIEWED_STORYBOARD_IMAGE_MODELS, storyboardImageModel) ? storyboardImageModel : 'qwen/qwen-image-3-pro' },
    image: { id: configuredModel('OPENROUTER_REFERENCE_IMAGE_MODEL', NANO_BANANA_3), capability: 'IMAGE_GENERATION' as const, billing: 'ENDPOINT_IMAGE_SKUS' as const },
    narration: { id: configuredStockVoice, capability: 'TEXT_TO_SPEECH' as const, billing: 'CHARACTER' as const, certifiedModel: isStockNarrationModel(configuredStockVoice) ? configuredStockVoice : STOCK_VOICE_ENGINES.ORIGINAL },
    referenceVoice: { id: configuredClone, capability: 'TEXT_TO_SPEECH' as const, billing: 'OUTPUT_SECONDS' as const, certifiedModel: configuredClone === SEED_AUDIO_15 ? SEED_AUDIO_15 : SEED_AUDIO_10, maxOutputSeconds: configuredClone === SEED_AUDIO_15 ? 360 : 120 },
    transcription: { id: configuredModel('OPENROUTER_PREPARATION_STT_MODEL', 'mistralai/voxtral-mini-transcribe-3-0'), capability: 'TRANSCRIPTION' as const, billing: 'INPUT_SECONDS' as const, certifiedModel: 'mistralai/voxtral-mini-transcribe-3-0' },
};

/** Reviewed operation contracts, separate from routing preferences. Re-review
 * a changed permanent model version, provider, price unit or control surface.
 * Evidence/conflicts: docs/creator-workflows/AVATAR-SEED-MOTION-MASK-RESEARCH-2026-11-02.md */
export const REVIEWED_OPERATION_CONTRACTS = {
    promptMotion: {
        version: 'SEEDANCE_PROMPT_LED_VIDEO_REFERENCE_V1',
        modelId: 'bytedance/seedance-2.5', canonicalSlug: 'bytedance/seedance-2.5-20260807', providerTag: 'seed',
        outputSeconds: 5, outputResolution: '480p', outputAspectRatio: '16:9', outputWidth: 854, outputHeight: 480, outputFps: 24,
        minimumSourceSeconds: 2, maximumSourceSeconds: 4,
        minimumSourceDimension: 300, minimumSourcePixels: 407696, minimumSourceAspectRatio: .4, maximumSourceAspectRatio: 2.5, minimumSourceFps: 24, maximumSourceFps: 60,
        maximumSourceBytes: 32_000_000, maximumSourceDimension: 1920, maximumSourcePixels: 1920 * 1080,
        minimumImageDimension: 300, maximumImageDimension: 2000, minimumImageAspectRatio: .4, maximumImageAspectRatio: 2.5, maximumImageBytes: 16_000_000,
        videoInputTokenRateUsd: .0000064,
        // Published 5s/480p/16:9 example: $0.553 for 2–4s input.
        // Round the published three-decimal estimate UP a whole display unit,
        // then round tokens up. This is a conservative estimate, not a price cap.
        minimumVideoTokensUpperBound: 86563,
        authorizationUsd: 2,
        expectedPricingSkus: {video_tokens:.0000107,video_tokens_without_audio:.0000107,video_tokens_with_video_input:.0000064},
        additionalHdSkus: {video_tokens_1080p:.0000117,video_tokens_1080p_with_video_input:.000007},
        evidence: ['https://openrouter.ai/api/v1/videos/models', 'https://openrouter.ai/blog/insights/seedance-2-5-review/', 'https://console.byteplus.com/ark/region:ap-southeast-1/docs/model-pricing', 'https://docs.byteplus.com/en/docs/ModelArk/seedance-2-5'],
        reviewedAt: '2026-12-26',
    },
    sfx:{version:'SEED_SFX_ORIGINAL_SECONDS_120_V1',modelId:'bytedance-seed/seed-audio-1-0',canonicalSlug:'bytedance-seed/seed-audio-1-0-20260630',providerTag:'seed',endpointName:'Seed | bytedance-seed/seed-audio-1-0-20260630',maxOriginalOutputSeconds:120,maxInputCharacters:3000,rateUsdPerSecond:.0025,evidence:['https://openrouter.ai/docs/guides/overview/multimodal/tts#non-speech-prompts','https://docs.byteplus.com/en/docs/byteplusvoice/seedaudio-01'],reviewedAt:'2026-11-03'},
    score: {
        version: 'LYRIA4_FIXED_SONG_V1', modelId: 'google/lyria-4', canonicalSlug: 'google/lyria-4-20261215',
        providerTag: 'google-ai-studio', endpointName: 'Google AI Studio | google/lyria-4-20261215',
        songUsd: .10, reservationUsd: .13, priceEvidencePrefix: 'Full-length songs are priced at $0.10 per song.',
        nominalDurationSeconds: null, evidence: ['https://openrouter.ai/google/lyria-4'], reviewedAt: '2026-12-26',
    },
    music:{version:'LYRIA3_CLIP_FIXED_SONG_V1',modelId:'google/lyria-3-clip-preview',canonicalSlug:'google/lyria-3-clip-preview-20260330',providerTag:'google-ai-studio',endpointName:'Google AI Studio | google/lyria-3-clip-preview-20260330',songUsd:.04,reservationUsd:.052,priceEvidencePrefix:'30 second duration clips are priced at $0.04 per clip.',nominalDurationSeconds:30,evidence:['https://openrouter.ai/google/lyria-3-clip-preview','https://openrouter.ai/docs/guides/overview/multimodal/audio','https://openrouter.ai/docs/api_reference/streaming'],reviewedAt:'2026-11-02'},
    referenceVoice: {
        version: 'SEED_AUDIO_ORIGINAL_SECONDS_120_V1',
        modelId: 'bytedance-seed/seed-audio-1-0',
        canonicalSlug: 'bytedance-seed/seed-audio-1-0-20260630', providerTag: 'seed',
        endpointName: 'Seed | bytedance-seed/seed-audio-1-0-20260630',
        maxOriginalOutputSeconds: 120, rateUsdPerSecond: .0025,
        maxInputCharacters: 3000, maxReferenceSeconds: 30, maxReferenceBytes: 10_000_000,
        referenceCodecs: ['pcm_s16le', 'pcm_s24le', 'pcm_s32le', 'pcm_f32le', 'mp3', 'opus'],
        evidence: ['https://docs.byteplus.com/en/docs/byteplusvoice/seedaudio-01', 'https://openrouter.ai/provider/seed'], reviewedAt: '2026-11-02',
    },
    // Source shape and duration come from the approved portrait and recording.
    // Real-person video references need a separate HeyGen enterprise entitlement.
    avatar6: {
        version: 'AVATAR_6_PORTRAIT_SECONDS_V1',
        modelId: 'heygen/heygen-avatar-6', canonicalSlug: 'heygen/heygen-avatar-6-20261117', providerTag: 'heygen',
        endpointName: 'HeyGen | heygen/heygen-avatar-6-20261117',
        rates: { duration_seconds_1080p: .10, duration_seconds_2k: .145 },
        passthrough: ['motion_expressiveness'], motionExpressiveness: 'less',
        evidence: ['https://openrouter.ai/heygen/heygen-avatar-6', 'https://www.heygen.com/docs/models/avatar-6'], reviewedAt: '2026-12-26',
    },
    avatar6Turbo: {
        version: 'AVATAR_6_PORTRAIT_SECONDS_V1',
        modelId: 'heygen/heygen-avatar-6-turbo', canonicalSlug: 'heygen/heygen-avatar-6-turbo-20261117', providerTag: 'heygen',
        endpointName: 'HeyGen | heygen/heygen-avatar-6-turbo-20261117',
        rates: { duration_seconds_1080p: .05, duration_seconds_2k: .0875 },
        passthrough: ['motion_expressiveness'], motionExpressiveness: 'less',
        evidence: ['https://openrouter.ai/heygen/heygen-avatar-6-turbo', 'https://www.heygen.com/docs/models/avatar-6'], reviewedAt: '2026-12-26',
    },
    suppliedAudioAvatar: {
        version: 'AVATAR_SUPPLIED_AUDIO_SOURCE_SECONDS_V1',
        modelId: 'heygen/avatar-iv', canonicalSlug: 'heygen/avatar-iv-20260625', providerTag: 'heygen',
        endpointName: 'HeyGen | heygen/avatar-iv-20260625', sku: 'duration_seconds', rateUsdPerSecond: .05,
        maxSourceSeconds: 600, applicationMaxSourceSeconds: 60, maxSourceBytes: 32_000_000, maxPortraitBytes: 16_000_000, maxPortraitDimension: 2000,
        audioCodecs: ['pcm_s16le', 'pcm_s24le', 'pcm_s32le', 'pcm_f32le', 'mp3'],
        passthrough: ['voice_id', 'voice_settings', 'motion_prompt', 'expressiveness', 'fit', 'remove_background', 'background', 'caption', 'title'],
        evidence: ['https://developers.heygen.com/audio-to-video', 'https://developers.heygen.com/docs/usage-limits', 'https://developers.heygen.com/assets'], reviewedAt: '2026-11-02',
    },
} as const;

// These prices apply only to text / approved audio input. Video-to-audio
// and track separation have different units and are excluded from this route.
const seedAudio15 = {
    modelId: SEED_AUDIO_15, canonicalSlug: 'bytedance-seed/seed-audio-1-5-20261128',
    providerTag: 'seed', endpointName: 'Seed | bytedance-seed/seed-audio-1-5-20261128',
    maxOriginalOutputSeconds: 360, maxInputCharacters: 3000, rateUsdPerSecond: .0025,
    evidence: ['https://openrouter.ai/bytedance-seed/seed-audio-1-5', 'https://openrouter.ai/docs/guides/overview/multimodal/tts'],
    reviewedAt: '2026-12-26',
} as const;
export const SEED_AUDIO_MODELS = {
    [SEED_AUDIO_10]: { sfx: REVIEWED_OPERATION_CONTRACTS.sfx, referenceVoice: REVIEWED_OPERATION_CONTRACTS.referenceVoice },
    [SEED_AUDIO_15]: {
        sfx: { ...seedAudio15, version: 'SEED_AUDIO_15_SFX_SECONDS_360_V1' },
        referenceVoice: { ...REVIEWED_OPERATION_CONTRACTS.referenceVoice, ...seedAudio15, version: 'SEED_AUDIO_15_REFERENCE_SECONDS_360_V1' },
    },
} as const;
export function seedAudioContracts(id: unknown) {
    if (id !== SEED_AUDIO_10 && id !== SEED_AUDIO_15) throw new Error('Unreviewed Seed Audio model.');
    return SEED_AUDIO_MODELS[id];
}

/** Single-shot source-preserving repair; catalog certification still applies. */
export function getActionMotionRepairModel(){ return configuredModel('OPENROUTER_ACTION_MOTION_REPAIR_MODEL', 'bytedance/seedance-2.5'); }
export function getActionRepairModel(){ return configuredModel('OPENROUTER_ACTION_REPAIR_MODEL', 'black-forest-labs/flux-video-edit'); }

export function reviewedAvatar6(modelId: string) {
    return [REVIEWED_OPERATION_CONTRACTS.avatar6, REVIEWED_OPERATION_CONTRACTS.avatar6Turbo]
        .find(contract => contract.modelId === modelId);
}

export const TRANSCRIPTION_UPGRADES = {
    'elevenlabs/scribe-v3': {endpoint: 'ElevenLabs | elevenlabs/scribe-v3-20261110', usdPerSecond: .0000555555555556},
    'mistralai/voxtral-small-transcribe-3-1': {endpoint: 'Mistral | mistralai/voxtral-small-transcribe-3-1-20261221', usdPerSecond: .0000666667},
} as const;
export function musicContract(model: string) {
    const {music, score} = REVIEWED_OPERATION_CONTRACTS;
    if (model === music.modelId) return music;
    if (model === score.modelId) return score;
    throw new Error('MUSIC_REQUEST_INVALID');
}

export const PREPARATION_CHOICES = {
    CLIP: REVIEWED_OPERATION_CONTRACTS.music.modelId,
    SCORE: REVIEWED_OPERATION_CONTRACTS.score.modelId,
    ORIGINAL: 'mistralai/voxtral-mini-transcribe-3-0',
    SCRIBE: 'elevenlabs/scribe-v3',
    VOXTRAL_SMALL: 'mistralai/voxtral-small-transcribe-3-1',
} as const;
export type PreparationChoice = keyof typeof PREPARATION_CHOICES;
