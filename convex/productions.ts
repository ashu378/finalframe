import { parsePlannedGraphics, validateGraphicsOnlyPlan } from '../src/lib/production/planned-graphics';
import { parseUgcBrief } from '../src/lib/production/ugc-brief';
import { resolveAudioSourceCertificate } from './audioCertificates';
import { makeFunctionReference } from 'convex/server';
import { resolveStoryboardSelection, cloneStoryboardSelection } from './storyboard';
import { parseCreatorIntent } from '../src/lib/production/creator-intent';
import { freezePlanSettings, readPlanSettings, requirePlanDuration } from '../src/lib/production/plan-settings';
import { mutation, query } from "./_generated/server";
import { v, type Infer } from "convex/values";
import { requireCastReadiness, hasApprovedSourceCast, proposedCast, castPlanShots } from "./castReadiness";
import { recipeHash } from "../src/lib/production/recipes/compiler";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireMember, requireProjectAccess, requireProjectRole } from "./authorization";
import { now } from "./_shared";
import { resolvePlanningContinuity } from "./continuityPlanning";
import { selectProjectProduction } from "./projectProductions";
import { paginationOptsValidator } from "convex/server";
import { resolveGenerationContinuity } from "./generationContinuity";
import {getOutputPreset} from '../renderer/src/output-presets';
import {validateShotBindings} from './continuityContracts';
import {automaticPlanningReceipt,validateAutomaticVideoPlan,plannedShotMetadata,planningVideoType} from './planningVideo';

const canonicalShotMetadata=plannedShotMetadata;

/** Explicit draft-only timing edit. Uses decoded source bytes, never a client
 * supplied duration, and preserves every approved snapshot and prior take. */
export const fitTalkingShotToRecording = mutation({
  args: { productionId: v.id('productions'), shotId: v.id('shots'), expectedAudioAssetId: v.id('assets') },
  returns: v.object({ shotSeconds: v.number(), productionSeconds: v.number() }),
  handler: async (ctx, args) => {
    const scope = await castDraftInfo(ctx, args.productionId);
    const access = await requireProjectRole(ctx, scope.production.projectId!, ['OWNER','EDITOR']);
    const shot = scope.shots.find(row => row._id === args.shotId);
    if (scope.version.status !== 'DRAFT' || !['DRAFT','READY'].includes(scope.plan.status) || !shot || record(shot.metadata).operation !== 'LIP_SYNC' || record(shot.metadata).audioPolicy !== 'USE_RECORDING' || !shot.requiredAssetIds?.includes(args.expectedAudioAssetId)) throw new Error('SPEECH_TIMING_DRAFT_REQUIRED');
    const source = await resolveAudioSourceCertificate(ctx, { projectId: access.project._id, assetId: args.expectedAudioAssetId });
    const shotSeconds = Math.ceil(source.durationSeconds * 30) / 30;
    const productionSeconds = scope.shots.reduce((sum, row) => sum + (row._id === shot._id ? shotSeconds : row.durationSeconds), 0);
    if (productionSeconds > 60 || productionSeconds <= 0) throw new Error('SPEECH_TIMING_LIMIT');
    if (shot.durationSeconds === shotSeconds && readPlanSettings(scope.plan.input, scope.production).requestedDurationSeconds === productionSeconds) return { shotSeconds, productionSeconds };
    await ctx.runMutation(makeFunctionReference<'mutation'>('scenes:updateShot'), { shotId: shot._id, expectedMetadata: shot.metadata ?? null, durationSeconds: shotSeconds });
    const input = record(scope.plan.input);
    const settings = readPlanSettings(input, scope.production);
    await ctx.db.patch(scope.plan._id, { input: { ...input, requestedDurationSeconds: productionSeconds, ...(input.durationSeconds !== undefined ? { durationSeconds: productionSeconds } : {}), canonicalPlanSettings: { ...settings, requestedDurationSeconds: productionSeconds } }, updatedAt: now() });
    await ctx.db.patch(scope.version._id, { updatedAt: now() });
    await ctx.db.insert('audit', { studioExternalId: scope.production.studioExternalId, studioId: scope.production.studioId, actorUserId: access.user._id, action: 'DRAFT_SPEECH_TIMING_MATCHED', entityType: 'shot', entityId: shot._id, metadata: { productionId: args.productionId, assetId: source.assetId, checksum: source.checksum, previousSeconds: shot.durationSeconds, shotSeconds, productionSeconds }, createdAt: now() });
    return { shotSeconds, productionSeconds };
  },
});

type ReadCtx = QueryCtx | MutationCtx;
type PlanRecord = Doc<"directorPlans">;

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function stableSerialize(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`;
  return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${stableSerialize((value as Record<string, unknown>)[key])}`).join(",")}}`;
}

function fingerprint(value: unknown): string {
  let hash = 2166136261;
  for (const character of stableSerialize(value)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function planKey(plan: Pick<PlanRecord, "approval"> & { idempotencyKey?: string }): string | undefined {
  if (typeof plan.idempotencyKey === "string" && plan.idempotencyKey.trim()) return plan.idempotencyKey;
  const value = record(plan.approval).idempotencyKey;
  return typeof value === "string" ? value : undefined;
}

function requireIdempotencyKey(value: string) {
  const key = value.trim();
  if (key.length < 8 || key.length > 200) throw new Error("Idempotency key must be between 8 and 200 characters");
  return key;
}

async function authorizedProduction(ctx: ReadCtx, productionId: Id<"productions">) {
  const production = await ctx.db.get(productionId);
  if (!production) throw new Error("Production not found");
  if (production.projectId) {
    const access = await requireProjectAccess(ctx, production.projectId);
    if (access.project.studioExternalId !== production.studioExternalId) throw new Error("Production does not belong to this project");
    return production;
  }
  await requireMember(ctx, production.studioExternalId);
  return production;
}

async function findPlanByKey(ctx: ReadCtx, productionId: Id<"productions">, key: string) {
  const indexed = await ctx.db.query("directorPlans").withIndex("by_idempotency", (q) => q.eq("idempotencyKey", key)).first();
  if (indexed?.productionId === productionId) return indexed;
  const legacyPlans = await ctx.db.query("directorPlans").withIndex("by_production", (q) => q.eq("productionId", productionId)).order("desc").take(200);
  return legacyPlans.find((plan) => planKey(plan) === key);
}

async function validatePlanGraph(ctx: ReadCtx, projectId: Id<"projects">, plan: unknown) {
  const sequences = record(plan).sequences;
  if (!Array.isArray(sequences) || !sequences.length || sequences.length > 60) throw new Error("A bounded sequence plan is required.");
  let shots = 0;
  let duration = 0;
  const assets = new Set<string>();
  for (const sequence of sequences) {
    const scenes = record(sequence).scenes;
    if (!Array.isArray(scenes) || scenes.length > 60) throw new Error("A bounded scene plan is required.");
    for (const scene of scenes) {
      const nested = record(scene).shots;
      if (!Array.isArray(nested) || nested.length > 200) throw new Error("A bounded shot plan is required.");
      for (const shotValue of nested) {
        const shot = record(shotValue);
        if (typeof shot.durationSeconds !== "number" || !Number.isFinite(shot.durationSeconds) || shot.durationSeconds <= 0) throw new Error("Every shot needs a positive duration.");
        duration += shot.durationSeconds;
        if (++shots > 200 || duration > 60) throw new Error("An episode must total at most 60 seconds and 200 shots.");
        if (!Array.isArray(shot.requiredAssetIds) || shot.requiredAssetIds.length > 12) throw new Error("Every shot needs a bounded asset list.");
        for (const id of shot.requiredAssetIds) {
          if (typeof id !== "string") throw new Error("Invalid project asset reference.");
          assets.add(id);
        }
      }
    }
  }
  if (!shots) throw new Error("A plan must contain at least one shot.");
  parsePlannedGraphics(record(plan).graphicCards, duration);
  validateGraphicsOnlyPlan(plan, duration);
  for (const value of assets) {
    const id = ctx.db.normalizeId("assets", value);
    const asset = id ? await ctx.db.get(id) : null;
    if (!asset || asset.projectId !== projectId || asset.scope === "GLOBAL" || asset.deletedAt) throw new Error("Every production asset must be owned by this project. Import global assets first.");
  }
}

async function ensureDraftVersion(ctx: MutationCtx, production: Doc<"productions">, plan: PlanRecord, key: string, timestamp: number) {
  const existing = await ctx.db.query("productionVersions").withIndex("by_source_plan", (q) => q.eq("sourcePlanId", plan._id)).first();
  if (existing) return existing;
  const latest = await ctx.db.query("productionVersions").withIndex("by_production_version", (q) => q.eq("productionId", production._id)).order("desc").first();
  const versionNumber = Math.max(0, latest?.versionNumber ?? 0) + 1;
  const versionId = await ctx.db.insert("productionVersions", {
    productionId: production._id,
    versionNumber,
    status: "DRAFT",
    sourcePlanId: plan._id,
    idempotencyKey: key,
    snapshot: plan.plan,
    planningContextSnapshot: record(plan.input).continuityContext,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  return await ctx.db.get(versionId);
}

async function materializeApprovedPlan(ctx: MutationCtx, production: Doc<"productions">, version: Doc<"productionVersions">, plan: PlanRecord) {
  const existingBible = await ctx.db.query("productionBibles").withIndex("by_version", (q) => q.eq("productionVersionId", version._id)).first();
  const planData = record(plan.plan);
  const bible = record(planData.bible);
  if (version.status === "APPROVED" && !existingBible) await ctx.db.insert("productionBibles", {
    studioExternalId: production.studioExternalId,
    studioId: production.studioId,
    productionId: production._id,
    productionVersionId: version._id,
    versionNumber: version.versionNumber,
    projectContext: bible.projectContext ?? {},
    characters: bible.characters ?? [],
    locations: bible.locations ?? [],
    products: bible.products ?? [],
    style: bible.style ?? {},
    story: bible.story ?? {},
    createdAt: now(),
  });

  const existingGraph = await ctx.db.query("sequences").withIndex("by_version", (q) => q.eq("productionVersionId", version._id)).first();
  if (existingGraph) return;
  const graphStatus = version.status === "APPROVED" ? "APPROVED" as const : "DRAFT" as const;

  const sequences = Array.isArray(planData.sequences) ? planData.sequences : [];
  for (const sequenceValue of sequences) {
    const sequence = record(sequenceValue);
    const sequenceId = await ctx.db.insert("sequences", {
      studioExternalId: production.studioExternalId,
      studioId: production.studioId,
      projectId: production.projectId,
      productionId: production._id,
      productionVersionId: version._id,
      title: typeof sequence.title === "string" ? sequence.title : "Untitled sequence",
      description: typeof sequence.description === "string" ? sequence.description : "",
      orderIndex: typeof sequence.orderIndex === "number" ? sequence.orderIndex : 0,
      status: graphStatus,
    });
    const scenes = Array.isArray(sequence.scenes) ? sequence.scenes : [];
    for (const sceneValue of scenes) {
      const scene = record(sceneValue);
      const sceneId = await ctx.db.insert("scenes", {
        studioExternalId: production.studioExternalId,
        studioId: production.studioId,
        projectId: production.projectId,
        productionId: production._id,
        productionVersionId: version._id,
        sequenceId,
        title: typeof scene.title === "string" ? scene.title : "Untitled scene",
        purpose: typeof scene.purpose === "string" ? scene.purpose : "",
        visualDirection: typeof scene.visualDirection === "string" ? scene.visualDirection : "",
        orderIndex: typeof scene.orderIndex === "number" ? scene.orderIndex : 0,
        status: graphStatus,
      });
      const shots = Array.isArray(scene.shots) ? scene.shots : [];
      for (const shotValue of shots) {
        const shot = record(shotValue);
        const insertedShotId = await ctx.db.insert("shots", {
          studioExternalId: production.studioExternalId,
          studioId: production.studioId,
          projectId: production.projectId,
          productionId: production._id,
          productionVersionId: version._id,
          sequenceId,
          sceneId,
          title: typeof shot.title === "string" ? shot.title : "Untitled shot",
          prompt: typeof shot.prompt === "string" ? shot.prompt : "",
          durationSeconds: typeof shot.durationSeconds === "number" ? shot.durationSeconds : 1,
          orderIndex: typeof shot.orderIndex === "number" ? shot.orderIndex : 0,
          camera: shot.camera ?? {},
          requiredAssetIds: Array.isArray(shot.requiredAssetIds) ? shot.requiredAssetIds.filter((id): id is string => typeof id === "string") : [],
          metadata: canonicalShotMetadata(shot),
          status: graphStatus,
        });
        if (record(canonicalShotMetadata(shot)).storyboard) {
          const copied = await cloneStoryboardSelection(ctx,{projectId:production.projectId!,productionId:production._id,productionVersionId:version._id,shotId:insertedShotId,metadata:canonicalShotMetadata(shot)});
          await ctx.db.patch(insertedShotId,{metadata:copied});
        }
      }
    }
  }
}

/** Freeze the actual editable draft graph, including deliberate resource
 * bindings, rather than approving the stale original provider response. */
export async function draftSnapshot(ctx: ReadCtx, version: Doc<"productionVersions">, original: unknown) {
  const sequences = await ctx.db.query("sequences").withIndex("by_version", (q) => q.eq("productionVersionId", version._id)).take(201);
  if (sequences.length > 200) throw new Error("This production has too many sequences.");
  const result = [];
  let totalShots = 0;
  let durationSeconds = 0;
  for (const sequence of sequences.filter((row) => row.status !== "DELETED" && row.status !== "ARCHIVED").sort((a, b) => a.orderIndex - b.orderIndex)) {
    const scenes = await ctx.db.query("scenes").withIndex("by_sequence", (q) => q.eq("sequenceId", sequence._id)).take(201);
    if (scenes.length > 200) throw new Error("This sequence has too many scenes.");
    const nested = [];
    for (const scene of scenes.filter((row) => row.status !== "DELETED" && row.status !== "ARCHIVED").sort((a, b) => a.orderIndex - b.orderIndex)) {
      const shots = await ctx.db.query("shots").withIndex("by_scene", (q) => q.eq("sceneId", scene._id)).take(201);
      if (shots.length > 200) throw new Error("This scene has too many shots.");
      const activeShots = shots.filter((row) => row.status !== "DELETED" && row.status !== "ARCHIVED").sort((a, b) => a.orderIndex - b.orderIndex);
      totalShots += activeShots.length;
      durationSeconds += activeShots.reduce((sum, shot) => sum + shot.durationSeconds, 0);
      const canonicalMetadata = new Map<string, unknown>();
      for (const shot of activeShots) {
        const selection = await resolveStoryboardSelection(ctx,{projectId:shot.projectId!,productionId:version.productionId,productionVersionId:version._id,shotId:shot._id,metadata:shot.metadata,requiredAssetIds:shot.requiredAssetIds});
        const {storyboardSelection:_untrusted,...metadata}=record(shot.metadata);
        canonicalMetadata.set(shot._id,{...metadata,...(selection?{storyboardSelection:selection}:{})});
      }
      nested.push({ title: scene.title, purpose: scene.purpose, visualDirection: scene.visualDirection, orderIndex: scene.orderIndex,
        shots: activeShots.map((shot) => ({ title: shot.title, prompt: shot.prompt, durationSeconds: shot.durationSeconds, orderIndex: shot.orderIndex, camera: shot.camera ?? {}, requiredAssetIds: shot.requiredAssetIds ?? [], metadata: canonicalMetadata.get(shot._id) ?? {} })) });
    }
    result.push({ title: sequence.title, description: sequence.description, orderIndex: sequence.orderIndex, scenes: nested });
  }
  if (totalShots < 1 || totalShots > 200 || !Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 60) throw new Error("An approved episode must contain shots totaling at most 60 seconds.");
  return { ...record(original), sequences: result };
}

const createPlanArgs = {
    studioExternalId: v.string(), projectExternalId: v.string(), workflow: v.string(), inputMode: v.string(),
    durationSeconds: v.number(), language: v.string(), outputPreset: v.string(), input: v.any(), plan: v.any(),
    estimate: v.any(), idempotencyKey: v.optional(v.string()), productionId: v.optional(v.id("productions")),
  };
const createPlanValidator = v.object(createPlanArgs);
export async function createCanonicalPlan(ctx: MutationCtx, args: Infer<typeof createPlanValidator>, privateBinding?: { receiptCreatorUserId?: Id<"users"> }) {
    getOutputPreset(args.outputPreset);
    const member = await requireMember(ctx, args.studioExternalId);
    const project = await ctx.db.query("projects").withIndex("by_external_id", (q) => q.eq("externalId", args.projectExternalId)).unique();
    if (!project || project.studioExternalId !== member.studio.externalId) throw new Error("Project not found");
    const access = await requireProjectRole(ctx, project._id, ["OWNER", "EDITOR"]);
    await validatePlanGraph(ctx, project._id, args.plan);

    const sourceInput = freezePlanSettings(args.input,args);
    const creatorIntent = parseCreatorIntent(sourceInput.creatorIntent);
    const ugcBrief = parseUgcBrief(sourceInput.ugcBrief);
    if (ugcBrief) sourceInput.ugcBrief = ugcBrief;
    if (creatorIntent) sourceInput.creatorIntent = creatorIntent;
    if (sourceInput.castBindingReview && !privateBinding) throw new Error("RECIPE_CAST_BINDING_CHANGED");
    let production = await selectProjectProduction(ctx, project, args.productionId);
    const requestedVideoType=planningVideoType(sourceInput,production?.projectType??project.projectType);
    if (production && production.studioExternalId !== member.studio.externalId) throw new Error("Project not found");
    if (!production) {
      const productionId = await ctx.db.insert("productions", {
        externalProjectId: args.projectExternalId,
        projectId: project._id,
        projectType: requestedVideoType,
        plannedDurationSeconds: args.durationSeconds,
        studioExternalId: member.studio.externalId,
        studioId: member.studio._id,
        workflow: args.workflow,
        inputMode: args.inputMode,
        requestedDurationSeconds: args.durationSeconds,
        language: args.language,
        outputPreset: args.outputPreset,
        status: "PLANNING",
        createdByExternalId: member.identity.externalId,
        createdByUserId: member.user._id,
        createdAt: now(),
        updatedAt: now(),
      });
      production = await ctx.db.get(productionId);
    } else if (production.projectId && production.projectId !== project._id) {
      throw new Error("Production does not belong to this project");
    } else {
      // Identity backfill is additive; draft/replay must not rewrite the
      // settings still used by an earlier approved current version.
      if(!production.projectId||!production.projectType){await ctx.db.patch(production._id, {projectId:project._id,projectType:production.projectType??project.projectType});production=await ctx.db.get(production._id);}
    }
    if (!production) throw new Error("Unable to create production");

    sourceInput.videoType=requestedVideoType;
    const requestedBible = typeof sourceInput.continuityBibleId === "string" ? sourceInput.continuityBibleId : undefined;
    const bibleId = requestedBible ? ctx.db.normalizeId("continuityBibles", requestedBible) : undefined;
    if (requestedBible && !bibleId) throw new Error("Choose a valid approved project continuity bible.");
    const continuityContext = await resolvePlanningContinuity(ctx, project._id, production._id, bibleId ?? undefined,String(sourceInput.prompt??sourceInput.script??'').slice(0,256));
    // Initial planning reads the bible before a production exists. Binding that
    // otherwise identical snapshot to its newly created production is expected,
    // not a continuity revision. Also accept an idempotent first-plan replay.
    // Explicit production/episode selections must still match their exact IDs.
    const sourceContext = record(sourceInput.continuityContext);
    const comparisonContext = !args.productionId && sourceContext.productionId === null && sourceContext.episodeId === null && continuityContext?.episodeId === null
      ? { ...continuityContext, productionId: null }
      : continuityContext;
    if (sourceInput.continuityContext && stableSerialize(sourceInput.continuityContext) !== stableSerialize(comparisonContext)) throw new Error("Continuity changed while the plan was being prepared. Refresh its references and create a revised plan.");
    let canonicalInput = continuityContext ? { ...sourceInput, continuityContext } : sourceInput;
    const automaticReceipt=await automaticPlanningReceipt(ctx,project._id,sourceInput,privateBinding?.receiptCreatorUserId ?? access.user._id);
    if(automaticReceipt || sourceInput.timedShotList === true){const planningVideoContract=await validateAutomaticVideoPlan(ctx,project,sourceInput,args.outputPreset,args.durationSeconds,args.plan,production._id,continuityContext);canonicalInput={...canonicalInput,planningVideoContract};}
    else {const {planningVideoContract:_untrusted,...manualInput}=canonicalInput;canonicalInput=manualInput;}
    for(const sequence of record(args.plan).sequences as Array<{scenes:Array<{shots:Record<string,unknown>[]}>}>){
      for(const scene of sequence.scenes)for(const shot of scene.shots)await validateShotBindings(ctx,project._id,continuityContext,canonicalShotMetadata(shot),Number(shot.durationSeconds));
    }

    const {planningVideoContract:_routingEvidence,...identityInput}=canonicalInput;
    const idempotencyKey = requireIdempotencyKey(args.idempotencyKey?.trim() || `canonical-plan:${args.projectExternalId}:${fingerprint({ input: identityInput, plan: args.plan, estimate: args.estimate })}`);
    const existingPlan = await findPlanByKey(ctx, production._id, idempotencyKey);
    // The presenter shortcut may race another tab creating a plan. Never
    // move the production pointer away from a plan created in the meantime.
    if (sourceInput.onlyIfEmpty === true && (production.currentVersionId ||
      (production.currentPlanId && production.currentPlanId !== existingPlan?._id))) {
      throw new Error("PRESENTER_PLAN_EXISTS");
    }
    if (existingPlan) {
      const timestamp = now();
      const version = await ensureDraftVersion(ctx, production, existingPlan, idempotencyKey, timestamp);
      if (version?.status === "DRAFT") await materializeApprovedPlan(ctx, production, version, existingPlan);
      if (version && version.status === "DRAFT") await ctx.db.patch(production._id, { currentPlanId: existingPlan._id, status: "PLANNING", updatedAt: timestamp });
      return { productionId: production._id, planId: existingPlan._id, versionId: version?._id, estimate: existingPlan.estimate };
    }

    const previousPlan = await ctx.db.query("directorPlans").withIndex("by_production_version", (q) => q.eq("productionId", production._id)).order("desc").first();
    const timestamp = now();
    // Creation guards belong to this request, not the saved creative settings.
    const {onlyIfEmpty: _guard, ...savedInput} = canonicalInput;
    const planId = await ctx.db.insert("directorPlans", {
      productionId: production._id,
      versionNumber: Math.max(0, previousPlan?.versionNumber ?? 0) + 1,
      idempotencyKey,
      input: savedInput,
      plan: args.plan,
      estimate: args.estimate,
      status: "READY",
      approval: { state: "DRAFT", idempotencyKey },
      createdByExternalId: access.identity.externalId,
      createdByUserId: access.user._id,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    const createdPlan = await ctx.db.get(planId);
    if (!createdPlan) throw new Error("Unable to create production plan");
    const version = await ensureDraftVersion(ctx, production, createdPlan, idempotencyKey, timestamp);
    if (version) await materializeApprovedPlan(ctx, production, version, createdPlan);
    await ctx.db.patch(production._id, { plannedDurationSeconds:args.durationSeconds,currentPlanId: planId, status: "PLANNING", updatedAt: timestamp });
    return { productionId: production._id, planId, versionId: version?._id, estimate: args.estimate };
}
export const createPlan = mutation({ args: createPlanArgs, returns: v.any(), handler: (ctx, args) => createCanonicalPlan(ctx, args) });

/** A no-cost authored revision uses the canonical plan/version path. It does
 * not ask a model to reconstruct approved shots or discard their frames. */
export const copyApprovedToDraft = mutation({
  args:{productionId:v.id('productions'),sourceVersionId:v.id('productionVersions')},returns:v.any(),
  handler:async(ctx,args)=>{
    const production=await ctx.db.get(args.productionId),source=await ctx.db.get(args.sourceVersionId);
    if(!production?.projectId||!source||source.productionId!==production._id||source.status!=='APPROVED'||production.currentVersionId!==source._id)throw new Error('Choose the current approved production version to revise.');
    const access=await requireProjectRole(ctx,production.projectId,['OWNER','EDITOR']);
    const previous=await ctx.db.get(source.sourcePlanId);
    if(!previous||previous.productionId!==production._id)throw new Error('Approved plan unavailable.');
    if(production.currentPlanId!==previous._id){
      const current=production.currentPlanId?await ctx.db.get(production.currentPlanId):null;
      if(current&&record(current.input).revisionOfVersionId===source._id){const version=await ctx.db.query('productionVersions').withIndex('by_source_plan',q=>q.eq('sourcePlanId',current._id)).unique();if(version?.status==='DRAFT')return{productionId:production._id,planId:current._id,versionId:version._id,replayed:true};}
      throw new Error('A newer draft already exists. Open it instead of replacing its edits.');
    }
    const {onlyIfEmpty:_legacyGuard,planningReceipt,castBindingReview:_binding,planningVideoContract:_routing,...retained}=record(previous.input);
    const settings=readPlanSettings(previous.input,production);
    const result=await createCanonicalPlan(ctx,{studioExternalId:production.studioExternalId,projectExternalId:access.project.externalId!,productionId:production._id,workflow:settings.workflow,inputMode:settings.mode,durationSeconds:settings.requestedDurationSeconds,language:settings.language,outputPreset:settings.outputPreset,input:{...retained,manualRevision:true,revisionOfVersionId:source._id,sourcePlanId:previous._id,...(planningReceipt?{sourcePlanningReceipt:planningReceipt}:{})},plan:source.snapshot,estimate:{providerPurchases:0,revisionOfVersionId:source._id},idempotencyKey:`authored-revision:${source._id}`});
    if(!result.versionId)throw new Error('Production revision could not be created.');
    await ctx.db.insert('audit',{studioExternalId:production.studioExternalId,studioId:production.studioId,actorUserId:access.user._id,action:'PRODUCTION_AUTHORED_REVISION_CREATED',entityType:'productionVersion',entityId:String(result.versionId),metadata:{productionId:production._id,sourceVersionId:source._id,sourcePlanId:previous._id,providerPurchases:0},createdAt:Date.now()});
    return{...result,replayed:false};
  },
});

export const approvePlan = mutation({
  args: { planId: v.id("directorPlans"), idempotencyKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const planRecord = await ctx.db.get(args.planId);
    if (!planRecord) throw new Error("Plan not found");
    const production = await authorizedProduction(ctx, planRecord.productionId);
    if (!production.projectId) throw new Error("Production is not attached to a project");
    const access = await requireProjectRole(ctx, production.projectId, ["OWNER", "EDITOR"]);
    const existingVersion = await ctx.db.query("productionVersions").withIndex("by_source_plan", (q) => q.eq("sourcePlanId", planRecord._id)).first();
    if (existingVersion?.status === "APPROVED") return { productionId: production._id, versionId: existingVersion._id };
    if (planRecord.status === "SUPERSEDED") throw new Error("A superseded plan cannot be approved");
    if (planRecord.status !== "READY" && planRecord.status !== "DRAFT") throw new Error("Plan is not ready for approval");

    const timestamp = now();
    const key = requireIdempotencyKey(args.idempotencyKey?.trim() || `approval:${planRecord._id.toString()}`);
    const version = existingVersion ?? await ensureDraftVersion(ctx, production, planRecord, planKey(planRecord) || key, timestamp);
    if (!version) throw new Error("Unable to create production draft version");
    if (version.status !== "DRAFT") throw new Error("This production version cannot be approved");
    await materializeApprovedPlan(ctx, production, version, planRecord);
    // Freeze exactly the same server-derived frame receipt into the actual
    // draft row and approved descriptor; caller-authored receipts are removed.
    const authoredShots=await ctx.db.query('shots').withIndex('by_version',q=>q.eq('productionVersionId',version._id)).take(201);
    if(authoredShots.length>200)throw new Error('Production shot limit exceeded.');
    for(const shot of authoredShots){
      if(!record(shot.metadata).storyboard&&!record(shot.metadata).storyboardSelection)continue;
      if(shot.projectId!==production.projectId||shot.productionId!==production._id)throw new Error('STORYBOARD_SELECTION_INVALID');
      const selection=await resolveStoryboardSelection(ctx,{projectId:production.projectId,productionId:production._id,productionVersionId:version._id,shotId:shot._id,metadata:shot.metadata,requiredAssetIds:shot.requiredAssetIds});
      const {storyboardSelection:_untrusted,...metadata}=record(shot.metadata);
      await ctx.db.patch(shot._id,{metadata:{...metadata,...(selection?{storyboardSelection:selection}:{})}});
    }
    const snapshot = await draftSnapshot(ctx, version, planRecord.plan);
    await validatePlanGraph(ctx, production.projectId, snapshot);
    await requireCastReadiness(ctx, production.projectId, snapshot, version.planningContextSnapshot);
    const planningInput = record(planRecord.input);
    const settings=readPlanSettings(planningInput,production);requirePlanDuration(snapshot,settings);
    if(await automaticPlanningReceipt(ctx,production.projectId,planningInput,await castReceiptAuthor(ctx,planRecord)) || planningInput.timedShotList === true){await validateAutomaticVideoPlan(ctx,access.project,planningInput,settings.outputPreset,settings.requestedDurationSeconds,snapshot,production._id,version.planningContextSnapshot);}
    const bibleId = typeof planningInput.continuityBibleId === "string" ? ctx.db.normalizeId("continuityBibles", planningInput.continuityBibleId) : null;
    const currentContinuity = await resolvePlanningContinuity(ctx, production.projectId, production._id, bibleId ?? undefined,String(planningInput.prompt??planningInput.script??'').slice(0,256));
    if (fingerprint(currentContinuity) !== fingerprint(version.planningContextSnapshot ?? null)) throw new Error("Continuity changed. Create a new draft before approving this plan.");
    for (const sequence of record(snapshot).sequences as Array<{ scenes: Array<{ shots: Array<{ requiredAssetIds: string[]; metadata: unknown }> }> }>) {
      for (const scene of sequence.scenes) for (const shot of scene.shots) await resolveGenerationContinuity(ctx, { projectId: production.projectId, productionId: production._id, snapshot: version.planningContextSnapshot, explicitResourceVersionIds: record(shot.metadata).resourceVersionIds, referenceAssetIds: shot.requiredAssetIds,shotMetadata:shot.metadata,durationSeconds:Number(record(shot).durationSeconds) });
    }
    await ctx.db.patch(version._id, {
      status: "APPROVED",
      snapshot,
      approvedByUserId: access.user._id,
      approvedAt: timestamp,
      updatedAt: timestamp,
    });
    await materializeApprovedPlan(ctx, production, { ...version, status: "APPROVED", approvedAt: timestamp }, { ...planRecord, plan: snapshot });
    await ctx.db.patch(planRecord._id, { status: "APPROVED", plan: snapshot, approval: { ...record(planRecord.approval), state: "APPROVED", idempotencyKey: key, approvedAt: timestamp }, approvedAt: timestamp, updatedAt: timestamp });
    await ctx.db.patch(production._id, { requestedDurationSeconds:settings.requestedDurationSeconds,plannedDurationSeconds:settings.requestedDurationSeconds,workflow:settings.workflow,inputMode:settings.mode,language:settings.language,outputPreset:settings.outputPreset,projectType:planningVideoType(planningInput,production.projectType), status: "APPROVED", currentPlanId: planRecord._id, currentVersionId: version._id, updatedAt: timestamp });
    return { productionId: production._id, versionId: version._id };
  },
});

async function workspaceForProduction(ctx: ReadCtx, production: Doc<"productions">) {
  await authorizedProduction(ctx, production._id);
  const plan = production.currentPlanId ? await ctx.db.get(production.currentPlanId) : null;
  const draftVersion = production.currentPlanId
    ? await ctx.db.query("productionVersions").withIndex("by_source_plan", (q) => q.eq("sourcePlanId", production.currentPlanId!)).first()
    : null;
  const workspaceVersionId = draftVersion?.status === "DRAFT" ? draftVersion._id : production.currentVersionId ?? draftVersion?._id;
  if (!workspaceVersionId) return { production, version: null, plan, sequences: [], jobs: [] };
  const sequences = await ctx.db.query("sequences").withIndex("by_version", (q) => q.eq("productionVersionId", workspaceVersionId)).collect();
  const nested = [];
  for (const sequence of sequences.sort((a, b) => a.orderIndex - b.orderIndex)) {
    const scenes = await ctx.db.query("scenes").withIndex("by_sequence", (q) => q.eq("sequenceId", sequence._id)).collect();
    const sceneRows = [];
    for (const scene of scenes.sort((a, b) => a.orderIndex - b.orderIndex)) {
      const shots = await ctx.db.query("shots").withIndex("by_scene", (q) => q.eq("sceneId", scene._id)).collect();
      sceneRows.push({ ...scene, shots: shots.sort((a, b) => a.orderIndex - b.orderIndex) });
    }
    nested.push({ ...sequence, scenes: sceneRows });
  }
  const jobs = await ctx.db.query("generationJobs").withIndex("by_production", (q) => q.eq("productionId", production._id)).collect();
  return { production, version: await ctx.db.get(workspaceVersionId), plan, sequences: nested, jobs };
}

export const getWorkspace = query({
  args: { productionId: v.id("productions") },
  handler: async (ctx, args) => workspaceForProduction(ctx, await authorizedProduction(ctx, args.productionId)),
});

export const getWorkspaceByProject = query({
  args: { projectExternalId: v.string(), productionId: v.optional(v.id("productions")) },
  handler: async (ctx, args) => {
    const project = await ctx.db.query("projects").withIndex("by_external_id", (q) => q.eq("externalId", args.projectExternalId)).unique();
    if (!project) return { production: null, version: null, plan: null, sequences: [], jobs: [] };
    await requireProjectAccess(ctx, project._id);
    const production = await selectProjectProduction(ctx, project, args.productionId);
    if (!production) return { production: null, version: null, plan: null, sequences: [], jobs: [] };
    if (production.projectId && production.projectId !== project._id) throw new Error("Production does not belong to this project");
    return await workspaceForProduction(ctx, production);
  },
});

export const listByProject = query({
  args: { projectId: v.optional(v.id("projects")), projectExternalId: v.optional(v.string()), paginationOpts: paginationOptsValidator },
  returns: v.any(),
  handler: async (ctx, args) => {
    if (Boolean(args.projectId) === Boolean(args.projectExternalId)) throw new Error("One project selector is required.");
    const project = args.projectId ? await ctx.db.get(args.projectId) : await ctx.db.query("projects").withIndex("by_external_id", (q) => q.eq("externalId", args.projectExternalId!)).unique();
    if (!project) throw new Error("Project not found.");
    await requireProjectAccess(ctx, project._id);
    return await ctx.db.query("productions").withIndex("by_project", (q) => q.eq("externalProjectId", project.externalId)).order("desc").paginate(args.paginationOpts);
  },
});


/** Only a server-created binding audit can transfer the original text receipt
 * into a draft authored by another authorized project editor. */
async function castReceiptAuthor(ctx: ReadCtx, plan: PlanRecord) {
  const review = record(record(plan.input).castBindingReview);
  if (!Object.keys(review).length) return plan.createdByUserId;
  const audit = await ctx.db.query('audit').withIndex('by_correlation', q => q.eq('correlationId', `cast-binding:${plan._id}`)).unique();
  const proof = record(audit?.metadata);
  if (!audit || audit.action !== 'PRODUCTION_CAST_BOUND' || audit.entityId !== plan._id || audit.actorUserId !== plan.createdByUserId || proof.requestHash !== review.requestHash || proof.sourcePlanId !== review.sourcePlanId || proof.receiptId !== (record(record(plan.input).planningReceipt).requestId ?? null)) throw new Error('RECIPE_CAST_BINDING_CHANGED');
  return typeof proof.receiptCreatorUserId === 'string' ? proof.receiptCreatorUserId as Id<'users'> : plan.createdByUserId;
}
async function castDraftInfo(ctx: ReadCtx, productionId: Id<'productions'>) {
  const production = await authorizedProduction(ctx, productionId);
  if (!production.projectId || !production.currentPlanId) throw new Error('RECIPE_PROPOSAL_NEEDS_CURRENT_DRAFT');
  const plan = await ctx.db.get(production.currentPlanId);
  const version = await ctx.db.query('productionVersions').withIndex('by_source_plan', q => q.eq('sourcePlanId', production.currentPlanId!)).unique();
  if (!plan || !version || plan.productionId !== productionId || version.productionId !== productionId) throw new Error('RECIPE_CAST_BINDING_CHANGED');
  const snapshot = version.status === 'DRAFT' ? await draftSnapshot(ctx, version, plan.plan) : version.snapshot;
  const shots = [];
  const sequences = await ctx.db.query('sequences').withIndex('by_version', q => q.eq('productionVersionId', version._id)).take(61);
  if (sequences.length > 60) throw new Error('RECIPE_GRAPH_LIMIT');
  for (const sequence of sequences.filter(row=>!['DELETED','ARCHIVED'].includes(String(row.status))).sort((a,b)=>a.orderIndex-b.orderIndex)) {
    const scenes = await ctx.db.query('scenes').withIndex('by_sequence', q=>q.eq('sequenceId',sequence._id)).take(61);
    if (scenes.length > 60) throw new Error('RECIPE_GRAPH_LIMIT');
    for (const scene of scenes.filter(row=>!['DELETED','ARCHIVED'].includes(String(row.status))).sort((a,b)=>a.orderIndex-b.orderIndex)) {
      const rows = await ctx.db.query('shots').withIndex('by_scene',q=>q.eq('sceneId',scene._id)).take(201);
      shots.push(...rows.filter(row=>!['DELETED','ARCHIVED'].includes(String(row.status))).sort((a,b)=>a.orderIndex-b.orderIndex));
      if (shots.length > 200) throw new Error('RECIPE_GRAPH_LIMIT');
    }
  }
  return { production, plan, version, snapshot, shots };
}
export const draftCastOptions = query({
  args: { productionId: v.id('productions'), continuityBibleId: v.optional(v.id('continuityBibles')) }, returns: v.any(),
  handler: async (ctx,args) => {
    const production=await authorizedProduction(ctx,args.productionId);if(!production.currentPlanId)return null;
    const scope = await castDraftInfo(ctx,args.productionId), projectId=scope.production.projectId!;
    const access=await requireProjectAccess(ctx,projectId);
    let ready=true;try{await requireCastReadiness(ctx,projectId,scope.snapshot,scope.version.planningContextSnapshot);}catch{ready=false;}
    const characters=[];let selectedBibleAvailable=true;
    if(args.continuityBibleId){try{
      const context=await resolvePlanningContinuity(ctx,projectId,args.productionId,args.continuityBibleId,String(record(scope.plan.input).prompt??record(scope.plan.input).script??'').slice(0,256));
      for(const raw of Array.isArray(record(context).resources)?record(context).resources as unknown[]:[]){const row=record(raw);if(row.kind==='CHARACTER')characters.push({id:String(row.resourceVersionId),name:String(row.name),assetCount:Array.isArray(row.assetIds)?row.assetIds.length:0});}
    }catch{selectedBibleAvailable=false;}}
    return { sourceCast:await hasApprovedSourceCast(ctx,projectId,scope.snapshot),selectedBibleAvailable,projectId, planId:scope.plan._id,versionId:scope.version._id,versionState:scope.version.status,updatedAt:scope.version.updatedAt ?? scope.version.createdAt, snapshotHash:await recipeHash(scope.snapshot),cast:proposedCast(scope.snapshot),shots:scope.shots.map(shot=>({id:shot._id,title:shot.title})),characters,ready,canEdit:['OWNER','EDITOR'].includes(access.projectRole) };
  },
});
export const rebindDraftContinuity = mutation({
  args: { projectId:v.id('projects'),productionId:v.id('productions'),sourcePlanId:v.id('directorPlans'),sourceVersionId:v.id('productionVersions'),expectedUpdatedAt:v.number(),expectedSnapshotHash:v.string(),continuityBibleId:v.id('continuityBibles'),castAssignments:v.array(v.object({proposalKey:v.string(),characterVersionId:v.id('projectResourceVersions')})),shotAssignments:v.array(v.object({shotId:v.id('shots'),castKeys:v.array(v.string()),noNamedCast:v.boolean()})),idempotencyKey:v.string() }, returns:v.any(),
  handler: async(ctx,args)=>{
    const access=await requireProjectRole(ctx,args.projectId,['OWNER','EDITOR']);
    const requestedProduction=await ctx.db.get(args.productionId);if(!requestedProduction||requestedProduction.projectId!==args.projectId)throw new Error('RECIPE_CAST_BINDING_CHANGED');
    const requestHash=await recipeHash(args),key=`cast-rebind:${args.productionId}:${await recipeHash(args.idempotencyKey)}`;
    const existing=await findPlanByKey(ctx,args.productionId,key);
    if(existing){const review=record(record(existing.input).castBindingReview);if(review.requestHash!==requestHash)throw new Error('RECIPE_CAST_BINDING_CHANGED');await castReceiptAuthor(ctx,existing);const version=await ctx.db.query('productionVersions').withIndex('by_source_plan',q=>q.eq('sourcePlanId',existing._id)).unique();return{productionId:args.productionId,planId:existing._id,versionId:version!._id,replayed:true};}
    const scope=await castDraftInfo(ctx,args.productionId);
    if(scope.production.projectId!==args.projectId||scope.plan._id!==args.sourcePlanId||scope.version._id!==args.sourceVersionId||scope.version.status!=='DRAFT'||!['READY','DRAFT'].includes(scope.plan.status)||(scope.version.updatedAt ?? scope.version.createdAt)!==args.expectedUpdatedAt||await recipeHash(scope.snapshot)!==args.expectedSnapshotHash)throw new Error('RECIPE_CAST_REVISION_CONFLICT');
    const cast=proposedCast(scope.snapshot),mapping=new Map(args.castAssignments.map(item=>[item.proposalKey,item.characterVersionId]));
    if(!cast.length||mapping.size!==cast.length||args.castAssignments.length!==cast.length||cast.some(item=>!mapping.has(item.key)))throw new Error('RECIPE_CAST_REFERENCES_REQUIRED');
    const selections=new Map(args.shotAssignments.map(item=>[String(item.shotId),item]));
    if(selections.size!==scope.shots.length||args.shotAssignments.length!==scope.shots.length||scope.shots.some(shot=>!selections.has(String(shot._id))))throw new Error('RECIPE_CAST_REFERENCES_REQUIRED');
    const settings=readPlanSettings(scope.plan.input,scope.production);requirePlanDuration(scope.snapshot,settings);
    const context=await resolvePlanningContinuity(ctx,args.projectId,args.productionId,args.continuityBibleId,String(record(scope.plan.input).prompt??record(scope.plan.input).script??'').slice(0,256));
    const snapshot=JSON.parse(JSON.stringify(scope.snapshot));const planned=castPlanShots(snapshot);
    if(planned.length!==scope.shots.length)throw new Error('RECIPE_CAST_BINDING_CHANGED');
    for(const[index,shot]of scope.shots.entries()){
      const choice=selections.get(String(shot._id))!,target=planned[index],metadata={...record(target.metadata)};
      if(new Set(choice.castKeys).size!==choice.castKeys.length||choice.noNamedCast!==(choice.castKeys.length===0)||choice.castKeys.some(key=>!mapping.has(key)))throw new Error('RECIPE_CAST_REFERENCES_REQUIRED');
      const retained=(Array.isArray(metadata.resourceBindings)?metadata.resourceBindings:[]).map(record).filter(binding=>!/^cast_\d+$/.test(String(binding.role)));
      const oldIds=new Set((Array.isArray(metadata.resourceBindings)?metadata.resourceBindings:[]).map(record).filter(binding=>/^cast_\d+$/.test(String(binding.role))).map(binding=>binding.resourceVersionId));
      const bindings=choice.castKeys.map(key=>({role:key,resourceVersionId:mapping.get(key)!}));
      const known=Array.isArray(record(context).resources)?record(context).resources as unknown[]:[];
      const imageIds=bindings.flatMap(binding=>{const resource=known.map(record).find(row=>row.resourceVersionId===binding.resourceVersionId);return Array.isArray(resource?.assetIds)?resource.assetIds as string[]:[];});
      metadata.resourceBindings=[...retained,...bindings];metadata.resourceVersionIds=[...new Set([...(Array.isArray(metadata.resourceVersionIds)?metadata.resourceVersionIds:[]).filter(id=>!oldIds.has(id)),...bindings.map(binding=>binding.resourceVersionId)])];metadata.castCoverage={version:1,castKeys:choice.castKeys,noNamedCast:choice.noNamedCast};
      const former=new Set(Array.isArray(metadata.castReferenceAssetIds)?metadata.castReferenceAssetIds:[]);target.requiredAssetIds=[...new Set([...(target.requiredAssetIds??[]).filter((id:string)=>!former.has(id)),...imageIds])];metadata.castReferenceAssetIds=imageIds;target.metadata=metadata;
      // Canonical controls live in metadata; remove stale duplicated top-level fields.
      for(const field of ['resourceBindings','dialogueSegments','audioPolicy','aspectRatio'])if(target[field]!==undefined){if(field!=='resourceBindings'&&metadata[field]===undefined)metadata[field]=target[field];delete target[field];}
    }
    await requireCastReadiness(ctx,args.projectId,snapshot,context);
    const input={...record(scope.plan.input)};const originalCreator=await castReceiptAuthor(ctx,scope.plan);
    const receipt=await automaticPlanningReceipt(ctx,args.projectId,input,originalCreator);
    const timestamp=now();input.continuityBibleId=args.continuityBibleId;input.continuityContext=context;input.castBindingReview={version:1,requestHash,sourcePlanId:scope.plan._id,sourceVersionId:scope.version._id,sourceSnapshotHash:args.expectedSnapshotHash,sourceBibleId:record(scope.plan.input).continuityBibleId??null,selectedBibleId:args.continuityBibleId,actorUserId:access.user._id,createdAt:timestamp};
    const made=await createCanonicalPlan(ctx,{studioExternalId:access.project.studioExternalId,projectExternalId:access.project.externalId,productionId:args.productionId,workflow:settings.workflow,inputMode:settings.mode,durationSeconds:settings.requestedDurationSeconds,language:settings.language,outputPreset:settings.outputPreset,input,plan:snapshot,estimate:scope.plan.estimate,idempotencyKey:key},{receiptCreatorUserId:receipt?.createdByUserId??originalCreator});
    await ctx.db.insert('audit',{studioExternalId:access.project.studioExternalId,studioId:access.project.studioId,actorUserId:access.user._id,action:'PRODUCTION_CAST_BOUND',entityType:'directorPlan',entityId:made.planId,correlationId:`cast-binding:${made.planId}`,metadata:{projectId:args.projectId,productionId:args.productionId,sourcePlanId:scope.plan._id,sourceVersionId:scope.version._id,requestHash,receiptId:record(input.planningReceipt).requestId??null,receiptCreatorUserId:receipt?.createdByUserId??null,castAssignments:args.castAssignments,shotAssignments:args.shotAssignments},createdAt:timestamp});
    await ctx.db.patch(scope.plan._id,{status:'SUPERSEDED',updatedAt:timestamp});await ctx.db.patch(scope.version._id,{status:'SUPERSEDED',updatedAt:timestamp});
    return{...made,replayed:false};
  },
});
