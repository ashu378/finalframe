'use client';

import { SpeakingShotSetup } from './speaking-shot-setup';
import { EditedTakeImport } from './edited-take-import';
import { DraftCastBindingPanel } from './draft-cast-binding-panel';

import { useRef, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { Button } from '@/components/ui/button';
import { GenerateShotButton } from '@/components/production/generate-shot-button';
import { ApprovalControls, controlInput } from './resource-approval-controls';
import { ShotAssignmentControls } from './shot-assignment-controls';
import { saveShotOperationControls } from '@/lib/production/workspace-actions';
import { REFERENCE_ROLES, type ReferenceRole, type ShotControlView, type WorkspaceControlData } from '@/lib/production/workspace-controls';
import { isSourceVideoEdit, VIDEO_OPERATIONS, type VideoOperation } from '@/lib/ai/video-routing';

const operationLabels: Record<VideoOperation, string> = { GENERATE: 'Create footage', FRAME_TO_VIDEO: 'Animate a first frame', EDIT: 'Restyle footage or change its environment', APPEARANCE_EDIT: 'Change appearance or hairstyle', OBJECT_REPLACE: 'Replace a product, car, or object', PERFORMANCE_TRANSFER: 'Transfer a recorded performance', EXTEND: 'Extend an accepted clip', LIP_SYNC: 'Animate a portrait to recorded speech', UPSCALE: 'Upscale footage' };
const referenceRoleLabels: Record<ReferenceRole, string> = { SOURCE_PERFORMANCE: 'Source performance and camera', IDENTITY: 'Character identity', COSTUME: 'Outfit', OBJECT: 'Product or object', ENVIRONMENT: 'Environment', RECORDING: 'Voice or soundtrack recording' };

const clipSteps = ['Set up a shot', 'Make clips', 'Review takes'] as const;
const clipStepKeys = ['setup', 'make', 'review'] as const;

export function ShotWorkspace({ data, recipe, initialStep, initialShot, initialTake }: {
    data: WorkspaceControlData; recipe?: ReactNode; initialStep?: string; initialShot?: string; initialTake?: string;
}) {
    const shots = data.scenes.flatMap(scene => scene.shots);
    const [shotId, setShotId] = useState(initialShot);
    const shot = shots.find(item => item.id === shotId) ?? shots[0];
    const [step, setStep] = useState(initialStep === 'review' ? 2 : initialStep === 'make' ? 1 : initialStep === 'setup' ? 0 : data.versionState === 'DRAFT' ? 0 : shot?.takes.length ? 2 : 1);
    const heading = useRef<HTMLHeadingElement>(null);
    function navigate(next: number, nextShot = shot?.id) {
        setStep(next);
        setShotId(nextShot);
        const url = new URL(window.location.href);
        url.searchParams.set('clipStep', clipStepKeys[next]);
        if (nextShot) url.searchParams.set('shot', nextShot);
        if (nextShot !== shot?.id) url.searchParams.delete('take');
        window.history.replaceState(window.history.state, '', url);
        requestAnimationFrame(() => { heading.current?.focus({ preventScroll: true }); heading.current?.scrollIntoView({ block: 'start' }); });
    }
    if (data.visualProductionMode === 'GRAPHICS_ONLY') return <>{recipe}<section aria-label="Graphic production" className="ff-card space-y-3 p-5"><h2 className="text-xl font-semibold">Your graphic cards</h2><p className="text-sm text-muted-foreground">Prepare your graphics, review the edit, then download it. To add filmed scenes, create a revised plan.</p></section></>;
    return <section aria-label="Shots and takes" className="space-y-4">
        <header className="space-y-3">
            <div className="flex items-baseline justify-between gap-3"><h2 ref={heading} tabIndex={-1} className="scroll-mt-4 text-xl font-semibold">{clipSteps[step]}</h2><span className="shrink-0 text-sm text-muted-foreground">Step {step + 1} of 3</span></div>
            <nav aria-label="Clip steps" className="grid grid-cols-3 gap-1">{clipSteps.map((label, index) => <button type="button" key={label} aria-current={step === index ? 'step' : undefined} onClick={() => navigate(index)} className={`min-h-11 border-b-2 px-1 text-sm focus-visible:outline-primary ${step === index ? 'border-primary font-semibold text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>{label}</button>)}</nav>
        </header>
        {shot && shots.length > 1 ? <label className="block text-sm font-medium">Shot<select className={controlInput} value={shot.id} onChange={event => navigate(step, event.target.value)}>{data.scenes.map(scene => <optgroup key={scene.id} label={scene.title}>{scene.shots.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</optgroup>)}</select></label> : null}
        <div hidden={step !== 0}><DraftCastBindingPanel key={data.versionId} data={data} /></div>
        <div hidden={step !== 1} className="space-y-4">{recipe}<details className="ff-card px-4"><summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Check individual shot jobs</summary><GenerationStatus productionId={data.productionId} canEdit={data.canEdit} /></details></div>
        {shot ? <ShotCard key={JSON.stringify([shot.id, data.versionState, initialTake])} data={data} shot={shot} step={step} initialTake={initialTake} /> : <p className="ff-card p-5 text-sm text-muted-foreground">Create a plan to see the shots for this video.</p>}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <Button type="button" variant="secondary" disabled={step === 0} onClick={() => navigate(step - 1)}>Back</Button>
            {step < 2 ? <Button type="button" onClick={() => navigate(step + 1)}>Next: {clipSteps[step + 1]}</Button> : <Link className="ff-button-primary" href={`/dashboard/projects/${encodeURIComponent(data.projectExternalId)}/workspace/edit?production=${encodeURIComponent(data.productionId)}`}>Next: Edit &amp; sound</Link>}
        </footer>
    </section>;
}

function OnDemandVideo({url,label}:{url:string;label:string}) {
    const [open,setOpen]=useState(false);
    return <details onToggle={event=>setOpen(event.currentTarget.open)} className="space-y-2"><summary className="min-h-11 cursor-pointer text-sm">Preview {label.toLowerCase()}</summary>{open?<video src={url} controls playsInline preload="metadata" aria-label={label} className="max-h-72 w-full rounded-lg bg-background" />:null}</details>;
}

function ShotCard({ data, shot, step, initialTake }: { data: WorkspaceControlData; shot: ShotControlView; step?: number; initialTake?: string }) {
    const router = useRouter(); const [pending, start] = useTransition(); const [error, setError] = useState(''); const [saved, setSaved] = useState('');
    const [controls, setControls] = useState(shot.operationControls);
    const [takeId, setTakeId] = useState(initialTake);
    const take = shot.takes.find(item => item.id === takeId) ?? shot.takes.reduce<ShotControlView['takes'][number] | undefined>((latest, item) => !latest || item.versionNumber > latest.versionNumber ? item : latest, undefined);
    const editable = data.canEdit && data.versionState === 'DRAFT' && shot.state !== 'LOCKED';
    const sourceEdit = isSourceVideoEdit(controls.operation);
    const [savedSourceId, ...extraSavedReferences] = shot.operationControls.referenceAssetIds;
    const comparisonSource = isSourceVideoEdit(shot.operationControls.operation) && extraSavedReferences.length === 0
        ? data.assets.find((asset) => asset.id === savedSourceId && asset.url && asset.mimeType.startsWith('video/') && ['APPROVED', 'LOCKED'].includes(asset.state))
        : undefined;
    async function save(action: () => Promise<{ success: boolean; error?: string }>) {
        setError(''); setSaved(''); try { const result = await action(); if (!result.success) setError(result.error || 'This change could not be saved.'); else { setSaved('Saved to this draft production.'); router.refresh(); } }
        catch { setError('This change could not be saved. Please try again.'); }
    }
    return <article className="ff-card space-y-6 p-3 sm:p-7"><header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h4 className="font-semibold">{shot.title}</h4><details className="mt-1 text-sm text-muted-foreground"><summary className="cursor-pointer py-2">Shot instructions</summary><p className="whitespace-pre-wrap">{shot.prompt}</p></details><p className="mt-2 text-xs text-muted-foreground">{shot.durationSeconds} seconds · {operationLabels[shot.operationControls.operation] || 'Video operation'}</p></div>{step === 1 && data.canEdit && data.versionState === 'APPROVED' ? <GenerateShotButton productionId={data.productionId} shotId={shot.id} showResolution={['GENERATE', 'FRAME_TO_VIDEO'].includes(shot.operationControls.operation)} /> : null}</header>
        <div hidden={step !== undefined && step !== 0} className="space-y-4">
        {(shot.resourceBindings?.length || shot.dialogueSegments?.length) ? <section aria-label={`${shot.title} planned cast and dialogue`} className="space-y-3 rounded-xl border border-border p-4"><h5 className="text-sm font-semibold">Planned cast and dialogue</h5>
            {shot.resourceBindings?.map((binding, index) => { const resource = data.boundResources.find(item => item.id === binding.resourceVersionId); const character = data.boundResources.find(item => item.id === binding.characterResourceVersionId); return <p key={`${binding.resourceVersionId}:${index}`} className="text-sm">{binding.role.toLowerCase()} · {resource ? `${resource.name}, version ${resource.versionNumber}` : 'Reference needs review'}{character ? ` · assigned to ${character.name}` : ''}{binding.voiceVersionId ? ' · approved voice configuration' : ''}</p>; })}
            {shot.dialogueSegments?.map((segment, index) => { const speaker = data.boundResources.find(item => item.id === segment.speakerResourceVersionId); return <blockquote key={index} className="space-y-1 border-l-2 border-primary pl-3"><p className="text-xs text-muted-foreground">{speaker?.name || 'Speaker needs review'} · {segment.startSeconds}–{Number((segment.startSeconds + segment.durationSeconds).toFixed(3))} seconds{segment.delivery ? ` · ${segment.delivery}` : ''}</p><p className="whitespace-pre-wrap text-sm">{segment.text}</p></blockquote>; })}
            <p className="text-xs leading-5 text-muted-foreground">Review these assignments before approving the plan. Dialogue preparation and lip sync require their own reviewed stages.</p>
        </section> : null}
        <ShotAssignmentControls data={data} shot={shot} editable={editable} />
        <SpeakingShotSetup data={data} shot={shot} disabled={!editable || pending} onSelect={next => { setControls(next); start(() => save(() => saveShotOperationControls({ projectExternalId: data.projectExternalId, productionId: data.productionId, shotId: shot.id, controls: next }))); }}/>
        <details className="rounded-xl border border-border p-4" open={editable}><summary className="min-h-11  cursor-pointer text-sm font-semibold">Operation and source media</summary><form className="mt-3 grid gap-4 md:grid-cols-2" onSubmit={(event) => { event.preventDefault(); if(controls.operation==="LIP_SYNC")return; start(() => save(() => saveShotOperationControls({ projectExternalId: data.projectExternalId, productionId: data.productionId, shotId: shot.id, controls }))); }}>
            <label className="text-sm font-medium">Operation<select aria-label="Video operation" className={controlInput} disabled={!editable || pending} value={controls.operation} onChange={(event) => { const operation = event.target.value as VideoOperation; setControls((previous) => ({ ...previous, operation, confirmMotionDurationChange: false, audioPolicy: operation === 'LIP_SYNC' ? 'USE_RECORDING' : isSourceVideoEdit(operation) || operation === 'UPSCALE' ? 'KEEP_SOURCE' : operation === 'PERFORMANCE_TRANSFER' || previous.audioPolicy === 'KEEP_SOURCE' ? 'SILENT' : previous.audioPolicy, previousJobId: operation === 'EXTEND' ? previous.previousJobId : '', upscaleFactor: operation === 'UPSCALE' ? previous.upscaleFactor ?? 2 : undefined, upscaleMode: operation === 'UPSCALE' ? previous.upscaleMode ?? 'PRECISE' : undefined })); }}>{VIDEO_OPERATIONS.map((operation) => <option key={operation} value={operation}>{operationLabels[operation]}</option>)}</select></label>
            <label className="text-sm font-medium">Audio policy<select className={controlInput} disabled={!editable || pending} value={controls.audioPolicy} onChange={(event) => setControls((previous) => ({ ...previous, audioPolicy: event.target.value as typeof previous.audioPolicy }))}><option disabled={sourceEdit} value="SILENT">Silent footage</option><option disabled={controls.operation === 'PERFORMANCE_TRANSFER'} value="KEEP_SOURCE">Keep original source audio</option><option disabled={sourceEdit || controls.operation === 'UPSCALE' || controls.operation === 'PERFORMANCE_TRANSFER'} value="USE_RECORDING">Use selected voice or music recording</option><option disabled={sourceEdit || controls.operation === 'UPSCALE' || controls.operation === 'PERFORMANCE_TRANSFER'} value="GENERATE">Generate audio · supported models only</option></select></label>
            {sourceEdit && <p className="text-sm leading-6 text-muted-foreground md:col-span-2">
                Choose one approved project video up to 15 seconds and keep its original audio. Silent sources stay silent. In the shot prompt, describe one change, then say which person, movement, or framing to preserve. The edited take is saved separately for comparison.
            </p>}
            {controls.operation === 'PERFORMANCE_TRANSFER' && <p className="text-sm leading-6 text-muted-foreground md:col-span-2">
                Choose one approved 2–4 second performance video and one character image. Assign their reference roles below and describe the movement to follow. Use a five-second shot. Saving sets the take to silent 480p landscape. Review timing and likeness before using the result.
            </p>}
            {controls.operation === 'PERFORMANCE_TRANSFER' && shot.durationSeconds !== 5 && editable && <label className="flex items-start gap-3 text-sm leading-6 md:col-span-2">
                <input type="checkbox" required className="mt-1 size-4 accent-primary" disabled={pending} checked={controls.confirmMotionDurationChange === true}
                    onChange={event => { const checked = event.target.checked; setControls(previous => ({ ...previous, confirmMotionDurationChange: checked })); }} />
                Change this draft shot from {shot.durationSeconds} seconds to 5 seconds when I save. This changes the planned running time.
            </label>}
            {controls.operation === 'EXTEND' ? <label className="text-sm font-medium md:col-span-2">Approved clip to continue<select required className={controlInput} disabled={!editable || pending} value={controls.previousJobId || ''} onChange={(event) => setControls((previous) => ({ ...previous, previousJobId: event.target.value }))}><option value="">Choose a completed, approved take</option>{controls.previousJobId && !data.continuationSources.some(source => source.providerJobId === controls.previousJobId) ? <option value={controls.previousJobId} disabled>Previous selection is unavailable; choose again</option> : null}{data.continuationSources.map(source => <option key={source.jobId} value={source.providerJobId}>{source.label}</option>)}</select><span className="mt-2 block text-xs leading-5 text-muted-foreground">Continuation keeps this clip’s original generation settings. {data.continuationSources.length ? 'The take must still be approved when video creation starts.' : 'Approve a completed take in this production before extending it.'}</span></label> : null}
            {controls.operation === 'UPSCALE' ? <>
                <label className="text-sm font-medium">Upscale factor<input required type="number" min={1} max={controls.upscaleMode === 'CREATIVE' ? 5 : 3} step="any" className={controlInput} disabled={!editable || pending} value={controls.upscaleFactor ?? ''} onChange={(event) => setControls((previous) => ({ ...previous, upscaleFactor: event.target.value ? Number(event.target.value) : undefined }))} /><span className="mt-2 block text-xs text-muted-foreground">Use 1× to refine at the original size. Precise allows up to 3× and Creative up to 5×. Output is capped at 13.75 megapixels.</span></label>
                <label className="text-sm font-medium">Upscale mode<select required className={controlInput} disabled={!editable || pending} value={controls.upscaleMode || ''} onChange={(event) => setControls((previous) => ({ ...previous, upscaleMode: event.target.value as 'PRECISE' | 'CREATIVE' }))}><option value="" disabled>Choose a mode</option><option value="PRECISE">Precise · preserve detail</option><option value="CREATIVE">Creative · add detail</option></select><span className="mt-2 block text-xs text-muted-foreground">Use one clip up to 60 seconds, 30 fps, 50 MB and 2560 × 1440. The estimate covers the full source.</span></label>
            </> : null}
            <fieldset className="space-y-1 md:col-span-2"><legend className="mb-2 text-sm font-medium">Source footage and reference media</legend><div className="grid gap-1 sm:grid-cols-2">{data.assets.map((asset) => <label key={asset.id} className="flex min-h-11 min-w-0 items-center gap-3 text-sm"><input type="checkbox" disabled={!editable || pending} checked={controls.referenceAssetIds.includes(asset.id)} onChange={(event) => setControls((previous) => ({ ...previous, referenceAssetIds: event.target.checked ? [...previous.referenceAssetIds, asset.id] : previous.referenceAssetIds.filter((id) => id !== asset.id), referenceBindings: event.target.checked ? previous.referenceBindings : previous.referenceBindings?.filter(binding => binding.assetId !== asset.id) }))} /><span className="break-words">{asset.name}<span className="ml-1 text-xs text-muted-foreground">{asset.mimeType.split('/')[0]}</span></span></label>)}</div></fieldset>
            <fieldset className="space-y-3 md:col-span-2"><legend className="text-sm font-medium">Name your references</legend><p className="text-xs leading-5 text-muted-foreground">Optionally name each selected reference, then use @name in the shot or editing instructions. Assignments stay within this project and are checked again before purchase.</p>
                {data.assets.filter(asset => controls.referenceAssetIds.includes(asset.id)).map((asset, index) => {
                    const binding = controls.referenceBindings?.find(item => item.assetId === asset.id);
                    return <div key={asset.id} className="space-y-3 rounded-lg border border-border p-3"><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" disabled={!editable || pending} checked={Boolean(binding)} onChange={event => setControls(previous => ({ ...previous, referenceBindings: event.target.checked ? [...(previous.referenceBindings || []), { assetId: asset.id, alias: `ref${index + 1}`, role: asset.mimeType.startsWith('audio/') ? 'RECORDING' : asset.mimeType.startsWith('video/') ? 'SOURCE_PERFORMANCE' : 'IDENTITY' }] : previous.referenceBindings?.filter(item => item.assetId !== asset.id) }))} />Name {asset.name}</label>
                        {binding && <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Reference name<input aria-label={`Reference name for ${asset.name}`} className={controlInput} disabled={!editable || pending} maxLength={40} pattern="[A-Za-z][A-Za-z0-9_-]{0,39}" required value={binding.alias} onChange={event => setControls(previous => ({ ...previous, referenceBindings: previous.referenceBindings?.map(item => item.assetId === asset.id ? { ...item, alias: event.target.value } : item) }))} /><span className="mt-1 block text-xs text-muted-foreground">Use @{binding.alias} in your instructions.</span></label><label className="text-sm">Reference role<select aria-label={`Reference role for ${asset.name}`} className={controlInput} disabled={!editable || pending} value={binding.role} onChange={event => setControls(previous => ({ ...previous, referenceBindings: previous.referenceBindings?.map(item => item.assetId === asset.id ? { ...item, role: event.target.value as ReferenceRole } : item) }))}>{REFERENCE_ROLES.filter(role => asset.mimeType.startsWith('audio/') ? role === 'RECORDING' : asset.mimeType.startsWith('image/') ? role !== 'RECORDING' && role !== 'SOURCE_PERFORMANCE' : role !== 'RECORDING').map(role => <option key={role} value={role}>{referenceRoleLabels[role]}</option>)}</select></label></div>}
                    </div>;
                })}
            </fieldset>
            <details className="space-y-3 rounded-lg border border-border p-3 md:col-span-2"><summary className="min-h-11  cursor-pointer text-sm font-medium">More editing controls</summary><p className="text-xs leading-5 text-muted-foreground">Describe the intended changes, details to preserve and action timing. Exact identity, motion and audio are checked on the saved take.</p>{(['change', 'preserve', 'timing'] as const).map(field => <label key={field} className="block text-sm">{field === 'change' ? 'What changes?' : field === 'preserve' ? 'What stays consistent?' : 'When should it happen?'}<textarea className={controlInput} rows={2} maxLength={2000} disabled={!editable || pending} value={controls.editInstructions?.[field] || ''} onChange={event => setControls(previous => ({ ...previous, editInstructions: { change: '', preserve: '', timing: '', ...previous.editInstructions, [field]: event.target.value } }))} /></label>)}</details>
            {(['firstFrameAssetId', 'lastFrameAssetId'] as const).map((field) => <label key={field} className="text-sm font-medium">{field === 'firstFrameAssetId' ? 'First frame' : 'Last frame'}<select className={controlInput} disabled={!editable || pending} value={controls[field]} onChange={(event) => setControls((previous) => ({ ...previous, [field]: event.target.value }))}><option value="">No image selected</option>{data.assets.filter((asset) => asset.mimeType.startsWith('image/')).map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></label>)}
            <p className="text-xs leading-5 text-muted-foreground md:col-span-2">These are requirements, not promises of availability. FinalFrame stops if no reviewed model supports the operation, media, audio policy, and spending cap together.</p>
            {controls.operation==='LIP_SYNC'?<p className="text-sm">Open “Create a speaking shot” above to check the face, review the voice and save lip sync.</p>:editable ? <Button type="submit" disabled={pending}>Save video settings</Button> : null}
        </form></details></div>
        <div hidden={step !== undefined && step !== 2} className="space-y-4"><section aria-label={`${shot.title} takes`} className="space-y-3"><h5 className="text-sm font-semibold">Saved takes</h5>{!shot.takes.length ? <p className="text-sm text-muted-foreground">{data.versionState==='APPROVED'?'No takes yet.':'No takes yet. Approve the plan before starting a generation job.'}</p> : <div className="space-y-3">
            {shot.takes.length > 1 && <label className="block text-sm">Choose a take<select className={controlInput} value={take?.id} onChange={event => {
                setTakeId(event.target.value);
                const url = new URL(window.location.href);
                url.searchParams.set('take', event.target.value);
                url.searchParams.set('shot', shot.id);
                url.searchParams.set('clipStep', 'review');
                window.history.replaceState(window.history.state, '', url);
            }}>{shot.takes.map(item => <option key={item.id} value={item.id}>Take {item.versionNumber} · {item.state.toLowerCase().replaceAll('_', ' ')}</option>)}</select></label>}
            {comparisonSource?.url && <figure className="min-w-0 space-y-3 sm:rounded-xl sm:border sm:border-border sm:p-4">
                <figcaption className="text-sm font-medium">Original source · {comparisonSource.name}</figcaption>
                <OnDemandVideo key={comparisonSource.url} url={comparisonSource.url} label="Original source footage" />
            </figure>}
            {take && <div key={take.id} className="min-w-0 space-y-3 sm:rounded-xl sm:border sm:border-border sm:p-4"><p className="text-sm font-medium">Take {take.versionNumber} · {take.status.toLowerCase()}</p>{take.url && take.mimeType?.startsWith('video/') ? <OnDemandVideo key={take.url} url={take.url} label={`Take ${take.versionNumber}${take.needsOriginalAudio ? ' · picture before original-voice restoration' : ''}`} /> : take.url && take.mimeType?.startsWith('image/') ? <a href={take.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm text-primary underline">View take image</a> : null}{take.needsOriginalAudio ? <p className="text-sm text-muted-foreground">This is the repaired picture. Restore the original recording in Edit &amp; sound before downloading the finished video.</p> : take.assetId && take.url && take.mimeType?.startsWith('video/') ? <a href={`/api/download/asset/${encodeURIComponent(take.assetId)}`} download className="inline-flex min-h-11 items-center text-sm text-primary underline">Download take {take.versionNumber}</a> : take.url ? <a href={take.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm text-primary underline">Open take</a> : <p className="text-xs text-muted-foreground">Media is not available for this take.</p>}{take.provider || take.model ? <p className="break-words text-xs text-muted-foreground">{take.provider} · {take.model}</p> : null}<ApprovalControls data={data} resourceType="shotVersion" resourceId={take.id} state={take.state} /></div>}</div>}</section>
        <EditedTakeImport data={data} shot={shot} /></div>
        {saved ? <p role="status" className="text-sm text-emerald-300">{saved}</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </article>;
}

function GenerationStatus({ productionId, canEdit }: { productionId: string; canEdit: boolean }) {
    const router = useRouter();
    const retry = useMutation(api.generationJobs.retry);
    const [resumingJobId, setResumingJobId] = useState<string | null>(null);
    const [resumeMessage, setResumeMessage] = useState('');
    const [resumeError, setResumeError] = useState('');
    const resumePending = useRef(false);
    const result = useQuery(api.generationJobs.list, { productionId: productionId as Id<'productions'> });
    const jobs = (result || []) as Array<{ _id: string; shotId?: string; status: string; executionStage?: string; progress?: number; errorMessage?: string; provider?: string; providerJobId?: string; model?: string; estimatedProviderCostUsd?: number; providerCostUsd?: number; request?: { operation?: string } }>;
    const canResume = (job: (typeof jobs)[number]) => canEdit && job.provider === 'openrouter' && Boolean(job.providerJobId?.trim()) && job.status === 'FAILED' && job.executionStage !== 'RECONCILIATION_REQUIRED';
    async function resume(job: (typeof jobs)[number]) {
        if (!canResume(job) || resumePending.current) return;
        resumePending.current = true;
        setResumingJobId(job._id); setResumeMessage(''); setResumeError('');
        try {
            await retry({ jobId: job._id as Id<'generationJobs'> });
            router.refresh();
            setResumeMessage('Resume requested for the existing accepted take.');
        } catch {
            setResumeError('Unable to resume this take. Refresh its saved status and check project access.');
        } finally { resumePending.current = false; setResumingJobId(null); }
    }
    if (!jobs.some((job) => job.shotId)) return null;
    return <section className="ff-card space-y-3 p-5" aria-label="Generation job status"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Videos in progress</h2><Button variant="secondary" size="sm" onClick={() => router.refresh()}>Refresh saved takes</Button></div>{jobs.filter((job) => job.shotId).slice(0, 20).map((job) => <article key={job._id} className="space-y-2 rounded-xl border border-border p-3"><p className="text-sm font-medium">{job.executionStage === 'RECONCILIATION_REQUIRED' ? 'Needs an administrator check; this job will not be purchased again automatically.' : job.status.toLowerCase().replaceAll('_', ' ')}</p><progress className="h-2 w-full" max={100} value={job.progress || 0} aria-label="Saved video progress" /><p className="break-words text-xs text-muted-foreground">{job.provider} · {job.model}{typeof job.providerCostUsd === 'number' ? ` · reported provider cost $${job.providerCostUsd.toFixed(4)}` : typeof job.estimatedProviderCostUsd === 'number' ? ` · ${job.request?.operation === 'UPSCALE' ? 'provider cost ceiling' : 'estimated provider cost'} $${job.estimatedProviderCostUsd.toFixed(4)}` : ''}</p>{job.errorMessage ? <p className="text-sm text-destructive">{job.errorMessage}</p> : null}{canResume(job) ? <div className="space-y-2"><Button variant="secondary" size="sm" disabled={resumingJobId !== null} onClick={() => void resume(job)}>{resumingJobId === job._id ? 'Requesting resume…' : 'Continue saved take'}</Button><p className="text-xs text-muted-foreground">Uses the existing accepted generation. Its saved status and recovery limits are checked again.</p></div> : null}</article>)}{resumeMessage ? <p role="status" className="text-sm text-muted-foreground">{resumeMessage}</p> : null}{resumeError ? <p role="alert" className="text-sm text-destructive">{resumeError}</p> : null}</section>;
}
