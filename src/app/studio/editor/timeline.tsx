import { useEffect, useRef, useState } from 'react';
import {
    Captions,
    Type,
    Layers,
    Video,
    Mic,
    AudioLines,
    Lock,
    Unlock,
    VolumeX,
    Volume2,
    Eye,
    EyeOff,
    BetweenHorizontalStart,
    Scissors,
    Copy,
    Trash2,
    Magnet,
    ZoomIn,
    ZoomOut,
    Maximize2,
    Undo2,
    Redo2,
    ChevronsLeft,
    ChevronsRight,
    Repeat2,
    X,
} from 'lucide-react';
import {
    type Item,
    type Project,
    type Asset,
    type Lane,
    adjust,
    cutRange,
    duration,
    frame,
    end,
    lanes,
    limit,
    titleOf,
    toggle,
    tc,
    bound,
} from '@/lib/timeline/model';
import { type Controls, drag, mediaType } from './controls';
import { overlap } from '@/lib/timeline/transitions';
import s from './editor.module.css';
import fx from './finishing.module.css';

const icons = [Type, Captions, Layers, Video, Mic, AudioLines];
export function Wave({ asset, clip }: { asset: Asset; clip?: Item }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const ctx = canvas.current?.getContext('2d');
        if (!ctx) return;
        const samples = asset.peaks;
        const from = (clip?.offset || 0) / asset.duration,
            count = clip ? (clip.length * clip.rate) / asset.duration : 1;
        ctx.clearRect(0, 0, 720, 50);
        ctx.fillStyle = '#e4d7ff';
        for (let i = 0; i < 360; i++) {
            const peak =
                samples[
                    Math.min(samples.length - 1, Math.floor((from + (count * i) / 360) * samples.length))
                ] || 0;
            const h = Math.max(1, Math.sqrt(peak) * 48 * (clip?.volume ?? 1));
            ctx.fillRect(i * 2, 25 - h / 2, 1.5, h);
        }
    }, [asset, clip]);
    return <canvas className={s.wave} width={720} height={50} ref={canvas} aria-hidden />;
}
export function Timeline({ ctl, undo, redo }: { ctl: Controls; undo?: () => void; redo?: () => void }) {
    const { p, selected, t, playing, seek, choose, ghost, change, insert } = ctl;
    const { transport } = ctl;
    const { from, to, marked, mark, loop, toggleLoop, speed, shuttle, clear } = transport;
    const scroll = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(780),
        [zoom, setZoom] = useState(1),
        [snap, setSnap] = useState(true);
    const [stretch, setStretch] = useState(0);
    const total = duration(p),
        windowSeconds = Math.max(10, total + Math.min(2, total * 0.03));
    const px = (width * zoom) / (stretch || windowSeconds);
    const seconds = Math.min(301, Math.max(windowSeconds, stretch));
    const tick = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((x) => x * px > 56) || 120;
    useEffect(() => {
        const el = scroll.current!;
        const resize = new ResizeObserver(() =>
            setWidth(Math.max(120, el.clientWidth - el.querySelector('aside')!.offsetWidth - 18)),
        );
        resize.observe(el);
        return () => resize.disconnect();
    }, []);
    useEffect(() => {
        const el = scroll.current!;
        if (playing && (t * px > el.scrollLeft + width || t * px < el.scrollLeft))
            el.scrollLeft = Math.max(0, t * px - 30);
    }, [playing, t, width, px]);
    function scrub(e: React.PointerEvent<HTMLElement>) {
        const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
        seek(frame(x / px));
        drag(
            e,
            (dx) => seek(frame((x + dx) / px)),
            () => {},
        );
    }
    function move(e: React.PointerEvent<HTMLElement>, clip: Item, action: 'left' | 'right' | 'move') {
        e.stopPropagation();
        choose(clip.id);
        seek(bound(t, clip.start, end(clip) - 1 / 30));
        if (p.locked.includes(clip.lane)) return;
        setStretch(windowSeconds);
        const asset = p.media.find((m) => m.id === clip.asset);
        const stops = [
            0,
            t,
            ...(marked ? [from, to] : []),
            ...p.items.flatMap((c) => (c === clip ? [] : [c.start, end(c)])),
        ];
        let next = p;
        drag(
            e,
            (dx) => {
                let delta = dx / px,
                    best = 7 / px,
                    extra = 0;
                if (snap && Math.abs(dx) > 2)
                    for (const pos of action === 'move'
                        ? [clip.start, end(clip)]
                        : [action === 'right' ? end(clip) : clip.start]) {
                        for (const b of stops) {
                            const diff = b - (pos + delta);
                            if (Math.abs(diff) < best) {
                                extra = diff;
                                best = Math.abs(diff);
                            }
                        }
                    }
                delta += extra;
                const adjusted = adjust(clip, action, delta, asset);
                next = { ...p, items: p.items.map((c) => (c.id === clip.id ? adjusted : c)) };
                ghost(next);
            },
            (cancel) => {
                setStretch(0);
                ghost(p);
                if (!cancel && next !== p) {
                    change(next, clip.id);
                    const c = next.items.find((c) => c.id === clip.id)!;
                    seek(action === 'right' ? end(c) - 1 / 30 : c.start);
                }
            },
        );
    }
    function toggleTrack(k: 'locked' | 'hidden', lane: Lane) {
        change({ ...p, [k]: toggle(p[k], lane) });
    }
    function drop(e: React.DragEvent, lane: Lane) {
        e.preventDefault();
        e.stopPropagation();
        const m = p.media.find((a) => a.id === e.dataTransfer.getData(mediaType));
        if (m) insert(m, lane, frame((e.clientX - e.currentTarget.getBoundingClientRect().left) / px));
    }
    function magnify(n: number) {
        const z = bound(n, 1, 20);
        setZoom(z);
        requestAnimationFrame(() => {
            scroll.current!.scrollLeft = Math.max(0, (t * px * z) / zoom - width * 0.4);
        });
    }
    function ripple(a: number, b: number) {
        try {
            if (change(cutRange(p, a, b), '')) {
                clear();
                seek(a);
            }
        } catch (e) {
            ctl.notice((e as Error).message);
        }
    }
    const locked = !selected || p.locked.includes(selected.lane);
    return (
        <section className={s.timeline} aria-label="Multitrack timeline">
            <div className={s.tools + ' ' + fx.toolbar}>
                <button onClick={undo} disabled={!undo} title="Undo (⌘Z)" aria-label="Undo">
                    <Undo2 />
                </button>
                <button onClick={redo} disabled={!redo} title="Redo (⇧⌘Z)" aria-label="Redo">
                    <Redo2 />
                </button>
                <i />
                <button
                    disabled={locked}
                    onClick={ctl.split}
                    title="Split at playhead (S)"
                    aria-label="Split"
                >
                    <Scissors />
                </button>
                <button
                    disabled={locked}
                    onClick={ctl.duplicate}
                    title="Duplicate (⌘D)"
                    aria-label="Duplicate"
                >
                    <Copy />
                </button>
                <button
                    disabled={locked}
                    onClick={ctl.remove}
                    title="Delete clip (⌫)"
                    aria-label="Delete clip"
                >
                    <Trash2 />
                </button>
                <i />
                <button
                    disabled={locked || !!p.locked.length}
                    aria-label="Ripple delete"
                    title="Remove this time on all tracks and close the gap"
                    onClick={() => selected && ripple(selected.start, end(selected))}
                >
                    <BetweenHorizontalStart />
                </button>
                <button
                    aria-pressed={snap}
                    onClick={() => setSnap(!snap)}
                    title="Snap to nearby cuts"
                    aria-label="Snap"
                >
                    <Magnet />
                </button>
                <i />
                <button
                    disabled={!total}
                    onClick={() => mark('from')}
                    title="Mark in (I)"
                    aria-label="Mark in"
                >
                    In
                </button>
                <button
                    disabled={!total}
                    onClick={() => mark('to')}
                    title="Mark out (O)"
                    aria-label="Mark out"
                >
                    Out
                </button>
                <button
                    disabled={!total}
                    onClick={toggleLoop}
                    title="Loop range or whole edit (Shift + L)"
                    aria-pressed={loop}
                    aria-label="Loop playback"
                >
                    <Repeat2 />
                </button>
                {marked && (
                    <>
                        <button
                            disabled={!!p.locked.length}
                            onClick={() => ripple(from, to)}
                            title="Remove the marked range on all tracks and close the gap"
                            aria-label="Cut marked range"
                        >
                            <Scissors /> Cut range
                        </button>
                        <button title="Clear range (Alt + X)" onClick={clear} aria-label="Clear range">
                            <X />
                        </button>
                    </>
                )}
                <i />
                <button
                    disabled={!total}
                    title="Shuttle backward (J) · silent"
                    aria-label="Shuttle backward"
                    aria-pressed={playing && speed < 0}
                    onClick={() => shuttle(-1)}
                >
                    <ChevronsLeft />
                </button>
                <button
                    disabled={!total}
                    className={fx.rate}
                    title="Pause (K)"
                    aria-label="Stop shuttle"
                    onClick={() => seek(t)}
                >
                    {speed}×
                </button>
                <button
                    disabled={!total}
                    title="Shuttle forward (L)"
                    aria-label="Shuttle forward"
                    aria-pressed={playing && speed > 0}
                    onClick={() => shuttle(1)}
                >
                    <ChevronsRight />
                </button>
                <span className={s.grow} />
                <small>
                    {marked ? tc(from) + ' – ' + tc(to) : p.items.length + ' clips · ' + tc(total)}
                </small>
                <button onClick={() => magnify(zoom / 1.5)} aria-label="Zoom out">
                    <ZoomOut />
                </button>
                <input
                    type="range"
                    aria-label="Timeline zoom"
                    min={1}
                    max={20}
                    step={0.1}
                    value={zoom}
                    onChange={(e) => magnify(e.target.valueAsNumber)}
                />
                <button onClick={() => magnify(zoom * 1.5)} aria-label="Zoom in">
                    <ZoomIn />
                </button>
                <button onClick={() => magnify(1)} title="Fit timeline" aria-label="Fit timeline">
                    <Maximize2 />
                </button>
            </div>
            <div className={s.scroll} ref={scroll}>
                <div
                    className={s.lanes}
                    style={{ '--ruler': Math.ceil(seconds * px) + 14 + 'px' } as React.CSSProperties}
                >
                    <aside className={s.time}>{tc(t)}</aside>
                    <div
                        className={s.ruler}
                        onPointerDown={scrub}
                        style={{ backgroundSize: (tick * px) / 5 + 'px 5px' }}
                    >
                        {Array.from({ length: Math.ceil(seconds / tick) }, (_, i) => (
                            <span style={{ left: tick * px * i }} key={i}>
                                {tick < 1 ? (tick * i).toFixed(1) + 's' : tc(tick * i).slice(0, 5)}
                            </span>
                        ))}
                        {marked && (
                            <div
                                className={fx.range}
                                aria-label="Marked range"
                                style={{ left: from * px, width: (to - from) * px }}
                            />
                        )}
                        <b style={{ left: t * px }} />
                    </div>
                    {lanes.map((lane, i) => {
                        const Icon = icons[i],
                            on = !p.hidden.includes(lane),
                            locked = p.locked.includes(lane);
                        const Show = i > 3 ? (on ? Volume2 : VolumeX) : on ? Eye : EyeOff;
                        const placed: number[] = [];
                        const items = p.items
                            .filter((c) => c.lane === lane)
                            .sort((a, b) => a.start - b.start)
                            .map((c) => {
                                let row = placed.findIndex((x) => x <= c.start + 0.0001);
                                if (row < 0) row = placed.length;
                                placed[row] = end(c);
                                const m = p.media.find((a) => a.id === c.asset),
                                    label = titleOf(p, c),
                                    len = px * c.length;
                                const audioOnly = lane === 'Voice' || lane === 'Audio';
                                const count = Math.min(35, Math.ceil(len / 80));
                                const join = c.transition && overlap(p, c);
                                return (
                                    <div
                                        className={s.clip}
                                        key={c.id}
                                        data-current={selected === c}
                                        data-muted={!on}
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                choose(c.id);
                                                seek(c.start);
                                            }
                                        }}
                                        aria-label={'Select ' + lane + ' · ' + label}
                                        title={label + ' · ' + tc(c.length)}
                                        onPointerDown={(e) => move(e, c, 'move')}
                                        style={{
                                            left: c.start * px,
                                            width: Math.max(4, len),
                                            top: 'calc(' + row + ' * var(--lane) + 3px)',
                                        }}
                                    >
                                        {m && !audioOnly && (
                                            <div className={s.reel}>
                                                {Array.from({ length: count }, (_, j) => {
                                                    const n = Math.floor(
                                                        ((c.offset +
                                                            (c.length * c.rate * (j + 0.5)) / count) *
                                                            m.thumbs.length) /
                                                            m.duration,
                                                    );
                                                    return (
                                                        <i
                                                            key={j}
                                                            style={{
                                                                backgroundImage:
                                                                    'url(' +
                                                                    (m.kind === 'image'
                                                                        ? m.url
                                                                        : m.thumbs[
                                                                              Math.min(
                                                                                  n,
                                                                                  m.thumbs.length - 1,
                                                                              )
                                                                          ]) +
                                                                    ')',
                                                            }}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        )}
                                        {m?.audio && !!c.volume && <Wave asset={m} clip={c} />}
                                        {join && join.length > 0 && (
                                            <div
                                                className={fx.join}
                                                title={c.transition}
                                                style={{ width: join.length * px }}
                                            />
                                        )}
                                        <strong>{label}</strong>
                                        {!audioOnly &&
                                            c.keyframes?.map((key) => (
                                                <div
                                                    className={fx.diamond}
                                                    key={key.at}
                                                    style={{
                                                        left: bound(
                                                            key.at * px,
                                                            Math.min(14, len / 2),
                                                            len - 14,
                                                        ),
                                                    }}
                                                    title={'Keyframe ' + tc(key.at)}
                                                    onPointerDown={(e) => {
                                                        e.stopPropagation();
                                                        choose(c.id);
                                                        seek(
                                                            Math.min(c.start + key.at, end(c) - 1 / 30),
                                                        );
                                                    }}
                                                />
                                            ))}
                                        {selected === c && !locked && (
                                            <>
                                                <span
                                                    aria-label="Trim left"
                                                    onPointerDown={(e) => move(e, c, 'left')}
                                                />
                                                <span
                                                    aria-label="Trim right"
                                                    onPointerDown={(e) => move(e, c, 'right')}
                                                />
                                            </>
                                        )}
                                    </div>
                                );
                            });
                        return (
                            <div key={lane} className={s.track} data-lane={lane}>
                                <aside>
                                    <Icon />
                                    <span>{lane}</span>
                                    <button
                                        title={locked ? 'Unlock' : 'Lock'}
                                        aria-label={'Lock ' + lane}
                                        aria-pressed={locked}
                                        onClick={() => toggleTrack('locked', lane)}
                                    >
                                        {locked ? <Lock /> : <Unlock />}
                                    </button>
                                    <button
                                        aria-label={'Toggle ' + lane}
                                        aria-pressed={!on}
                                        onClick={() => toggleTrack('hidden', lane)}
                                    >
                                        <Show />
                                    </button>
                                </aside>
                                <div
                                    className={s.lane}
                                    data-locked={locked}
                                    style={{
                                        height: 'calc(' + Math.max(1, placed.length) + ' * var(--lane))',
                                    }}
                                    onDragOver={(e) => e.preventDefault()}
                                    onDrop={(e) => drop(e, lane)}
                                    onPointerDown={scrub}
                                >
                                    {items}
                                    {marked && (
                                        <div
                                            className={fx.highlight}
                                            style={{ left: from * px, width: (to - from) * px }}
                                        />
                                    )}
                                    <b className={s.needle} style={{ left: Math.min(limit, t) * px }} />
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </section>
    );
}
