import { externalHumanPortraits } from './videoReferenceEligibility';
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { FunctionReference } from 'convex/server';
import { object } from './generationWorkerContracts';
import { requireApprovedResource } from './resourceStates';
import { validMotionSource, type MotionSourceCertificate } from '../src/lib/ai/video-reference-contracts';
import { decodedVideoTiming } from '../renderer/src/media/source-audio-contract';
import { normalizeSha256, sha256Equal } from '../renderer/src/media/sha256';
import { selectGenerationDuration } from '../src/lib/generation/duration-bridge';
import { resolveShotReferencePrompt } from '../src/lib/production/workspace-controls';
import { resolveGenerationContinuity } from './generationContinuity';
import { requireAdmin, requireMember, requireProjectRole } from "./authorization";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { REVIEWED_OPERATION_CONTRACTS, reviewedAvatar6, videoModelEnabled } from '../src/lib/ai/model-registry';
import { discoverOpenRouterVideoModels } from '../src/lib/ai/model-discovery';
import { videoCatalogFingerprint, videoCatalogQuoteFingerprint, validUpscaleSource, validVideoEditSource, isSourceVideoEdit, VIDEO_CATALOG_MAX_AGE_MS, VIDEO_OPERATIONS, normalizeVideoType, type VideoOperation, type VideoModelCapabilities, type VideoRoutingRequest, type UpscaleSourceCertificate, type VideoEditSourceCertificate } from "../src/lib/ai/video-routing";

function catalogFingerprint(model: Parameters<typeof videoCatalogFingerprint>[0]) {
  return videoCatalogFingerprint(model);
}


const videoType = v.union(
  v.literal("ANIMATED_COMEDY_2D"), v.literal("REALISTIC_SKIT_UGC"), v.literal("PRODUCT_SAAS_LAUNCH"),
  v.literal("MOTION_GRAPHICS"), v.literal("EXPLAINER_STORY"), v.literal("CINEMATIC_FILM"),
  v.literal("MUSIC_VIDEO"), v.literal("SOCIAL_CUTDOWN"),
);
const qualityTier = v.union(v.literal("ECONOMY"), v.literal("STANDARD"), v.literal("PREMIUM"));
const path = v.union(v.literal("AI_VIDEO"), v.literal("MOTION_GRAPHICS"), v.literal("COMPOSITED"));

const catalogInput = v.object({
  provider: v.string(), modelId: v.string(), canonicalSlug: v.optional(v.string()), name: v.optional(v.string()),
  supportedDurations: v.array(v.number()), supportedResolutions: v.array(v.string()),
  supportedAspectRatios: v.array(v.string()), supportedSizes: v.optional(v.array(v.string())), supportedParameters: v.array(v.string()),
  upscaleFactor: v.optional(v.object({ min: v.number(), max: v.number() })), creativityLevels: v.optional(v.array(v.number())),
  estimatedCostPerSecond: v.optional(v.number()), pricingSkus: v.optional(v.record(v.string(), v.number())),
});

function validateCatalogInput(item: { upscaleFactor?: { min: number; max: number }; creativityLevels?: number[]; provider: string; modelId: string; supportedDurations: number[]; supportedResolutions: string[]; supportedAspectRatios: string[]; supportedSizes?: string[]; supportedParameters: string[]; estimatedCostPerSecond?: number; pricingSkus?: Record<string, number> }) {
  if (item.provider !== "openrouter") throw new Error("Only models discovered through the configured provider can be saved.");
  if (!item.modelId.trim() || item.modelId.length > 200) throw new Error("Invalid model identifier.");
  // Some video routes now publish all 44 durations from two through 45 seconds.
  if (item.supportedDurations.length > 64 || item.supportedResolutions.length > 32 || item.supportedAspectRatios.length > 32 || (item.supportedSizes?.length ?? 0) > 64 || item.supportedParameters.length > 100) throw new Error("Model capability data exceeds the allowed size.");
  if (item.upscaleFactor && (!Number.isFinite(item.upscaleFactor.min) || !Number.isFinite(item.upscaleFactor.max) || item.upscaleFactor.min <= 0 || item.upscaleFactor.max < item.upscaleFactor.min)) throw new Error('Invalid upscale factor range.');
  if (item.creativityLevels && (item.creativityLevels.length > 10 || item.creativityLevels.some(value => !Number.isInteger(value) || value < 0) || new Set(item.creativityLevels).size !== item.creativityLevels.length)) throw new Error('Invalid upscale creativity levels.');
  if (item.estimatedCostPerSecond !== undefined && (!Number.isFinite(item.estimatedCostPerSecond) || item.estimatedCostPerSecond < 0)) throw new Error("Invalid model cost.");
  if (item.pricingSkus && (Object.keys(item.pricingSkus).length > 64 || Object.values(item.pricingSkus).some((value) => !Number.isFinite(value) || value < 0))) throw new Error("Invalid model pricing data.");
}

export const listForAdmin = query({
  args: { studioExternalId: v.string() },
  returns: v.object({ catalog: v.array(v.any()), policies: v.array(v.any()) }),
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.studioExternalId);
    const [catalog, policies] = await Promise.all([
      ctx.db.query("videoModelCatalog").withIndex("by_studio", (q) => q.eq("studioExternalId", args.studioExternalId)).take(200),
      ctx.db.query("videoRoutePolicies").withIndex("by_studio", (q) => q.eq("studioExternalId", args.studioExternalId)).take(100),
    ]);
    const oldestAllowed = Date.now() - VIDEO_CATALOG_MAX_AGE_MS;
    return { catalog: catalog.map(model => {
      const current = Boolean(model.catalogFingerprint && model.catalogFingerprint === catalogFingerprint(model) && model.lastSeenAt >= oldestAllowed);
      return { ...model, current, rankable: current && model.available && videoModelEnabled(model.modelId) &&
        model.platformQuarantinedAt === undefined && Boolean(model.reviewedAt) && model.reviewedCatalogFingerprint === model.catalogFingerprint };
    }), policies };
  },
});

export const refreshCatalog = mutation({
  args: { studioExternalId: v.string(), models: v.array(catalogInput) },
  returns: v.object({ count: v.number(), refreshedAt: v.number() }),
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.studioExternalId);
    if (args.models.length > 200) throw new Error("The video model catalog is too large to refresh at once.");
    const timestamp = Date.now();
    for (const model of args.models) {
      validateCatalogInput(model);
      const existing = await ctx.db.query("videoModelCatalog")
        .withIndex("by_studio_model", (q) => q.eq("studioExternalId", args.studioExternalId).eq("modelId", model.modelId)).unique();
      const discovered = {
        provider: model.provider, modelId: model.modelId, canonicalSlug: model.canonicalSlug, name: model.name,
        supportedDurations: model.supportedDurations, supportedResolutions: model.supportedResolutions,
        supportedAspectRatios: model.supportedAspectRatios, supportedSizes: model.supportedSizes, supportedParameters: model.supportedParameters,
        upscaleFactor: model.upscaleFactor, creativityLevels: model.creativityLevels,
        estimatedCostPerSecond: model.estimatedCostPerSecond, pricingSkus: model.pricingSkus,
        // Refresh is a discovery step. A disabled route still needs explicit
        // studio activation, including a model returning after an outage.
        available: existing?.available ?? !reviewedAvatar6(model.modelId), lastSeenAt: timestamp,
        catalogFingerprint: catalogFingerprint(model),
      };
      if (existing) {
        const changed = videoCatalogQuoteFingerprint(existing) !== videoCatalogQuoteFingerprint(discovered) ||
          Boolean(existing.reviewedCatalogFingerprint && existing.reviewedCatalogFingerprint !== discovered.catalogFingerprint);
        await ctx.db.patch(existing._id, { ...discovered,
          ...(changed ? { reviewedAt: undefined, reviewedCatalogFingerprint: undefined, reviewedOperations: [],
            supportsTextToVideo: false, supportsImageReferences: false, supportsVideoReferences: false,
            supportsFirstFrame: false, supportsLastFrame: false, supportsVideoEdit: false, supportsVideoExtension: false,
            supportsAudio: false, supportsAudioReferences: false, supportsPerformanceTransfer: false,
            supportsLipSync: false, supportsUpscale: false, supportsSourceAudioPreservation: false,
            supportsCombinedFrameReferences: false } : {}),
        });
      }
      else await ctx.db.insert("videoModelCatalog", {
        studioExternalId: args.studioExternalId, ...discovered,
        supportsTextToVideo: !reviewedAvatar6(model.modelId), supportsImageReferences: false, supportsVideoReferences: false,
        supportsFirstFrame: false, supportsLastFrame: false, supportsVideoEdit: false,
        supportsVideoExtension: false, supportsAudio: false,
      });
    }
    const seen = new Set(args.models.map((model) => model.modelId));
    const known = await ctx.db.query("videoModelCatalog").withIndex("by_studio", (q) => q.eq("studioExternalId", args.studioExternalId)).take(200);
    for (const model of known) if (!seen.has(model.modelId)) await ctx.db.patch(model._id, {
      available: false, catalogFingerprint: undefined, reviewedAt: undefined, reviewedCatalogFingerprint: undefined, reviewedOperations: [],
    });
    return { count: args.models.length, refreshedAt: timestamp };
  },
});

export const reviewModelCapabilities = mutation({
  args: {
    studioExternalId: v.string(), modelId: v.string(), available: v.boolean(), supportsTextToVideo: v.boolean(),
    supportsImageReferences: v.boolean(), supportsFirstFrame: v.boolean(),
    supportsLastFrame: v.boolean(), supportsAudio: v.boolean(),
    supportsVideoReferences: v.optional(v.boolean()), supportsVideoEdit: v.optional(v.boolean()),
    supportsVideoExtension: v.optional(v.boolean()), supportsAudioReferences: v.optional(v.boolean()),
    supportsPerformanceTransfer: v.optional(v.boolean()), supportsLipSync: v.optional(v.boolean()),
    supportsUpscale: v.optional(v.boolean()), supportsSourceAudioPreservation: v.optional(v.boolean()),
    supportsCombinedFrameReferences: v.optional(v.boolean()), reviewedOperations: v.optional(v.array(v.string())),
  },
  returns: v.object({ reviewedAt: v.number() }),
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.studioExternalId);
    const model = await ctx.db.query("videoModelCatalog")
      .withIndex("by_studio_model", (q) => q.eq("studioExternalId", args.studioExternalId).eq("modelId", args.modelId)).unique();
    if (!model) throw new Error("Refresh the model catalog before reviewing its capabilities.");
    const reviewedAt = Date.now();
    if (args.available && (!videoModelEnabled(model.modelId) || model.platformQuarantinedAt !== undefined ||
      model.catalogFingerprint !== catalogFingerprint(model) || model.lastSeenAt < reviewedAt - VIDEO_CATALOG_MAX_AGE_MS)) {
      throw new Error('Only current and enabled catalog entries can be activated. Refresh and review this model first.');
    }
    const operations = args.reviewedOperations || [];
    if (reviewedAvatar6(args.modelId) && (operations.some(operation => operation !== 'LIP_SYNC') || operations.includes('LIP_SYNC') && !args.supportsImageReferences)) {
      throw new Error("Avatar 6 needs a reviewed portrait and supplied-audio lip sync.");
    }
    for (const operation of operations) {
      if (!(VIDEO_OPERATIONS as readonly string[]).includes(operation)) throw new Error("Unknown reviewed operation.");
      if (["EDIT", "APPEARANCE_EDIT", "OBJECT_REPLACE"].includes(operation) && (!args.supportsVideoEdit || !args.supportsVideoReferences)) throw new Error("Editing requires reviewed source video support.");
      if (operation === "PERFORMANCE_TRANSFER" && (!args.supportsPerformanceTransfer || !args.supportsVideoReferences || !args.supportsImageReferences)) throw new Error("Performance transfer requires reviewed image and video references.");
      if (operation === "EXTEND" && !args.supportsVideoExtension) throw new Error("Continuation must be reviewed separately.");
      if (operation === "LIP_SYNC" && (!args.supportsLipSync || !args.supportsAudioReferences)) throw new Error("Lip sync requires reviewed audio reference support.");
      if (operation === "UPSCALE" && (!args.supportsUpscale || !args.supportsVideoReferences)) throw new Error("Upscaling requires reviewed source video support.");
    }
    await ctx.db.patch(model._id, {
      available: args.available, supportsTextToVideo: args.supportsTextToVideo,
      supportsImageReferences: args.supportsImageReferences, supportsVideoReferences: args.supportsVideoReferences ?? false,
      supportsFirstFrame: args.supportsFirstFrame, supportsLastFrame: args.supportsLastFrame,
      supportsVideoEdit: args.supportsVideoEdit ?? false, supportsVideoExtension: args.supportsVideoExtension ?? false,
      supportsAudio: args.supportsAudio, supportsAudioReferences: args.supportsAudioReferences ?? false,
      supportsPerformanceTransfer: args.supportsPerformanceTransfer ?? false, supportsLipSync: args.supportsLipSync ?? false,
      supportsUpscale: args.supportsUpscale ?? false, supportsSourceAudioPreservation: args.supportsSourceAudioPreservation ?? false,
      supportsCombinedFrameReferences: args.supportsCombinedFrameReferences ?? false,
      reviewedOperations: operations, catalogFingerprint: catalogFingerprint(model), reviewedCatalogFingerprint: catalogFingerprint(model), reviewedAt,
    });
    return { reviewedAt };
  },
});

export const savePolicy = mutation({
  args: {
    studioExternalId: v.string(), videoType, qualityTier, path,
    preferredModelIds: v.array(v.string()), maxCostUsd: v.optional(v.number()),
  },
  returns: v.object({ policyId: v.id("videoRoutePolicies"), updatedAt: v.number() }),
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx, args.studioExternalId);
    if (args.preferredModelIds.length > 8) throw new Error("A route can contain at most eight preferred models.");
    if (new Set(args.preferredModelIds).size !== args.preferredModelIds.length) throw new Error("Preferred models must be unique.");
    if (args.qualityTier === "PREMIUM" && (args.preferredModelIds.length === 0 || args.maxCostUsd === undefined)) throw new Error("Premium routing requires at least one reviewed model and an administrator-set spending cap.");
    if (args.maxCostUsd !== undefined && (!Number.isFinite(args.maxCostUsd) || args.maxCostUsd <= 0)) throw new Error("The maximum route cost must be positive.");
    for (const modelId of args.preferredModelIds) {
      const model = await ctx.db.query("videoModelCatalog")
        .withIndex("by_studio_model", (q) => q.eq("studioExternalId", args.studioExternalId).eq("modelId", modelId)).unique();
      if (!model || !videoModelEnabled(model.modelId) || model.platformQuarantinedAt !== undefined || !model.available || !model.reviewedAt || model.reviewedCatalogFingerprint !== catalogFingerprint(model) || model.lastSeenAt < Date.now() - VIDEO_CATALOG_MAX_AGE_MS) throw new Error(`Model ${modelId} must be refreshed from the live catalog and capability-reviewed before activation.`);
      if (args.path !== "MOTION_GRAPHICS" && !model.supportsTextToVideo && !model.reviewedOperations?.length) throw new Error(`Model ${modelId} is not reviewed for any supported video operation.`);
    }
    const updatedAt = Date.now();
    const current = await ctx.db.query("videoRoutePolicies").withIndex("by_studio_type_quality", (q) => q
      .eq("studioExternalId", args.studioExternalId).eq("videoType", args.videoType).eq("qualityTier", args.qualityTier)).unique();
    const fields = { path: args.path, preferredModelIds: args.preferredModelIds, maxCostUsd: args.maxCostUsd, updatedByUserId: admin.user._id, updatedAt };
    if (current) {
      await ctx.db.patch(current._id, fields);
      return { policyId: current._id, updatedAt };
    }
    const policyId = await ctx.db.insert("videoRoutePolicies", { studioExternalId: args.studioExternalId, videoType: args.videoType, qualityTier: args.qualityTier, ...fields });
    return { policyId, updatedAt };
  },
});

export const forGeneration = query({
  args: { studioExternalId: v.string(), videoType, qualityTier },
  returns: v.object({ catalog: v.array(v.any()), policy: v.optional(v.any()) }),
  handler: async (ctx, args) => {
    await requireMember(ctx, args.studioExternalId);
    const [catalog, policy] = await Promise.all([
      ctx.db.query("videoModelCatalog").withIndex("by_studio", (q) => q.eq("studioExternalId", args.studioExternalId)).take(200),
      ctx.db.query("videoRoutePolicies").withIndex("by_studio_type_quality", (q) => q
        .eq("studioExternalId", args.studioExternalId).eq("videoType", args.videoType).eq("qualityTier", args.qualityTier)).unique(),
    ]);
    return { catalog: catalog.map(model => ({ ...model, available: model.available && videoModelEnabled(model.modelId) && model.platformQuarantinedAt === undefined })), policy: policy ?? undefined };
  },
});

const refreshQuoteArgs = { projectId: v.id('projects') };

async function staleReviewedQuoteModels(ctx: QueryCtx | MutationCtx, projectId: Id<'projects'>, now: number) {
  const { project } = await requireProjectRole(ctx, projectId, ['OWNER', 'EDITOR']);
  if (project.moderationStatus === 'RESTRICTED') throw new Error('The project is unavailable for generation.');
  const catalog = await ctx.db.query('videoModelCatalog').withIndex('by_studio', q => q.eq('studioExternalId', project.studioExternalId)).take(200);
  return catalog.filter(model => model.provider === 'openrouter' && model.available && videoModelEnabled(model.modelId) && model.platformQuarantinedAt === undefined && model.reviewedAt
    && model.reviewedCatalogFingerprint === catalogFingerprint(model) && model.lastSeenAt < now - VIDEO_CATALOG_MAX_AGE_MS);
}

export const needsReviewedQuoteRefresh = internalQuery({
  args: { ...refreshQuoteArgs, now: v.number() }, returns: v.boolean(),
  handler: async (ctx, { projectId, now }) => (await staleReviewedQuoteModels(ctx, projectId, now)).length > 0,
});

export const recordReviewedQuoteRefresh = internalMutation({
  args: { ...refreshQuoteArgs, fingerprints: v.record(v.string(), v.string()), checkedAt: v.number() }, returns: v.null(),
  handler: async (ctx, { projectId, fingerprints, checkedAt }) => {
    const now = Date.now();
    if (Object.keys(fingerprints).length > 200 || !Number.isFinite(checkedAt) || checkedAt > now + 1000 || checkedAt < now - 30_000) throw new Error('The catalog check expired.');
    for (const model of await staleReviewedQuoteModels(ctx, projectId, now)) {
      if (Object.prototype.hasOwnProperty.call(fingerprints, model.modelId) && fingerprints[model.modelId] === videoCatalogQuoteFingerprint(model)) {
        await ctx.db.patch(model._id, { lastSeenAt: checkedAt });
      }
    }
    return null;
  },
});

/** Refresh matching reviewed rows only. The caller supplies a project ID and
 * cannot attest to catalog data, reactivate a model or edit its review. */
export async function refreshReviewedVideoCatalog(ctx: ActionCtx, projectId: Id<'projects'>) {
  const refs = (internal as unknown as { videoRouting: Record<string, FunctionReference<any, 'internal', any, any>> }).videoRouting;
  if (!await ctx.runQuery(refs.needsReviewedQuoteRefresh, { projectId, now: Date.now() })) return null;
  const live = await discoverOpenRouterVideoModels({
    staleIfError: false, ttlMs: 60_000,
    fetch: (url, init) => fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) }),
  });
  if (live.length > 200 || new Set(live.map(model => model.id)).size !== live.length) throw new Error('The live video catalog exceeds its expected bounds.');
  const fingerprints = Object.fromEntries(live.map(model => [model.id, videoCatalogQuoteFingerprint({ ...model, provider: 'openrouter', modelId: model.id, supportedParameters: model.allowedPassthroughParameters })]));
  if (JSON.stringify(fingerprints).length > 256 * 1024) throw new Error('The live video catalog exceeds its expected bounds.');
  await ctx.runMutation(refs.recordReviewedQuoteRefresh, { projectId, fingerprints, checkedAt: Date.now() });
  return null;
}

export const refreshReviewedForQuote = action({
  args: refreshQuoteArgs, returns: v.null(),
  handler: (ctx, { projectId }) => refreshReviewedVideoCatalog(ctx, projectId),
});


/** Called from job creation inside its transaction. Never accept the caller's
 * provider estimate as a budget authority. Asset authorization must happen in
 * the caller before handing this helper resolved reference requirements. */
export async function validateReviewedVideoJob(ctx: QueryCtx | MutationCtx, args: {
  studioExternalId: string; modelId?: string; request: Record<string, unknown>; estimatedCostUsd?: number;
  productionVersionId: Id<'productionVersions'>; shotId: Id<'shots'>;
  certifiedActionMotionRepair?: boolean;
}) {
  const nested = args.request.constraints && typeof args.request.constraints === "object" ? args.request.constraints as Record<string, unknown> : {};
  const raw = { ...args.request, ...nested };
  const task = raw.task === "EDIT" || raw.task === "EXTEND" || raw.task === "FRAME_TO_VIDEO" ? raw.task : "GENERATE";
  if (raw.operation !== undefined && !(VIDEO_OPERATIONS as readonly unknown[]).includes(raw.operation)) throw new Error("Unsupported video operation.");
  const qualityTier = raw.qualityTier === "PREMIUM" || raw.qualityTier === "ECONOMY" ? raw.qualityTier : "STANDARD";
  const videoType = normalizeVideoType(raw.videoType);
  const policy = await ctx.db.query("videoRoutePolicies").withIndex("by_studio_type_quality", (q) => q.eq("studioExternalId", args.studioExternalId).eq("videoType", videoType).eq("qualityTier", qualityTier)).unique();
  const catalog = await ctx.db.query("videoModelCatalog").withIndex("by_studio", (q) => q.eq("studioExternalId", args.studioExternalId)).take(200);
  const request: VideoRoutingRequest = {
    videoType, task, qualityTier, operation: raw.operation as VideoOperation | undefined,
    externalHumanPortraitAssetIds: await externalHumanPortraits(ctx, { productionVersionId: args.productionVersionId, shotId: args.shotId, referenceAssetIds: Array.isArray(args.request.referenceAssetIds) ? args.request.referenceAssetIds.map(String) : [] }),
    durationSeconds: Number(raw.durationSeconds ?? raw.duration), aspectRatio: String(raw.aspectRatio ?? raw.ratio ?? ""),
    resolution: typeof raw.resolution === "string" ? raw.resolution : undefined,
    hasImageReferences: raw.hasImageReferences === true, hasVideoReference: raw.hasVideoReference === true,
    hasAudioReference: raw.hasAudioReference === true, requiresFirstFrame: raw.requiresFirstFrame === true,
    requiresLastFrame: raw.requiresLastFrame === true, requiresAudio: raw.requiresAudio === true,
    certifiedActionMotionRepair: args.certifiedActionMotionRepair === true,
    imageReferenceCount: typeof raw.imageReferenceCount === "number" ? raw.imageReferenceCount : undefined,
    previousJobId: typeof raw.previousJobId === "string" ? raw.previousJobId : undefined,
    previousModelId: typeof raw.previousModelId === "string" ? raw.previousModelId : undefined,
    requiresMask: raw.requiresMask === true, requiresSourceAudioPreservation: raw.requiresSourceAudioPreservation === true,
    upscaleFactor: typeof raw.upscaleFactor === 'number' ? raw.upscaleFactor : undefined, creativity: typeof raw.creativity === 'number' ? raw.creativity : undefined,
    upscaleSource: raw.upscaleSource as UpscaleSourceCertificate | undefined,
    editSource: raw.editSource as VideoEditSourceCertificate | undefined, sourceRepair: Boolean(args.request.storyRepair),
    motionSource: raw.motionSource as MotionSourceCertificate | undefined,
    videoReferenceCount: typeof raw.videoReferenceCount === 'number' ? raw.videoReferenceCount : undefined,
    avatarPerformance: raw.avatarPerformance as VideoRoutingRequest['avatarPerformance'],
    lipSyncSource: raw.lipSyncSource as VideoRoutingRequest['lipSyncSource'],
    lipSyncPortrait: raw.lipSyncPortrait as VideoRoutingRequest['lipSyncPortrait'],
    audioPolicy: raw.audioPolicy as VideoRoutingRequest['audioPolicy'],
    maximumCostUsd: typeof raw.maximumCostUsd === "number" ? raw.maximumCostUsd : undefined,
  };
  const models: VideoModelCapabilities[] = catalog.map((model) => ({ ...model,
    reviewedOperations: model.reviewedOperations as VideoOperation[] | undefined,
    available: model.available && videoModelEnabled(model.modelId) && model.platformQuarantinedAt === undefined && Boolean(model.reviewedAt) && model.lastSeenAt >= Date.now() - VIDEO_CATALOG_MAX_AGE_MS
      && (!model.reviewedCatalogFingerprint || model.reviewedCatalogFingerprint === catalogFingerprint(model)),
  }));
  const selected = selectGenerationDuration(request, models, policy ? { ...policy, updatedAt: policy.updatedAt } : undefined, raw.durationBridgeAllowed !== true || Array.isArray(raw.dialogueSegments) && raw.dialogueSegments.length > 0);
  const selection = selected.selection;
  if (selection.provider !== "openrouter" || args.modelId !== undefined && selection.modelId !== args.modelId || selection.estimatedCostUsd === undefined) throw new Error("Refresh the reviewed video route before submitting this job.");
  return { estimatedCostUsd: selection.estimatedCostUsd, selection, request: selected.request };
}


const upscaleShotArgs = { productionId: v.id('productions'), shotId: v.id('shots') };
type ReadCtx = QueryCtx | MutationCtx;

/** Resolve the exact immutable input bytes. Uploaded metadata/checksums are not
 * probe authority; storage system metadata is. */
export async function resolveUpscaleSourceCertificate(ctx: ReadCtx, args: { projectId: Id<'projects'>; referenceAssetIds: string[] }): Promise<UpscaleSourceCertificate> {
  if (args.referenceAssetIds.length !== 1) throw new Error('Upscaling requires exactly one project video source.');
  const assetId = ctx.db.normalizeId('assets', args.referenceAssetIds[0]);
  const asset = assetId ? await ctx.db.get(assetId) : null;
  if (!asset || asset.projectId !== args.projectId || asset.scope !== 'PROJECT' || asset.deletedAt || !asset.storageId || !asset.mimeType?.startsWith('video/')) throw new Error('The upscale source is unavailable in this project.');
  const storage = await ctx.db.system.get('_storage', asset.storageId);
  const probe = await ctx.db.query('verifiedMediaProbes').withIndex('by_asset', q => q.eq('assetId', asset._id)).unique();
  if (!storage || !probe || probe.projectId !== args.projectId || probe.storageId !== asset.storageId || probe.checksum !== storage.sha256 || probe.byteSize !== storage.size || !storage.contentType?.startsWith('video/')) throw new Error('Measure the current stored video before requesting an upscale.');
  const timing = probe.videoTiming && probe.videoTimingSourceStorageId === asset.storageId &&
    sha256Equal(probe.videoTimingSourceChecksum, storage.sha256) ? decodedVideoTiming(probe.videoTiming) : undefined;
  const source = { assetId: asset._id, storageId: asset.storageId, checksum: storage.sha256, byteSize: storage.size,
    width: probe.width, height: probe.height, durationSeconds: probe.durationSeconds,
    ...(timing ? { fps: timing.fpsNumerator / timing.fpsDenominator, hasAudio: probe.hasAudio } : {}) };
  if (!validUpscaleSource(source) || !probe.videoCodec) throw new Error('Upscale source exceeds the certified duration, size or dimension limits.');
  return source;
}

export async function resolveVideoEditSourceCertificate(ctx: ReadCtx, args: { projectId: Id<'projects'>; referenceAssetIds: string[] }): Promise<VideoEditSourceCertificate> {
  if (args.referenceAssetIds.length !== 1) throw new Error('Editing requires exactly one project video source.');
  const assetId = ctx.db.normalizeId('assets', args.referenceAssetIds[0]);
  const asset = assetId ? await ctx.db.get(assetId) : null;
  if (!asset || asset.projectId !== args.projectId || asset.scope !== 'PROJECT' || asset.deletedAt || !asset.storageId || !asset.mimeType?.startsWith('video/')) throw new Error('The edit source is unavailable in this project.');
  const storage = await ctx.db.system.get('_storage', asset.storageId);
  const probe = await ctx.db.query('verifiedMediaProbes').withIndex('by_asset', q => q.eq('assetId', asset._id)).unique();
  if (!storage || !probe || probe.projectId !== args.projectId || probe.storageId !== asset.storageId || probe.checksum !== storage.sha256 || probe.byteSize !== storage.size || !storage.contentType?.startsWith('video/')) throw new Error('Measure the current stored video before editing.');
  const source = { assetId: asset._id, storageId: asset.storageId, checksum: storage.sha256, byteSize: storage.size, width: probe.width, height: probe.height, durationSeconds: probe.durationSeconds, hasAudio: probe.hasAudio };
  if (!validVideoEditSource(source) || !probe.videoCodec) throw new Error('Edit source exceeds the documented 15-second/50MiB limits.');
  return source;
}

async function upscaleProbeContext(ctx: ReadCtx, args: { productionId: Id<'productions'>; shotId: Id<'shots'> }, edit = false) {
  const production = await ctx.db.get(args.productionId);
  const shot = await ctx.db.get(args.shotId);
  if (!production?.projectId || !shot || shot.productionId !== production._id || shot.projectId !== production.projectId || shot.productionVersionId !== production.currentVersionId || (edit ? !isSourceVideoEdit(object(shot.metadata).operation) : object(shot.metadata).operation !== 'UPSCALE')) throw new Error('Choose a supported source-video shot in the current project production.');
  const access = await requireProjectRole(ctx, production.projectId, ['OWNER', 'EDITOR']);
  if (access.project.archivedAt || access.project.deletedAt || access.project.moderationStatus === 'RESTRICTED') throw new Error('Restore access to the project before measuring its media.');
  const version = production.currentVersionId ? await ctx.db.get(production.currentVersionId) : null;
  if (!version || version.productionId !== production._id || version.status !== 'APPROVED') throw new Error('Approve the current production before measuring its source video.');
  const continuity = await resolveGenerationContinuity(ctx, { projectId: access.project._id, productionId: production._id, snapshot: version.planningContextSnapshot, explicitResourceVersionIds: object(shot.metadata).resourceVersionIds, referenceAssetIds: shot.requiredAssetIds || [] });
  if (continuity.referenceAssetIds.length !== 1) throw new Error('Upscaling requires exactly one project video source.');
  const assetId = ctx.db.normalizeId('assets', continuity.referenceAssetIds[0]);
  const asset = assetId ? await ctx.db.get(assetId) : null;
  if (!asset || asset.projectId !== access.project._id || asset.scope !== 'PROJECT' || asset.deletedAt || !asset.storageId || !asset.mimeType?.startsWith('video/')) throw new Error('Choose a stored project video for upscaling.');
  const storage = await ctx.db.system.get('_storage', asset.storageId);
  if (!storage || storage.size <= 0 || storage.size > (edit ? 50 * 1024 * 1024 : 50_000_000) || !storage.contentType?.startsWith('video/')) throw new Error('The source video exceeds its documented size limit.');
  const cached = await ctx.db.query('verifiedMediaProbes').withIndex('by_asset', q => q.eq('assetId', asset._id)).unique();
  return { production, project: access.project, asset, storage, cached };
}

export const upscaleSourceContext = internalQuery({ args: upscaleShotArgs, returns: v.any(), handler: async (ctx, args) => {
  const context = await upscaleProbeContext(ctx, args);
  const url = await ctx.storage.getUrl(context.asset.storageId!);
  if (!url) throw new Error('The source video is unavailable.');
  const route = await ctx.db.query('videoModelCatalog').withIndex('by_studio_model', q =>
    q.eq('studioExternalId', context.production.studioExternalId).eq('modelId', 'black-forest-labs/flux-video-upscale')).unique();
  const verifyVideoTiming = route?.upscaleFactor?.max === 5;
  const cached = context.cached && context.cached.storageId === context.asset.storageId && context.cached.checksum === context.storage.sha256 &&
    context.cached.byteSize === context.storage.size && (!verifyVideoTiming || (context.cached.videoTiming &&
      context.cached.videoTimingSourceStorageId === context.asset.storageId && sha256Equal(context.cached.videoTimingSourceChecksum, context.storage.sha256)));
  return { projectId: context.project._id, assetId: context.asset._id, storageId: context.asset.storageId, checksum: context.storage.sha256, byteSize: context.storage.size, url, verifyVideoTiming, ...(cached ? { source: await resolveUpscaleSourceCertificate(ctx, { projectId: context.project._id, referenceAssetIds: [context.asset._id] }) } : {}) };
} });

export const recordUpscaleSourceProbe = internalMutation({
  args: { ...upscaleShotArgs, assetId: v.id('assets'), storageId: v.id('_storage'), checksum: v.string(), byteSize: v.number(), probe: v.any() }, returns: v.any(),
  handler: async (ctx, args) => {
    const context = await upscaleProbeContext(ctx, args);
    if (context.asset._id !== args.assetId || context.asset.storageId !== args.storageId || context.storage.sha256 !== args.checksum || context.storage.size !== args.byteSize) throw new Error('The source storage changed while it was measured.');
    const probe = object(args.probe);
    const source = { assetId: args.assetId, storageId: args.storageId, checksum: args.checksum, byteSize: args.byteSize, width: Number(probe.width), height: Number(probe.height), durationSeconds: Number(probe.durationSeconds) };
    if (!validUpscaleSource(source) || typeof probe.videoCodec !== 'string' || !probe.videoCodec || probe.byteSize !== args.byteSize) throw new Error('Upscale source exceeds the certified duration, size or dimension limits.');
    const timing = probe.videoTiming ? decodedVideoTiming(probe.videoTiming) : undefined;
    if (timing && (typeof probe.hasAudio !== 'boolean' || !sha256Equal(probe.checksum, args.checksum) || timing.fpsNumerator / timing.fpsDenominator > 30 ||
        timing.firstFrameSeconds + timing.durationSeconds > source.durationSeconds + .001)) {
      throw new Error('Choose a video with a verified frame rate of 30 fps or less.');
    }
    const value = { projectId: context.project._id, ...source,
      ...(timing ? { videoTiming: timing, videoTimingSourceStorageId: args.storageId, videoTimingSourceChecksum: args.checksum } : {}),
      videoCodec: probe.videoCodec, hasAudio: probe.hasAudio === true, ...(typeof probe.audioCodec === 'string' ? { audioCodec: probe.audioCodec } : {}), probedAt: Date.now() };
    if (context.cached) await ctx.db.patch(context.cached._id, value); else await ctx.db.insert('verifiedMediaProbes', value);
    return timing ? { ...source, fps: timing.fpsNumerator / timing.fpsDenominator, hasAudio: probe.hasAudio === true } : source;
  },
});

/** Authenticated, no inference: probe a canonical storage URL through the
 * existing renderer. Only the internal mutation can write the certificate. */
export const prepareUpscaleSource = action({ args: upscaleShotArgs, returns: v.any(), handler: async (ctx, args): Promise<UpscaleSourceCertificate> => {
  const refs = (internal as unknown as { videoRouting: Record<string, FunctionReference<any, 'internal', any, any>> }).videoRouting;
  const context = await ctx.runQuery(refs.upscaleSourceContext, args);
  if (context.source) return context.source;
  const base = process.env.RENDER_WORKER_URL?.trim();
  const secret = process.env.RENDER_WORKER_SHARED_SECRET?.trim();
  if (!base || !secret) throw new Error('Source video measurement is not configured.');
  const response = await fetch(base.replace(/\/$/, '') + '/media/probe', { method: 'POST', headers: { 'content-type': 'application/json', 'x-finalframe-worker-secret': secret }, body: JSON.stringify({
    url: context.url, kind: 'video', ...(context.verifyVideoTiming ? { verifyVideoTiming: true, checksum: context.checksum, byteSize: context.byteSize } : {}),
  }), redirect: 'error', signal: AbortSignal.timeout(70_000) });
  if (!response.ok) throw new Error('The source video could not be measured.');
  return ctx.runMutation(refs.recordUpscaleSourceProbe, { ...args, assetId: context.assetId, storageId: context.storageId, checksum: context.checksum, byteSize: context.byteSize, probe: await response.json() });
} });

export const editSourceContext = internalQuery({ args: upscaleShotArgs, returns: v.any(), handler: async (ctx, args) => {
  const context = await upscaleProbeContext(ctx, args, true);
  const url = await ctx.storage.getUrl(context.asset.storageId!);
  if (!url) throw new Error('The source video is unavailable.');
  const cached = context.cached && context.cached.storageId === context.asset.storageId && context.cached.checksum === context.storage.sha256 && context.cached.byteSize === context.storage.size;
  return { projectId: context.project._id, assetId: context.asset._id, storageId: context.asset.storageId, checksum: context.storage.sha256, byteSize: context.storage.size, url, ...(cached ? { source: await resolveVideoEditSourceCertificate(ctx, { projectId: context.project._id, referenceAssetIds: [context.asset._id] }) } : {}) };
} });
export const recordEditSourceProbe = internalMutation({
  args: { ...upscaleShotArgs, assetId: v.id('assets'), storageId: v.id('_storage'), checksum: v.string(), byteSize: v.number(), probe: v.any() }, returns: v.any(),
  handler: async (ctx, args) => {
    const context = await upscaleProbeContext(ctx, args, true);
    if (context.asset._id !== args.assetId || context.asset.storageId !== args.storageId || context.storage.sha256 !== args.checksum || context.storage.size !== args.byteSize) throw new Error('The source storage changed while it was measured.');
    const probe = object(args.probe);
    const source = { assetId: args.assetId, storageId: args.storageId, checksum: args.checksum, byteSize: args.byteSize, width: Number(probe.width), height: Number(probe.height), durationSeconds: Number(probe.durationSeconds), hasAudio: probe.hasAudio === true };
    if (!validVideoEditSource(source) || typeof probe.videoCodec !== 'string' || !probe.videoCodec || typeof probe.hasAudio !== 'boolean' || probe.byteSize !== args.byteSize) throw new Error('Edit source exceeds the documented 15-second/50MiB limits.');
    const value = { projectId: context.project._id, ...source, videoCodec: probe.videoCodec, ...(typeof probe.audioCodec === 'string' ? { audioCodec: probe.audioCodec } : {}), probedAt: Date.now() };
    if (context.cached) await ctx.db.patch(context.cached._id, value); else await ctx.db.insert('verifiedMediaProbes', value);
    return source;
  },
});
export const prepareEditSource = action({ args: upscaleShotArgs, returns: v.any(), handler: async (ctx, args): Promise<VideoEditSourceCertificate> => {
  const refs = (internal as unknown as { videoRouting: Record<string, FunctionReference<any, 'internal', any, any>> }).videoRouting;
  const context = await ctx.runQuery(refs.editSourceContext, args);
  if (context.source) return context.source;
  const base = process.env.RENDER_WORKER_URL?.trim(); const secret = process.env.RENDER_WORKER_SHARED_SECRET?.trim();
  if (!base || !secret) throw new Error('Source video measurement is not configured.');
  const response = await fetch(base.replace(/\/$/, '') + '/media/probe', { method: 'POST', headers: { 'content-type': 'application/json', 'x-finalframe-worker-secret': secret }, body: JSON.stringify({ url: context.url, kind: 'video' }), redirect: 'error', signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error('The source video could not be measured.');
  return ctx.runMutation(refs.recordEditSourceProbe, { ...args, assetId: context.assetId, storageId: context.storageId, checksum: context.checksum, byteSize: context.byteSize, probe: await response.json() });
} });


function validMotionImage(probe: Record<string, unknown>, mimeType: string | undefined, byteSize: number) {
  const c=REVIEWED_OPERATION_CONTRACTS.promptMotion, width=Number(probe.width),height=Number(probe.height);
  return Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>=c.minimumImageDimension&&height>=c.minimumImageDimension&&width<=c.maximumImageDimension&&height<=c.maximumImageDimension&&width/height>=c.minimumImageAspectRatio&&width/height<=c.maximumImageAspectRatio&&byteSize>0&&byteSize<=c.maximumImageBytes&&(mimeType==='image/png'&&probe.imageCodec==='png'||mimeType==='image/jpeg'&&probe.imageCodec==='mjpeg');
}

export async function resolveMotionIdentityCertificate(ctx: ReadCtx, args: {projectId:Id<'projects'>;referenceAssetIds:string[];actorId?:Id<'users'>}) {
  const images=[];
  for(const raw of args.referenceAssetIds){const id=ctx.db.normalizeId('assets',raw),asset=id?await ctx.db.get(id):null;if(asset?.mimeType?.startsWith('image/'))images.push(asset);}
  if(images.length!==1)throw new Error('Choose one approved identity image for motion guidance.');
  const asset=images[0],storage=asset.storageId?await ctx.db.system.get('_storage',asset.storageId):null;
  const probe=await ctx.db.query('verifiedImageProbes').withIndex('by_asset',q=>q.eq('assetId',asset._id)).unique();
  if(asset.projectId!==args.projectId||asset.scope!=='PROJECT'||asset.deletedAt||!asset.storageId||!storage||!sha256Equal(asset.checksum,storage.sha256)||!normalizeSha256(storage.sha256)||asset.mimeType!==storage.contentType||!probe||probe.projectId!==args.projectId||probe.storageId!==asset.storageId||!sha256Equal(probe.checksum,storage.sha256)||probe.byteSize!==storage.size||!validMotionImage(probe,asset.mimeType,storage.size))throw new Error('Measure the current identity image within supported image bounds.');
  await requireApprovedResource(ctx,args.projectId,'asset',asset._id,undefined,args.actorId);
  return {assetId:asset._id,storageId:asset.storageId,checksum:storage.sha256,byteSize:storage.size,width:probe.width,height:probe.height,imageCodec:probe.imageCodec,mimeType:asset.mimeType};
}

/** Resolve only the two explicitly named, approved project inputs. Shared
 * metadata and caller-supplied source certificates are never probe authority. */
export async function resolveMotionSourceCertificate(ctx: ReadCtx, args: { projectId: Id<'projects'>; referenceAssetIds: string[]; referenceBindings: unknown; actorId?: Id<'users'> }): Promise<MotionSourceCertificate> {
  if (args.referenceAssetIds.length !== 2 || new Set(args.referenceAssetIds).size !== 2) throw new Error('Motion guidance needs one approved source performance video and one identity image.');
  const assets = await Promise.all(args.referenceAssetIds.map(async raw => {
    const id = ctx.db.normalizeId('assets', raw);
    const asset = id ? await ctx.db.get(id) : null;
    const storage = asset?.storageId ? await ctx.db.system.get('_storage', asset.storageId) : null;
    if (!asset || asset.projectId !== args.projectId || asset.scope !== 'PROJECT' || asset.deletedAt || !asset.storageId || !storage || !normalizeSha256(storage.sha256) || !sha256Equal(asset.checksum, storage.sha256) || asset.mimeType !== storage.contentType) throw new Error('The motion inputs must be current checksummed media in this project.');
    await requireApprovedResource(ctx, args.projectId, 'asset', asset._id, undefined, args.actorId);
    return { asset, storage };
  }));
  const video = assets.find(({asset}) => asset.mimeType === 'video/mp4');
  const image = assets.find(({asset}) => ['image/png','image/jpeg'].includes(asset.mimeType ?? ''));
  const bindings = resolveShotReferencePrompt({ prompt: '', referenceAssetIds: args.referenceAssetIds, referenceBindings: args.referenceBindings, assets: assets.map(({asset}) => ({id:asset._id,mimeType:asset.mimeType!})) }).referenceBindings;
  if (!video || !image || bindings.length !== 2 || !bindings.some(binding => binding.assetId === video.asset._id && binding.role === 'SOURCE_PERFORMANCE') || !bindings.some(binding => binding.assetId === image.asset._id && binding.role === 'IDENTITY')) throw new Error('Explicitly name the source video as performance and the portrait as identity.');
  const imageProbe=await ctx.db.query('verifiedImageProbes').withIndex('by_asset',q=>q.eq('assetId',image.asset._id)).unique();
  if(!imageProbe||imageProbe.projectId!==args.projectId||imageProbe.storageId!==image.asset.storageId||!sha256Equal(imageProbe.checksum,image.storage.sha256)||imageProbe.byteSize!==image.storage.size||!validMotionImage(imageProbe,image.asset.mimeType,image.storage.size))throw new Error('Measure the current identity image within the supported image bounds before motion guidance.');
  const probe = await ctx.db.query('verifiedMediaProbes').withIndex('by_asset', q => q.eq('assetId', video.asset._id)).unique();
  if (!probe || probe.projectId !== args.projectId || probe.storageId !== video.asset.storageId || probe.videoTimingSourceStorageId !== video.asset.storageId || !sha256Equal(probe.checksum,video.storage.sha256) || !sha256Equal(probe.videoTimingSourceChecksum,video.storage.sha256) || probe.byteSize !== video.storage.size) throw new Error('Measure the current motion source video before requesting a quote.');
  const source = { assetId:video.asset._id,storageId:video.asset.storageId!,checksum:video.storage.sha256,byteSize:video.storage.size,mimeType:'video/mp4' as const,videoCodec:probe.videoCodec,width:probe.width,height:probe.height,durationSeconds:probe.durationSeconds,videoTiming:decodedVideoTiming(probe.videoTiming) };
  if (!validMotionSource(source as MotionSourceCertificate)) throw new Error('Use a measured 2–4 second MP4/H264 performance within the supported size and dimensions.');
  return source as MotionSourceCertificate;
}

async function motionProbeContext(ctx: ReadCtx, args: {productionId:Id<'productions'>;shotId:Id<'shots'>}) {
  const production = await ctx.db.get(args.productionId), shot = await ctx.db.get(args.shotId);
  if (!production?.projectId || !shot || shot.projectId !== production.projectId || shot.productionId !== production._id || shot.productionVersionId !== production.currentVersionId || object(shot.metadata).operation !== 'PERFORMANCE_TRANSFER') throw new Error('Choose a motion-guidance shot in the current project production.');
  const access = await requireProjectRole(ctx, production.projectId, ['OWNER','EDITOR']);
  if (access.project.archivedAt || access.project.deletedAt || access.project.moderationStatus === 'RESTRICTED') throw new Error('Restore project access before measuring media.');
  const version = production.currentVersionId ? await ctx.db.get(production.currentVersionId) : null;
  if (!version || version.productionId !== production._id || version.status !== 'APPROVED') throw new Error('Approve the current plan before measuring its source performance.');
  const continuity = await resolveGenerationContinuity(ctx,{projectId:production.projectId,productionId:production._id,snapshot:version.planningContextSnapshot,explicitResourceVersionIds:object(shot.metadata).resourceVersionIds,referenceAssetIds:shot.requiredAssetIds??[]});
  if (continuity.referenceAssetIds.length !== 2) throw new Error('Motion guidance needs exactly one source video and one identity image.');
  const rows = await Promise.all(continuity.referenceAssetIds.map(async raw => { const id=ctx.db.normalizeId('assets',raw);return id?await ctx.db.get(id):null; }));
  const video = rows.find(asset => asset?.mimeType === 'video/mp4'), image=rows.find(asset => ['image/png','image/jpeg'].includes(asset?.mimeType??''));
  const bindings=resolveShotReferencePrompt({prompt:'',referenceAssetIds:continuity.referenceAssetIds,referenceBindings:object(shot.metadata).referenceBindings,assets:rows.filter(asset=>asset!==null).map(asset=>({id:asset._id,mimeType:asset.mimeType??''}))}).referenceBindings;
  if (!video || !image || bindings.length!==2 || !bindings.some(binding=>binding.assetId===video._id&&binding.role==='SOURCE_PERFORMANCE') || !bindings.some(binding=>binding.assetId===image._id&&binding.role==='IDENTITY')) throw new Error('Choose an explicit source performance video and identity image.');
  for (const asset of [video,image]) {
    if(asset.projectId!==production.projectId||asset.scope!=='PROJECT'||asset.deletedAt||!asset.storageId)throw new Error('Select active project motion inputs.');
    await requireApprovedResource(ctx,production.projectId,'asset',asset._id);
  }
  const storage=await ctx.db.system.get('_storage',video.storageId!);
  if(!storage||storage.contentType!=='video/mp4'||!normalizeSha256(storage.sha256)||!sha256Equal(video.checksum,storage.sha256)||storage.size<=0||storage.size>32_000_000)throw new Error('Choose a checksummed MP4 performance no larger than32MB.');
  const cached=await ctx.db.query('verifiedMediaProbes').withIndex('by_asset',q=>q.eq('assetId',video._id)).unique();
  const imageStorage=await ctx.db.system.get('_storage',image.storageId!);
  const imageContract=REVIEWED_OPERATION_CONTRACTS.promptMotion;
  if(!imageStorage||imageStorage.contentType!==image.mimeType||!normalizeSha256(imageStorage.sha256)||!sha256Equal(image.checksum,imageStorage.sha256)||imageStorage.size<=0||imageStorage.size>imageContract.maximumImageBytes)throw new Error('Choose current checksummed project PNG or JPEG identity media within supported size.');
  return {projectId:production.projectId,video,storage,image,imageStorage,cached,referenceAssetIds:continuity.referenceAssetIds,referenceBindings:bindings};
}

export const motionSourceContext=internalQuery({args:upscaleShotArgs,returns:v.any(),handler:async(ctx,args)=>{
  const context=await motionProbeContext(ctx,args),url=await ctx.storage.getUrl(context.video.storageId!);
  if(!url)throw new Error('The source performance is unavailable.');
  let source:MotionSourceCertificate|undefined;
  try { source=await resolveMotionSourceCertificate(ctx,context); } catch { /* Reprobe missing/stale technical evidence; authorization was checked above. */ }
  const imageUrl=await ctx.storage.getUrl(context.image.storageId!);if(!imageUrl)throw new Error('Identity image unavailable.');
  return {projectId:context.projectId,assetId:context.video._id,storageId:context.video.storageId,checksum:context.storage.sha256,byteSize:context.storage.size,url,identity:{assetId:context.image._id,storageId:context.image.storageId,checksum:context.imageStorage.sha256,byteSize:context.imageStorage.size,mimeType:context.image.mimeType,url:imageUrl},...(source?{source}:{})};
}});
export const recordMotionSourceProbe=internalMutation({args:{...upscaleShotArgs,assetId:v.id('assets'),storageId:v.id('_storage'),checksum:v.string(),byteSize:v.number(),probe:v.any(),identityProbe:v.any()},returns:v.any(),handler:async(ctx,args)=>{
  const context=await motionProbeContext(ctx,args),probe=object(args.probe);
  if(context.video._id!==args.assetId||context.video.storageId!==args.storageId||context.storage.size!==args.byteSize||!sha256Equal(context.storage.sha256,args.checksum)||!sha256Equal(probe.checksum,args.checksum)||probe.byteSize!==args.byteSize||probe.hasVideo!==true||typeof probe.hasAudio!=='boolean')throw new Error('The performance storage changed while it was measured.');
  const source={assetId:args.assetId,storageId:args.storageId,checksum:context.storage.sha256,byteSize:args.byteSize,mimeType:'video/mp4' as const,videoCodec:probe.videoCodec,width:probe.width,height:probe.height,durationSeconds:probe.durationSeconds,videoTiming:decodedVideoTiming(probe.videoTiming)};
  if(!validMotionSource(source as MotionSourceCertificate))throw new Error('Use a measured2–4second MP4/H264 performance within supported bounds.');
  const imageProbe=object(args.identityProbe);
  if(!sha256Equal(imageProbe.checksum,context.imageStorage.sha256)||imageProbe.byteSize!==context.imageStorage.size||imageProbe.mimeType!==context.image.mimeType||imageProbe.frameCount!==1||!validMotionImage(imageProbe,context.image.mimeType,context.imageStorage.size))throw new Error('Identity image measurement changed or exceeds supported image bounds.');
  const imageValue={projectId:context.projectId,assetId:context.image._id,storageId:context.image.storageId!,checksum:context.imageStorage.sha256,byteSize:context.imageStorage.size,width:Number(imageProbe.width),height:Number(imageProbe.height),imageCodec:String(imageProbe.imageCodec),probedAt:Date.now()};
  const cachedImage=await ctx.db.query('verifiedImageProbes').withIndex('by_asset',q=>q.eq('assetId',context.image._id)).unique();
  if(cachedImage)await ctx.db.patch(cachedImage._id,imageValue);else await ctx.db.insert('verifiedImageProbes',imageValue);
  const value={projectId:context.projectId,assetId:args.assetId,storageId:args.storageId,checksum:context.storage.sha256,byteSize:args.byteSize,width:Number(probe.width),height:Number(probe.height),durationSeconds:Number(probe.durationSeconds),videoCodec:'h264',hasAudio:probe.hasAudio,...(typeof probe.audioCodec==='string'?{audioCodec:probe.audioCodec}:{}),videoTiming:source.videoTiming,videoTimingSourceStorageId:args.storageId,videoTimingSourceChecksum:context.storage.sha256,probedAt:Date.now()};
  if(context.cached)await ctx.db.patch(context.cached._id,value);else await ctx.db.insert('verifiedMediaProbes',value);
  return resolveMotionSourceCertificate(ctx,context);
}});
async function readMotionProbe(response: Response) {
  if(!response.ok||!response.body)throw new Error('The motion inputs could not be measured.');
  const reader=response.body.getReader(),parts:Uint8Array[]=[];let size=0;
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>20000)throw new Error('The motion probe exceeded its response limit.');parts.push(part.value);}}finally{await reader.cancel().catch(()=>undefined);}
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
  return JSON.parse(new TextDecoder().decode(bytes));
}
export const prepareMotionSource=action({args:upscaleShotArgs,returns:v.any(),handler:async(ctx,args):Promise<MotionSourceCertificate>=>{
  const refs=(internal as unknown as {videoRouting:Record<string,FunctionReference<any,'internal',any,any>>}).videoRouting;
  const context=await ctx.runQuery(refs.motionSourceContext,args);if(context.source)return context.source;
  const base=process.env.RENDER_WORKER_URL?.trim(),secret=process.env.RENDER_WORKER_SHARED_SECRET?.trim();if(!base||!secret)throw new Error('Source performance measurement is not configured.');
  const measure=async(body:Record<string,unknown>)=>readMotionProbe(await fetch(base.replace(/\/$/,'')+'/media/probe',{method:'POST',headers:{'content-type':'application/json','x-finalframe-worker-secret':secret},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(70000)}));
  const probe=await measure({url:context.url,kind:'video',checksum:context.checksum,byteSize:context.byteSize,verifyVideoTiming:true});
  const identityProbe=await measure({...context.identity,kind:'image'});
  return ctx.runMutation(refs.recordMotionSourceProbe,{...args,assetId:context.assetId,storageId:context.storageId,checksum:context.checksum,byteSize:context.byteSize,probe,identityProbe});
}});
