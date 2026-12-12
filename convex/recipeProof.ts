import type { Doc } from './_generated/dataModel';
import type { CompiledRecipe } from '../src/lib/production/recipes/contract';
import { approvedRecipeResource, canonicalRecipeAsset, recipeObject, type RecipeReadCtx } from './recipeAuthority';
import { requireStoryActionsPassed } from './storyActionReviews';

type Run = Doc<'recipeRuns'>;
type Proof = { key: string; title: string; reason: string; prerequisites: string[]; dialogueKeys: string[]; shotCount: number };

/** Pick once, from the approved plan. A deliberate retake takes priority over
 * other shots. Changing provider prices cannot reorder the creative review. */
export async function chooseProof(ctx: RecipeReadCtx, compiled: CompiledRecipe, retakes: string[]) {
  const shots = compiled.nodes.filter(n => n.operation === 'GENERATION');
  if (shots.length < 2) return null;
  const candidates = await Promise.all(shots.map(async node => {
    const planned = recipeObject(node.request.shot);
    const id = ctx.db.normalizeId('shots', planned.id);
    const shot = id && await ctx.db.get(id);
    if (!shot || shot.productionVersionId !== compiled.binding.productionVersionId) throw Error('RECIPE_SHOT_UNAVAILABLE');
    const actions = recipeObject(shot.metadata).storyActions;
    const ids = Array.isArray(actions) ? actions.map(a => String(recipeObject(a).id)) : [];
    // A planned demonstration beats a closing pose that happens to mention hands.
    const demonstration = ids.some(i => i.startsWith('use-'));
    const physical = demonstration || ids.some(i => i.startsWith('result-')) ||
      /\b(?:un)?zip(?:s|ping)?\b|\b(?:pour|lift|apply|applie|open|insert|grab|pick|press|hand|slide|fold|swipe|stir)s?\b/i.test(shot.prompt);
    const speech = planned.operation === 'LIP_SYNC' || planned.dialogueSegments?.length ||
      ids.some(i => i.startsWith('speech-')) || /\b(?:says?|replies|speaks?|asks?|whispers?)\b/i.test(shot.prompt);
    const reactions = ids.some(i => i.startsWith('reaction-'));
    const score = (retakes.includes(node.id) ? 1000 : 0) + (demonstration ? 200 : physical ? 80 : 0) +
      (speech ? 60 : 0) + (reactions ? 25 : 0) + Math.min(ids.length, 16) + Math.min(shot.durationSeconds, 60) / 100;
    const reason = physical ? 'Check hand contact, the complete action and its visible result.'
      : speech ? 'Listen for the right voice and watch the lips, eye contact and reactions.'
      : 'Check the cast, movement, timing and location before continuing.';
    return { node, score, reason, title: shot.title };
  }));
  const {node, title, reason} = candidates.sort((a,b) => b.score - a.score)[0];
  const prerequisites = new Set<string>();
  function include(key: string) {
    if (prerequisites.has(key)) return;
    prerequisites.add(key);
    compiled.nodes.find(n => n.id === key)?.dependencies.forEach(include);
  }
  node.dependencies.forEach(include);
  // Review any separately synthesized, timed dialogue alongside the picture.
  // Its approval and cost belong to this take, even if it occurs late in the cut.
  const tracks = compiled.nodes.find(n => n.id === 'timeline')?.request.dialogueTracks;
  const dialogueKeys = Array.isArray(tracks)
    ? tracks.filter(t => t.visualStepKey === node.id).map(t => String(t.stepKey)) : [];
  dialogueKeys.forEach(include);
  return { key: node.id, title, reason, dialogueKeys, prerequisites: [...prerequisites], shotCount: shots.length };
}

// Existing runs keep their previously reviewed execution plan.
export function proofOf(run: Run): Proof | null {
  return recipeObject(run.canonicalContext).proof ?? null;
}

export async function pendingProof(ctx: RecipeReadCtx, run: Run) {
  const proof = proofOf(run);
  if (!proof) return null;
  const find = (key: string) => ctx.db.query('recipeRunNodes').withIndex('by_run_node',
    q => q.eq('runId', run._id).eq('nodeId', key)).unique();
  const approval = await find('approve:' + proof.key);
  if (approval?.status !== 'COMPLETED') return proof;
  const source = await find(proof.key);
  const id = source?.resultId && ctx.db.normalizeId('shotVersions', source.resultId);
  const take = id && await ctx.db.get(id);
  if (!source || source.status !== 'COMPLETED' || !take || approval.resultId !== take._id ||
      take.status !== 'COMPLETED' || take.projectId !== run.projectId || take.productionVersionId !== run.productionVersionId ||
      take.shotId !== recipeObject(recipeObject(source.request).shot).id || !take.assetId) throw Error('RECIPE_PROOF_REVIEW_REQUIRED');
  await approvedRecipeResource(ctx, run.projectId, 'shotVersion', take._id);
  await canonicalRecipeAsset(ctx, run.projectId, take.assetId);
  await requireStoryActionsPassed(ctx, take._id);
  for (const key of proof.dialogueKeys) {
    const audioApproval = await find('approve:' + key);
    if (audioApproval?.status !== 'COMPLETED') return proof;
    const track = await find(key);
    const assetId = track?.resultId && ctx.db.normalizeId('assets', track.resultId);
    if (!assetId || track?.status !== 'COMPLETED' || audioApproval.resultId !== assetId) throw Error('RECIPE_PROOF_REVIEW_REQUIRED');
    await canonicalRecipeAsset(ctx, run.projectId, assetId);
  }
  return null;
}

export function allowedInStage(proof: Proof | null, key: string) {
  return !proof || key === proof.key || proof.prerequisites.includes(key);
}

export async function assertProofStage(ctx: RecipeReadCtx, run: Run, keys: string[]) {
  const proof = await pendingProof(ctx, run);
  if (keys.some(key => !allowedInStage(proof, key))) throw Error('RECIPE_PROOF_REVIEW_REQUIRED');
  return proof;
}
