/** Small measurements from decoded media. They flag moments to review, never
 * assert that an actor is correct or silently approve a purchase. */
export const steps = 8;
export type FrameReading = { black: boolean; still: boolean; shift: number };
export type Finding = { at: number; note: string };
export type Measurements = {
    frames: FrameReading[];
    duration: number;
    // Undefined means deliberately silent or no audio track.
    peaks?: Float32Array;
    overloadedAt?: number;
    captions?: { start: number; end: number }[];
    audioStart?: number;
    audioEnd?: number;
};
export function readFrame(rgba: Uint8ClampedArray, previous: Uint8Array | null) {
    const gray = new Uint8Array(48 * 27);
    let brightest = 0,
        change = 0,
        peakChange = 0;
    for (let i = 0; i < gray.length; i++) {
        const j = i * 4;
        const value = (rgba[j] + 2 * rgba[j + 1] + rgba[j + 2]) >> 2;
        gray[i] = value;
        brightest = Math.max(value, brightest);
        const delta = previous ? Math.abs(value - previous[i]) : 0;
        change += delta;
        peakChange = Math.max(peakChange, delta);
    }
    // Compare the middle of the frame at adjacent offsets. A repeated
    // reversal can be camera shake or intentional movement. Never repair it blindly.
    let shift = 0;
    if (previous && change > gray.length * 2) {
        let baseline = 0,
            best = Infinity;
        for (const dx of [0, -1, 1, -2, 2, -3, 3]) {
            let distance = 0;
            for (let y = 4; y < 23; y++)
                for (let x = 8; x < 40; x++) {
                    const i = y * 48 + x;
                    distance += Math.abs(gray[i] - previous[i + dx]);
                }
            if (!dx) baseline = distance;
            if (distance < best) {
                best = distance;
                shift = dx;
            }
        }
        if (best >= baseline * 0.62) shift = 0;
    }
    return {
        gray,
        delta: previous ? change / gray.length : 0,
        reading: {
            black: brightest <= 9,
            still: !!previous && peakChange <= 4 && change <= gray.length * 0.3,
            shift,
        },
    };
}

// Check cumulative change as well as adjacent frames. Slow pushes can move only
// one or two luma levels per sample yet be visibly different after two seconds.
export function holdsFrame(gray: Uint8Array, anchor: Uint8Array) {
    let total = 0;
    for (let i = 0; i < gray.length; i++) {
        const delta = Math.abs(gray[i] - anchor[i]);
        if (delta > 6) return false;
        total += delta;
    }
    return total <= gray.length * 0.3;
}

export function inspectCut(m: Measurements, allowTrim: boolean) {
    const { frames, peaks, duration } = m;
    const findings: Finding[] = [];
    const flag = (at: number, note: string) => findings.push({ at, note });
    if (!frames.length || !Number.isFinite(duration) || duration <= 0)
        throw Error('Picture timing is missing.');
    const quietBlack = (i: number) => frames[i]?.black && (!peaks || peaks[i] < 0.001);
    let left = 0,
        right = frames.length;
    if (allowTrim) {
        while (left < right && quietBlack(left)) left++;
        while (right > left && quietBlack(right - 1)) right--;
    }
    // Keep guard frames on each side and never trim a wholly blank take.
    const start = left >= 4 && left < right ? (left - 2) / steps : 0;
    const end =
        frames.length - right >= 4 && left < right ? Math.min(duration, (right + 2) / steps) : duration;
    let still = 0,
        black = 0,
        last = 0,
        lastAt = -20,
        reversals = 0;
    for (let i = 0; i < frames.length; i++) {
        const pos = i / steps;
        if (pos < start || pos >= end) continue;
        const frame = frames[i];
        black = frame.black ? black + 1 : 0;
        still = !frame.black && frame.still ? still + 1 : 0;
        if (black === steps) flag(pos - (steps - 1) / steps, 'Dark or blank picture');
        if (still === 2 * steps)
            flag(Math.max(start, pos - 2), 'Picture appears frozen for two seconds');
        if (frame.shift) {
            if (i - lastAt > 4) reversals = 0;
            else if (frame.shift * last < 0) reversals++;
            lastAt = i;
            last = frame.shift;
            if (reversals === 4) {
                flag(Math.max(start, pos - 1), 'Check repeated side-to-side movement');
                reversals++;
            }
        }
    }
    if (peaks) {
        if (!peaks.some((p) => p > 0.001)) flag(start, 'Audio track is effectively silent');
        else
            for (const cue of m.captions ?? []) {
                if (
                    cue.end - cue.start >= 0.5 &&
                    !peaks
                        .subarray(Math.floor(cue.start * steps), Math.ceil(cue.end * steps))
                        .some((p) => p > 0.001)
                )
                    flag(cue.start, 'No audible sound under this caption');
            }
        if (m.overloadedAt != null) flag(m.overloadedAt, 'Possible audio clipping');
        if ((m.audioStart ?? 0) > start + 0.12) flag(start, 'Sound starts after the picture');
        if ((m.audioEnd ?? duration) < end - 0.12)
            flag(Math.max(start, m.audioEnd!), 'Sound ends before the picture');
    }
    return { start, end, findings: findings.sort((a, b) => a.at - b.at) };
}

// Isolated hard edits cause a much larger change than their neighbours.
// Ignore flash frames, moving cameras and the middle of a line of speech.
export function sceneBreaks(
    deltas: number[],
    duration: number,
    captions: Measurements['captions'] = [],
) {
    const cuts: number[] = [];
    for (let i = 2; i < deltas.length - 2; i++) {
        const t = i / steps;
        if (t - (cuts.at(-1) ?? 0) < 1 || duration - t < 1 || deltas[i] < 23) continue;
        const nearby = Math.max(deltas[i - 2], deltas[i - 1], deltas[i + 1], deltas[i + 2]);
        if (deltas[i] < 2.4 * nearby || captions.some((c) => c.start < t && c.end > t)) continue;
        cuts.push(t);
    }
    return cuts;
}
