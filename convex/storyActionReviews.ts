import { mutation, query } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import type { QueryCtx, MutationCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { requireProjectRole } from './authorization';
import { getEffectiveResourceState } from './resourceStates';
import { cutRetainsActions, parseStoryActions, validateStoryActionObservations, type StoryCutItem, type StoryCutAudio } from '../src/lib/production/story-actions';
import { planActionWindow } from '../renderer/src/media/action-window-contract';
import { assertActionRegion } from '../renderer/src/media/action-region-contract';
import { sha256Equal } from '../renderer/src/media/sha256';

type ReadCtx = QueryCtx | MutationCtx;
export async function reviewContext(ctx: ReadCtx, takeId: Id<'shotVersions'>) {
    const take = await ctx.db.get(takeId);
    if (!take?.projectId || !take.productionId || !take.assetId || take.status !== 'COMPLETED') throw new Error('Choose a completed project take.');
    const [shot, asset] = await Promise.all([ctx.db.get(take.shotId), ctx.db.get(take.assetId)]);
    if (!shot || shot.projectId !== take.projectId || shot.productionId !== take.productionId || shot.productionVersionId !== take.productionVersionId || !asset || asset.projectId !== take.projectId || asset.deletedAt || !asset.checksum) throw new Error('The exact take and project media are unavailable.');
    const actions = parseStoryActions(shot.metadata?.storyActions, shot.durationSeconds);
    const requirementKey = JSON.stringify([take._id, take.assetId, asset.checksum, shot.prompt, actions]);
    const latest = await ctx.db.query('storyActionReviews').withIndex('by_take', q => q.eq('takeId', takeId)).order('desc').first();
    // A new quote or later advisory pass cannot erase a concern about this
    // exact media. Only a subsequent, explicit creator review can clear it.
    const checks = await ctx.db.query('storyActionChecks').withIndex('by_take', q=>q.eq('takeId',takeId)).order('desc').take(65);
    const reviewedAt = latest?.requirementKey === requirementKey ? latest.createdAt : -1;
    const concerns = checks.filter(check => check.requirementKey === requirementKey &&
        check.completedAt !== undefined && check.completedAt > reviewedAt &&
        check.observations?.some(o => o.result !== 'PASS'));
    const failedPictureCheck = concerns.some(check => check.observations?.some(o => o.result === 'FAIL'));
    const concern = concerns.flatMap(check => check.observations ?? []).find(o => o.result === (failedPictureCheck ? 'FAIL' : 'UNCERTAIN'));
    let passed = !actions.length;
    if (actions.length && latest?.requirementKey === requirementKey && latest.passed && !concern) {
        // Revalidate typed evidence saved on older reviews, too. Let the
        // reviewer correct incomplete evidence instead of breaking the form.
        try { passed = validateStoryActionObservations(actions, latest.observations); }
        catch { passed = false; }
    }
    return { take, shot, asset, actions, requirementKey, latest, passed, failedPictureCheck, concern };
}
/** Used by both approval and assembly; a prompt or completed file is not evidence. */
export async function requireStoryActionsPassed(ctx: ReadCtx, takeId: Id<'shotVersions'>,
    cut?: { items: StoryCutItem[]; audio: StoryCutAudio[]; fps: number; productionId: Id<'productions'> }) {
    const take = await ctx.db.get(takeId);
    if (cut && take?.productionId !== cut.productionId) throw new Error('This edit includes an unavailable take.');
    const shot = take ? await ctx.db.get(take.shotId) : null;
    if (shot && !parseStoryActions(shot.metadata?.storyActions, shot.durationSeconds).length) return;
    const result = await reviewContext(ctx, takeId);
    if (!result.passed) throw new ConvexError({code:'STORY_ACTION_REVIEW_REQUIRED',message:'Check the visible story actions in Video clips before approving this take. Missing or late actions need a revised take.'});
    if (cut && !cutRetainsActions(result.latest?.observations ?? [], cut.items, result.asset._id, cut.fps, {
        native: result.asset.metadata?.technicalProbe?.hasAudio === true, tracks: cut.audio,
    })) {
        throw new ConvexError({code:'STORY_ACTION_EDIT_REQUIRED',message:'Restore the reviewed action in “' + (shot?.title || 'this take') + '”. Check the trim, clip order, visible picture and dialogue against the reviewed timestamps.'});
    }
}

/** Run after frame rounding, and again when a saved manifest is exported. */
export async function requireCutActionsPassed(ctx: ReadCtx, productionId: Id<'productions'>, items: StoryCutItem[], fps: number, audio: StoryCutAudio[]) {
    const byTake = new Map<Id<'shotVersions'>, StoryCutItem[]>();
    for (const item of items) {
        if (!item.shotVersionId) continue;
        const id = ctx.db.normalizeId('shotVersions', item.shotVersionId);
        if (!id) throw new Error('This edit includes an unavailable take.');
        const group = byTake.get(id) ?? [];
        group.push(item);
        byTake.set(id, group);
    }
    for (const [id, clips] of byTake) await requireStoryActionsPassed(ctx, id, { items: clips, fps, productionId, audio });
}

export const get = query({
    args:{takeId:v.id('shotVersions')},returns:v.any(),
    handler:async(ctx,args)=>{
        const take=await ctx.db.get(args.takeId);if(!take?.projectId)throw new Error('Take unavailable.');
        await requireProjectRole(ctx,take.projectId,['OWNER','EDITOR','REVIEWER','VIEWER']);
        if(take.status!=='COMPLETED'||!take.assetId)return null;
        const data=await reviewContext(ctx,args.takeId);
        const regionEnabled=process.env.FINALFRAME_ACTION_REGION_REPAIR_ENABLED==='true'&&process.env.FINALFRAME_ACTION_WINDOW_REPAIR_ENABLED==='true';
        return {generatedRepair:Boolean(data.take.contextSnapshot?.request?.storyRepair?.approachVersion),actions:data.actions,requirementKey:data.requirementKey,passed:data.passed,failedPictureCheck:data.failedPictureCheck,concern:data.concern??null,latest:data.latest,regionEnabled,regionSource:regionEnabled?{width:data.asset.width??null,height:data.asset.height??null,url:data.asset.storageId?await ctx.storage.getUrl(data.asset.storageId):null}:null};
    },
});

/** Owner/editor confirmation is an immutable review, not model-generated mask
 * authority. Replacing media, requirements or the measured window invalidates it. */
export const recordRepairRegion = mutation({
    args:{takeId:v.id('shotVersions'),requirementKey:v.string(),x:v.number(),y:v.number(),width:v.number(),height:v.number(),stationaryConfirmed:v.literal(true)},returns:v.any(),
    handler:async(ctx,args)=>{
        if(process.env.FINALFRAME_ACTION_REGION_REPAIR_ENABLED!=='true'||process.env.FINALFRAME_ACTION_WINDOW_REPAIR_ENABLED!=='true')throw new Error('ACTION_REGION_NOT_ENABLED');
        const data=await reviewContext(ctx,args.takeId),access=await requireProjectRole(ctx,data.take.projectId!,['OWNER','EDITOR']);
        const state=await getEffectiveResourceState(ctx,data.take.projectId!,'shotVersion',args.takeId,data.take.productionId);
        if(!['DRAFT','IN_REVIEW','REVISION_REQUESTED'].includes(state.currentState))throw new Error('Request a revision before changing an approved take review.');
        const human=data.latest;
        if(args.requirementKey!==data.requirementKey||!human||human.requirementKey!==data.requirementKey||human.passed)throw new Error('Save the failed action review before selecting a repair area.');
        const missing=data.actions.filter(a=>human.observations.some(o=>o.actionId===a.id&&o.result==='FAIL'));
        const probe=await ctx.db.query('verifiedMediaProbes').withIndex('by_asset',q=>q.eq('assetId',data.asset._id)).unique();
        const stored=data.asset.storageId?await ctx.db.system.get('_storage',data.asset.storageId):null;
        if(!missing.length||!probe||!stored||probe.storageId!==data.asset.storageId||probe.videoTimingSourceStorageId!==data.asset.storageId||!sha256Equal(probe.checksum,stored.sha256)||!sha256Equal(data.asset.checksum,stored.sha256)||!sha256Equal(probe.videoTimingSourceChecksum,stored.sha256)||probe.byteSize!==stored.size)throw new Error('ACTION_WINDOW_MEASUREMENT_REQUIRED');
        const selection=assertActionRegion({version:'ACTION_REGION_V1',mode:'STATIONARY_RECTANGLE',window:planActionWindow(missing,probe),x:args.x,y:args.y,width:args.width,height:args.height});
        const repairRegion={version:'ACTION_REGION_REVIEW_V1' as const,sourceChecksum:stored.sha256,selection};
        if(JSON.stringify(human.repairRegion)===JSON.stringify(repairRegion))return {replayed:true,selection};
        await ctx.db.insert('storyActionReviews',{projectId:data.take.projectId!,productionId:data.take.productionId!,takeId:args.takeId,assetId:data.asset._id,requirementKey:data.requirementKey,observations:human.observations,passed:false,reviewerUserId:access.user._id,createdAt:Date.now(),repairRegion});
        return {replayed:false,selection};
    },
});
const nullableNumber=v.union(v.number(),v.null());
export const record = mutation({
    args:{takeId:v.id('shotVersions'),requirementKey:v.string(),observations:v.array(v.object({actionId:v.string(),proof:v.optional(v.string()),result:v.union(v.literal('PASS'),v.literal('FAIL')),observedStartSeconds:nullableNumber,observedEndSeconds:nullableNumber,evidence:v.string()}))},returns:v.any(),
    handler:async(ctx,args)=>{
        const data=await reviewContext(ctx,args.takeId),access=await requireProjectRole(ctx,data.take.projectId!,['OWNER','EDITOR','REVIEWER']);
        const state=await getEffectiveResourceState(ctx,data.take.projectId!,'shotVersion',args.takeId,data.take.productionId);
        if(!['DRAFT','IN_REVIEW','REVISION_REQUESTED'].includes(state.currentState))throw new Error('Request a revision before changing an approved take review.');
        if(!data.actions.length||data.requirementKey!==args.requirementKey)throw new Error('The take or required actions changed. Reload the review.');
        const passed=validateStoryActionObservations(data.actions,args.observations);
        // Re-confirming the same observations after a newer AI concern is a
        // fresh human decision, not a duplicate of the superseded approval.
        if(data.latest?.requirementKey===args.requirementKey&&JSON.stringify(data.latest.observations)===JSON.stringify(args.observations)&&(!passed||data.passed))return {passed,replayed:true};
        await ctx.db.insert('storyActionReviews',{projectId:data.take.projectId!,productionId:data.take.productionId!,takeId:args.takeId,assetId:data.take.assetId!,requirementKey:data.requirementKey,observations:args.observations,passed,reviewerUserId:access.user._id,createdAt:Date.now()});
        return {passed,replayed:false};
    },
});
