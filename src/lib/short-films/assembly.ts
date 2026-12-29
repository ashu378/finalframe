import type { Scan } from './inspect-media';
import type { Cue } from './local-edit';
import { cutCaptions } from './local-edit';

export type SourceClip = {
    file: File;
    scan: Scan;
    captions: Cue[];
    cut?: { start: number; end: number };
    muted?: boolean;
    heading?: string;
    transition?: 'cut' | 'fade' | 'wipe';
};

export function bounds(clip: SourceClip, trim: boolean) {
    const { scan } = clip;
    return clip.cut ?? (trim ? { start: scan.start, end: scan.end } : { start: 0, end: scan.duration });
}

/** Conform to one frame clock. Rounding the cumulative duration prevents a
 * fractional frame of drift from being added at every cut. */
export function planAssembly(clips: SourceClip[], trim: boolean) {
    if (!clips.length) throw Error('Select at least one clip.');
    const fps = [24, 25, 30, 50, 60].reduce((a, b) =>
        Math.abs(clips[0].scan.rate - a) <= Math.abs(clips[0].scan.rate - b) ? a : b,
    );
    let total = 0,
        frames = 0;
    const parts = clips.map((clip) => {
        const { file, scan, captions, heading, transition, muted } = clip;
        const { start, end } = bounds(clip, trim);
        if (start < 0 || !(end > start) || end > scan.duration || !Number.isFinite(end))
            throw Error('Check the trim for ' + file.name);
        const first = frames;
        total += end - start;
        frames = Math.round(total * fps);
        if (frames <= first) throw Error('This clip is shorter than one output frame.');
        return {
            file,
            scan,
            muted,
            heading,
            transition,
            start,
            end,
            first,
            count: frames - first,
            captions: cutCaptions(captions, start, end),
        };
    });
    return { parts, fps, frames, hasAudio: clips.some((c) => c.scan.hasAudio && !c.muted) };
}

// Copy each channel against its own source clock. A mono source feeds both
// channels. Clip gaps remain silent. Retain 48 kHz samples exactly before AAC.
export function copyPcm(
    target: Float32Array,
    source: Float32Array,
    sampleRate: number,
    offsetSeconds: number,
) {
    const offset = offsetSeconds * 48000;
    const start = Math.max(0, Math.round(offset));
    const end = Math.min(target.length, Math.round(offset + (source.length * 48000) / sampleRate));
    if (end <= start) return;
    if (sampleRate === 48000) {
        const skip = start - Math.round(offset);
        target.set(source.subarray(skip, skip + end - start), start);
        return;
    }
    for (let i = start; i < end; i++) {
        const t = Math.max(0, ((i - offset) * sampleRate) / 48000);
        const left = Math.min(source.length - 1, Math.floor(t));
        const right = Math.min(source.length - 1, left + 1);
        target[i] = source[left] + (source[right] - source[left]) * (t - left);
    }
}
