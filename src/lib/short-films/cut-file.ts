import type { SourceClip } from './assembly';
import { fresh, revise, type Cut } from './cut-board';
import { formats } from './catalog';

// A portable edit list contains decisions only. It cannot embed files, resolve
// paths or request a network resource. Re-link only from this user's selection.
export function encodeCut(cut: Cut) {
    return JSON.stringify({
        schema: 'final-frame/1',
        title: cut.title,
        trim: cut.trim,
        format: cut.format,
        clips: cut.clips.map(({ file, cut, heading, transition, muted }) => ({
            name: file.name,
            bytes: file.size,
            cut,
            heading,
            transition,
            muted,
        })),
    });
}
export function decodeCut(text: string, library: SourceClip[]): Cut {
    const invalid = Error('Choose a Final Frame cut file and its original videos.');
    if (text.length > 128 * 1024) throw invalid;
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw invalid;
    }
    if (
        data?.schema !== 'final-frame/1' ||
        typeof data.title !== 'string' ||
        data.title.length > 64 ||
        typeof data.format !== 'string' ||
        !Object.hasOwn(formats, data.format) ||
        typeof data.trim !== 'boolean' ||
        !Array.isArray(data.clips) ||
        !data.clips.length ||
        data.clips.length > 64
    )
        throw invalid;
    const clips: SourceClip[] = data.clips.map((item: unknown) => {
        if (!item || typeof item !== 'object') throw invalid;
        const { name, bytes, cut, heading, transition, muted } = item as Partial<SourceClip> & {
            name?: string;
            bytes?: number;
        };
        const matches = library.filter((c) => c.file.name === name && c.file.size === bytes);
        if (matches.length !== 1)
            throw Error(
                'Choose the original MP4s with matching names and sizes before opening this cut.',
            );
        if (
            (cut !== undefined && (!cut || !Number.isFinite(cut.start) || !Number.isFinite(cut.end))) ||
            (heading !== undefined && (typeof heading !== 'string' || heading.length > 56)) ||
            (transition !== undefined && !['cut', 'fade', 'wipe'].includes(transition)) ||
            (muted !== undefined && typeof muted !== 'boolean')
        )
            throw invalid;
        return {
            ...matches[0],
            cut: cut && { start: cut.start, end: cut.end },
            heading,
            transition,
            muted,
        };
    });
    const draft = { clips, trim: data.trim, format: data.format, title: data.title };
    return revise(fresh(draft), draft).now;
}
