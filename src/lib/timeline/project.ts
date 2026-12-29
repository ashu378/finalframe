import { blank, item, putMedia, check, frame, end, type Project, type Asset, type Item } from './model';
import { bounds } from '../short-films/assembly';
import type { Cut } from '../short-films/cut-board';
import { readSubtitles, cutCaptions, type Cue } from '../short-films/local-edit';
import { showcaseItems } from '@/content/marketing';

export const captions = (cues: Cue[], offset = 0) =>
    cues.map((line) => ({
        ...item('Captions', line.start + offset, undefined, line.text),
        length: Math.max(1 / 30, frame(line.end + offset) - frame(line.start + offset)),
    }));
export async function importBatch(
    p: Project,
    files: File[],
    add: boolean,
    at: number,
    wrap: (m: Asset) => Asset,
) {
    if (!files.length) return p;
    const media: Asset[] = [],
        extra: Item[] = [];
    const { inspect } = await import('./media');
    let size = p.media.reduce((n, m) => n + m.file.size, 0);
    for (const f of files) {
        size += f.size;
        if (size > 512 * 1024 ** 2 || p.media.length + media.length >= 48)
            throw Error('Use up to 48 files and 512 MB.');
        if (/\.(srt|vtt)$/i.test(f.name)) {
            if (f.size > 512000) throw Error('Choose a smaller subtitle file.');
            if (p.locked.includes('Captions')) throw Error('Unlock captions before importing.');
            extra.push(...captions(readSubtitles((await f.text()).replace(/^WEBVTT\s*/, ''))));
        } else media.push(wrap(await inspect(f)));
    }
    const next = putMedia(p, media, add, at);
    return check({ ...next, items: [...next.items, ...extra] });
}
export async function example(wrap: (m: Asset) => Asset) {
    const sample = showcaseItems.find((v) => v.id === 'late-order')!;
    const [video, subs] = await Promise.all([sample.video, sample.captions].map((path) => fetch(path)));
    if (!video.ok || !subs.ok) throw Error('Could not open Table Seven. Import your footage instead.');
    const p = await importBatch(
        blank(),
        [
            new File([await video.blob()], 'Table Seven.mp4', { type: 'video/mp4' }),
            new File([await subs.text()], 'Table Seven.vtt'),
        ],
        true,
        0,
        wrap,
    );
    const first = p.items[0];
    const title = {
        ...item('Titles', 0.5, undefined, 'TABLE SEVEN'),
        length: 3.1,
        enter: 'rise' as const,
        exit: 0.35,
        font: 'Georgia',
        y: 78,
    };
    const dialogue = { ...first, id: crypto.randomUUID(), lane: 'Voice' as const };
    return {
        ...p,
        name: 'Table Seven',
        cards: p.cards.map((c) =>
            c.id === 'brief'
                ? {
                      ...c,
                      body: 'A customer orders a flat white with no coffee. Hold on the barista before the punchline.',
                  }
                : c,
        ),
        items: [{ ...first, volume: 0 }, ...p.items.slice(1), title, dialogue],
    };
}
export async function fromCut(cut: Cut, wrap: (m: Asset) => Asset) {
    const p = await importBatch(
        blank(),
        Array.from(new Set(cut.clips.map((c) => c.file))),
        false,
        0,
        wrap,
    );
    const items: Item[] = [];
    let t = 0;
    for (const clip of cut.clips) {
        const a = p.media.find((a) => a.file === clip.file)!;
        const { start, end: stop } = bounds(clip, cut.trim);
        const c = {
            ...item('Video', t, a),
            offset: start,
            length: Math.floor((stop - start) * 30 + 0.00001) / 30,
            volume: clip.muted ? 0 : 1,
            enter:
                clip.transition === 'fade'
                    ? ('dissolve' as const)
                    : clip.transition === 'wipe'
                      ? ('slide' as const)
                      : ('none' as const),
        };
        items.push(c, ...captions(cutCaptions(clip.captions, start, stop), t));
        if (clip.heading)
            items.push({
                ...item('Titles', t, undefined, clip.heading),
                length: Math.min(3.6, c.length),
                y: 62,
                enter: 'slide',
            });
        t = frame(end(c));
    }
    if (cut.title)
        items.push({ ...item('Titles', 0, undefined, cut.title), length: Math.min(2.8, t), y: 14 });
    return check({
        ...p,
        items,
        links: [...p.links, ...p.media.map((m) => ({ from: m.id, to: 'cut' }))],
        format: cut.format,
        name: cut.title || 'Quick edit',
    });
}
export function brief(p: Project, id: string) {
    const node = p.cards.find((n) => n.id === id && n.type === 'plan');
    if (!node) throw Error('Select a video plan on the canvas.');
    const inputs = new Set<string>();
    function include(next: string) {
        if (inputs.has(next)) return;
        inputs.add(next);
        for (const edge of p.links) if (edge.to === next) include(edge.from);
    }
    include(id);
    const prompt = p.cards
        .filter((n) => inputs.has(n.id) && n.type === 'prompt')
        .map((n) => n.body)
        .concat(node.body)
        .filter((x) => x.trim())
        .join('\n\n');
    const files = p.media.filter((a) => inputs.has(a.id)).map((a) => a.file);
    if (!files.length && !prompt.trim()) throw Error('Connect a reference or write a brief first.');
    return {
        name: p.name,
        prompt,
        files,
        mode: files.some((f) => f.type.startsWith('video/'))
            ? 'FOOTAGE'
            : files.some((f) => f.type.startsWith('image/'))
              ? 'IMAGES'
              : files.length
                ? 'VOICE'
                : 'IDEA',
    } as const;
}
