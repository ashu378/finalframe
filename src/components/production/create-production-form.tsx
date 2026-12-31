'use client';

import { compatiblePhoto } from '@/lib/photo-input';
import { useConvex } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { checkPortrait } from '../../../public/performance-engine/presenter-check.mjs';
import { UgcBriefControls } from './ugc-brief-controls';
import { EMPTY_UGC_BRIEF, parseUgcBrief, type UgcBrief } from '@/lib/production/ugc-brief';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { ArrowRight, FileText, ImagePlus, Loader2, Mic2, Sparkles, Upload, Video } from 'lucide-react';
import { createProject } from '@/lib/project/actions';
import { approveDirectorPlan, createDirectorPlan, reviseDirectorPlan, type CreateDirectorPlanResult } from '@/lib/production/actions';
import { uploadAsset } from '@/lib/assets/actions';
import { PlanPreview } from '@/components/production/planning';
import { VIDEO_TYPE_LABELS, VIDEO_TYPES } from '@/lib/ai/video-routing';
import { CreationIntentControls } from './creation-intent-controls';
import { legacyVideoTypeForCreatorIntent, parseCreatorIntent, type CreatorIntent } from '@/lib/production/creator-intent';
import { saveProjectCreatorPreference } from '@/lib/production/episode-actions';
import type { VideoType } from '@/lib/ai/video-routing';
import type { TemplateDefaults } from '@/lib/templates/catalog';
import type { PlanningContinuityOptions, SelectedProductionDefaults } from '@/lib/production/episode-actions';
import type { CreateIntent, OutputPreset, ProductionInputMode, ProjectContentType, QualityTier } from '@/lib/types/database';
import { OUTPUT_PRESETS } from '../../../renderer/src/output-presets';

const MODES: Array<{ id: ProductionInputMode; label: string; description: string; icon: typeof Sparkles }> = [
    { id: 'IDEA', label: 'Start with an idea', description: 'Tell us about a story, ad, cartoon, or product video.', icon: Sparkles },
    { id: 'SCRIPT', label: 'Paste a script', description: 'Bring dialogue or a rough outline and we will shape the visuals.', icon: FileText },
    { id: 'VOICE', label: 'Bring your voice', description: 'Use an optional recording as the timing and feeling guide.', icon: Mic2 },
    { id: 'IMAGES', label: 'Bring images', description: 'Use characters, products, logos, or references.', icon: ImagePlus },
    { id: 'FOOTAGE', label: 'Bring footage', description: 'Shape clips into a clearer story with captions.', icon: Video },
    { id: 'AD', label: 'Make an ad', description: 'Create a short promotion for a product or service.', icon: Sparkles },
];

const TIMED_SHOT_EXAMPLE = `Cast: Amaka | Woman in a teal blouse
Setting: Daylight, Lagos café.

6s | The call
Amaka holds the phone close, looking past the window.
0-4 Amaka speaks: “Have you seen it?”
4-6 Amaka reacts: A quiet breath.`;

// Preview the total as the creator types. The server validates the full list.
function shotListSeconds(script: string) {
    return script.split('\n').reduce((total, line) => total + Number(/^\s*(\d+)\s*s\s*\|/i.exec(line)?.[1] ?? 0), 0);
}

const EXAMPLE_PRODUCT_AD = `Make a 15-second vertical ad for Pocket Day, a fictional app for planning three priorities. The audience is freelancers who start the day with a long to-do list.

0–4s: Open with “Pick your three.”
4–11s: Show the same Pocket Day screen as the first task is marked complete. Use my screenshot if I supply one. If I don't, plan an illustrated placeholder for my review.
11–15s: Finish with the exact product name “Pocket Day” and the call to action “Plan your day.”

Use the same product reference throughout. Keep the product name and call to action as editable text. Suggest one short draft take to check the action before finishing the ad.`;

// These are editable, local briefs. Selecting one must never create a project
// or request a plan until the creator chooses to proceed.
const PROJECT_EXAMPLES = [
    {
        label: 'Nollywood drama', title: 'The Transfer', seconds: 60, output: 'LANDSCAPE',
        kind: 'CINEMATIC', style: 'REALISTIC',
        brief: `Lagos, lunchtime. In one restaurant booth, Amaka receives a ₦5 million transfer from her husband Emeka. Open on the alert and her half-finished voice note thanking him. A woman phones and asks why Amaka has her rent money.

Play this as a tense, natural Nigerian English conversation. Amaka is the only person we see. Hear the caller through the phone. Both know Emeka’s private nickname. When the caller says “My husband is sitting right here,” Amaka quietly asks her to put him on. He answers, “Baby?” Hold on her face as she recognises his voice.

Keep the same handset, wardrobe, seat, daylight and background diners. Establish the table before the close-ups. Give each voice a distinct rhythm, leave space for real reactions and keep the room audible. Set the amount in editable overlay text.`,
    },
    {
        label: 'Pidgin cartoon', title: 'Na Who Send You?', seconds: 60, output: 'LANDSCAPE',
        kind: 'COMEDY_SKIT', style: '2D_CARTOON',
        brief: `An original Nigerian 2D comedy in spoken Nigerian Pidgin. Tunde has told Mama his new remote job pays in dollars. Open on him in a shirt, tie and slippers, shushing her at his bedroom door. “Mummy, abeg. My oga dey talk.” She waits. The exact same greeting plays again from his laptop. Mama steps behind him and sees that he has been replaying a job interview tutorial. Let her take the mouse and pause it. “Tell your oga make e pay NEPA bill before I press play.”

Direct two distinctive performances. Keep the doorway to his left, laptop on the same desk and fan rattling behind him. Warm window light, hand-drawn expressive faces, consistent clothes, detailed room, believable mouth shapes. Cut from his forced smile to her raised eyebrow, then the silent fan when the light goes out.`,
    },
    {
        label: 'Product demonstration', title: 'The orange pouch', seconds: 30, output: 'VERTICAL',
        kind: 'PRODUCT_DEMO', style: 'REALISTIC',
        brief: `A handheld creator ad at a Lagos apartment door. A woman hears her ride honk. She digs through a black tote. “Every morning, this bag swallows my keys.”

Show exactly how she solves it. One clear close-up of her putting the keys into the orange pouch and pulling the zip fully shut. Keep her fingers, zipper teeth and the same ring of keys visible. Let the zipper sound follow her hand. Show her putting the closed pouch inside the black tote. Cut to the next morning in the same doorway. She spots the orange immediately and lifts it straight out. She looks at the lens. “Today, na me dey wait for driver.” Let her laugh.

Natural Lagos delivery and phone-camera light. Keep the presenter and pouch consistent. No icons or animated substitutes. End with the editable words “Find it first time.”`,
    },
] as const;

type SuccessfulPlan = Extract<CreateDirectorPlanResult, { success: true }> & { projectId: string; inputAssetIds: string[] };

type CanvasDraft = ReturnType<typeof import('@/lib/timeline/project').brief>;

function CanvasImport({ count, onRestore }: { count: number; onRestore: (draft: CanvasDraft) => void }) {
    const [id, setId] = useState('');
    const apply = useEffectEvent(onRestore);
    useEffect(() => {
        if (new URLSearchParams(location.search).get('canvas') !== '1') return;
        let live = true;
        async function restoreCanvas() {
            try {
                const raw = sessionStorage.getItem('ff-plan');
                if (!raw) return;
                const { project, node } = JSON.parse(raw);
                if (typeof project !== 'string' || typeof node !== 'string') return;
                const [{ loadProject }, { brief }] = await Promise.all([
                    import('@/lib/timeline/media'), import('@/lib/timeline/project'),
                ]);
                const draft = brief(await loadProject(project), node);
                if (live) {
                    setId(project);
                    apply(draft);
                }
            } catch {
                if (live) toast.error('Open your saved canvas on the same browser and try again.');
            }
        }
        void restoreCanvas();
        return () => { live = false; };
    }, []);
    if (!id) return null;
    return (
        <div className="ff-card p-4 text-sm">
            <a className="ff-link" href={'/studio/editor?view=canvas&local=' + encodeURIComponent(id)}>
                ← Back to saved canvas
            </a>
            <p className="mt-2">Review your brief and attachments ({count}) before submitting. Submitting uploads the connected files to this workspace.</p>
        </div>
    );
}

export function CreateProductionForm({ sourceVideo, website, presenter, studioId, existingProjectId, productionId, continuityOptions, initialMode, templateDefaults, productionDefaults, initialCreatorIntent }: { sourceVideo?:string; website?:{brief:string; assets:string[]}; presenter?: {name:string;portrait:string;recording:string;voice:string;clone:boolean;format?:OutputPreset}; initialCreatorIntent?: CreatorIntent; studioId?: string; existingProjectId?: string; productionId?: string; initialMode?: ProductionInputMode; templateDefaults?: TemplateDefaults; productionDefaults?: SelectedProductionDefaults; continuityOptions?: PlanningContinuityOptions }) {
    const router = useRouter();
    const convex=useConvex();
    const pendingProjectId = useRef<string | undefined>(existingProjectId);
    const uploadedFiles = useRef(new Map<File, string>());
    const planningPending = useRef(false);
    const briefField = useRef<HTMLTextAreaElement>(null);
    const startsWithProductAd = !existingProjectId && initialMode === 'AD' && !initialCreatorIntent;
    const [ugcBrief, setUgcBrief] = useState<UgcBrief | undefined>(productionDefaults?.ugcBrief ?? (presenter ? {...EMPTY_UGC_BRIEF,speechMode:presenter.clone?'ON_CAMERA':'KEEP_ORIGINAL',delivery:'Use the enrolled presenter '+presenter.name+' and the supplied portrait and voice.'} : undefined));
    const [creatorIntent,setCreatorIntent]=useState<CreatorIntent>(initialCreatorIntent??productionDefaults?.creatorIntent??{version:1,path:'CREATE_VIDEO',involvement:'KEY_STAGE_REVIEW',videoKind:presenter&&initialMode!=='AD'?'TALKING_HEAD':startsWithProductAd||presenter||website?'ADVERTISEMENT':'CINEMATIC',visualStyle:{id:'REALISTIC'}});
    const [useCreatorIntent,setUseCreatorIntent]=useState(Boolean(initialCreatorIntent||productionDefaults?.creatorIntent||!productionDefaults&&!templateDefaults));
    function changeCreatorIntent(value:CreatorIntent){setCreatorIntent(value);setUseCreatorIntent(true);setVideoType(legacyVideoTypeForCreatorIntent(value));if(value.path==='IMPROVE_FOOTAGE')setMode('FOOTAGE');}

    const [mode, setMode] = useState<ProductionInputMode>(initialCreatorIntent?.path==='IMPROVE_FOOTAGE'?'FOOTAGE':productionDefaults?.mode ?? initialMode ?? templateDefaults?.mode ?? 'IDEA');
    const [timedShotList, setTimedShotList] = useState(productionDefaults?.timedShotList === true && mode === 'SCRIPT');
    const cinematic = Boolean(studioId) && useCreatorIntent && creatorIntent.path === 'CREATE_VIDEO' && creatorIntent.videoKind === 'CINEMATIC';
    const canUseShotList = cinematic && mode === 'SCRIPT';
    const [name, setName] = useState(productionDefaults ? '' : templateDefaults?.name ?? '');
    const [prompt, setPrompt] = useState(website?.brief ?? productionDefaults?.brief ?? templateDefaults?.brief ?? '');
    const [videoType, setVideoType] = useState<VideoType>(initialCreatorIntent?legacyVideoTypeForCreatorIntent(initialCreatorIntent):productionDefaults?.videoType ?? templateDefaults?.videoType ?? legacyVideoTypeForCreatorIntent(creatorIntent));
    const [duration, setDuration] = useState(productionDefaults?.durationSeconds ?? templateDefaults?.durationSeconds ?? (startsWithProductAd ? 15 : 30));
    const requestedSeconds = timedShotList ? shotListSeconds(prompt) : duration;
    const [outputPreset, setOutputPreset] = useState<OutputPreset>(productionDefaults?.outputPreset ?? templateDefaults?.outputPreset ?? presenter?.format ?? (startsWithProductAd ? 'VERTICAL' : 'SOCIAL_VERTICAL'));
    const [qualityTier, setQualityTier] = useState<QualityTier>('STANDARD');
    const [files, setFiles] = useState<File[]>([]);
    const [retainedInputIds,setRetainedInputIds]=useState<string[]>(Array.from(new Set([...(productionDefaults?.inputAssets?.map(asset=>asset.id)??[]),...(presenter?[presenter.portrait,presenter.recording]:[]),...(website?.assets??[]),...(sourceVideo?[sourceVideo]:[])])));
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [planError, setPlanError] = useState('');
    const [plan, setPlan] = useState<SuccessfulPlan | null>(null);
    const [continuityChoice, setContinuityChoice] = useState('');
    const selectedBible = continuityOptions?.bibles.find((bible) => bible.id === continuityChoice);
    function reportPlanError(message: string) { setPlanError(message); toast.error(message); }

    async function requestPlan(options?: { existingProjectId?: string; inputAssetIds?: string[]; revision?: string }) {
        if (planningPending.current) return;
        if (timedShotList && (!canUseShotList || options?.revision)) {
            reportPlanError('Go back to your cinematic script to edit the timed shot list.');
            return;
        }
        if (timedShotList && (files.length || retainedInputIds.length || presenter || ugcBrief)) {
            reportPlanError('A timed list starts from text only. Remove the selected inputs or turn off timed shots to plan from media.');
            return;
        }
        if (timedShotList && (!Number.isSafeInteger(requestedSeconds) || requestedSeconds < 4 || requestedSeconds > 60)) {
            reportPlanError('Start each shot with a heading like “6s | The call”. The whole list must total 4–60 seconds.');
            briefField.current?.focus();
            return;
        }
        if (continuityOptions?.selectionError) { reportPlanError(continuityOptions.selectionError); return; }
        if (continuityOptions?.requiresBible && !continuityChoice && !plan?.continuityBibleId) { reportPlanError('Choose an approved continuity bible or explicitly start blank for this episode.'); return; }
        if(useCreatorIntent&&creatorIntent.path==='FOCUSED_TOOL'&&!creatorIntent.tool){reportPlanError('Choose a focused operation before preparing its plan.');return;}
        if(productionDefaults?.inputSourcesError){reportPlanError(productionDefaults.inputSourcesError);return;}
        if(useCreatorIntent&&creatorIntent.path==='IMPROVE_FOOTAGE'&&!sourceVideo&&!files.some(file=>file.type.startsWith('video/'))&&!productionDefaults?.inputAssets?.some(asset=>retainedInputIds.includes(asset.id)&&asset.mimeType.startsWith('video/'))){reportPlanError('Add the footage you want to improve. Your original clips remain retained.');return;}
        const brief = prompt.trim();
        const hasMediaInput = files.length > 0 || retainedInputIds.length > 0;
        if (!options?.existingProjectId && brief.length < 10 && !hasMediaInput) {
            reportPlanError(mode === 'VOICE' ? 'Add a voice recording or tell us a little about the video first.' : 'Add some detail or bring a piece of media to start the plan.');
            return;
        }
        if (files.length > 0 && !studioId && !options?.existingProjectId) {
            reportPlanError('Your studio is still loading. Please try again in a moment.');
            return;
        }

        planningPending.current = true;
        setIsSubmitting(true);
        setPlanError('');
        let safeFailure: string | undefined;
        try {
            const performer=presenter??productionDefaults?.presenter;
            if(performer){
                safeFailure='Could not check your presenter. Open My presenter and check your photo.';
                const media=await convex.query(api.assetStorage.resolveAuthorizedMedia,{assetId:performer.portrait as Id<'assets'>});
                if(!media?.url)throw Error('Portrait unavailable');
                const photo=await fetch(media.url);
                if(!photo.ok)throw Error('Portrait unavailable');
                try{await checkPortrait(await photo.blob());}
                catch(error){if(error instanceof Error)safeFailure=error.message+' Update your photo in My presenter.';throw error;}
                safeFailure=undefined;
            }
            let projectId = options?.existingProjectId || existingProjectId || pendingProjectId.current;
            let inputAssetIds = [...(options?.inputAssetIds ?? retainedInputIds)];
            if (!projectId) {
                const contentType: ProjectContentType = mode === 'AD' ? 'commercial' : mode === 'FOOTAGE' ? 'ugc' : mode === 'SCRIPT' ? 'explainer' : 'commercial';
                const project = await createProject({ name: name.trim() || 'Untitled video', contentType, videoType, description: brief || 'A video shaped around the media you supplied.', outcomeGoal: mode === 'AD' ? 'convert_sales' : 'get_attention' });
                if (!project.success || !project.projectId) { safeFailure = project.error || 'Could not create your project'; throw new Error('Project creation failed'); }
                projectId = project.projectId;
                pendingProjectId.current = projectId;
            }
            if (files.length > 0 && studioId && !options?.inputAssetIds) {
                    for (const file of files) {
                        const retainedUpload = uploadedFiles.current.get(file);
                        if (retainedUpload) { inputAssetIds.push(retainedUpload); continue; }
                        const formData = new FormData();
                        try { formData.append('file', await compatiblePhoto(file)); }
                        catch (error) { safeFailure = error instanceof Error ? error.message : 'Could not prepare this photo.'; throw error; }
                        const upload = await uploadAsset(studioId, formData, `/productions/${projectId}`);
                        if (!upload.success || !upload.asset?.id) { safeFailure = upload.error || 'Could not upload the selected media'; throw new Error('Media upload failed'); }
                        uploadedFiles.current.set(file, upload.asset.id);
                        inputAssetIds.push(upload.asset.id);
                    }
            }

            if(useCreatorIntent){const preference=await saveProjectCreatorPreference(projectId,parseCreatorIntent(creatorIntent)!);if(!preference.success){safeFailure=preference.error;throw new Error('Preference save failed');}}
            const intent: CreateIntent = {
                presenter: presenter ? {portrait:presenter.portrait,recording:presenter.recording,voice:presenter.voice,clone:presenter.clone} : productionDefaults?.presenter,
                ...(ugcBrief ? { ugcBrief: parseUgcBrief(ugcBrief) } : {}),
                ...(useCreatorIntent?{creatorIntent:parseCreatorIntent(creatorIntent)}:{}),
                projectId,
                productionId: plan?.productionId || productionId,
                continuityBibleId: plan?.continuityBibleId || (continuityChoice && continuityChoice !== 'NEW_BLANK_BIBLE' ? continuityChoice : undefined),
                continuityMode: continuityChoice === 'NEW_BLANK_BIBLE' && !plan?.continuityBibleId ? 'NEW_BLANK_BIBLE' : continuityChoice || plan?.continuityBibleId ? 'USE_APPROVED_BIBLE' : undefined,
                videoType:useCreatorIntent?legacyVideoTypeForCreatorIntent(creatorIntent):videoType,
                mode,
                prompt: mode === 'SCRIPT' ? undefined : brief || undefined,
                script: mode === 'SCRIPT' ? brief : undefined,
                inputAssetIds,
                ...(timedShotList ? { timedShotList: true } : {}),
                requestedDurationSeconds: requestedSeconds,
                outputPreset,
                qualityTier,
                language: productionDefaults?.language,
                workflow: productionDefaults?.workflow ?? (mode === 'AD' ? 'BUSINESS_AD' : mode === 'FOOTAGE' ? 'FOOTAGE_TRANSFORM' : mode === 'VOICE' ? 'COMEDY' : 'SOCIAL'),
            };
            const result = options?.revision ? await reviseDirectorPlan(intent, options.revision) : await createDirectorPlan(intent);
            if (!result.success) { safeFailure = result.error || 'Could not create your plan'; throw new Error('Planning failed'); }
            setPlan({ ...result, projectId, inputAssetIds });
            if (result.continuityBibleId) setContinuityChoice(result.continuityBibleId);
            toast.success(options?.revision ? 'Your revised plan is ready to review.' : 'Your plan is ready to review.');
            if (result.warning) toast.info(result.warning);
        } catch {
            reportPlanError(safeFailure || 'We could not prepare your plan. Your brief and selected references are still here. Check the connection and try again when ready.');
        } finally {
            planningPending.current = false;
            setIsSubmitting(false);
        }
    }

    async function handleApprove() {
        if (!plan?.planId) return;
        setIsSubmitting(true);
        const result = await approveDirectorPlan(plan.planId);
        setIsSubmitting(false);
        if (!result.success) {
            reportPlanError(result.error || 'Could not approve the plan');
            return;
        }
        toast.success('Plan approved. Your video is ready for the making stage.');
        router.push(`/dashboard/projects/${plan.projectId}/workspace/overview?production=${encodeURIComponent(plan.productionId)}`);
    }

    if (plan) {
        return <div className="space-y-4">{planError ? <p role="alert" className="rounded-xl border border-destructive/40 p-4 text-sm text-destructive">{planError}</p> : null}<PlanPreview projectId={plan.projectId} productionId={plan.productionId} creatorIntent={useCreatorIntent?creatorIntent:undefined} castReferencesRequired={Boolean(plan.plan.bible.characters?.length)} referenceSetupHref={`/dashboard/projects/${encodeURIComponent(plan.projectId)}/workspace/media?production=${encodeURIComponent(plan.productionId)}#guided-character-setup`} referenceBindingHref={`/dashboard/projects/${encodeURIComponent(plan.projectId)}/workspace/storyboard?production=${encodeURIComponent(plan.productionId)}#draft-cast-bindings`} preview={plan.planningPreview} balance={plan.balance} outputPreset={outputPreset} qualityTier={qualityTier} isSubmitting={isSubmitting} onBack={() => setPlan(null)} onRevise={timedShotList ? undefined : (revision) => requestPlan({ existingProjectId: plan.projectId, inputAssetIds: plan.inputAssetIds, revision })} onApprove={handleApprove} /></div>;
    }

    const creationOptions = (
        <>
            <CreationIntentControls value={creatorIntent} onChange={changeCreatorIntent} disabled={isSubmitting || timedShotList} />
            {!useCreatorIntent ? <p className="text-sm text-muted-foreground">This saved production keeps its existing workflow until you deliberately change the creation choices above.</p> : null}
            <UgcBriefControls value={ugcBrief} onChange={setUgcBrief} disabled={isSubmitting} />
        </>
    );

    return (
        <div className="space-y-8">
            {!existingProjectId && !website && !presenter && !sourceVideo && (
                <CanvasImport count={files.length} onRestore={(draft) => {
                    if (planningPending.current) return;
                    setName(value => value || draft.name);
                    setPrompt(value => value || draft.prompt);
                    setMode(draft.mode);
                    setFiles(value => value.length ? value : draft.files);
                }} />
            )}
            {website && <p className="ff-card p-4">{website.assets.length} captured website references are included in this brief.</p>}
            {presenter && <p className="ff-card p-4">Presenter: {presenter.name}. Your portrait and {presenter.clone ? 'voice reference' : 'original recording'} are included in this plan.</p>}
            {startsWithProductAd ? (
                <details className="rounded-xl border border-border px-4">
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Customize the ad setup</summary>
                    <div className="space-y-5 pb-4">{creationOptions}</div>
                </details>
            ) : (
                <>
                    <div className="rounded-2xl border border-border/70 bg-secondary/35 px-4 py-3 text-sm leading-6 text-muted-foreground"><span className="font-semibold text-foreground">Start your way.</span> An idea or script is enough. Voice, images, footage, and other media are optional ways to give the plan more to work with.</div>
                    {creationOptions}
                </>
            )}
            <details open={!useCreatorIntent}><summary className="min-h-11 cursor-pointer text-sm font-semibold">Starting material · {MODES.find(item=>item.id===mode)?.label}{cinematic && mode === 'IDEA' ? ' · Choose a script or media' : ''}</summary><p className="mb-3 text-sm text-muted-foreground">Ideas, scripts and supplied media are inputs to the same project, rather than separate products.</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{MODES.map((item) => { const Icon = item.icon; return <button type="button" key={item.id} disabled={isSubmitting || timedShotList} onClick={() => setMode(item.id)} aria-pressed={mode === item.id} className={`rounded-[1.15rem] border p-5 text-left transition hover:-translate-y-0.5 ${mode === item.id ? 'border-primary bg-card shadow-[0_15px_35px_-25px_hsl(38_86%_48%_/_0.9)]' : 'border-border bg-card hover:bg-secondary/45'}`}><span className={`grid size-10 place-items-center rounded-xl ${mode === item.id ? 'bg-primary' : 'bg-secondary'}`}><Icon className="size-5" aria-hidden="true" /></span><span className="mt-8 block font-semibold">{item.label}</span><span className="mt-2 block text-sm leading-6 text-muted-foreground">{item.description}</span></button>; })}</div></details>
            <div className="ff-card space-y-7 p-6 sm:p-8">
                {productionDefaults?.inputAssets?.length?<fieldset className="space-y-3 rounded-xl border border-border p-4"><legend className="px-1 text-sm font-semibold">Retained production inputs</legend><p className="text-xs leading-5 text-muted-foreground">These exact inputs were saved on this production. Keep them or deliberately remove them from the new draft. Originals and approved versions remain retained; availability and approval are checked before generation.</p>{productionDefaults.inputAssets.map(asset=><label key={asset.id} className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" aria-label={`Retain ${asset.name}`} checked={retainedInputIds.includes(asset.id)} onChange={event=>setRetainedInputIds(current=>event.target.checked?[...current,asset.id]:current.filter(id=>id!==asset.id))}/><span>{asset.name} · {asset.mimeType}</span></label>)}</fieldset>:null}
                {productionDefaults?.inputSourcesError?<p role="alert" className="text-sm text-destructive">{productionDefaults.inputSourcesError}</p>:null}
                {existingProjectId && continuityOptions ? <section aria-label="Project reference guidance" className="space-y-2 rounded-xl border border-border bg-secondary/30 p-4">
                    <h2 className="text-sm font-semibold">{continuityOptions.requiresBible ? 'Continue this project' : 'Plan with project references'}</h2>
                    <p className="text-sm leading-6 text-muted-foreground">Choose approved project references to reuse a character, voice, or visual style. In your brief, describe what happens in this video and any changes to outfits, locations, or supporting characters.</p>
                    <Link className="ff-link inline-flex min-h-11 items-center text-sm" href={`/dashboard/projects/${encodeURIComponent(existingProjectId)}/workspace/media${productionId ? `?production=${encodeURIComponent(productionId)}` : ''}`}>Manage project characters, voices, and references</Link>
                    <p className="text-xs leading-5 text-muted-foreground">Create an original character or upload your own reference in the project media workspace. Review and approve its version before adding it to an approved continuity guide. Earlier approved episodes keep their saved versions.</p>
                </section> : null}
                {continuityOptions ? <div><label htmlFor="production-continuity" className="text-sm font-semibold">Project continuity {continuityOptions.requiresBible ? '(required for this episode)' : '(optional)'}</label><p className="mt-1 text-sm leading-6 text-muted-foreground">Use exact approved character, voice, location, and style references, or deliberately start with no identity defaults.</p><select id="production-continuity" value={continuityChoice} onChange={(event) => setContinuityChoice(event.target.value)} className="mt-3 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"><option value="">{continuityOptions.requiresBible ? 'Choose continuity for this episode' : 'No bible for this standalone production'}</option>{continuityOptions.bibles.map((bible) => <option key={bible.id} value={bible.id}>Approved project guide · version {bible.versionNumber}</option>)}{continuityChoice && continuityChoice !== 'NEW_BLANK_BIBLE' && !continuityOptions.bibles.some((bible) => bible.id === continuityChoice) ? <option value={continuityChoice}>Selected project continuity guide</option> : null}<option value="NEW_BLANK_BIBLE">Start an explicitly blank project guide</option></select>{continuityOptions.selectionError ? <p role="alert" className="mt-2 text-sm text-destructive">{continuityOptions.selectionError}</p> : null}</div> : null}
                {selectedBible ? <section aria-label="Selected approved project references" className="space-y-2 rounded-xl border border-border p-4 text-sm">
                    <h3 className="font-semibold">Using approved guide version {selectedBible.versionNumber}</h3>
                    <p>{selectedBible.referenceCount} saved reference{selectedBible.referenceCount === 1 ? '' : 's'} · {selectedBible.ruleCount} continuity rule{selectedBible.ruleCount === 1 ? '' : 's'}</p>
                    {selectedBible.storyPreview ? <p className="leading-6 text-muted-foreground">Story: {selectedBible.storyPreview}</p> : null}
                    {selectedBible.visualStylePreview ? <p className="leading-6 text-muted-foreground">Visual style: {selectedBible.visualStylePreview}</p> : null}
                    {selectedBible.rulePreview.length ? <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{selectedBible.rulePreview.map((rule, index) => <li key={index}>{rule}</li>)}</ul> : null}
                    {selectedBible.ruleCount > selectedBible.rulePreview.length ? <p className="text-xs text-muted-foreground">Showing the first {selectedBible.rulePreview.length} rules. The planner receives the complete selected guide.</p> : null}
                </section> : continuityChoice === 'NEW_BLANK_BIBLE' ? <p role="status" className="text-sm text-muted-foreground">This guide starts without saved character, voice, or brand references. Accepted story history can still inform the episode.</p> : null}
                <div><label htmlFor="production-name" className="text-sm font-semibold">Name your video <span className="font-normal text-muted-foreground">(optional)</span></label><input id="production-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. A funny launch video for my bakery" className="mt-2 h-12 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-primary" /></div>
                {!useCreatorIntent?<div><label htmlFor="production-video-type" className="text-sm font-semibold">What kind of video are you making?</label><p className="mt-1 text-sm text-muted-foreground">FinalFrame uses this to choose the right video or graphics workflow.</p><select id="production-video-type" value={videoType} onChange={(event) => setVideoType(event.target.value as VideoType)} className="mt-3 h-11 w-full rounded-xl border border-border bg-background px-3 text-sm">{VIDEO_TYPES.map((type) => <option key={type} value={type}>{VIDEO_TYPE_LABELS[type]}</option>)}</select></div>:!startsWithProductAd ? <p className="text-sm text-muted-foreground">Your video type and visual style are saved separately. FinalFrame resolves a compatible production recipe and shows its cost before work starts. No global identity is selected.</p> : null}
                <div>
                    {canUseShotList && (
                        <div className="mb-4 rounded-xl border border-border bg-secondary/30 px-4 py-2 text-sm">
                            <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
                                <input id="production-timed-shot-list" type="checkbox" checked={timedShotList} disabled={isSubmitting}
                                    onChange={event => setTimedShotList(event.target.checked)} aria-describedby="shot-list-help" />
                                Use my timed shot list
                            </label>
                            <p id="shot-list-help" className="pb-2 leading-6 text-muted-foreground">Keep your timing and dialogue with no AI planning charge. Each shot uses generated sound. Review the plan and costs before paying for media.</p>
                            {timedShotList && <div className="space-y-2 pb-2">
                                <p>Use one Cast line per character, then a Setting line. Leave a blank line before each shot. Put other voices in the description.</p>
                                <pre className="whitespace-pre-wrap break-words rounded-lg bg-background p-3 text-xs leading-5">{TIMED_SHOT_EXAMPLE}</pre>
                                <p>To audition an original performer without a reference, begin each role with <code>Audition:</code>. Appearance and voice may change between takes.</p>
                                <p className="text-xs leading-5 text-muted-foreground">Use whole seconds, up to 30 per shot and 4–60 in total. Turn off this option to change the starting material or video type.</p>
                            </div>}
                        </div>
                    )}
                    <label htmlFor="production-brief" className="text-sm font-semibold">{timedShotList ? 'Paste your timed shot list' : mode === 'AD' ? 'Describe your product ad' : mode === 'SCRIPT' ? 'Paste your script' : 'Tell us what you want to make'}</label>
                    <p id="production-brief-help" className="mt-1 text-sm leading-6 text-muted-foreground">{timedShotList ? 'Start each shot with its length and title, then add one description line and the timed actions.' : mode === 'AD'
                        ? 'Tell us who the ad is for, what the product does, and what viewers should do next. Add any product photos, screenshots, or logos below. Include the words that should appear exactly as written.'
                        : mode === 'VOICE' ? 'Optional when you upload a recording. Add context if you have it.' : 'Write it like you would explain it to a creative friend.'}</p>
                    {!timedShotList && mode === 'IDEA' && creatorIntent.path === 'CREATE_VIDEO' && !existingProjectId && !productionDefaults && !templateDefaults && !website && !presenter && !ugcBrief && !prompt.trim() && !files.length && (
                        <div className="my-4 space-y-2">
                            <p className="text-xs text-muted-foreground">Try an editable brief. This sets the style, length and format without spending credits.</p>
                            <div className="flex flex-wrap gap-2">
                                {PROJECT_EXAMPLES.map(item => (
                                    <button type="button" key={item.title} disabled={isSubmitting}
                                        className="min-h-11 rounded-full border border-border px-4 text-sm font-medium hover:bg-secondary"
                                        onClick={() => {
                                            changeCreatorIntent({version:1, path:'CREATE_VIDEO', involvement:creatorIntent.involvement,
                                                videoKind:item.kind, visualStyle:{id:item.style}});
                                            if (!name.trim()) setName(item.title);
                                            setPrompt(item.brief);
                                            setDuration(item.seconds);
                                            setOutputPreset(item.output);
                                            briefField.current?.focus();
                                        }}>
                                        {item.label} · {item.seconds}s
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                    <textarea ref={briefField} id="production-brief" aria-describedby="production-brief-help" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder={timedShotList ? 'Cast, setting and timed shots…' : mode === 'AD' ? 'Show how my product helps…' : mode === 'SCRIPT' ? 'Paste your script here…' : mode === 'VOICE' ? 'Optional context: what is happening in this performance?' : 'Make a warm 30-second video about…'} className="mt-3 min-h-44 w-full resize-y rounded-xl border border-border bg-background p-4 text-sm leading-7 outline-none focus:border-primary" />
                    {!timedShotList && mode === 'AD' && !existingProjectId && !prompt.trim() ? (
                        <button type="button" className="ff-link inline-flex min-h-11 items-center text-sm" disabled={isSubmitting} onClick={() => {
                            setPrompt(EXAMPLE_PRODUCT_AD);
                            briefField.current?.focus();
                        }}>
                            Use an example brief
                        </button>
                    ) : null}
                </div>
                <div className="grid gap-4 sm:grid-cols-3"><div><label htmlFor="production-duration" className="text-sm font-semibold">Length</label>{timedShotList ? <output id="production-duration" className="mt-2 flex h-11 items-center text-sm">{requestedSeconds} seconds from shots</output> : <select id="production-duration" value={duration} onChange={(event) => setDuration(Number(event.target.value))} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 text-sm">{![4, 8, 15, 30, 60].includes(duration) ? <option value={duration}>{duration} seconds</option> : null}<option value={4}>4 seconds · quick test</option><option value={8}>8 seconds · short clip</option><option value={15}>15 seconds</option><option value={30}>30 seconds</option><option value={60}>60 seconds</option></select>}</div><div><label htmlFor="production-output" className="text-sm font-semibold">Where it will go</label><select id="production-output" value={outputPreset} onChange={(event) => setOutputPreset(event.target.value as OutputPreset)} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 text-sm">{outputPreset === 'SOCIAL_VERTICAL' ? <option value="SOCIAL_VERTICAL">Vertical · 9:16 (saved format)</option> : null}{OUTPUT_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label} · {preset.aspectRatio}</option>)}</select></div><div><label htmlFor="production-quality" className="text-sm font-semibold">Finish level</label><select id="production-quality" value={qualityTier} onChange={(event) => setQualityTier(event.target.value as QualityTier)} className="mt-2 h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"><option value="ECONOMY">Quick draft</option><option value="STANDARD">Standard</option><option value="PREMIUM">Polished</option></select></div></div>
                {!timedShotList && <label className="flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border bg-secondary/30 px-4 text-sm text-muted-foreground transition hover:border-primary hover:bg-secondary/60"><Upload className="size-5 shrink-0" aria-hidden="true" /><span>{files.length ? `${files.length} file${files.length === 1 ? '' : 's'} ready to use` : 'Add a logo, photo, clip, voice note, or reference (optional)'}</span><input type="file" multiple accept="image/*,.heic,.heif,video/*,audio/*" className="hidden" onChange={(event) => setFiles(Array.from(event.target.files || []))} /></label>}
                <button type="button" onClick={() => requestPlan()} disabled={isSubmitting} className="min-w-11 ff-button-primary min-h-12 w-full">{isSubmitting ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <ArrowRight className="size-5" aria-hidden="true" />} Show me the plan</button>
                {planError ? <p role="alert" className="rounded-xl border border-destructive/40 p-4 text-sm text-destructive">{planError}</p> : null}
            </div>
        </div>
    );
}
