import { refreshVideoModelCatalog, reviewVideoModelCapabilities } from '@/lib/admin/actions';
import { RankedModelPreferences, VideoRoutePreferenceForm } from '@/components/admin/video-route-preference-form';
import { requireStudioAdmin } from '@/lib/guards/platform';
import { api } from '@/../convex/_generated/api';
import { getAuthenticatedConvexClient } from '@/lib/convex/server';
import { reviewedAvatar6, videoModelEnabled } from '@/lib/ai/model-registry';
import { VIDEO_TYPE_LABELS, VIDEO_TYPES, VIDEO_OPERATIONS } from '@/lib/ai/video-routing';
import type { VideoType } from '@/lib/ai/video-routing';

export const metadata = { title: 'Studio video routing', description: 'Manage verified video model capabilities and routes.' };

const capabilityFields = [
  ['supportsTextToVideo', 'Text to video'],
  ['supportsImageReferences', 'Image references'],
  ['supportsFirstFrame', 'First frame'],
  ['supportsLastFrame', 'Last frame'],
  ['supportsAudio', 'Generated audio output'],
  ['supportsVideoReferences', 'Source video references'],
  ['supportsVideoEdit', 'Source video editing'],
  ['supportsVideoExtension', 'Completed-job continuation'],
  ['supportsAudioReferences', 'Supplied audio references'],
  ['supportsPerformanceTransfer', 'Performance transfer'],
  ['supportsLipSync', 'Supplied-audio lip sync'],
  ['supportsUpscale', 'Video upscaling'],
  ['supportsSourceAudioPreservation', 'Source audio preservation'],
  ['supportsCombinedFrameReferences', 'Combined frames and references'],
] as const;

// Only offer controls the application can price and submit. The server
// independently checks the reviewed version, source bounds and live quote.
const seedance = {
  fields: ['supportsTextToVideo', 'supportsImageReferences', 'supportsAudioReferences', 'supportsAudio', 'supportsFirstFrame', 'supportsLastFrame'],
  operations: ['GENERATE', 'FRAME_TO_VIDEO'],
  note: 'Use a first frame with an optional last frame, or supply reference media separately. Real-person portraits require a trusted provider asset.',
};
const videoGuidance: Record<string, { fields: string[]; operations: string[]; note: string }> = {
  'bytedance/seedance-2.6': seedance,
  'bytedance/seedance-2.6-flash': seedance,
  'black-forest-labs/flux-3-1-video': {
    fields: ['supportsTextToVideo', 'supportsImageReferences', 'supportsAudio', 'supportsFirstFrame'],
    operations: ['GENERATE', 'FRAME_TO_VIDEO'],
    note: 'High quality includes generated audio. Choose a first frame or up to eight reference images. The estimate reserves the reference rate for either.',
  },
  'meta/muse-video-2': {
    fields: ['supportsTextToVideo', 'supportsImageReferences', 'supportsAudioReferences', 'supportsAudio'],
    operations: ['GENERATE'],
    note: 'Generate a 720p clip with synchronized audio. Use up to 20 reference images for subject consistency.',
  },
  'runway/aleph-2': {
    fields: ['supportsVideoReferences', 'supportsVideoEdit'],
    operations: ['EDIT', 'APPEARANCE_EDIT', 'OBJECT_REPLACE'],
    note: 'Edit one silent clip of 2–15 seconds at up to 1080p. The estimate covers the entire source and the provider minimum.',
  },
  'black-forest-labs/flux-video-upscale': {
    fields: ['supportsVideoReferences', 'supportsUpscale', 'supportsSourceAudioPreservation'],
    operations: ['UPSCALE'],
    note: 'Use one measured source clip. V2 supports up to 60 seconds at 30 fps. Precise allows 1–3× and Creative allows 1–5×.',
  },
};

function formatSku(sku: string, value: unknown) {
  // The catalog mixes dollars and cents. Preserve the original units to
  // avoid rounding small per-token prices or displaying a 100-fold markup.
  return /(?:^|_)cents_/.test(sku) ? `${sku} ${value}¢` : `${sku} $${value}`;
}

export default async function AdminVideoRoutingPage() {
  await requireStudioAdmin();
  const client = await getAuthenticatedConvexClient();
  const current = await client.query(api.account.current, {});
  const studioExternalId = current.studio?.externalId;
  if (!studioExternalId) throw new Error('No studio is associated with the admin account.');
  const config = await client.query(api.videoRouting.listForAdmin, { studioExternalId });
  const catalog = [...config.catalog].sort((a, b) => String(a.modelId).localeCompare(String(b.modelId)));

  return <div className="space-y-8">
    <header className="rounded-2xl border border-border bg-[#101722] p-7 sm:p-9">
      <p className="text-xs font-semibold tracking-normal text-muted-foreground">Model operations</p>
      <h1 className="ff-display mt-3 text-4xl font-semibold">Video model routing</h1>
      <p className="mt-3 max-w-3xl leading-7 text-muted-foreground">Refresh the live catalog, review the controls each model actually supports, then choose model preferences for each video style and finish level. New routes stay unavailable until a model has been reviewed.</p>
      <form action={refreshVideoModelCatalog} className="mt-6"><button className="ff-button-primary min-h-11 px-5">Refresh OpenRouter video catalog</button></form>
    </header>

    <section className="ff-card p-6 sm:p-8">
      <h2 className="ff-display text-2xl font-semibold">Routing preference</h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Rank compatible models by results for this style. Price only breaks ties. If the best match exceeds your cap, the estimate stops. Premium requires a ranked model and a cap.</p>
      <VideoRoutePreferenceForm>
        <label className="text-sm font-medium">Video type<select name="videoType" className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3">{VIDEO_TYPES.map((type) => <option key={type} value={type}>{VIDEO_TYPE_LABELS[type]}</option>)}</select></label>
        <label className="text-sm font-medium">Finish level<select name="qualityTier" className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3"><option value="ECONOMY">Preview</option><option value="STANDARD">Standard</option><option value="PREMIUM">Premium</option></select></label>
        <label className="text-sm font-medium">Production path<select name="path" className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3"><option value="AI_VIDEO">AI video</option><option value="COMPOSITED">Video with designed overlays</option><option value="MOTION_GRAPHICS">Motion graphics renderer</option></select></label>
        <label className="text-sm font-medium">Maximum per shot (USD)<input name="maxCostUsd" type="number" min="0.01" step="0.01" placeholder="Required for Premium" className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3" /></label>
        <RankedModelPreferences models={catalog
          .filter(model => model.rankable)
          .map(({ modelId, lastSeenAt }) => ({ modelId, lastSeenAt }))} />
      </VideoRoutePreferenceForm>
      {config.policies.length > 0 && <div className="mt-6 overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-secondary/60"><tr><th className="p-3">Video type</th><th className="p-3">Finish</th><th className="p-3">Path</th><th className="p-3">Preferred models</th><th className="p-3">Maximum per shot</th><th className="p-3">Updated</th></tr></thead><tbody>{config.policies.map((policy) => <tr key={policy._id} className="border-t border-border"><td className="p-3">{VIDEO_TYPE_LABELS[policy.videoType as VideoType]}</td><td className="p-3">{policy.qualityTier}</td><td className="p-3">{policy.path}</td><td className="max-w-sm p-3">{policy.preferredModelIds.join(' → ') || 'Automatic among eligible models'}</td><td className="p-3">{policy.maxCostUsd == null ? 'Account cap' : `$${policy.maxCostUsd.toFixed(2)}`}</td><td className="p-3">{new Date(policy.updatedAt).toLocaleString()}</td></tr>)}</tbody></table></div>}
    </section>

    <section className="space-y-4">
      <div><h2 className="ff-display text-2xl font-semibold">Catalog models and reviewed controls</h2><p className="mt-2 text-sm text-muted-foreground">The catalog supplies duration, size, aspect ratio, and pricing. Review style and media controls before putting a model in a route.</p></div>
      {catalog.length === 0 ? <div className="ff-card p-6 text-sm text-muted-foreground">No video models are stored yet. Refresh the catalog to begin.</div> : catalog.map((model) => <form action={reviewVideoModelCapabilities} key={model._id} className="ff-card p-5 sm:p-6">
        {(!videoModelEnabled(model.modelId) || !model.current) && <p role="status" className="mb-3 text-sm text-muted-foreground">{!videoModelEnabled(model.modelId) ? 'Disabled for new generations.' : 'Refresh the live catalog before activating this model.'}</p>}
        <input type="hidden" name="modelId" value={model.modelId} />{model.platformQuarantinedAt !== undefined ? <p role="status" className="mb-4 rounded-xl border border-destructive p-3 text-sm">A platform administrator restricted this model record. Studio capability review cannot lift that restriction.</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">{model.name || model.modelId}</h3><p className="mt-1 font-mono text-xs text-muted-foreground">{model.modelId}</p><p className="mt-2 text-xs text-muted-foreground">{model.supportedDurations.join(', ') || 'Durations not listed'} sec · {model.supportedResolutions.join(', ') || 'resolutions not listed'} · {model.supportedAspectRatios.join(', ') || 'aspect ratios not listed'} · sizes {model.supportedSizes?.join(', ') || 'not listed'}{model.estimatedCostPerSecond === undefined ? '' : ` · from $${model.estimatedCostPerSecond}/sec`}</p><p className="mt-2 text-xs text-muted-foreground">Pricing SKUs: {Object.entries(model.pricingSkus || {}).map(([sku, price]) => formatSku(sku, price)).join(' · ') || 'not listed'} · Provider passthrough: {model.supportedParameters.join(', ') || 'none listed'} · refreshed {new Date(model.lastSeenAt).toLocaleString()}</p></div><button disabled={model.platformQuarantinedAt !== undefined || !videoModelEnabled(model.modelId) || !model.current} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50">Save capability review</button></div>
        {videoGuidance[model.modelId] && <p className="mt-3 text-sm leading-6 text-muted-foreground">{videoGuidance[model.modelId].note}</p>}
        {reviewedAvatar6(model.modelId) ? <p className="mt-3 text-sm text-muted-foreground">Avatar 6 uses one approved portrait and one recording. After reviewing the performance, check both reference types, supplied-audio lip sync, the lip sync operation and Available for routing. The photo controls framing and the complete recording sets the length.</p> : null}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['available', 'Available for routing', model.available], ...capabilityFields.filter(([key]) => videoGuidance[model.modelId] ? videoGuidance[model.modelId].fields.includes(key) : !reviewedAvatar6(model.modelId) || ['supportsImageReferences','supportsAudioReferences','supportsLipSync'].includes(key)).map(([key, label]) => [key, label, model[key] as boolean])].map(([key, label, checked]) => <label key={String(key)} className="flex items-center gap-2 text-sm"><input type="checkbox" name={String(key)} defaultChecked={Boolean(checked)} className="size-4 accent-primary" />{String(label)}</label>)}</div><fieldset className="mt-5 border-t border-border pt-4"><legend className="px-1 text-sm font-semibold">Verified operations</legend><p className="mb-3 text-xs leading-5 text-muted-foreground">Enable advanced operations only after their endpoint contract and sample output have been reviewed. A catalog listing alone does not prove editing, voice, or performance preservation.</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{VIDEO_OPERATIONS.filter(operation => videoGuidance[model.modelId] ? videoGuidance[model.modelId].operations.includes(operation) : !reviewedAvatar6(model.modelId) || operation === 'LIP_SYNC').map((operation) => <label key={operation} className="flex items-center gap-2 text-sm"><input type="checkbox" name="reviewedOperations" value={operation} defaultChecked={model.reviewedOperations?.includes(operation) ?? false} className="size-4 accent-primary" />{operation.toLowerCase().replaceAll('_', ' ')}</label>)}</div></fieldset><p className="mt-3 text-xs leading-5 text-muted-foreground">Changing catalog controls invalidates the review. Required media, audio, masks, or frames are never silently dropped to use another model.</p>
      </form>)}
    </section>
  </div>;
}
