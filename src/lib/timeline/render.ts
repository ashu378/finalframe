import {
    AudioBufferSink,
    AudioBufferSource,
    BufferTarget,
    CanvasSource,
    Mp4OutputFormat,
    Output,
    VideoSampleSink,
    type VideoSample,
} from 'mediabunny';
import {
    type Item,
    type Project,
    type Asset,
    duration,
    fps,
    visible,
    sourceTime,
    volumeAt,
    check,
    bound,
} from './model';
import { draw, type Frame } from './paint';
import { transitionMix } from './transitions';
import { input } from './media';
import { formats } from '../short-films/catalog';

async function mix(p: Project, frames: number, signal: AbortSignal) {
    const rate = 48000;
    const blend = transitionMix(p);
    const audible = p.items.filter(
        (c) =>
            !p.hidden.includes(c.lane) &&
            c.volume > 0 &&
            p.media.some((m) => m.id === c.asset && m.audio),
    );
    if (!audible.length) return;
    const mix = new AudioBuffer({
        numberOfChannels: 2,
        sampleRate: rate,
        length: frames * (rate / fps),
    });
    for (const c of audible) {
        signal.throwIfAborted();
        const asset = p.media.find((m) => m.id === c.asset)!;
        const src = input(asset.file);
        try {
            const audio = await src.getPrimaryAudioTrack();
            if (!audio) throw Error('Audio track unavailable. Check ' + asset.file.name);
            const first = asset.origin + c.offset,
                stop = first + c.length * c.rate;
            const start = Math.round(c.start * rate);
            for await (const { buffer, timestamp } of new AudioBufferSink(audio).buffers(first, stop)) {
                signal.throwIfAborted();
                const a = (timestamp - first) / c.rate;
                const j0 = Math.max(0, Math.ceil(a * rate - 0.0001));
                const j1 = Math.min(
                    Math.round(c.length * rate),
                    Math.ceil((a + buffer.duration / c.rate) * rate - 0.0001),
                );
                for (let k = 0; k < 2; k++) {
                    const samples = buffer.getChannelData(k % buffer.numberOfChannels),
                        dest = mix.getChannelData(k);
                    for (let j = j0; j < j1; j++) {
                        const n = bound(
                            (j / rate - a) * c.rate * buffer.sampleRate,
                            0,
                            samples.length - 1,
                        );
                        const l = Math.floor(n),
                            r = Math.min(samples.length - 1, l + 1);
                        dest[start + j] +=
                            (samples[l] + (samples[r] - samples[l]) * (n - l)) *
                            volumeAt(c, j / rate) *
                            blend(c, j / rate);
                    }
                }
            }
        } finally {
            src.dispose();
        }
    }
    let peak = 1;
    for (let k = 0; k < 2; k++) {
        const data = mix.getChannelData(k);
        for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    }
    if (peak > 1)
        for (let k = 0; k < 2; k++) {
            const data = mix.getChannelData(k);
            for (let i = 0; i < data.length; i++) data[i] /= peak;
        }
    return mix;
}
async function* decode(m: Asset, c: Item) {
    const src = input(m.file);
    try {
        const track = await src.getPrimaryVideoTrack();
        if (!track) throw Error('Video track unavailable.');
        const times = Array.from(
            { length: Math.round(c.length * fps) },
            (_, i) => m.origin + sourceTime(c, c.start + (i + 0.5) / fps),
        );
        for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times)) {
            if (!sample) throw Error('A frame was unavailable in ' + m.file.name);
            try {
                yield sample;
            } finally {
                sample.close();
            }
        }
    } finally {
        src.dispose();
    }
}
export async function renderProject(
    p: Project,
    hd: boolean,
    signal: AbortSignal,
    progress: (s: string) => void,
) {
    const frames = Math.round(duration(check(p)) * fps);
    if (!frames) throw Error('Add a clip first.');
    progress('Mixing audio…');
    const mixdown = await mix(p, frames, signal);
    const canvas = document.createElement('canvas');
    const size = formats[p.format],
        k = hd ? 1080 / Math.min(size.width, size.height) : 1;
    canvas.width = size.width * k;
    canvas.height = size.height * k;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw Error('Video canvas unavailable.');
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const picture = new CanvasSource(canvas, { codec: 'avc', bitrate: hd ? 10000000 : 5500000 });
    const sound = mixdown ? new AudioBufferSource({ codec: 'aac', bitrate: 192000 }) : undefined;
    output.addVideoTrack(picture, { frameRate: fps });
    if (sound) output.addAudioTrack(sound);
    const videos = new Map<string, AsyncGenerator<VideoSample, void>>();
    const stills = new Map<string, HTMLImageElement>();
    try {
        signal.throwIfAborted();
        await output.start();
        if (sound && mixdown) await sound.add(mixdown);
        for (let j = 0; j < frames; j++) {
            signal.throwIfAborted();
            const time = (j + 0.5) / fps,
                items = visible(p, time);
            for (const [id, it] of videos)
                if (!items.some((c) => c.id === id)) {
                    await it.return();
                    videos.delete(id);
                }
            const sources = new Map<string, Frame>();
            for (const c of items) {
                const m = p.media.find((a) => a.id === c.asset);
                if (!m || c.lane === 'Audio' || c.lane === 'Voice') continue;
                if (m.kind === 'video') {
                    const it = videos.get(c.id) ?? decode(m, c);
                    videos.set(c.id, it);
                    const sample = await it.next();
                    if (sample.done) throw Error('Source ended early. Check ' + m.file.name);
                    sources.set(c.id, sample.value);
                } else if (m.kind === 'image') {
                    let image = stills.get(m.id);
                    if (!image) {
                        image = new Image();
                        image.src = m.url;
                        await image.decode();
                        stills.set(m.id, image);
                    }
                    sources.set(c.id, image);
                }
            }
            draw(ctx, p, j / fps, (c) => sources.get(c.id));
            await picture.add(j / fps, 1 / fps);
            if (j % 6 === 0) progress('Exporting ' + Math.floor((100 * j) / frames) + '%');
        }
        picture.close();
        sound?.close();
        await output.finalize();
    } catch (e) {
        await output.cancel().catch(() => {});
        throw e;
    } finally {
        for (const it of videos.values()) await it.return();
    }
    signal.throwIfAborted();
    if (!target.buffer) throw Error('Empty export. Try a shorter cut.');
    const file = new File(
        [target.buffer],
        (p.name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Final Frame') + '.mp4',
        { type: 'video/mp4' },
    );
    const verify = input(file);
    try {
        const v = await verify.getPrimaryVideoTrack(),
            a = await verify.getPrimaryAudioTrack();
        if (
            !v ||
            (await v.computePacketStats()).packetCount !== frames ||
            Math.abs((await v.computeDuration()) - frames / fps) > 1 / fps ||
            (sound && (!a || Math.abs((await a.computeDuration()) - frames / fps) > 0.055))
        )
            throw Error('Frame or sound timing could not be verified.');
    } finally {
        verify.dispose();
    }
    return file;
}
