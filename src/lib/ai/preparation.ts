import { certifyStoryboardImageQuote, type StoryboardImageQuote } from './storyboard-image';
import {quoteSfx,validateSfxPrompt,type SfxQuoteCertificate} from './sfx';
import {quoteMusic,type MusicQuoteCertificate} from './music';
import { TRANSCRIPTION_UPGRADES, PREPARATION_CHOICES, musicContract, NANO_BANANA_3, PREPARATION_MODELS, STOCK_NARRATION_MODELS, isStockNarrationModel, seedAudioContracts } from './model-registry';
import { TRANSCRIPT_SEGMENT_REQUEST } from './transcription';

import { referenceSpeechInput } from './reference-speech';
export { referenceSpeechInput };

export type PreparationKind = 'CHARACTER_REFERENCE' | 'NARRATION' | 'VOICE_PREVIEW' | 'TRANSCRIPT' | 'MUSIC' | 'SFX';
/** Voice routing comes from an authorized project snapshot. The only selectable
 * Seed variants are the two independently reviewed pricing contracts. */
type VoiceRouting = { selectedModel?: string; voiceConfigSnapshot?: unknown; seedModel?: string };
export function preparationModel(kind: PreparationKind, clone = false, storyboardImage = false, voice: VoiceRouting = {}) {
  if (voice.selectedModel !== undefined && !['TRANSCRIPT','MUSIC'].includes(kind)) throw new Error('PREPARATION_ROUTE_INVALID');
  const speech = kind === 'NARRATION' || kind === 'VOICE_PREVIEW';
  if (clone && !speech || voice.seedModel !== undefined && !clone && kind !== 'SFX') throw new Error('VOICE_ROUTE_INVALID');
  if (storyboardImage) { if (kind !== 'CHARACTER_REFERENCE' || clone) throw new Error('STORYBOARD_IMAGE_INVALID'); return PREPARATION_MODELS.storyboard; }
  if (speech && !clone && voice.voiceConfigSnapshot !== undefined) {
    const snapshot = row(voice.voiceConfigSnapshot);
    const id = row(snapshot.settingsSnapshot).modelId;
    if (snapshot.kind !== 'STOCK' || snapshot.provider !== 'openrouter' || !snapshot.providerVoiceId || !isStockNarrationModel(id)) throw new Error('VOICE_PROVIDER_REQUIRED');
    return { ...PREPARATION_MODELS.narration, id, certifiedModel: id };
  }
  if (kind === 'SFX' || clone) {
    const configured = kind === 'SFX' ? PREPARATION_MODELS.sfx : PREPARATION_MODELS.referenceVoice;
    const contract = seedAudioContracts(voice.seedModel ?? configured.id)[kind === 'SFX' ? 'sfx' : 'referenceVoice'];
    return { ...configured, id: contract.modelId, certifiedModel: contract.modelId, maxOutputSeconds: contract.maxOriginalOutputSeconds };
  }
  if (kind === 'MUSIC') {
    const id = musicContract(voice.selectedModel ?? PREPARATION_MODELS.music.id).modelId;
    return {...PREPARATION_MODELS.music, id, certifiedModel:id};
  }
  if (kind === 'TRANSCRIPT') {
    const id = voice.selectedModel ?? PREPARATION_MODELS.transcription.id;
    if (id !== PREPARATION_CHOICES.ORIGINAL && !Object.prototype.hasOwnProperty.call(TRANSCRIPTION_UPGRADES,id)) throw new Error('TRANSCRIPT_ROUTE_INVALID');
    return {...PREPARATION_MODELS.transcription, id, certifiedModel:id};
  }
  return kind === 'CHARACTER_REFERENCE' ? PREPARATION_MODELS.image : PREPARATION_MODELS.narration;
}
function row(value: unknown): Record<string, any> { return value && typeof value === 'object' ? value as Record<string, any> : {}; }
/** Existing 3.0 jobs used live-only prices. Reviewed engines bind each job to
 * the selected model and the exact text before reserving or spending. */
export function assertStockVoiceQuote(model: string, text: unknown, cost: unknown, value: unknown, live = false) {
  if (!isStockNarrationModel(model)) throw new Error('VOICE_PROVIDER_REQUIRED');
  const rate = STOCK_NARRATION_MODELS[model].usdPerCharacter;
  if (rate === undefined) return;
  const quote = row(value);
  if (typeof text !== 'string' || !text.trim() || text.length > 4000 ||
      quote.model !== model || quote.capability !== 'TEXT_TO_SPEECH' || quote.billing !== 'CHARACTER' ||
      quote.estimatedProviderCostUsd !== cost || cost !== Math.round(rate * 1e6) * text.length / 1e6 ||
      (live && (!Number.isFinite(quote.checkedAt) || Date.now() - quote.checkedAt > 30_000 || quote.checkedAt > Date.now() + 1000))) {
    throw new Error('STOCK_VOICE_QUOTE_CHANGED');
  }
}
function positive(value: unknown) { const n = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN; if (!Number.isFinite(n) || n <= 0) throw new Error('Verified preparation pricing is unavailable.'); return n; }
export interface ReferenceVoiceQuoteCertificate {
  version: string; model: string; canonicalSlug: string; endpointFingerprint: string;
  maxOriginalOutputSeconds: number; sku: 'original_duration_seconds'; rateUsdPerSecond: number; costUsd: number;
}
export function certifyReferenceVoiceEndpoints(catalog: Record<string, any>): ReferenceVoiceQuoteCertificate {
  const contract = seedAudioContracts(catalog.id).referenceVoice;
  const endpoints = Array.isArray(catalog.endpoints) ? catalog.endpoints.map(row) : [];
  if (catalog.id !== contract.modelId || endpoints.length !== 1) throw new Error('Reference synthesis needs the reviewed model version and endpoint.');
  const endpoint = endpoints[0]; const pricing = row(endpoint.pricing);
  if (endpoint.supports_voice_cloning !== true) throw new Error('Reference synthesis is not supported by every eligible endpoint.');
  if (endpoint.name !== contract.endpointName || endpoint.tag !== contract.providerTag || endpoint.model_id !== contract.modelId || endpoint.status !== 0 || endpoint.supports_multiple_audio_references !== true || endpoint.supports_image_reference !== true || Object.keys(pricing).length !== 3 || Object.keys(pricing).some(key => !['prompt','completion','discount'].includes(key)) || ![0,'0'].includes(pricing.prompt) || ![0,'0'].includes(pricing.discount) || Number(pricing.completion) !== contract.rateUsdPerSecond) throw new Error('Reference synthesis endpoint version, controls or billing changed.');
  const endpointFingerprint = JSON.stringify([contract.version, contract.canonicalSlug, endpoint.name, endpoint.tag, endpoint.model_id, endpoint.status, endpoint.supports_voice_cloning, endpoint.supports_multiple_audio_references, endpoint.supports_image_reference, Object.entries(pricing).sort(([a],[b]) => a.localeCompare(b))]);
  return { version: contract.version, model: contract.modelId, canonicalSlug: contract.canonicalSlug, endpointFingerprint, maxOriginalOutputSeconds: contract.maxOriginalOutputSeconds, sku: 'original_duration_seconds', rateUsdPerSecond: contract.rateUsdPerSecond, costUsd: contract.maxOriginalOutputSeconds * contract.rateUsdPerSecond };
}
export function assertReferenceVoiceQuote(value: unknown): ReferenceVoiceQuoteCertificate {
  const quote = row(value); const contract = seedAudioContracts(quote.model).referenceVoice;
  if (quote.version !== contract.version || quote.model !== contract.modelId || quote.canonicalSlug !== contract.canonicalSlug || quote.maxOriginalOutputSeconds !== contract.maxOriginalOutputSeconds || quote.sku !== 'original_duration_seconds' || quote.rateUsdPerSecond !== contract.rateUsdPerSecond || quote.costUsd !== contract.maxOriginalOutputSeconds * contract.rateUsdPerSecond || typeof quote.endpointFingerprint !== 'string' || quote.endpointFingerprint.length > 8000) throw new Error('Reference synthesis needs the reviewed original-duration certificate.');
  // Recreate authority from the frozen endpoint facts instead of accepting an
  // arbitrary matching version string supplied by a caller.
  let facts; try { facts = JSON.parse(quote.endpointFingerprint); } catch { throw new Error('Invalid reference endpoint certificate.'); }
  if (!Array.isArray(facts) || facts.length !== 10) throw new Error('Invalid reference endpoint certificate.');
  const expected = certifyReferenceVoiceEndpoints({ id: contract.modelId, endpoints: [{ name: facts[2], tag: facts[3], model_id: facts[4], status: facts[5], supports_voice_cloning: facts[6], supports_multiple_audio_references: facts[7], supports_image_reference: facts[8], pricing: Object.fromEntries(Array.isArray(facts[9]) ? facts[9] : []) }] });
  if (quote.endpointFingerprint !== expected.endpointFingerprint || JSON.stringify(Object.keys(expected).sort()) !== JSON.stringify(Object.keys(quote).sort())) throw new Error('Reference endpoint certificate changed.');
  return expected;
}
/** Only server actions call this public, no-cost catalog endpoint. Every
 * endpoint is priced conservatively; unknown billing units fail closed. */
export interface PreparationQuote {storyboardImageQuote?:StoryboardImageQuote;model:string;capability:typeof PREPARATION_MODELS[keyof typeof PREPARATION_MODELS]['capability'];estimatedProviderCostUsd:number;checkedAt:number;billing:string;musicQuote?:MusicQuoteCertificate;sfxQuote?:SfxQuoteCertificate;referenceVoiceQuote?:ReferenceVoiceQuoteCertificate;billableInputSeconds?:number;durationMeasurement?:'DECODED_PCM_SAMPLES_V1';inputDurationSeconds?:number;transcriptionOptions?:typeof TRANSCRIPT_SEGMENT_REQUEST}
export async function quotePreparation(input: VoiceRouting & { kind: PreparationKind; text?: string; clone?: boolean; durationSeconds?: number; durationMeasurement?: 'DECODED_PCM_SAMPLES_V1'; imageRequest?: {sourceAssetIds:string[]} }, fetcher: typeof fetch = fetch):Promise<PreparationQuote> {
  if(input.kind==='SFX'&&process.env.FINALFRAME_SFX_PREPARATION_ENABLED!=='true')throw new Error('Sound effect generation is not enabled.');
  const config = preparationModel(input.kind, input.clone, Boolean(input.imageRequest), input);
  if ('certifiedModel' in config && config.id !== config.certifiedModel) throw new Error('This preparation model needs a billing-unit review.');
  if(input.kind==='SFX'){if(input.clone||input.durationSeconds!==undefined)throw new Error('SFX_REQUEST_INVALID');validateSfxPrompt(input.text);const sfxQuote=await quoteSfx(fetcher, config.id);return {model:config.id,capability:config.capability,estimatedProviderCostUsd:sfxQuote.reservedProviderUsd,checkedAt:sfxQuote.checkedAt,billing:config.billing,sfxQuote};}
  if(input.kind==='MUSIC'){if(input.clone||!input.text?.trim()||input.text.length>4000||input.durationSeconds!==undefined)throw new Error('Music accepts a text prompt for one original track.');const musicQuote=await quoteMusic(fetcher,config.id);return {model:config.id,capability:config.capability,estimatedProviderCostUsd:musicQuote.reservedProviderUsd,checkedAt:musicQuote.checkedAt,billing:config.billing,musicQuote};}
  const image = input.kind === 'CHARACTER_REFERENCE';
  const path = image ? `/images/models/${config.id}/endpoints` : `/models/${config.id}/endpoints`;
  const response = await fetcher(`https://openrouter.ai/api/v1${path}`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error('Preparation catalog unavailable.');
  const payload = row(await response.json());
  const catalog = image ? payload : row(payload.data);
  if (catalog.id !== config.id || !Array.isArray(catalog.endpoints) || !catalog.endpoints.length) throw new Error('Preparation model is unavailable.');
  const endpoints = catalog.endpoints.map(row);
  if (image && (input.imageRequest || config.id === NANO_BANANA_3)) {
    let tokenCatalog: unknown;
    if (config.id === NANO_BANANA_3) {
      const rates = await fetcher(`https://openrouter.ai/api/v1/models/${config.id}/endpoints`, { signal: AbortSignal.timeout(15_000) });
      if (!rates.ok) throw new Error('Image token pricing unavailable.');
      tokenCatalog = row(await rates.json()).data;
    }
    const certificate = certifyStoryboardImageQuote(catalog, input.imageRequest?.sourceAssetIds.length ?? 0, tokenCatalog);
    return {model:config.id, capability:config.capability, estimatedProviderCostUsd:certificate.maximumProviderCostUsd,
      checkedAt:Date.now(), billing:config.billing, ...(input.imageRequest ? {storyboardImageQuote:certificate} : {})};
  }
  if (!image && !input.clone && endpoints.some((endpoint: Record<string, any>) => Number(row(endpoint.pricing).completion || 0) !== 0)) throw new Error('Preparation output billing needs a new review.');
  let usd: number; let referenceVoiceQuote: ReferenceVoiceQuoteCertificate | undefined; let billableInputSeconds: number | undefined;
  if (image) {
    const costs = endpoints.map((endpoint: Record<string, any>) => {
      const skus = Array.isArray(endpoint.pricing) ? endpoint.pricing.filter((item: Record<string, unknown>) => item.billable === 'output_image' && item.unit === 'image') : [];
      if (!skus.length) throw new Error('Image price cannot be bounded for every endpoint.');
      return Math.max(...skus.map((sku: Record<string, unknown>) => positive(sku.cost_usd)));
    });
    if (!costs.length) throw new Error('Image price cannot be bounded.');
    // The live 1K request exceeded its base output-image SKU. Reserve the
    // largest documented output variant plus a margin rather than assuming
    // the base SKU is a complete receipt. Settlement uses actual reported cost.
    usd = Math.max(...costs) * 1.05 + .01;
  } else if (input.kind === 'TRANSCRIPT') {
    if (!Number.isFinite(input.durationSeconds) || input.durationSeconds! <= 0 || input.durationSeconds! > 60) throw new Error('Use a recording of at most 60 seconds.');
    if (input.durationMeasurement !== 'DECODED_PCM_SAMPLES_V1') throw new Error('Transcription requires a decoded source-duration certificate.');
    if (Object.prototype.hasOwnProperty.call(TRANSCRIPTION_UPGRADES, config.id)) {
      const expected = TRANSCRIPTION_UPGRADES[config.id as keyof typeof TRANSCRIPTION_UPGRADES];
      const endpoint = endpoints[0];
      if (endpoints.length !== 1 || endpoint.name !== expected.endpoint || endpoint.model_id !== config.id || endpoint.status !== 0
          || Number(endpoint.pricing?.prompt) !== expected.usdPerSecond || Number(endpoint.pricing?.completion) !== 0
          || Object.keys(endpoint.pricing).some(key => !['prompt','completion','discount'].includes(key)) || Number(endpoint.pricing.discount) !== 0)
        throw new Error('TRANSCRIPT_ENDPOINT_CHANGED');
    }
    billableInputSeconds = Math.ceil(input.durationSeconds! + 1/16000);
    usd = Math.max(...endpoints.map((endpoint: Record<string, any>) => positive(row(endpoint.pricing).prompt))) * billableInputSeconds;
  } else if (input.clone) {
    if (referenceSpeechInput(input.text ?? '').length > seedAudioContracts(config.id).referenceVoice.maxInputCharacters) throw new Error('Reference speech exceeds the model limit.');
    referenceVoiceQuote = certifyReferenceVoiceEndpoints(catalog);
    usd = referenceVoiceQuote.costUsd;
  } else {
    if (!isStockNarrationModel(config.id)) throw new Error('Unreviewed stock voice model.');
    const stock = STOCK_NARRATION_MODELS[config.id];
    if (stock.canonicalSlug) {
      const endpoint = endpoints[0], pricing = row(endpoint.pricing);
      if (endpoints.length !== 1 || endpoint.model_id !== config.id || endpoint.status !== 0 ||
          endpoint.name !== stock.provider + ' | ' + stock.canonicalSlug || endpoint.tag !== stock.tag ||
          endpoint.provider_name !== stock.provider || endpoint.supports_voice_cloning !== false ||
          JSON.stringify(Object.keys(pricing).sort()) !== '["completion","discount","prompt"]' ||
          ![0, '0'].includes(pricing.completion) || ![0, '0'].includes(pricing.discount) ||
          positive(pricing.prompt) !== stock.usdPerCharacter) throw new Error('Stock voice endpoint or price changed. Review the selected model.');
      // Reviewed rates are whole microdollars per character. Round the rate
      // once so floating point noise cannot add a microdollar to the quote.
      const estimatedProviderCostUsd = Math.round(stock.usdPerCharacter * 1e6) * (input.text ?? '').length / 1e6;
      const quote = { model: config.id, capability: config.capability, estimatedProviderCostUsd, checkedAt: Date.now(), billing: config.billing };
      assertStockVoiceQuote(config.id, input.text, estimatedProviderCostUsd, quote);
      return quote;
    }
    usd = Math.max(...endpoints.map((endpoint: Record<string, any>) => positive(row(endpoint.pricing).prompt))) * (input.text || '').length;
  }
  if (!Number.isFinite(usd) || usd <= 0 || usd > 2) throw new Error('Preparation estimate is outside the controlled test limit.');
  return { model: config.id, capability: config.capability, estimatedProviderCostUsd: Math.ceil(usd * 1_000_000) / 1_000_000, checkedAt: Date.now(), billing: config.billing, ...(referenceVoiceQuote ? { referenceVoiceQuote } : {}), ...(billableInputSeconds ? {billableInputSeconds, durationMeasurement:input.durationMeasurement,inputDurationSeconds:input.durationSeconds,transcriptionOptions:TRANSCRIPT_SEGMENT_REQUEST} : {}) };
}
