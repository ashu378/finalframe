import 'server-only';
import { createHash } from 'node:crypto';
import type { ConvexHttpClient } from 'convex/browser';
import type { FunctionReturnType } from 'convex/server';
import { api } from '../../../../convex/_generated/api';
import type { Doc, Id } from '../../../../convex/_generated/dataModel';
import { OUTPUT_PRESETS } from '../../../../renderer/src/output-presets';
import { uploadAsset } from '@/lib/assets/actions';
import { isFeatureEnabled } from '@/lib/config/feature-flags';
import type { CanvasRequest } from './types';

const CANVAS = 'CANVAS_SCENES';
const videoType = 'CINEMATIC_FILM';
const settings = { workflow: 'SHORT_FILM', inputMode: 'SCRIPT', language: 'en' };
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];

export class CanvasInputError extends Error {}

export function checkRequest(input: CanvasRequest) {
    if (
        !input ||
        !['image', 'video'].includes(input.kind) ||
        typeof input.title !== 'string' ||
        (input.sceneId !== undefined &&
            (typeof input.sceneId !== 'string' || input.sceneId.length > 200)) ||
        (input.projectId !== undefined && (typeof input.projectId !== 'string' || !input.projectId))
    ) {
        throw new CanvasInputError('Choose a scene from this canvas.');
    }
    if (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 1800) {
        throw new CanvasInputError('Write a scene description of up to 1,800 characters.');
    }
    if (
        !['16:9', '9:16', '1:1'].includes(input.aspectRatio) ||
        !Number.isInteger(input.durationSeconds) ||
        input.durationSeconds < 1 ||
        input.durationSeconds > 60
    ) {
        throw new CanvasInputError(
            'Choose a supported format and a whole number of seconds from 1 to 60.',
        );
    }
    if (input.kind === 'video' && !isFeatureEnabled('videoTypeRouting')) {
        throw new CanvasInputError(
            'Video routing is disabled. A studio administrator must review the available models and enable routing before a clip can be priced.',
        );
    }
    const file = input.referenceFile;
    if (
        input.firstFrameAssetId !== undefined &&
        (typeof input.firstFrameAssetId !== 'string' || !input.firstFrameAssetId || file)
    ) {
        throw new CanvasInputError('Choose one reference image from this canvas.');
    }
    if (
        file !== undefined &&
        (!(file instanceof File) ||
            !imageTypes.includes(file.type) ||
            file.size < 1 ||
            file.size > 4_000_000)
    ) {
        throw new CanvasInputError('Use a PNG, JPEG or WebP reference image up to 4 MB.');
    }
}

type Studio = { projectId: Id<'projects'>; externalId: string; studioExternalId: string };
type Session = Studio & { bibleId: Id<'continuityBibles'> };

function denied(value: unknown) {
    const info = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
    const status = String(
        typeof value === 'string' ? value : (info.status ?? info.state ?? ''),
    ).toUpperCase();
    return (
        info.approved === false ||
        info.consent === false ||
        (typeof info.expiresAt === 'number' && info.expiresAt <= Date.now()) ||
        ['DENIED', 'REJECTED', 'REVOKED', 'EXPIRED', 'BLOCKED', 'RESTRICTED', 'QUARANTINED'].includes(
            status,
        )
    );
}

// Only the canvas's empty project settings and explicitly selected images are
// eligible. Never reverse a reviewer’s revision request.
async function approveSelected(
    client: ConvexHttpClient,
    projectId: Id<'projects'>,
    resourceType: 'asset' | 'continuityBible',
    resourceId: string,
) {
    const target = { projectId, resourceType, resourceId };
    const state = await client.query(api.approvals.get, target);
    if (resourceType === 'asset') {
        const asset = state.resource as Doc<'assets'>;
        if (
            !asset?.storageId ||
            asset._id !== resourceId ||
            asset.projectId !== projectId ||
            asset.scope !== 'PROJECT' ||
            !imageTypes.includes(asset.mimeType ?? '') ||
            [asset.rights, asset.provenance, asset.moderation, asset.metadata?.consent].some(denied)
        ) {
            throw new CanvasInputError(
                'Choose an available image from this canvas with permission for this use.',
            );
        }
    }
    if (state.approved) return;
    if (state.currentState === 'REVISION_REQUESTED')
        throw new CanvasInputError(
            'Review the requested changes in Studio before using this selection.',
        );
    if (state.currentState === 'DRAFT') await client.mutation(api.approvals.submitForReview, target);
    await client.mutation(api.approvals.approve, target);
}

export async function openCanvasProject(
    client: ConvexHttpClient,
    input: CanvasRequest,
): Promise<Studio> {
    const account = await client.query(api.account.current, {});
    if (!account.user || !account.studio)
        throw new CanvasInputError('Sign in to a Final Frame studio to review generation costs.');
    if (!input.projectId) {
        if (input.firstFrameAssetId)
            throw new CanvasInputError('Reopen the original canvas to use this reference.');
        return client.mutation(api.projects.create, {
            name:
                input.projectTitle?.trim().slice(0, 160) ||
                input.title.trim().slice(0, 160) ||
                'Scene canvas',
            contentType: CANVAS,
            projectType: videoType,
        });
    }
    const project = await client.query(api.projects.get, {
        projectId: input.projectId as Id<'projects'>,
    });
    if (
        project.metadata?.contentType !== CANVAS ||
        project.studioExternalId !== account.studio.externalId ||
        project.ownerUserId !== account.user._id ||
        project.moderationStatus === 'RESTRICTED'
    ) {
        throw new CanvasInputError('Open this canvas from its original studio and owner account.');
    }
    return {
        projectId: project._id,
        externalId: project.externalId,
        studioExternalId: project.studioExternalId,
    };
}

/** One project per canvas. Each scene has independent draft and approved
 * versions so pricing another scene cannot supersede a paid job in flight. */
export async function prepareScenes(
    client: ConvexHttpClient,
    project: Studio,
    requests: CanvasRequest[],
) {
    const { projectId } = project;
    const { bibleId } = await client.mutation(api.continuity.createBible, {
        projectId,
        snapshot: { resourceBindings: [], rules: [], story: '', visualStyle: '' },
        idempotencyKey: `canvas-settings:${projectId}`,
    });
    await approveSelected(client, projectId, 'continuityBible', bibleId);
    const productions = new Map<string, Id<'productions'>>();
    let last = 0;
    let cursor: string | null = null;
    do {
        const rows: FunctionReturnType<typeof api.episodes.list> = await client.query(
            api.episodes.list,
            { projectId, paginationOpts: { numItems: 100, cursor } },
        );
        for (const row of rows.page) {
            productions.set(row.title, row.productionId);
            last = Math.max(last, row.episodeNumber);
        }
        cursor = rows.isDone ? null : rows.continueCursor;
    } while (cursor && last < 500);

    // Episode numbers are contiguous. Allocate them in input order before
    // previewing the independent quotes concurrently.
    const prepared = [];
    for (const request of requests) {
        const { title, durationSeconds, aspectRatio } = request;
        const key = createHash('sha256')
            .update(request.sceneId || title)
            .digest('hex')
            .slice(0, 12);
        const previous = [...productions.keys()].find((name) => name.endsWith(` · ${key}`));
        const outputPreset = OUTPUT_PRESETS.find((option) => option.aspectRatio === aspectRatio)!.id;
        let productionId = previous ? productions.get(previous) : undefined;
        if (!productionId) {
            const episode = await client.mutation(api.episodes.create, {
                ...settings,
                projectId,
                outputPreset,
                durationSeconds: Math.max(4, durationSeconds),
                episodeNumber: ++last,
                title: `${title.trim().slice(0, 130) || 'Scene'} · ${key}`,
                continuityMode: 'PROJECT_IDENTITY',
            });
            productionId = episode.productionId;
        }
        prepared.push({ request, productionId, outputPreset });
    }
    return { session: { ...project, bibleId }, prepared };
}

async function canvasReference(client: ConvexHttpClient, project: Studio, request: CanvasRequest) {
    let assetId = request.firstFrameAssetId;
    if (request.referenceFile) {
        const data = new FormData();
        data.set('file', request.referenceFile);
        data.set('projectId', project.externalId);
        const upload = await uploadAsset(project.studioExternalId, data);
        if (!upload.success || !upload.asset)
            throw new CanvasInputError(
                'Could not save this reference to your project. Try uploading it again.',
            );
        assetId = upload.asset.id;
    }
    if (!assetId) return;
    await approveSelected(client, project.projectId, 'asset', assetId);
    return assetId as Id<'assets'>;
}

type Scene = Awaited<ReturnType<typeof prepareScenes>>['prepared'][number];

export async function saveCanvasShot(client: ConvexHttpClient, project: Session, scene: Scene) {
    const { request, productionId, outputPreset } = scene;
    const { durationSeconds, kind, aspectRatio } = request;
    const prompt = request.prompt.trim();
    const title = request.title.trim().slice(0, 150) || 'Scene';
    const reference = await canvasReference(client, project, request);
    const animate = kind === 'video' && reference;
    const shot = {
        title,
        prompt,
        durationSeconds,
        requiredAssetIds: reference ? [reference] : [],
        metadata: {
            aspectRatio,
            audioPolicy: kind === 'video' ? 'GENERATE' : 'SILENT',
            ...(animate
                ? { operation: 'FRAME_TO_VIDEO', firstFrameAssetId: reference, requiresFirstFrame: true }
                : { operation: 'GENERATE' }),
        },
    };
    // Manually authored plan only. The production planner and provider text
    // actions are deliberately absent from the quote path.
    const plan = await client.mutation(api.productions.createPlan, {
        ...settings,
        studioExternalId: project.studioExternalId,
        projectExternalId: project.externalId,
        productionId,
        durationSeconds,
        outputPreset,
        input: { prompt, videoType, continuityBibleId: project.bibleId },
        plan: { title, sequences: [{ title, scenes: [{ title, shots: [shot] }] }] },
        estimate: { providerPurchases: 0 },
        idempotencyKey: `canvas-plan:${crypto.randomUUID()}`,
    });
    if (!plan.versionId)
        throw new CanvasInputError('Could not save this scene. Refresh the project and try again.');
    if (kind === 'video') await client.mutation(api.productions.approvePlan, { planId: plan.planId });
    const sequences = await client.query(api.scenes.list, {
        productionId,
        productionVersionId: plan.versionId,
    });
    const saved = sequences[0]?.scenes[0]?.shots[0];
    if (!saved || saved.prompt !== prompt || saved.durationSeconds !== durationSeconds) {
        throw new CanvasInputError('The saved scene changed. Review it before getting a new estimate.');
    }
    return { shotId: saved._id, productionId, reference };
}
