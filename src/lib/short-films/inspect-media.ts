import { AudioBufferSink, BlobSource, CanvasSink, Input, MP4, type InputAudioTrack } from 'mediabunny';
import {
    holdsFrame,
    inspectCut,
    readFrame,
    sceneBreaks,
    steps,
    type FrameReading,
    type Measurements,
} from './cut-analysis';

export const maxSeconds = 300;
export type Scan = Awaited<ReturnType<typeof scanMedia>>;
export const openMovie = (blob: Blob) => new Input({ formats: [MP4], source: new BlobSource(blob) });

/** Preserve source timestamps, including gaps and priming. Never offset
 * the first spoken word to zero independently of its picture. */
async function levels(track: InputAudioTrack, start: number, end: number, signal: AbortSignal) {
    if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        end <= start ||
        end - start > maxSeconds + 0.001
    )
        throw Error('Invalid sound range.');
    const peaks = new Float32Array(Math.ceil((end - start) * steps));
    let overloadedAt: number | undefined,
        decoded = false;
    const audioStart = (await track.getFirstTimestamp()) - start;
    const audioEnd = (await track.computeDuration()) - start;
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(start, end)) {
        signal.throwIfAborted();
        decoded = true;
        for (let c = 0; c < buffer.numberOfChannels; c++) {
            const samples = buffer.getChannelData(c);
            let hot = 0;
            for (let i = 0; i < samples.length; i++) {
                const sec = timestamp - start + i / buffer.sampleRate;
                if (sec < 0 || sec >= end - start) continue;
                const peak = Math.abs(samples[i]);
                const bin = Math.floor(sec * steps);
                if (peak > peaks[bin]) peaks[bin] = peak;
                hot = peak >= 0.998 ? hot + 1 : 0;
                if (hot >= 5 && overloadedAt == null) overloadedAt = sec;
            }
        }
    }
    if (!decoded)
        throw Error(
            'The selected audio could not be read. Check the recording or use an MP4 with AAC sound.',
        );
    return { peaks, overloadedAt, audioStart, audioEnd };
}

export async function scanMedia(
    file: Blob,
    signal: AbortSignal,
    allowTrim = false,
    range?: { start: number; duration: number; muted: boolean },
    captions?: Measurements['captions'],
) {
    const input = openMovie(file);
    try {
        const video = await input.getPrimaryVideoTrack();
        if (!video || !(await video.canDecode()))
            throw Error('This browser cannot read the video track. Use an H.264 MP4.');
        const audio = range?.muted ? null : await input.getPrimaryAudioTrack();
        if (audio && !(await audio.canDecode()))
            throw Error('Audio cannot be decoded here. Use AAC sound or try desktop Chrome.');
        const origin = await video.getFirstTimestamp();
        const start = range?.start ?? origin;
        const finish = await video.computeDuration();
        const duration = range?.duration ?? finish - start;
        if (!Number.isFinite(duration) || duration <= 0 || duration > maxSeconds)
            throw Error('Choose a clip up to five minutes long for automatic checks.');
        const sound = audio ? await levels(audio, start, start + duration, signal) : {};
        const width = await video.getDisplayWidth(),
            height = await video.getDisplayHeight();
        const rate = (await video.computePacketStats(100)).averagePacketRate;
        const sink = new CanvasSink(video, { width: 48, height: 27, fit: 'fill', poolSize: 2 });
        const times = Array.from({ length: Math.ceil(duration * steps) }, (_, i) => start + i / steps);
        const frames: FrameReading[] = [];
        const deltas: number[] = [];
        let previous: Uint8Array | null = null,
            anchor: Uint8Array | null = null;
        for await (const item of sink.canvasesAtTimestamps(times)) {
            signal.throwIfAborted();
            const context = item?.canvas.getContext('2d');
            if (!context)
                throw Error('A frame could not be read. Check the picture near the start of this take.');
            const frame = readFrame(context.getImageData(0, 0, 48, 27).data, previous);
            if (!frame.reading.still || !anchor || !holdsFrame(frame.gray, anchor)) {
                anchor = frame.gray;
                frame.reading.still = false;
            }
            previous = frame.gray;
            frames.push(frame.reading);
            deltas.push(frame.delta);
        }
        if (frames.length !== times.length)
            throw Error('Picture checks stopped before the end of the take.');
        const result = inspectCut({ frames, duration, captions, ...sound }, allowTrim);
        if (!audio && !range?.muted) result.findings.push({ at: 0, note: 'No audio track' });
        if (start + duration > finish + 0.05)
            result.findings.push({ at: Math.max(0, finish - start), note: 'Picture ends early' });
        return {
            ...result,
            width,
            height,
            duration,
            origin,
            rate,
            hasAudio: !!audio,
            samples: frames.length,
            breaks: sceneBreaks(deltas, duration, captions),
        };
    } finally {
        input.dispose();
    }
}

export async function inspectSound(file: Blob, start: number, duration: number, signal: AbortSignal) {
    const { ALL_FORMATS } = await import('mediabunny');
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
    try {
        const audio = await input.getPrimaryAudioTrack();
        if (!audio || !(await audio.canDecode())) throw Error('Cannot decode the selected sound.');
        const { peaks, audioStart, audioEnd, overloadedAt } = await levels(
            audio,
            start,
            start + duration,
            signal,
        );
        const issues = [];
        if (!peaks.some((p) => p > 0.001))
            issues.push({ at: 0, note: 'Saved sound is effectively silent' });
        if (audioStart > 0.12) issues.push({ at: 0, note: 'Audio begins late' });
        if (audioEnd < duration - 0.12)
            issues.push({ at: Math.max(0, audioEnd), note: 'Audio ends early' });
        if (overloadedAt != null) issues.push({ at: overloadedAt, note: 'Possible audio clipping' });
        return issues;
    } finally {
        input.dispose();
    }
}
