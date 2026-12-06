export interface Speech {
    speaker?: string;
    start: number;
    end: number;
    text: string;
}
export interface FootageIndex {
    visuals?: Array<{
        time: number;
        candidates: Array<{ description: string; score: number }>;
    }>;
    duration: number;
    hasAudio: boolean;
    speech: Speech[];
    changes: number[];
    pauses: Array<[number, number]>;
    transcription: 'timed' | 'unavailable' | 'silent';
}
export interface Cut {
    start: number;
    end: number;
    visualStart: number;
    focus: number;
}
export interface Recut {
    cuts: Cut[];
    captions: boolean;
    vertical: boolean;
    music: number;
}
export function checkRecut(value: Recut, duration: number): Recut {
    if (
        !value ||
        !Array.isArray(value.cuts) ||
        !value.cuts.length ||
        value.cuts.length > 24 ||
        typeof value.captions !== 'boolean' ||
        typeof value.vertical !== 'boolean' ||
        !Number.isFinite(value.music) ||
        value.music < 0 ||
        value.music > 0.28
    )
        throw new Error('Invalid edit settings.');
    let total = 0;
    for (const cut of value.cuts) {
        if (
            ![cut.start, cut.end, cut.visualStart, cut.focus].every(
                Number.isFinite,
            ) ||
            cut.start < 0 ||
            cut.end <= cut.start + 0.1 ||
            cut.end > duration + 0.001 ||
            cut.visualStart < 0 ||
            cut.visualStart + cut.end - cut.start > duration + 0.001 ||
            cut.focus < 0 ||
            cut.focus > 1
        )
            throw new Error('An edit falls outside the source footage.');
        total += cut.end - cut.start;
    }
    if (total > 120.01)
        throw new Error('A social cut can run up to two minutes.');
    return value;
}
export function captionsForCut(cuts: Cut[], speech: Speech[]) {
    let cursor = 0;
    return cuts.flatMap((cut) => {
        const offset = cursor - cut.start;
        cursor += cut.end - cut.start;
        return speech
            .filter((s) => s.start < cut.end && s.end > cut.start)
            .map((s) => ({
                start: Math.max(s.start, cut.start) + offset,
                end: Math.min(s.end, cut.end) + offset,
                text: s.text,
            }));
    });
}
