import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { mediaTool } from '@/lib/media/native-tool';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const run = promisify(execFile);
let pending: Promise<boolean> | undefined;
let lastSuccess = 0;
async function check() {
    const dir = await mkdtemp(join(tmpdir(), 'ff-health-'));
    try {
        const sample = join(dir, 'sample.mp4');
        const [encoder, probe] = await Promise.all([
            mediaTool('ffmpeg'),
            mediaTool('ffprobe'),
        ]);
        await run(
            encoder,
            [
                '-nostdin',
                '-loglevel',
                'error',
                '-f',
                'lavfi',
                '-i',
                'color=size=64x64:rate=24',
                '-f',
                'lavfi',
                '-i',
                'sine=frequency=440',
                '-t',
                '0.25',
                '-c:v',
                'libx264',
                '-pix_fmt',
                'yuv420p',
                '-c:a',
                'aac',
                sample,
            ],
            { timeout: 10000 },
        );
        const { stdout } = await run(
            probe,
            [
                '-v',
                'error',
                '-show_entries',
                'stream=codec_name',
                '-of',
                'json',
                sample,
            ],
            { timeout: 10000 },
        );
        const parsed = JSON.parse(stdout) as {
            streams: { codec_name: string }[];
        };
        return ['h264', 'aac'].every((codec) =>
            parsed.streams.some((s) => s.codec_name === codec),
        );
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}
export async function GET() {
    if (Date.now() - lastSuccess > 300000) {
        pending ??= check()
            .catch(() => false)
            .finally(() => {
                pending = undefined;
            });
        if (!(await pending))
            return Response.json(
                { ready: false },
                {
                    status: 503,
                    headers: { 'Cache-Control': 'public,s-maxage=15' },
                },
            );
        lastSuccess = Date.now();
    }
    return Response.json(
        { ready: true, video: 'H.264', audio: 'AAC' },
        { headers: { 'Cache-Control': 'public,s-maxage=300' } },
    );
}
