import {
    AudioBufferSink,
    AudioBufferSource,
    BufferTarget,
    CanvasSource,
    Mp4OutputFormat,
    Output,
    VideoSampleSink,
    type InputAudioTrack,
    type VideoSample,
} from 'mediabunny';
import { copyPcm, planAssembly, type SourceClip } from './assembly';
import { formats, type FilmFormat } from './catalog';
import { openMovie, maxSeconds } from './inspect-media';
import { captionAt } from './local-edit';

type Part = ReturnType<typeof planAssembly>['parts'][number];

async function prepareSound(
    track: InputAudioTrack | null,
    part: Part,
    fps: number,
    signal: AbortSignal,
) {
    const length = part.count * (48000 / fps);
    const combined = new AudioBuffer({ length, sampleRate: 48000, numberOfChannels: 2 });
    if (!track) return combined;
    const begin = part.scan.origin + part.start,
        end = part.scan.origin + part.end;
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(begin, end)) {
        signal.throwIfAborted();
        if (buffer.numberOfChannels > 2) throw Error('Choose a stereo or mono track for this edit.');
        for (let c = 0; c < 2; c++) {
            copyPcm(
                combined.getChannelData(c),
                buffer.getChannelData(c % buffer.numberOfChannels),
                buffer.sampleRate,
                timestamp - begin,
            );
        }
    }
    return combined;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, limit: number) {
    const lines: string[] = [];
    for (const word of text.split(/\s+/)) {
        const last = lines.length - 1;
        if (last >= 0 && ctx.measureText(lines[last] + ' ' + word).width <= limit)
            lines[last] += ' ' + word;
        else lines.push(word);
    }
    return lines;
}

function paint(
    ctx: CanvasRenderingContext2D,
    sample: VideoSample,
    part: Part,
    t: number,
    title: string,
    time: number,
    duration: number,
    sound: AudioBuffer | null,
) {
    const { width: w, height: h } = ctx.canvas;
    const scale = Math.min(w / part.scan.width, h / part.scan.height);
    const sw = Math.min(w, Math.round(part.scan.width * scale));
    const sh = Math.min(h, Math.round(part.scan.height * scale));
    const cue = captionAt(part.captions, t);
    const side = w - sw > w * 0.48 && (part.captions.length > 0 || title);
    const x = side ? w - sw : Math.round((w - sw) / 2);
    ctx.fillStyle = side ? '#f6ead1' : '#111713';
    ctx.fillRect(0, 0, w, h);
    sample.draw(ctx, x, Math.round((h - sh) / 2), sw, sh);
    ctx.save();
    if (side) {
        // Portrait source on a landscape canvas. Keep the complete portrait,
        // with a timed typographic transcript in the space beside it.
        const margin = w * 0.053,
            width = x - margin * 2;
        ctx.fillStyle = '#b43719';
        ctx.fillRect(x - 7, 0, 7, h);
        ctx.fillRect(margin, h * 0.875, (width * time) / duration, 4);
        const opening = title && time < 2.4 && !cue;
        if (!opening) {
            ctx.font = 'bold 30px Arial, sans-serif';
            ctx.fillText(title, margin, h * 0.14, width);
        }
        if (cue) {
            let font = 82,
                lines: string[];
            do {
                ctx.font = 'bold ' + font + 'px Georgia, serif';
                lines = wrap(ctx, cue, width);
                if (lines.length * font * 1.1 <= h * 0.6) break;
                font -= 2;
            } while (font >= 24);
            const entry = part.captions.find((c) => c.start <= t && c.end > t)!;
            const rise = 12 * Math.pow(Math.max(0, 1 - (t - entry.start) / 0.18), 3);
            ctx.textBaseline = 'middle';
            lines.forEach((line, i) => {
                ctx.fillStyle = i === lines.length - 1 ? '#b43719' : '#1c211c';
                ctx.fillText(
                    line,
                    margin,
                    h * 0.5 + (i - (lines.length - 1) / 2) * font * 1.1 + rise,
                    width,
                );
            });
        } else if (opening) {
            const ease = 1 - Math.pow(Math.max(0, 1 - time / 0.65), 3);
            ctx.fillRect(margin, h * 0.395, width * 0.22 * ease, 7);
            ctx.fillStyle = '#1c211c';
            ctx.font = 'bold 102px Georgia, serif';
            ctx.fillText(title, margin, h * 0.58 + 22 * (1 - ease), width);
        } else {
            // Draw a short envelope of the original sound during pauses in
            // the captions. A silent take gets a stationary horizon instead.
            const samples = sound?.getChannelData(0);
            const middle = Math.round(t * 48000);
            const bars = 89;
            const step = width / bars;
            ctx.translate(margin, h / 2);
            ctx.beginPath();
            ctx.arc(width / 2, -h * 0.06, h * 0.155, Math.PI, 2 * Math.PI);
            ctx.fill();
            ctx.fillStyle = '#1c211c';
            for (let i = 0; i < bars; i++) {
                const from = middle + (i - 44) * 960;
                let power = 0;
                if (samples)
                    for (let j = Math.max(from, 0); j < Math.min(from + 960, samples.length); j += 4)
                        power += samples[j] * samples[j];
                const length = 6 + h * 0.28 * Math.min(1, Math.sqrt(power / 240) * 7);
                ctx.fillRect(step * (i + 0.25), -length / 2, step * 0.5, length);
            }
        }
    } else {
        const base = Math.min(w, h);
        ctx.textAlign = 'center';
        if (title && time < 2.8) {
            ctx.globalAlpha = Math.min(1, (2.8 - time) / 0.42);
            ctx.font = 'bold ' + Math.round(base * 0.06) + 'px Georgia, serif';
            const width = Math.min(w * 0.86, ctx.measureText(title).width + 54);
            ctx.fillStyle = '#151b17ee';
            ctx.fillRect((w - width) / 2, h * 0.067, width, base * 0.105);
            ctx.fillStyle = '#fff2da';
            ctx.fillText(title, w / 2, h * 0.067 + base * 0.072, width - 32);
            ctx.globalAlpha = 1;
        }
        if (cue) {
            const font = Math.round(base * 0.047);
            ctx.font = 'bold ' + font + 'px Arial, sans-serif';
            const lines = wrap(ctx, cue, w * 0.81);
            const height = font * (lines.length * 1.22 + 0.52);
            const top = h * (w >= h ? 0.926 : 0.808) - height;
            const width = Math.min(
                w * 0.86,
                Math.max(...lines.map((l) => ctx.measureText(l).width)) + font,
            );
            ctx.fillStyle = '#0c100dd9';
            ctx.beginPath();
            ctx.roundRect((w - width) / 2, top, width, height, 8);
            ctx.fill();
            ctx.fillStyle = '#fffaf0';
            lines.forEach((line, i) =>
                ctx.fillText(line, w / 2, top + font * (1.16 + i * 1.22), width - font * 0.65),
            );
        }
    }
    ctx.restore();
}

export async function assembleFilm(
    clips: SourceClip[],
    trim: boolean,
    format: FilmFormat,
    title: string,
    signal: AbortSignal,
    update: (percent: number) => void,
) {
    const { parts, fps, frames, hasAudio } = planAssembly(clips, trim);
    if (frames / fps > maxSeconds) throw Error('Keep each automatic edit within five minutes.');
    const { width, height } = formats[format];
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw Error('This browser cannot draw video frames.');
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const picture = new CanvasSource(canvas, {
        codec: 'avc',
        bitrate: fps > 30 ? 9_000_000 : 6_000_000,
    });
    const audio = hasAudio ? new AudioBufferSource({ codec: 'aac', bitrate: 192000 }) : null;
    output.addVideoTrack(picture, { frameRate: fps });
    if (audio) output.addAudioTrack(audio);
    try {
        await output.start();
        for (const part of parts) {
            signal.throwIfAborted();
            const input = openMovie(part.file);
            try {
                const track = await input.getPrimaryVideoTrack();
                if (!track) throw Error('A picture track is missing.');
                const sound = audio
                    ? await prepareSound(await input.getPrimaryAudioTrack(), part, fps, signal)
                    : null;
                if (sound && audio) await audio.add(sound);
                const start = part.scan.origin + part.start;
                const times = Array.from({ length: part.count }, (_, i) => start + (i + 0.5) / fps);
                let i = 0;
                for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times)) {
                    if (!sample)
                        throw Error('A source frame is missing. Review the clip before joining it.');
                    try {
                        signal.throwIfAborted();
                        const frame = part.first + i;
                        paint(ctx, sample, part, i / fps, title, frame / fps, frames / fps, sound);
                        await picture.add(frame / fps, 1 / fps);
                        if (i % 8 === 0) update(Math.floor((100 * (frame + 1)) / frames));
                        i++;
                    } finally {
                        sample.close();
                    }
                }
                if (i !== part.count)
                    throw Error('The picture ended early. The incomplete export was discarded.');
            } finally {
                input.dispose();
            }
        }
        picture.close();
        audio?.close();
        await output.finalize();
    } catch (error) {
        await output.cancel().catch(() => {});
        throw error;
    }
    signal.throwIfAborted();
    if (!target.buffer) throw Error('The export returned no frames.');
    const name =
        (title
            .trim()
            .replace(/[^\p{L}\p{N} _-]+/gu, '')
            .trim() || 'Final Frame') + ' - Auto edit.mp4';
    const file = new File([target.buffer], name, { type: 'video/mp4' });
    const check = openMovie(file);
    try {
        const video = await check.getPrimaryVideoTrack(),
            sound = await check.getPrimaryAudioTrack();
        if (
            !video ||
            (await video.computePacketStats()).packetCount !== frames ||
            Math.abs((await video.computeDuration()) - frames / fps) > 1 / fps ||
            (hasAudio && (!sound || Math.abs((await sound.computeDuration()) - frames / fps) > 0.05))
        )
            throw Error('Export timing needs review. Keep the originals and try a different browser.');
    } finally {
        check.dispose();
    }
    return file;
}
