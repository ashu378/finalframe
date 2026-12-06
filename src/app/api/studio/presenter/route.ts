import { getAuthenticatedConvexClient } from '@/lib/convex/server';
import { api } from '../../../../../convex/_generated/api';

export const dynamic = 'force-dynamic';

export async function GET() {
    const headers = { 'Cache-Control': 'private, no-store' };
    try {
        const client = await getAuthenticatedConvexClient();
        const profile = await client.query(api.personalPresenters.get, {});
        if (!profile?.portraitUrl || !profile.recordingUrl) {
            return Response.json(
                { error: 'Open your enrolled presenter first.' },
                { status: 404, headers },
            );
        }
        return Response.json(
            { portrait: profile.portraitUrl, recording: profile.recordingUrl },
            { headers },
        );
    } catch {
        return Response.json(
            { error: 'Sign in to use your enrolled presenter.' },
            { status: 401, headers },
        );
    }
}

import type { Id } from '../../../../../convex/_generated/dataModel';

export async function POST(request: Request) {
    const headers = { 'Cache-Control': 'private, no-store' };
    const fail = (error: string, status: number) =>
        Response.json({ error }, { status, headers });
    if (
        request.headers.get('origin') !== new URL(request.url).origin ||
        !request.headers.get('content-type')?.startsWith('application/json')
    )
        return fail('Open the speaking studio to save a film.', 403);
    try {
        const client = await getAuthenticatedConvexClient();
        const profile = await client.query(api.personalPresenters.get, {});
        if (!profile)
            return fail(
                'Sign in and enroll a presenter before saving to the project.',
                403,
            );
        const body = await request.json();
        if (
            body.operation === 'finish' &&
            typeof body.ticketId === 'string' &&
            typeof body.storageId === 'string'
        ) {
            const asset = await client.mutation(
                api.assetStorage.finishLibraryUpload,
                {
                    ticketId: body.ticketId as Id<'libraryUploadTickets'>,
                    storageId: body.storageId as Id<'_storage'>,
                },
            );
            return Response.json({ asset }, { headers });
        }
        if (
            body.operation !== 'begin' ||
            !Number.isSafeInteger(body.bytes) ||
            body.bytes < 1 ||
            body.bytes > 70 * 1024 * 1024 ||
            typeof body.checksum !== 'string' ||
            !/^[a-f0-9]{64}$/.test(body.checksum)
        )
            return fail('The video upload details are invalid.', 400);
        const project = await client.query(api.projects.getByExternalId, {
            externalId: profile.project,
        });
        if (!project)
            return fail('Your enrolled presenter project is unavailable.', 404);
        const ticket = await client.mutation(
            api.assetStorage.beginLibraryUpload,
            {
                studioExternalId: project.studioExternalId,
                projectExternalId: profile.project,
                name: 'Speaking performance.mp4',
                mimeType: 'video/mp4',
                byteSize: body.bytes,
                checksum: body.checksum,
            },
        );
        return Response.json(ticket, { headers });
    } catch {
        return fail(
            'The workspace could not save this film. You can retry or download the MP4.',
            400,
        );
    }
}
