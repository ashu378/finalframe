import {
    ALL_FORMATS,
    AudioBufferSink,
    BlobSource,
    CanvasSink,
    Input,
    type InputAudioTrack,
} from 'mediabunny';
import { openMovie, maxSeconds } from './inspect-media';
import { analyse, rate, signal as measure, type Detection, type Sample } from './performance-signals';
import { loadSavedAsset, type SavedSequence } from './review-sequence';

export type LocalPart = {
    muted?: boolean;
    file: File;
    start: number;
    duration: number;
    captions?: { start: number; end: number }[];
};
type Part = {
    file: Blob;
    start: number;
    offset: number;
    duration: number;
    ranges?: { start: number; end: number }[];
    muted?: boolean;
};
const failure = 'Tracking could not finish. Check playback manually or try the latest desktop Chrome.';

function ask(worker: Worker, signal: AbortSignal, image?: ImageBitmap, ms?: number, full?: boolean) {
    return new Promise<Detection>((resolve, reject) => {
        const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', stop);
            worker.onmessage = null;
            worker.onerror = null;
        };
        const stop = () => {
            finish();
            reject(signal.reason ?? Error(failure));
        };
        const timer = setTimeout(stop, image ? 20000 : 150000);
        worker.onerror = stop;
        signal.addEventListener('abort', stop, { once: true });
        worker.onmessage = (e) => {
            finish();
            if (e.data.failed) reject(Error(failure));
            else resolve(e.data);
        };
        if (signal.aborted) {
            image?.close();
            stop();
            return;
        }
        try {
            if (image) worker.postMessage({ image, ms, full }, [image]);
            else worker.postMessage({ init: true });
        } catch {
            image?.close();
            stop();
        }
    });
}

// Bin sound on the same source time base as the mouth. A subtle high pass
// reduces bass and constant room noise. Do not interpret this as transcription.
async function energy(track: InputAudioTrack, start: number, duration: number, signal: AbortSignal) {
    if (!(await track.canDecode())) throw Error('Cannot check the selected audio codec.');
    const power = new Float64Array(Math.ceil(duration * rate)),
        count = new Uint32Array(power.length);
    let previous = 0;
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(
        start,
        start + duration,
    )) {
        signal.throwIfAborted();
        const left = buffer.getChannelData(0),
            right = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0);
        for (let i = 0; i < buffer.length; i++) {
            const bin = Math.floor((timestamp - start + i / buffer.sampleRate) * rate);
            const v = (left[i] + right[i]) * 0.5;
            const y = v - previous * 0.86;
            previous = v;
            if (bin < 0 || bin >= power.length) continue;
            power[bin] += y * y;
            count[bin]++;
        }
    }
    return power.map((v, k) => Math.max(-72, 10 * Math.log10(v / Math.max(1, count[k])) + 12));
}

function cutDetector() {
    const tiny = document.createElement('canvas');
    tiny.width = 32;
    tiny.height = 18;
    const ctx = tiny.getContext('2d', { willReadFrequently: true })!;
    let previous: Uint8ClampedArray | undefined;
    return (frame: CanvasImageSource) => {
        ctx.drawImage(frame, 0, 0, 32, 18);
        const pixels = ctx.getImageData(0, 0, 32, 18).data;
        let diff = 0;
        if (previous)
            for (let i = 0; i < pixels.length; i += 4) {
                diff +=
                    Math.abs(previous[i] - pixels[i]) +
                    Math.abs(previous[i + 1] - pixels[i + 1]) +
                    Math.abs(previous[i + 2] - pixels[i + 2]);
            }
        const isCut = !previous || diff / (32 * 18 * 3) > 24;
        previous = pixels;
        return isCut;
    };
}

export async function scanPerformance(
    source: LocalPart[] | SavedSequence,
    onePresenter: boolean,
    signal: AbortSignal,
    status: (line: string) => void,
) {
    signal.throwIfAborted();
    if (
        typeof Worker === 'undefined' ||
        typeof OffscreenCanvas === 'undefined' ||
        typeof createImageBitmap === 'undefined'
    )
        throw Error('This device cannot track performance. Try desktop Chrome.');
    let remaining = 256 * 1024 * 1024;
    const cache = new Map<string, Blob>();
    const fetchAsset = async (id: string) => {
        const found = cache.get(id);
        if (found) return found;
        signal.throwIfAborted();
        const media = await loadSavedAsset(id, signal, remaining);
        remaining -= media.size;
        cache.set(id, media);
        return media;
    };
    const parts: Part[] = [];
    const voices: { start: number; end: number; data: Float64Array }[] = [];
    let total = 0,
        skipped = 0;
    if (Array.isArray(source)) {
        for (const clip of source) {
            parts.push({ ...clip, offset: total, ranges: clip.captions });
            total += clip.duration;
        }
    } else {
        status('Opening saved shots and dialogue…');
        for (const clip of source.clips) {
            if (clip.mimeType !== 'video/mp4') {
                skipped++;
                continue;
            }
            parts.push({
                file: await fetchAsset(clip.assetId),
                offset: clip.startSeconds,
                start: clip.trimStartSeconds,
                duration: clip.durationSeconds,
                muted: clip.audioPolicy === 'MUTE',
            });
            total += clip.durationSeconds;
        }
        // A bound DIALOGUE track may replace the camera sound. Never use
        // background music or an offscreen narrator as a lip-sync reference.
        for (const line of source.audio) {
            if (line.kind !== 'DIALOGUE' || line.gain === 0) continue;
            if (!(line.durationSeconds > 0 && line.durationSeconds <= maxSeconds)) throw Error(failure);
            const sound = new Input({
                formats: ALL_FORMATS,
                source: new BlobSource(await fetchAsset(line.assetId)),
            });
            try {
                const track = await sound.getPrimaryAudioTrack();
                if (!track) throw Error('The selected dialogue is unavailable.');
                voices.push({
                    start: line.startSeconds,
                    end: line.startSeconds + line.durationSeconds,
                    data: await energy(track, line.trimStartSeconds, line.durationSeconds, signal),
                });
            } finally {
                sound.dispose();
            }
        }
    }
    if (
        !parts.length ||
        parts.length > 64 ||
        !(total > 0 && total <= maxSeconds + 0.001) ||
        parts.some((p) => !Number.isFinite(p.start) || p.start < 0 || !(p.duration > 0))
    )
        throw Error('Choose up to five minutes of MP4 footage for performance review.');
    status('Loading local tracking models…');
    const worker = new Worker('/performance-worker.js?v=2');
    const frames: Sample[] = [];
    try {
        await ask(worker, signal);
        let ms = 0;
        for (const [index, part] of parts.entries()) {
            signal.throwIfAborted();
            const input = openMovie(part.file);
            try {
                const video = await input.getPrimaryVideoTrack();
                if (!video || !(await video.canDecode()))
                    throw Error('This clip could not be decoded for review.');
                const origin = (await video.getFirstTimestamp()) + part.start;
                const audio = part.muted ? null : await input.getPrimaryAudioTrack();
                const db = audio ? await energy(audio, origin, part.duration, signal) : undefined;
                const w = await video.getDisplayWidth(),
                    h = await video.getDisplayHeight();
                const scale = Math.min(1, 512 / Math.max(w, h));
                const width = Math.round(w * scale),
                    height = Math.round(h * scale);
                const sink = new CanvasSink(video, { width, height, fit: 'fill', poolSize: 2 });
                const times = Array.from(
                    { length: Math.floor(part.duration * rate) },
                    (_, i) => origin + (i + 0.5) / rate,
                );
                const cut = cutDetector();
                let i = 0;
                ms += 1000;
                for await (const item of sink.canvasesAtTimestamps(times)) {
                    signal.throwIfAborted();
                    if (!item) throw Error(failure);
                    if (i % rate === 0)
                        status(
                            'Checking clip ' +
                                (index + 1) +
                                ' of ' +
                                parts.length +
                                ' · ' +
                                Math.floor(i / rate) +
                                's of ' +
                                Math.ceil(part.duration) +
                                's',
                        );
                    const change = cut(item.canvas);
                    const at = part.offset + i / rate;
                    const visible = await ask(
                        worker,
                        signal,
                        await createImageBitmap(item.canvas),
                        Math.round(ms),
                        i % 2 === 0,
                    );
                    const lines = voices.filter((v) => at >= v.start && at < v.end);
                    const sound =
                        lines.length === 1
                            ? lines[0].data[Math.floor((at - lines[0].start) * rate)]
                            : lines.length
                              ? -72
                              : db?.[i];
                    const speaking =
                        !part.ranges?.length ||
                        part.ranges.some(
                            (r) => part.start + i / rate >= r.start && part.start + i / rate < r.end,
                        );
                    frames.push({
                        ...measure(visible, width, height),
                        cut: change,
                        at,
                        audio: sound ?? -72,
                        speaking,
                    });
                    i++;
                    ms += 1000 / rate;
                }
                if (i !== times.length || !i) throw Error(failure);
            } finally {
                input.dispose();
            }
        }
        signal.throwIfAborted();
        return { ...analyse(frames, onePresenter), skipped };
    } finally {
        worker.terminate();
    }
}
