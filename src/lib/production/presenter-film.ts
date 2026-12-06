'use server';

import { mediaTool } from '../media/native-tool';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getAuthenticatedConvexClient } from '@/lib/convex/server';
import { api } from '../../../convex/_generated/api';
import { uploadAsset } from '@/lib/assets/actions';

const run = promisify(execFile);
let active = 0;

async function readSample(url: string, limit: number) {
    const res = await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(25000),
    });
    if (!res.ok || !res.body)
        throw new Error('Your enrolled media is unavailable.');
    const reader = res.body.getReader(),
        chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > limit)
                throw new Error(
                    'The enrolled file exceeds the portrait export limit.',
                );
            chunks.push(value);
        }
    } finally {
        await reader.cancel();
    }
    return Buffer.concat(chunks);
}

/** Export the owner's original take over their portrait. This format uses recorded narration. */
export async function renderRecordedPortrait() {
    const client = await getAuthenticatedConvexClient();
    const profile = await client.query(api.personalPresenters.get, {});
    if (!profile?.portraitUrl || !profile.recordingUrl)
        throw new Error('Open your current enrolled presenter first.');
    const project = await client.query(api.projects.getByExternalId, {
        externalId: profile.project,
    });
    if (!project) throw new Error('Presenter project unavailable.');
    if (active >= 2)
        throw new Error('The video worker is busy. Please retry shortly.');
    active++;
    let dir: string | undefined;
    try {
        dir = await mkdtemp(join(tmpdir(), 'finalframe-presenter-'));
        const [image, audio] = await Promise.all([
            readSample(profile.portraitUrl, 15 * 1024 * 1024),
            readSample(profile.recordingUrl, 15 * 1024 * 1024),
        ]);
        const ffprobe = await mediaTool('ffprobe');
        const audioFormats = 'wav,mp3,aac,ogg,flac,mov,matroska,webm,aiff';
        const codec = image
            .subarray(0, 8)
            .equals(Buffer.from('89504e470d0a1a0a', 'hex'))
            ? 'png'
            : image[0] === 255 && image[1] === 216
              ? 'mjpeg'
              : image.toString('ascii', 8, 12) === 'WEBP'
                ? 'webp'
                : null;
        if (!codec) throw new Error('Choose a PNG, JPEG or WebP portrait.');
        const pictureFile = 'portrait.' + (codec === 'mjpeg' ? 'jpg' : codec);
        await Promise.all([writeFile(join(dir, pictureFile), image), writeFile(join(dir, 'voice'), audio)]);
        const picture = await run(
            ffprobe,
            [
                '-v',
                'error',
                '-f',
                'image2',
                '-show_entries',
                'stream=width,height',
                '-of',
                'json',
                pictureFile,
            ],
            { cwd: dir, timeout: 15000 },
        );
        const dimensions = JSON.parse(picture.stdout).streams?.[0];
        if (
            !dimensions?.width ||
            !dimensions.height ||
            dimensions.width * dimensions.height > 40000000
        )
            throw new Error('Choose a portrait under 40 megapixels.');
        const { stdout } = await run(
            ffprobe,
            [
                '-v',
                'error',
                '-protocol_whitelist',
                'file,pipe',
                '-format_whitelist',
                audioFormats,
                '-show_entries',
                'stream=codec_type:format=duration',
                '-of',
                'json',
                'voice',
            ],
            { cwd: dir, timeout: 15000 },
        );
        const probe = JSON.parse(stdout),
            duration = Number(probe.format?.duration);
        if (
            !Number.isFinite(duration) ||
            duration < 1 ||
            duration > 120 ||
            !probe.streams?.some(
                (s: { codec_type: string }) => s.codec_type === 'audio',
            )
        )
            throw new Error(
                'Choose a voice recording between one second and two minutes for this export.',
            );
        const filter =
            '[0:v]split=2[back][front];[back]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,gblur=sigma=28,eq=brightness=-0.28[bg];[front]scale=720:1280:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=24[v]';
        await run(
            await mediaTool('ffmpeg'),
            [
                '-nostdin',
                '-v',
                'error',
                '-protocol_whitelist',
                'file,pipe',
                '-f',
                'image2',
                '-c:v',
                codec,
                '-framerate',
                '24',
                '-loop',
                '1',
                '-i',
                pictureFile,
                '-protocol_whitelist',
                'file,pipe',
                '-format_whitelist',
                audioFormats,
                '-i',
                'voice',
                '-filter_complex',
                filter,
                '-map',
                '[v]',
                '-map',
                '1:a:0',
                '-t',
                String(duration),
                '-c:v',
                'libx264',
                '-preset',
                'veryfast',
                '-crf',
                '20',
                '-pix_fmt',
                'yuv420p',
                '-c:a',
                'aac',
                '-b:a',
                '160k',
                '-movflags',
                '+faststart',
                'portrait.mp4',
            ],
            { cwd: dir, timeout: 150000 },
        );
        const current = await client.query(api.personalPresenters.get, {});
        if (
            current?.voice !== profile.voice ||
            current.portrait !== profile.portrait ||
            current.recording !== profile.recording
        )
            throw new Error('Your presenter changed during the export.');
        const data = new FormData();
        data.set('projectId', profile.project);
        data.set(
            'file',
            new File(
                [new Uint8Array(await readFile(join(dir, 'portrait.mp4')))],
                'narrated-portrait.mp4',
                { type: 'video/mp4' },
            ),
        );
        const saved = await uploadAsset(
            project.studioExternalId,
            data,
            '/presenter-films',
        );
        if (!saved.asset?.url)
            throw new Error(
                saved.error || 'Could not save the portrait video.',
            );
        return { url: saved.asset.url };
    } finally {
        active--;
        if (dir) await rm(dir, { recursive: true, force: true });
    }
}
