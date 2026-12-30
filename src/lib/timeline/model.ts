import type { FilmFormat } from '../short-films/catalog';
export const lanes = ['Titles', 'Captions', 'Overlay', 'Video', 'Voice', 'Audio'] as const;
export type Lane = (typeof lanes)[number];
export type Kind = 'video' | 'audio' | 'image' | 'text';
export type Asset = {
    id: string;
    file: File;
    kind: Exclude<Kind, 'text'>;
    width: number;
    height: number;
    duration: number;
    origin: number;
    audio: boolean;
    thumbs: string[];
    peaks: number[];
    url: string;
};
export type Transform = { x: number; y: number; scale: number; rotation: number };
export type MotionPose = Transform & { opacity: number };
export type Ease = 'linear' | 'smooth' | 'hold';
export type Keyframe = MotionPose & { at: number; ease?: Ease; curve?: [number, number] };
export type Transition = 'crossfade' | 'wipe' | 'iris' | 'push';
export type Mask = {
    shape: 'ellipse' | 'rect' | 'diamond';
    width: number;
    height: number;
    x: number;
    y: number;
    invert: boolean;
};
export type Item = Transform & {
    id: string;
    asset?: string;
    lane: Lane;
    text: string;
    start: number;
    length: number;
    offset: number;
    rate: number;
    volume: number;
    fadeIn: number;
    fadeOut: number;
    opacity: number;
    fit: 'fill' | 'fit';
    color: string;
    font: string;
    box: boolean;
    endPose?: Transform & { opacity?: number };
    keyframes?: Keyframe[];
    transition?: Transition;
    mask?: Mask;
    contrast?: number;
    hue?: number;
    blur?: number;
    blend?: 'source-over' | 'screen' | 'multiply' | 'overlay' | 'lighten' | 'difference';
    flipX?: boolean;
    flipY?: boolean;
    brightness: number;
    saturation: number;
    enter: 'none' | 'dissolve' | 'slide' | 'rise' | 'zoom';
    exit: number;
};
export type Point = { x: number; y: number };
export type Card = Point & {
    id: string;
    type: 'prompt' | 'source' | 'edit' | 'output' | 'plan';
    body: string;
    asset?: string;
};
export type Edge = { from: string; to: string };
export type Project = {
    story?: import('./story').Story;
    id: string;
    name: string;
    format: FilmFormat;
    media: Asset[];
    items: Item[];
    hidden: Lane[];
    locked: Lane[];
    cards: Card[];
    links: Edge[];
    background: string;
};
export const uid = () => crypto.randomUUID() as string;
export const bound = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
export const fps = 30;
export const frame = (v: number) => Math.round(v * fps) / fps;
export const end = (c: Item) => c.start + c.length;
export const duration = (p: Project) => Math.max(0, ...p.items.map(end));
export const tc = (n: number) =>
    [Math.floor(n / 60), Math.floor(n % 60), Math.floor((n * fps + 0.0001) % fps)]
        .map((x) => String(x).padStart(2, '0'))
        .join(':');
export const titleOf = (p: Project, c: Item) =>
    c.text || p.media.find((m) => m.id === c.asset)?.file.name || c.lane;
export function blank(): Project {
    return {
        id: uid(),
        name: 'Untitled edit',
        format: 'wide',
        media: [],
        items: [],
        background: '#101115',
        hidden: [],
        locked: [],
        cards: [
            { id: 'brief', type: 'prompt', body: '', x: 70, y: 190 },
            { id: 'cut', type: 'edit', body: '', x: 700, y: 190 },
            { id: 'out', type: 'output', body: '', x: 1020, y: 190 },
        ],
        links: [{ from: 'cut', to: 'out' }],
    };
}
export function item(lane: Lane, start: number, a?: Asset, text = ''): Item {
    const overlay = lane === 'Overlay';
    return {
        id: uid(),
        asset: a?.id,
        lane,
        text,
        start: frame(start),
        length: Math.max(
            1 / fps,
            Math.floor((a && a.kind !== 'image' ? a.duration : 4) * fps + 0.0001) / fps,
        ),
        offset: 0,
        rate: 1,
        volume: overlay ? 0 : 1,
        fadeIn: 0,
        fadeOut: 0,
        opacity: 1,
        fit: 'fit',
        x: overlay ? 74 : 50,
        y: overlay ? 27 : lane === 'Captions' ? 85 : 50,
        scale: overlay ? 40 : 100,
        rotation: 0,
        color: '#ffffff',
        font: 'Arial',
        box: lane === 'Captions',
        brightness: 100,
        saturation: 100,
        enter: 'none',
        exit: 0,
    };
}
export function visible(p: Project, t: number) {
    return p.items
        .filter((c) => !p.hidden.includes(c.lane) && c.start <= t + 1e-7 && end(c) > t + 1e-7)
        .sort((a, b) => lanes.indexOf(b.lane) - lanes.indexOf(a.lane) || a.start - b.start);
}
export function sourceTime(c: Item, t: number) {
    return c.offset + bound(t - c.start, 0, c.length) * c.rate;
}
function values(c: MotionPose): MotionPose {
    const { x, y, rotation, scale, opacity } = c;
    return { x, y, rotation, scale, opacity };
}

// Easing belongs to the arriving key. A split inside a smooth segment keeps
// the relevant part of the original curve on each side of the cut.
function interpolate(next: Keyframe, fraction: number) {
    if (next.ease === 'hold') return fraction >= 1 ? 1 : 0;
    if (next.ease !== 'smooth') return fraction;
    const [a, b] = next.curve ?? [0, 1];
    const smooth = (x: number) => x * x * (3 - 2 * x);
    return (smooth(a + fraction * (b - a)) - smooth(a)) / (smooth(b) - smooth(a));
}
export function pose(c: Item, ratio: number): MotionPose {
    const time = bound(ratio, 0, 1) * c.length;
    let previous: MotionPose = c;
    let start = 0;
    const keys = c.keyframes ?? [];
    for (let i = 0; i <= keys.length; i++) {
        const next =
            keys[i] ??
            (c.endPose && { ...c.endPose, opacity: c.endPose.opacity ?? c.opacity, at: c.length });
        if (!next) break;
        if (next.at > time + 1e-7) {
            const k = interpolate(next, bound((time - start) / (next.at - start), 0, 1));
            const mix = (key: keyof MotionPose) => previous[key] + (next[key] - previous[key]) * k;
            return {
                x: mix('x'),
                y: mix('y'),
                rotation: mix('rotation'),
                scale: mix('scale'),
                opacity: mix('opacity'),
            };
        }
        start = next.at;
        previous = next;
    }
    return values(previous);
}
export function localFrame(c: Item, t: number) {
    return frame(bound(t - c.start, 0, c.length - 1 / fps));
}
export function keyAt(c: Item, at: number, edit: Partial<Keyframe> = {}): Keyframe[] {
    const keys = c.keyframes ?? [];
    const found = keys.find((key) => key.at === at);
    const key = { ...(found ?? pose(c, at / c.length)), ...edit, at };
    return [...keys.filter((k) => k.at !== at), key].sort((a, b) => a.at - b.at);
}
export function editPose(c: Item, t: number, edit: Partial<MotionPose>): Partial<Item> {
    if (!c.keyframes?.length) return edit;
    const at = localFrame(c, t);
    return { keyframes: keyAt(c, at, edit) };
}

function splitKeys(c: Item, at: number, mid: MotionPose): [Keyframe[], Keyframe[]] {
    const keys = c.keyframes!;
    const before = keys.filter((key) => key.at < at);
    const after = keys.filter((key) => key.at > at).map((key) => ({ ...key, at: frame(key.at - at) }));
    const next = keys.find((key) => key.at >= at);
    const cut: Keyframe = { ...next, ...mid, at };
    if (next?.ease === 'smooth' && next.at !== at) {
        const previous = before.at(-1)?.at ?? 0;
        const [a, b] = next.curve ?? [0, 1];
        const middle = a + ((b - a) * (at - previous)) / (next.at - previous);
        cut.curve = [a, middle];
        after[0].curve = [middle, b];
    }
    return [
        [...before, cut],
        [{ ...mid, at: 0 }, ...after],
    ];
}
export function split(c: Item, t: number): [Item, Item] {
    const length = frame(t - c.start);
    if (length < 1 / fps - 1e-6 || length > c.length - 1 / fps + 1e-6)
        throw Error('Place the playhead inside the clip.');
    const mid = pose(c, length / c.length);
    const [before, after] = c.keyframes?.length ? splitKeys(c, length, mid) : [];
    return [
        { ...c, length, fadeOut: 0, exit: 0, keyframes: before, endPose: c.endPose ? mid : undefined },
        {
            ...c,
            ...mid,
            keyframes: after,
            transition: undefined,
            id: uid(),
            length: frame(c.length - length),
            start: frame(c.start + length),
            offset: c.offset + length * c.rate,
            fadeIn: 0,
            enter: 'none',
        },
    ];
}
export const limit = 300;
export function adjust(c: Item, what: 'left' | 'right' | 'move', delta: number, a?: Asset): Item {
    const timed = a && a.kind !== 'image';
    const min = 1 / fps;
    if (what === 'move') return { ...c, start: frame(bound(c.start + delta, 0, limit - c.length)) };
    if (what === 'right') {
        const max = Math.min(limit - c.start, timed ? (a.duration - c.offset) / c.rate : limit);
        const length = frame(bound(c.length + delta, min, Math.floor(max * fps + 0.0001) / fps));
        if (c.keyframes?.length && length < c.length - 1e-6)
            return { ...split(c, c.start + length)[0], fadeOut: c.fadeOut, exit: c.exit };
        return { ...c, length };
    }
    const lower = Math.max(-c.start, timed ? -c.offset / c.rate : -limit);
    const shift = frame(bound(delta, Math.ceil(lower * fps - 0.0001) / fps, c.length - min));
    let adjusted = c;
    if (c.keyframes?.length && shift !== 0)
        adjusted =
            shift > 0
                ? {
                      ...c,
                      ...split(c, c.start + shift)[1],
                      id: c.id,
                      fadeIn: c.fadeIn,
                      enter: c.enter,
                      transition: c.transition,
                  }
                : { ...c, keyframes: c.keyframes.map((k) => ({ ...k, at: frame(k.at - shift) })) };
    return {
        ...adjusted,
        start: frame(c.start + shift),
        length: frame(c.length - shift),
        offset: timed ? Math.max(0, c.offset + shift * c.rate) : 0,
    };
}
export function cutRange(p: Project, from: number, to: number): Project {
    if (p.locked.length) throw Error('Unlock the tracks before cutting across the timeline.');
    const a = frame(from),
        b = frame(to);
    if (a >= b) throw Error('Select at least one frame.');
    const items = p.items.flatMap((c) => {
        if (end(c) <= a + 0.00001) return [c];
        if (c.start >= b - 0.00001) return [{ ...c, start: frame(c.start - b + a) }];
        const before = c.start < a - 0.00001 ? [split(c, a)[0]] : [];
        const after = end(c) > b + 0.00001 ? [{ ...split(c, b)[1], start: a }] : [];
        return [...before, ...after];
    });
    return { ...p, items };
}
export function attach(p: Project, from: string, to: string, at = 0): Project {
    const a = p.cards.find((n) => n.id === from),
        b = p.cards.find((n) => n.id === to);
    if (
        !a ||
        !b ||
        a === b ||
        a.type === 'output' ||
        b.type === 'prompt' ||
        (b.type === 'output') !== (a.type === 'edit') ||
        (b.type === 'source' && a.type !== 'prompt') ||
        a.type === 'plan' ||
        (b.type === 'plan' && a.type !== 'source' && a.type !== 'prompt')
    )
        throw Error(
            'Connect a brief to a reference, a reference to a video plan or timeline, or the timeline to export.',
        );
    if (p.links.some((e) => e.from === from && e.to === to)) return p;
    const links = [...p.links, { from, to }];
    if (b.type !== 'edit') return { ...p, links };
    const asset = p.media.find((m) => m.id === a.asset);
    if (!asset && !a.body.trim()) throw Error('Write a line for the title first.');
    const lane = asset ? (asset.kind === 'audio' ? 'Audio' : 'Video') : 'Titles';
    const start =
        lane === 'Video' ? Math.max(0, ...p.items.filter((c) => c.lane === lane).map(end)) : at;
    if (p.locked.includes(lane)) throw Error('Unlock ' + lane + ' first.');
    const c = item(lane, start, asset, a.body.trim().slice(0, 180));
    return { ...p, links, items: [...p.items, c] };
}
export function check(p: Project) {
    if (
        p.items.length > 480 ||
        p.cards.length > 90 ||
        p.media.length > 48 ||
        p.media.reduce((t, a) => t + a.file.size, 0) +
            (p.story?.shots.reduce(
                (sum, q) =>
                    sum +
                    (q.labelModel?.size || 0) +
                    (q.retouch?.original?.size || 0) +
                    (q.retouch?.mask?.size || 0),
                0,
            ) ?? 0) >
            512 * 1024 ** 2
    )
        throw Error('Use up to 48 files, 512 MB, 90 cards and 480 clips.');
    if (!Number.isFinite(duration(p)) || duration(p) > limit + 0.00001)
        throw Error('Keep the edit inside five minutes. Trim or split a clip first.');
    for (const c of p.items) {
        const a = p.media.find((m) => m.id === c.asset);
        if (
            !Number.isFinite(c.length + c.start + c.offset + c.rate) ||
            c.length < 1 / fps - 0.00001 ||
            c.start < 0 ||
            c.offset < 0 ||
            c.rate <= 0 ||
            (c.asset && !a) ||
            (a && a.kind !== 'image' && c.offset + c.length * c.rate > a.duration + 0.001)
        )
            throw Error('That edit would go outside the source clip.');
    }
    return p;
}
export function toggle<T>(list: T[], key: T) {
    return list.includes(key) ? list.filter((x) => x !== key) : [...list, key];
}
export function vacant(cards: Card[], node: Card): Card {
    let y = node.y;
    while (cards.some((c) => Math.abs(c.x - node.x) < 272 && Math.abs(c.y - y) < 240)) y += 248;
    return { ...node, y };
}
export function putMedia(p: Project, media: Asset[], add: boolean, at = 0) {
    const cards = p.cards.slice();
    for (const m of media)
        cards.push(vacant(cards, { id: m.id, type: 'source', x: 380, y: 60, body: '', asset: m.id }));
    let next: Project = { ...p, media: [...p.media, ...media], cards };
    for (const m of media) {
        if (p.cards.some((n) => n.id === 'brief')) next = attach(next, 'brief', m.id);
        if (add) next = attach(next, m.id, 'cut', at);
    }
    return check(next);
}
export function volumeAt(c: Item, local: number) {
    return (
        c.volume *
        Math.max(
            0,
            Math.min(1, c.fadeIn ? local / c.fadeIn : 1, c.fadeOut ? (c.length - local) / c.fadeOut : 1),
        )
    );
}
