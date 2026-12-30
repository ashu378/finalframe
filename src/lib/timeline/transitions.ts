import { type Item, type Project, type Transition, bound, end, fps, frame } from './model';

export function neighbours(p: Project, c: Item) {
    const lane = p.items.filter((item) => item.lane === c.lane).sort((a, b) => a.start - b.start);
    const index = lane.findIndex((item) => item.id === c.id);
    return { before: lane[index - 1], after: lane[index + 1] };
}

// Transitions use actual overlapping samples. Reserve at least one frame
// between neighbouring transitions so a third shot never enters the blend.
export function overlap(p: Project, c: Item) {
    const { before, after } = neighbours(p, c);
    if (!before || before.start >= c.start || end(before) < c.start - 1e-6) return;
    const earlier = neighbours(p, before).before;
    const max = frame(
        Math.min(
            end(before) - Math.max(before.start, earlier ? end(earlier) : 0),
            Math.min(end(c), after?.start ?? Infinity) - c.start,
        ) -
            1 / fps,
    );
    const length = frame(end(before) - c.start);
    if (max < 1 / fps || length > max) return;
    return { before, length, max };
}
export function setTransition(p: Project, c: Item, transition?: Transition, seconds = 0.5) {
    const join = overlap(p, c);
    if (p.locked.includes(c.lane)) throw Error('Unlock the track first.');
    if (!join && transition) throw Error('Place this clip directly after another clip on its track.');
    const length = transition && join ? bound(frame(seconds), 1 / fps, join.max) : 0;
    const shift = (join?.length ?? 0) - length;
    return {
        ...p,
        items: p.items.map((item) => {
            if (item.lane !== c.lane || item.start < c.start) return item;
            const start = frame(item.start + shift);
            return item.id === c.id ? { ...item, start, transition } : { ...item, start };
        }),
    };
}

export function transitionMix(p: Project) {
    const levels = new Map<string, { up?: number; down?: number }>();
    for (const item of p.items) {
        if (!item.transition) continue;
        const join = overlap(p, item);
        if (!join?.length) continue;
        levels.set(item.id, { ...levels.get(item.id), up: join.length });
        levels.set(join.before.id, { ...levels.get(join.before.id), down: join.length });
    }
    return (c: Item, local: number) => {
        const level = levels.get(c.id);
        if (!level) return 1;
        return bound(
            Math.min(level.up ? local / level.up : 1, level.down ? (c.length - local) / level.down : 1),
            0,
            1,
        );
    };
}

export function swapClips(p: Project, a: Item, b: Item) {
    if (p.locked.includes(a.lane) || a.lane !== b.lane || end(a) > b.start + 1e-6)
        throw Error('Use two non-overlapping clips on an unlocked track.');
    const { before } = neighbours(p, a);
    const { after } = neighbours(p, b);
    if ((before && end(before) > a.start + 1e-6) || (after && end(b) > after.start + 1e-6))
        throw Error('Separate overlapping clips before changing their order.');
    return {
        ...p,
        items: p.items.map((c) => {
            if (c.id === a.id) return { ...c, start: frame(end(b) - a.length) };
            if (c.id === b.id) return { ...c, start: a.start };
            return c;
        }),
    };
}
