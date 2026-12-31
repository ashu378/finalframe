import Link from 'next/link';
import { getAuthenticatedConvexClient } from '@/lib/convex/server';
import { api } from '../../../../../convex/_generated/api';
import type { Id } from '../../../../../convex/_generated/dataModel';
import { makeFunctionReference } from 'convex/server';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { loadWebsiteProduction } from '@/lib/website/director-actions';
import { requireAuth } from '@/lib/guards';
import { CreateProductionForm } from '@/components/production/create-production-form';
import { getStudioContext } from '@/lib/project/actions';
import { getPlanningContinuityOptions, getSelectedProductionDefaults, getProjectCreatorPreference } from '@/lib/production/episode-actions';
import { getTemplateDefaultsForProject } from '@/lib/templates/actions';
import { parseStartingMode } from '@/lib/templates/catalog';
import { CREATOR_PATHS, CREATOR_INVOLVEMENT, parseCreatorIntent } from '@/lib/production/creator-intent';

export const metadata = { title: 'Create', description: 'Create a video from an idea, script, voice, images, or footage.' };

export default async function CreatePage({ searchParams }: { searchParams: Promise<{ project?: string; production?: string; mode?: string; intent?: string; involvement?: string; presenter?: string; format?: string; website?:string; sourceVideo?:string }> }) {
    await requireAuth();
    const selection = await searchParams;
    if (selection.production && !selection.project) notFound();
    if(selection.intent&&!CREATOR_PATHS.some(path=>path.id===selection.intent)||selection.involvement&&!CREATOR_INVOLVEMENT.some(level=>level.id===selection.involvement))notFound();
    const [studio, continuityOptions, templateDefaults, projectPreference] = await Promise.all([getStudioContext(), selection.project ? getPlanningContinuityOptions(selection.project, selection.production) : Promise.resolve(undefined), selection.project ? getTemplateDefaultsForProject(selection.project) : Promise.resolve(undefined), selection.project?getProjectCreatorPreference(selection.project):Promise.resolve(undefined)]);
    const selectedProductionId = selection.production ?? continuityOptions?.productionId;
    let productionDefaults;
    if (selection.project && selectedProductionId) {
        productionDefaults = await getSelectedProductionDefaults(selection.project, selectedProductionId);
        if (!productionDefaults) notFound();
    }
    let sourceVideo: string | undefined;
    if (selection.sourceVideo) {
        if (!selection.project) notFound();
        const client = await getAuthenticatedConvexClient();
        const [project,asset]=await Promise.all([client.query(api.projects.getByExternalId,{externalId:selection.project}),client.query(api.assetStorage.getAssetContract,{assetId:selection.sourceVideo as Id<'assets'>})]);
        if(!project || !asset || asset.projectId !== project._id || !asset.mimeType?.startsWith('video/'))notFound();
        sourceVideo=selection.sourceVideo;
    }
    const website = selection.website && selection.project ? await loadWebsiteProduction(selection.project,selection.website) : null;
    if(selection.website && !website) notFound();
    const presenter = selection.presenter === '1' ? await (await getAuthenticatedConvexClient()).query(makeFunctionReference<'query', {target?:string}, { project:string;name:string;portrait:string;recording:string;voice:string;clone:boolean } | null>('personalPresenters:get'), {target:selection.project}) : null;
    if (selection.presenter === '1' && (!presenter || presenter.project !== selection.project)) notFound();
    const selectedIntent=productionDefaults?.creatorIntent??projectPreference;
    const baseIntent=selectedIntent?{...selectedIntent,involvement:projectPreference?.involvement??selectedIntent.involvement}:undefined;
    const initialCreatorIntent=baseIntent||selection.intent||selection.involvement?parseCreatorIntent({...baseIntent,version:1,path:selection.intent??baseIntent?.path??'CREATE_VIDEO',involvement:selection.involvement??baseIntent?.involvement??'KEY_STAGE_REVIEW',videoKind:baseIntent?.videoKind??'CINEMATIC',visualStyle:baseIntent?.visualStyle??{id:'REALISTIC'},...(selection.intent&&selection.intent!==baseIntent?.path?{tool:undefined}:{})}):undefined;
    return <div className="mx-auto max-w-5xl space-y-8 py-3 sm:py-6"><div><Link href="/dashboard" className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground transition hover:text-foreground"><ArrowLeft className="size-4" /> Back to projects</Link><h1 className="ff-display mt-6 text-4xl font-semibold sm:text-5xl">What do you want to make?</h1><p className="public-body-text mt-5 max-w-2xl">Tell us your idea, paste a script, or upload your media. Review the plan and cost before anything is made.</p></div><CreateProductionForm key={`${selection.project ?? 'new'}:${selectedProductionId ?? 'new'}:${selection.mode ?? ''}:${selection.intent??''}:${selection.involvement??''}`} sourceVideo={sourceVideo} website={website ?? undefined} presenter={presenter?{name:presenter.name,portrait:presenter.portrait,recording:presenter.recording,voice:presenter.voice,clone:presenter.clone,format:selection.format==='LANDSCAPE'||selection.format==='SQUARE'?selection.format:'VERTICAL'}:undefined} initialCreatorIntent={initialCreatorIntent} initialMode={parseStartingMode(selection.mode)} templateDefaults={templateDefaults} productionDefaults={productionDefaults} studioId={productionDefaults?.studioExternalId ?? studio.studioId} existingProjectId={selection.project} productionId={selectedProductionId} continuityOptions={continuityOptions} /></div>;
}
