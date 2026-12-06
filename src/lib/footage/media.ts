import { mediaTool } from '../media/native-tool';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, resolve } from 'node:path';
import { writeFile, copyFile } from 'node:fs/promises';
import {
    captionsForCut,
    checkRecut,
    type FootageIndex,
    type Recut,
    type Speech,
} from './contract';
const exec = promisify(execFile);
async function ffmpeg(args: string[], cwd: string) {
    return exec(
        await mediaTool('ffmpeg'),
        [
            '-nostdin',
            '-y',
            '-hide_banner',
            '-protocol_whitelist',
            'file,pipe',
            ...args,
        ],
        { cwd, timeout: 150_000, maxBuffer: 4_000_000 },
    );
}
export async function inspectFootage(dir: string) {
    const { stdout } = await exec(
        await mediaTool('ffprobe'),
        [
            '-v',
            'error',
            '-protocol_whitelist',
            'file,pipe',
            '-format_whitelist',
            'mov,matroska,webm,avi,mpegts',
            '-show_entries',
            'format=duration:stream=codec_type,width,height',
            '-of',
            'json',
            'source',
        ],
        { cwd: dir, timeout: 15000 },
    );
    const data = JSON.parse(stdout),
        duration = Number(data.format?.duration),
        video = data.streams?.find(
            (s: { codec_type: string }) => s.codec_type === 'video',
        );
    if (
        !video ||
        !Number.isFinite(duration) ||
        duration <= 0.2 ||
        duration > 300 ||
        video.width * video.height > 4096 * 2160
    )
        throw new Error('Choose a video up to five minutes and 4K.');
    return {
        duration,
        hasAudio: data.streams.some(
            (s: { codec_type: string }) => s.codec_type === 'audio',
        ),
    };
}
export async function indexFootage(dir: string): Promise<FootageIndex> {
    const { duration, hasAudio } = await inspectFootage(dir);
    const args = [
        '-format_whitelist',
        'mov,matroska,webm,avi,mpegts',
        '-i',
        'source',
        '-vf',
        "scale=200:-2,select='gt(scene,0.35)',showinfo",
    ];
    if (hasAudio) args.push('-af', 'silencedetect=noise=-38dB:d=0.45');
    const { stderr } = await ffmpeg([...args, '-f', 'null', '-'], dir);
    const changes = [...stderr.matchAll(/pts_time:([\d.]+)/g)]
        .map((m) => Number(m[1]))
        .slice(0, 100);
    const pauses: Array<[number, number]> = [];
    let start = 0;
    for (const line of stderr.split('\n')) {
        const s = line.match(/silence_start: ([\d.]+)/),
            e = line.match(/silence_end: ([\d.]+)/);
        if (s) start = Number(s[1]);
        if (e) pauses.push([start, Number(e[1])]);
    }
    let speech: Speech[] = [],
        transcription: FootageIndex['transcription'] = hasAudio
            ? 'unavailable'
            : 'silent';
    if (hasAudio && process.env.FINALFRAME_ASR_PYTHON) {
        await ffmpeg(
            [
                '-format_whitelist',
                'mov,matroska,webm,avi,mpegts',
                '-i',
                'source',
                '-vn',
                '-ac',
                '1',
                '-ar',
                '16000',
                'speech.wav',
            ],
            dir,
        );
        const { stdout } = await exec(
            process.env.FINALFRAME_ASR_PYTHON,
            [resolve('scripts/footage/transcribe.py'), join(dir, 'speech.wav')],
            { timeout: 150000, maxBuffer: 1_000_000 },
        );
        speech = JSON.parse(stdout);
        transcription = speech.length ? 'timed' : 'silent';
    }
    let visuals: FootageIndex['visuals'];
    if (process.env.FINALFRAME_CLIP_DIR && process.env.FINALFRAME_ASR_PYTHON) {
        const boundaries = [
            0,
            ...changes.filter((t) => t > 0.3 && t < duration - 0.3),
            duration,
        ];
        const times = boundaries
            .slice(0, -1)
            .map((t, i) => (t + boundaries[i + 1]) / 2);
        if (times.length === 1)
            times.splice(0, 1, ...[0.15, 0.5, 0.85].map((t) => duration * t));
        const frames = [];
        for (let i = 0; i < Math.min(10, times.length); i++) {
            const time =
                times[
                    Math.floor((i * times.length) / Math.min(10, times.length))
                ];
            const file = join(dir, 'visual-' + i + '.jpg');
            await ffmpeg(
                [
                    '-ss',
                    String(time),
                    '-format_whitelist',
                    'mov,matroska,webm,avi,mpegts',
                    '-i',
                    'source',
                    '-frames:v',
                    '1',
                    '-vf',
                    'scale=480:-2',
                    file,
                ],
                dir,
            );
            frames.push({ time, file });
        }
        const result = await exec(
            process.env.FINALFRAME_ASR_PYTHON,
            [
                resolve('scripts/footage/visual_index.py'),
                JSON.stringify(frames),
            ],
            { timeout: 120000, maxBuffer: 100000 },
        );
        visuals = JSON.parse(result.stdout);
    }
    return {
        duration,
        hasAudio,
        speech,
        changes,
        pauses,
        transcription,
        ...(visuals ? { visuals } : {}),
    };
}
const stamp = (seconds: number) =>
    new Date(Math.round(seconds * 1000))
        .toISOString()
        .slice(11, 23)
        .replace('.', ',');
export async function renderRecut(
    dir: string,
    index: FootageIndex,
    edit: Recut,
) {
    const source = await inspectFootage(dir);
    checkRecut(edit, source.duration);
    const w = edit.vertical ? 720 : 1280,
        h = edit.vertical ? 1280 : 720,
        filter: string[] = [];
    const inputs = [
        '-format_whitelist',
        'mov,matroska,webm,avi,mpegts',
        '-i',
        'source',
    ];
    if (!source.hasAudio)
        inputs.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    for (const [i, c] of edit.cuts.entries()) {
        const sec = c.end - c.start;
        filter.push(
            `[0:v]trim=start=${c.visualStart}:duration=${sec},setpts=PTS-STARTPTS,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}:(iw-ow)*${c.focus}:(ih-oh)/2,setsar=1,fps=30[v${i}]`,
        );
        filter.push(
            `[${source.hasAudio ? '0:a' : '1:a'}]atrim=start=${c.start}:end=${c.end},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${sec}[a${i}]`,
        );
    }
    filter.push(
        edit.cuts.map((_, i) => `[v${i}][a${i}]`).join('') +
            `concat=n=${edit.cuts.length}:v=1:a=1[picture][sound]`,
    );
    const captions = captionsForCut(edit.cuts, index.speech);
    if (edit.captions && captions.length) {
        const subtitle = captions
            .map(
                (s, i) =>
                    `${i + 1}\n${stamp(s.start)} --> ${stamp(s.end)}\n${s.text.replace(/[<>{}\\]/g, '').replace(/\s+/g, ' ')}\n`,
            )
            .join('\n');
        await writeFile(join(dir, 'captions.srt'), subtitle);
        await copyFile(join(process.cwd(), 'public/fonts/manrope.ttf'), join(dir, 'Manrope.ttf'));
        filter.push(
            "[picture]subtitles=captions.srt:fontsdir=.:force_style='FontName=Manrope,FontSize=16,Outline=2,MarginV=28'[outv]",
        );
    } else filter.push('[picture]null[outv]');
    if (edit.music > 0) {
        const duration = edit.cuts.reduce((sum, c) => sum + c.end - c.start, 0);
        filter.push(
            `aevalsrc=exprs='(sin(2*PI*146.83*t)+0.55*sin(2*PI*220*t))*exp(-4*mod(t\\,0.5))*0.25':s=48000:d=${duration},volume=${edit.music}[bed]`,
        );
        filter.push(
            '[sound][bed]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.97[outa]',
        );
    } else filter.push('[sound]anull[outa]');
    await ffmpeg(
        [
            ...inputs,
            '-filter_complex',
            filter.join(';'),
            '-map',
            '[outv]',
            '-map',
            '[outa]',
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
            'recut.mp4',
        ],
        dir,
    );
}
