'use server';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAuthenticatedConvexClient } from '@/lib/convex/server';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { uploadAsset } from '@/lib/assets/actions';
import {
    editMessages,
    localRecut,
    decisionSchema,
    resolveDecision,
} from './planner';
import { indexFootage, renderRecut } from './media';
import { checkRecut, type FootageIndex, type Recut } from './contract';

const folder = '/footage-recuts';
async function context(projectExternalId: string) {
    const client = await getAuthenticatedConvexClient();
    const project = await client.query(api.projects.getByExternalId, {
        externalId: projectExternalId,
        includeInactive: true,
    });
    if (
        !project ||
        project.archivedAt ||
        project.deletedAt ||
        project.moderationStatus === 'RESTRICTED'
    )
        throw new Error('Open an active project you can edit.');
    return { client, project };
}
async function projectFile(
    project: string,
    id: string,
    limit: number,
    expected: 'video' | 'application/json',
) {
    const ctx = await context(project),
        assetId = id as Id<'assets'>;
    const asset = await ctx.client.query(api.assetStorage.getAssetContract, {
        assetId,
    });
    if (
        !asset ||
        asset.projectId !== ctx.project._id ||
        (expected === 'video'
            ? !asset.mimeType?.startsWith('video/')
            : asset.mimeType !== expected)
    )
        throw new Error('Choose media from this project.');
    const source = await ctx.client.query(
        api.assetStorage.resolveAuthorizedMedia,
        { assetId },
    );
    if (!source?.url) throw new Error('Source media is unavailable.');
    const res = await fetch(source.url, {
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
    });
    if (
        !res.ok ||
        !res.body ||
        Number(res.headers.get('content-length')) > limit
    )
        throw new Error('Media exceeds the recut size limit.');
    const reader = res.body.getReader();
    const chunks: Buffer[] = [];
    let bytes = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.length;
            if (bytes > limit) throw new Error('Source file is too large.');
            chunks.push(Buffer.from(value));
        }
    } finally {
        await reader.cancel();
    }
    return Buffer.concat(chunks);
}
let activeMediaJobs = 0;
async function withSource<T>(
    project: string,
    asset: string,
    run: (dir: string) => Promise<T>,
) {
    if (activeMediaJobs >= 2)
        throw new Error('The footage worker is busy. Please retry shortly.');
    activeMediaJobs++;
    let dir: string | undefined;
    try {
        dir = await mkdtemp(join(tmpdir(), 'finalframe-recut-'));
        await writeFile(
            join(dir, 'source'),
            await projectFile(project, asset, 64 * 1024 * 1024, 'video'),
        );
        return await run(dir);
    } finally {
        activeMediaJobs--;
        if (dir) await rm(dir, { recursive: true, force: true });
    }
}
type Version = {
    version: 1;
    source: string;
    index: FootageIndex;
    edit: Recut | null;
    instruction: string;
    model?: string;
    receipt?: string;
};
async function store(project: string, file: File) {
    const { project: row } = await context(project);
    const form = new FormData();
    form.set('file', file);
    form.set('projectId', project);
    const result = await uploadAsset(row.studioExternalId, form, folder);
    if (!result.asset) throw new Error(result.error || 'Could not store edit.');
    return { id: result.asset.id, url: result.asset.url };
}
async function save(project: string, version: Version) {
    return store(
        project,
        new File([JSON.stringify(version)], 'recut.json', {
            type: 'application/json',
        }),
    );
}
async function load(project: string, id: string): Promise<Version> {
    const v = JSON.parse(
        (await projectFile(project, id, 512000, 'application/json')).toString(
            'utf8',
        ),
    );
    if (
        v.version !== 1 ||
        typeof v.source !== 'string' ||
        !v.index ||
        !Number.isFinite(v.index.duration) ||
        !Array.isArray(v.index.speech) ||
        v.index.speech.length > 4000
    )
        throw new Error('Choose a saved footage edit.');
    if (v.edit) checkRecut(v.edit, v.index.duration);
    return v;
}
export async function analyzeUpload(project: string, source: string) {
    const index = await withSource(project, source, indexFootage);
    const version: Version = {
        version: 1,
        source,
        index,
        edit: null,
        instruction: '',
    };
    const saved = await save(project, version);
    return { id: saved.id, version };
}
export async function openRecut(project: string, id: string) {
    return load(project, id);
}
export async function planRecut(
    project: string,
    base: string,
    instruction: string,
) {
    const text = instruction.trim();
    if (!text || text.length > 2400)
        throw new Error('Describe the edit in up to 2,400 characters.');
    const { client, project: row } = await context(project),
        prior = await load(project, base);
    let chosen: { edit: Recut; model: string; receipt: string };
    if (process.env.FINALFRAME_LOCAL_EDITOR_URL) {
        chosen = await localRecut(prior.index, prior.edit, text);
    } else {
        const result = await client.action(api.providerText.execute, {
            projectId: row._id,
            capability: 'STRUCTURED_PLANNING',
            messages: editMessages(prior.index, prior.edit, text),
            structuredOutput: {
                name: 'footage_edit',
                strict: true,
                schema: decisionSchema(prior.index, prior.edit),
            },
        });
        chosen = {
            edit: resolveDecision(
                JSON.parse(result.content),
                prior.index,
                prior.edit,
                text,
            ),
            model: result.modelUsed,
            receipt: String(result.providerTextRequestId),
        };
    }
    if (chosen.edit.captions && !prior.index.speech.length)
        throw new Error(
            'No timed speech was available for captions. Request a cut without captions or configure transcription.',
        );
    const version: Version = { ...prior, ...chosen, instruction: text };
    const saved = await save(project, version);
    return { id: saved.id, version };
}
export async function exportRecut(project: string, id: string) {
    const version = await load(project, id);
    if (!version.edit)
        throw new Error('Approve an edit plan before exporting.');
    return withSource(project, version.source, async (dir) => {
        await renderRecut(dir, version.index, version.edit!);
        const bytes = await readFile(join(dir, 'recut.mp4'));
        return store(
            project,
            new File([new Uint8Array(bytes)], 'edited-video.mp4', {
                type: 'video/mp4',
            }),
        );
    });
}
