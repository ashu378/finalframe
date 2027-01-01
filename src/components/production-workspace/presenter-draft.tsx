'use client';
import { useRef, useState } from 'react';
import { useConvex, useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { type WorkspaceControlData, type ShotOperationControls, validateShotOperationControls, videoTaskForOperation } from '@/lib/production/workspace-controls';
import { SpeakingShotSetup, type SpeechTiming } from './speaking-shot-setup';

export function PresenterDraft({ data }: { data: WorkspaceControlData }) {
  const client = useConvex();
  const create = useMutation(api.productions.createPlan);
  const router = useRouter();
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setup = '/dashboard/projects/'+encodeURIComponent(data.projectExternalId)+'/workspace/takes?production='+encodeURIComponent(data.productionId)+'&clipStep=setup';
  if (data.versionId) return <section className="ff-card space-y-4 p-5">
    <h2 className="text-xl font-semibold">Add a speaker to your video</h2>
    <p>This episode already has a plan. Choose a draft clip and open “Create a speaking shot” to pair a photo and voice.</p>
    <Link className="inline-flex min-h-11 items-center text-primary underline" href={setup}>Choose a clip →</Link>
  </section>;

  async function save(controls: ShotOperationControls, {seconds, preset, guide}: SpeechTiming) {
    if (saving.current || !data.canEdit || !preset || !controls.avatarPerformance) return;
    saving.current = true; setBusy(true); setError('');
    try {
      const requiredAssetIds = validateShotOperationControls(controls,data.assets,[]);
      const durationSeconds = Math.ceil(seconds*30)/30;
      const prompt = controls.avatarPerformance.motionPrompt || 'Address the camera in time with the selected speech.';
      const metadata = { operation: controls.operation, videoTask: videoTaskForOperation(controls.operation),
        audioPolicy: controls.audioPolicy, generateAudio: false, aspectRatio: preset.aspectRatio,
        avatarPerformance: controls.avatarPerformance, resolution: controls.avatarPerformance.resolution,
        referenceBindings: controls.referenceBindings };
      const shot = { title:'To camera', prompt, durationSeconds, metadata, requiredAssetIds };
      const workflow = data.workflow || 'REALISTIC_AI_SKIT';
      let continuityBibleId = guide;
      if (data.episodeId && !guide) throw new Error('Missing episode guide');
      if (guide==='blank') {
        const projectId = data.projectId as Id<'projects'>;
        const created = await client.mutation(api.continuity.createBible, {
          projectId, snapshot:{resourceBindings:[], rules:[], story:'', visualStyle:''},
          idempotencyKey:'explicit-blank-bible:'+data.productionId,
        });
        continuityBibleId = created.bibleId;
        const identity = {projectId, resourceType:'continuityBible', resourceId:created.bibleId.toString()};
        const current = await client.query(api.approvals.get,identity);
        const note = 'Creator chose an empty story guide for a standalone talking shot.';
        if (['DRAFT','REVISION_REQUESTED'].includes(current.currentState)) await client.mutation(api.approvals.submitForReview,{...identity,note});
        if (!['APPROVED','LOCKED'].includes(current.currentState)) await client.mutation(api.approvals.approve,{...identity,note});
      }
      await create({
        studioExternalId:data.studioExternalId, projectExternalId:data.projectExternalId,
        productionId:data.productionId as Id<'productions'>, workflow, inputMode:'VOICE',
        language:data.language || 'en', outputPreset:preset.id, durationSeconds,
        input:{onlyIfEmpty:true, ...(continuityBibleId?{continuityBibleId}:{}), prompt, inputAssetIds:requiredAssetIds, qualityTier:'STANDARD'},
        plan:{workflow, summary:'One talking shot using the selected portrait and recording.',
          sequences:[{title:'Presenter', scenes:[{title:'Direct address', purpose:'Speak the recorded lines to camera.', shots:[shot]}]}]},
        estimate:{source:'MANUAL', requiresGenerationEstimate:true},
      });
      router.push(setup);
      router.refresh();
    } catch {
      saving.current = false; setBusy(false);
      setError('Could not save the talking shot. Refresh to check for a newer plan or changed files. No render was requested.');
    }
  }
  return <section aria-label="Talking avatar" className="ff-card space-y-4 p-4 sm:p-6">
    <SpeakingShotSetup data={data} disabled={!data.canEdit || busy} onSelect={save} />
    {busy && <p role="status">Saving draft…</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}
