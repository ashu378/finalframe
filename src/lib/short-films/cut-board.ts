import { bounds, planAssembly, type SourceClip } from './assembly';
import type { FilmFormat } from './catalog';

export interface Cut {
    clips: SourceClip[];
    format: FilmFormat;
    title: string;
    trim: boolean;
}
export type History = { past: Cut[]; now: Cut; future: Cut[] };
export function fresh(now: Cut): History {
    return { past: [], now, future: [] };
}
export function revise(history: History, change: Cut | 'undo' | 'redo'): History {
    const { past, now, future } = history;
    if (change === 'undo')
        return past.length
            ? { past: past.slice(0, -1), now: past[past.length - 1], future: [now, ...future] }
            : history;
    if (change === 'redo')
        return future.length
            ? { past: [...past, now], now: future[0], future: future.slice(1) }
            : history;
    const { frames, fps } = planAssembly(change.clips, change.trim);
    if (change.clips.length > 64 || frames / fps > 300 || duration(change) > 300.000001)
        throw Error('Keep a cut under five minutes and within 64 shots. Trim or remove a shot first.');
    return { past: [...past.slice(-39), now], now: change, future: [] };
}
export function duration(cut: Cut) {
    return cut.clips.reduce((n, c) => {
        const { start, end } = bounds(c, cut.trim);
        return n + (end - start);
    }, 0);
}
export function rearrange(clips: SourceClip[], from: number, to: number) {
    if (!clips[from] || !clips[to]) throw Error('Choose a clip in this cut.');
    const next = clips.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
}
// Keep absolute source times even after a second split, for audio and SRT cues.
export function divide(clip: SourceClip, trim: boolean, at: number[]) {
    const { start, end } = bounds(clip, trim);
    const times = [start, ...at, end];
    return times.slice(1).map((stop, i) => {
        if (!(stop - times[i] >= 0.099999))
            throw Error('Leave at least 0.1 seconds on either side of the cut.');
        return {
            ...clip,
            cut: { start: times[i], end: stop },
            heading: i ? '' : clip.heading,
            transition: i ? ('cut' as const) : clip.transition,
        };
    });
}
export const clock = (at: number) => {
    const cs = Math.round(Math.max(0, at) * 100);
    return Math.floor(cs / 6000) + ':' + ((cs % 6000) / 100).toFixed(2).padStart(5, '0');
};

// Subtitle files give line boundaries, not individual word timings. Use only
// those intervals, keeping the surrounding takes on their source clocks.
export function removeLine(clip: SourceClip, trim: boolean, line: { start: number; end: number }) {
    const { start, end } = bounds(clip, trim);
    if (!(line.start >= start && line.end <= end && line.start < line.end))
        throw Error('Choose a line inside this shot.');
    const keep = [
        { start, end: line.start },
        { start: line.end, end },
    ].filter((span) => span.end - span.start >= 0.1);
    return keep.map((cut, i) => ({
        ...clip,
        cut,
        heading: i ? '' : clip.heading,
        transition: i ? ('cut' as const) : clip.transition,
    }));
}
