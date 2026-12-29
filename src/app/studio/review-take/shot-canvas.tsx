'use client';
import { useEffect, useEffectEvent, useRef, useState, useMemo } from 'react';
import {
    ArrowRight,
    ChevronLeft,
    ChevronRight,
    Copy,
    Scissors,
    Play,
    Pause,
    Trash2,
    Volume2,
    VolumeX,
    Undo2,
    Redo2,
    GitBranch,
    Download,
    RotateCcw,
} from 'lucide-react';
import { bounds, planAssembly, type SourceClip } from '@/lib/short-films/assembly';
import {
    clock,
    divide,
    removeLine,
    rearrange,
    duration,
    type Cut,
    type History,
} from '@/lib/short-films/cut-board';
import { encodeCut } from '@/lib/short-films/cut-file';
import { paint } from '@/lib/short-films/paint-cut';
import { formats } from '@/lib/short-films/catalog';
import { Cover } from './cover';
import css from './shot-canvas.module.css';

type Change = (edit: Partial<Cut> | 'undo' | 'redo') => boolean;
type Props = {
    history: History;
    library: SourceClip[];
    change: Change;
    busy: boolean;
    versions: Cut[];
    saveVersion: () => void;
    warn: (value: string) => void;
};
let queue = Promise.resolve();
// A single preview decoder at a time. A board with 64 shots must not keep
// 64 video elements or audio streams alive.
function Thumbnail({ file, at }: { file: File; at: number }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        let cancelled = false;
        queue = queue
            .then(async () => {
                if (cancelled) return;
                const [{ openMovie }, { CanvasSink }] = await Promise.all([
                    import('@/lib/short-films/inspect-media'),
                    import('mediabunny'),
                ]);
                if (cancelled) return;
                const movie = openMovie(file);
                try {
                    const track = await movie.getPrimaryVideoTrack();
                    if (!track || cancelled) return;
                    const sink = new CanvasSink(track, { width: 224, height: 126, fit: 'cover' });
                    const frame = await sink.getCanvas((await track.getFirstTimestamp()) + at);
                    if (frame && !cancelled)
                        ref.current?.getContext('2d')?.drawImage(frame.canvas, 0, 0);
                } finally {
                    movie.dispose();
                }
            })
            .catch(() => {
                /* The name, timing and source preview remain available. */
            });
        return () => {
            cancelled = true;
        };
    }, [file, at]);
    return <canvas aria-hidden width={224} height={126} ref={ref} />;
}
export function ShotCanvas({ history, change, busy, library, versions, saveVersion, warn }: Props) {
    const cut = history.now;
    const { clips, format, title, trim } = cut;
    const { parts, fps, frames } = useMemo(() => planAssembly(clips, trim), [clips, trim]);
    const [index, setIndex] = useState(0);
    const active = Math.min(index, clips.length - 1);
    const clip = clips[active],
        part = parts[active];
    const { start, end, file } = part;
    const stage = useRef<HTMLCanvasElement>(null),
        media = useRef<HTMLVideoElement>(null);
    const playing = useRef(false);
    const pendingSeek = useRef(start);
    const [running, setRunning] = useState(false);
    const [position, positionTo] = useState(start);
    const [failure, setFailure] = useState('');
    const [source, setSource] = useState(0);
    const rail = useRef<HTMLDivElement>(null);
    const dragged = useRef<number | null>(null);
    const size = formats[format];
    const at = Math.min(end, Math.max(start, position));
    const canEdit = at - start >= 0.1 && end - at >= 0.1;
    const suggested = clip.scan.breaks.filter((t) => t - start >= 0.25 && end - t >= 0.25);
    function stop() {
        playing.current = false;
        media.current?.pause();
        setRunning(false);
    }
    function scrub(time: number) {
        stop();
        positionTo(time);
        // A scrub can land while the new file is still reading metadata.
        pendingSeek.current = time;
        if (media.current?.readyState) media.current.currentTime = time;
    }
    function select(i: number) {
        stop();
        if (i === active) scrub(start);
        else setIndex(i);
    }
    function modify(next: SourceClip[], selected = active) {
        stop();
        if (change({ clips: next })) setIndex(Math.max(0, Math.min(selected, next.length - 1)));
    }
    function replace(patch: Partial<SourceClip>) {
        modify(clips.map((c, i) => (i === active ? { ...c, ...patch } : c)));
    }
    function split(atTimes: number[]) {
        try {
            modify([
                ...clips.slice(0, active),
                ...divide(clip, trim, atTimes),
                ...clips.slice(active + 1),
            ]);
        } catch {
            warn('Leave a tenth of a second on both sides of a cut.');
        }
    }
    useEffect(() => {
        const card = rail.current?.querySelector<HTMLElement>('[aria-pressed=true]');
        if (card && rail.current) {
            const track = rail.current;
            track.scrollLeft = card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2;
        }
    }, [active, clips.length]);
    // Repaint style changes without replacing the decoder or resetting the playhead.
    const repaint = useEffectEvent(() => {
        const el = media.current;
        const ctx = stage.current?.getContext('2d');
        if (!el || !ctx || el.readyState < 2 || el.seeking) return;
        const local = Math.max(0, el.currentTime - start);
        paint(ctx, el, part, local, title, part.first / fps + local, frames / fps, null);
    });
    useEffect(() => {
        if (media.current) media.current.muted = !!part.muted;
        repaint();
    }, [part, title, format, fps, frames]);
    const partCount = parts.length;
    useEffect(() => {
        const el = media.current!;
        pendingSeek.current = start;
        const url = URL.createObjectURL(file);
        let disposed = false,
            id = 0,
            done = false;
        const fail = () => {
            if (!disposed) {
                stop();
                setFailure('Preview paused. Press Play to retry or open the source MP4.');
            }
        };
        const finish = () => {
            if (done || !playing.current || disposed) return;
            done = true;
            el.pause();
            if (active + 1 < partCount) setIndex(active + 1);
            else {
                stop();
                positionTo(end);
            }
        };
        function draw() {
            if (disposed || el.readyState < 2 || el.seeking) return;
            repaint();
            positionTo(Math.min(end, el.currentTime));
            if (el.currentTime >= end) finish();
        }
        const loop = () => {
            draw();
            if (!disposed && !el.paused) id = requestAnimationFrame(loop);
        };
        el.onloadedmetadata = () => {
            if (!disposed) el.currentTime = pendingSeek.current;
        };
        el.onloadeddata = draw;
        el.onseeked = draw;
        el.ontimeupdate = draw;
        el.onended = finish;
        el.onplay = () => {
            done = false;
            cancelAnimationFrame(id);
            loop();
        };
        el.onerror = fail;
        el.src = url;
        if (playing.current) void el.play().catch(fail);
        return () => {
            disposed = true;
            cancelAnimationFrame(id);
            el.pause();
            el.onplay =
                el.onended =
                el.onseeked =
                el.ontimeupdate =
                el.onloadedmetadata =
                el.onloadeddata =
                el.onerror =
                    null;
            el.removeAttribute('src');
            el.load();
            URL.revokeObjectURL(url);
        };
    }, [file, start, end, active, partCount]);
    useEffect(() => {
        if (busy) stop();
    }, [busy]);
    function play() {
        if (playing.current) {
            stop();
            return;
        }
        setFailure('');
        playing.current = true;
        setRunning(true);
        if (at >= end - 0.03 && active === parts.length - 1 && active > 0) {
            setIndex(0);
            return;
        }
        const el = media.current!;
        if (at >= end - 0.03) el.currentTime = start;
        void el.play().catch(() => {
            if (playing.current && el === media.current && !el.paused) return;
            stop();
        });
    }
    return (
        <section aria-label="Video canvas" className={css.canvas}>
            <div className={css.toolbar}>
                <div className={css.row}>
                    <strong>Video canvas</strong>
                    <button
                        type="button"
                        aria-label="Undo edit"
                        disabled={!history.past.length}
                        onClick={() => {
                            stop();
                            change('undo');
                        }}
                    >
                        <Undo2 />
                    </button>
                    <button
                        type="button"
                        aria-label="Redo edit"
                        disabled={!history.future.length}
                        onClick={() => {
                            stop();
                            change('redo');
                        }}
                    >
                        <Redo2 />
                    </button>
                </div>
                <div className={css.row}>
                    <button
                        type="button"
                        disabled={versions.includes(cut) || versions.length >= 12}
                        onClick={saveVersion}
                    >
                        <GitBranch />
                        Keep version
                    </button>
                    <a
                        download="Final Frame.ffcut"
                        href={
                            'data:application/json;charset=utf-8,' + encodeURIComponent(encodeCut(cut))
                        }
                    >
                        <Download />
                        Save cut
                    </a>
                </div>
            </div>
            <div className={css.versions}>
                {versions.map((v, i) => (
                    <button
                        key={i}
                        type="button"
                        aria-pressed={v === cut}
                        onClick={() => {
                            stop();
                            setIndex(0);
                            change(v);
                        }}
                    >
                        V{i + 1} · {v.title || formats[v.format].name.split(' · ')[0]} ·{' '}
                        {clock(duration(v))}
                    </button>
                ))}
            </div>
            <small>
                Versions stay in this tab. Save a cut to reopen with the original MP4 and caption files.
            </small>
            <div className={css.sequence} ref={rail} aria-label="Connected shots" role="group">
                {parts.map((p, i) => (
                    <div className={css.link} key={i}>
                        <button
                            className={css.node}
                            type="button"
                            draggable={!busy}
                            aria-pressed={i === active}
                            aria-label={'Select shot ' + (i + 1) + ', ' + p.file.name}
                            onDragStart={(e) => {
                                dragged.current = i;
                                e.dataTransfer.setData('text/plain', String(i));
                            }}
                            onDragEnd={() => {
                                dragged.current = null;
                            }}
                            onDragOver={(e) => {
                                if (dragged.current !== null) e.preventDefault();
                            }}
                            onDrop={(e) => {
                                e.preventDefault();
                                const from = dragged.current;
                                dragged.current = null;
                                if (!busy && from !== null && from !== i)
                                    modify(rearrange(clips, from, i), i);
                            }}
                            onClick={() => select(i)}
                        >
                            <Thumbnail
                                file={p.file}
                                at={p.start + Math.min(0.45, (p.end - p.start) / 3)}
                            />
                            <span>
                                {String(i + 1).padStart(2, '0')} · {clock(p.end - p.start)}{' '}
                                {p.muted && ' · M'}
                            </span>
                            <strong>{p.heading || p.file.name}</strong>
                        </button>
                        <ArrowRight aria-hidden />
                    </div>
                ))}
                <div className={css.output}>
                    <strong>MP4</strong>
                    <span>
                        {size.width} × {size.height}
                    </span>
                    <span>0 credits</span>
                </div>
            </div>
            <div className={css.grid}>
                <div className={css.left}>
                    <div className={css.stage}>
                        <video ref={media} playsInline preload="auto" hidden />
                        <canvas
                            ref={stage}
                            width={size.width}
                            height={size.height}
                            aria-label="Current cut preview"
                        />
                    </div>
                    <div className={css.transport}>
                        <button
                            type="button"
                            onClick={play}
                            aria-label={running ? 'Pause cut' : 'Play cut'}
                        >
                            {running ? <Pause /> : <Play />}
                        </button>
                        <input
                            type="range"
                            aria-label="Position in shot"
                            min={start}
                            max={end}
                            step={0.001}
                            value={at}
                            onChange={(e) => scrub(e.target.valueAsNumber)}
                        />
                        <span>
                            {clock(part.first / fps + at - start)} / {clock(frames / fps)}
                        </span>
                    </div>
                    {failure && <p role="alert">{failure}</p>}
                    <div className={css.row}>
                        <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => replace({ cut: { start: at, end } })}
                        >
                            Start here
                        </button>
                        <button type="button" disabled={!canEdit} onClick={() => split([at])}>
                            <Scissors />
                            Split
                        </button>
                        <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => replace({ cut: { start, end: at } })}
                        >
                            End here
                        </button>
                        <button
                            type="button"
                            disabled={!clip.cut}
                            onClick={() => replace({ cut: undefined })}
                        >
                            <RotateCcw />
                            Reset trim
                        </button>
                        <Cover
                            media={media}
                            stop={stop}
                            title={title || clip.heading || ''}
                            format={format}
                        />
                    </div>
                    {suggested.length > 0 && (
                        <button type="button" className={css.auto} onClick={() => split(suggested)}>
                            Split at {suggested.length} suggested scene{' '}
                            {suggested.length === 1 ? 'change' : 'changes'}
                        </button>
                    )}
                </div>
                <div className={css.inspector}>
                    <div className={css.toolbar}>
                        <strong>
                            Shot {active + 1} of {clips.length}
                        </strong>
                        <div className={css.row}>
                            <button
                                type="button"
                                aria-label="Move selected shot earlier"
                                disabled={!active}
                                onClick={() => modify(rearrange(clips, active, active - 1), active - 1)}
                            >
                                <ChevronLeft />
                            </button>
                            <button
                                type="button"
                                aria-label="Move selected shot later"
                                disabled={active === clips.length - 1}
                                onClick={() => modify(rearrange(clips, active, active + 1), active + 1)}
                            >
                                <ChevronRight />
                            </button>
                        </div>
                    </div>
                    <small>
                        {file.name} · {clock(start)} – {clock(end)}
                    </small>
                    <label>
                        Motion title
                        <input
                            type="text"
                            maxLength={56}
                            placeholder="Name or headline"
                            value={clip.heading || ''}
                            onChange={(e) => replace({ heading: e.target.value })}
                        />
                    </label>
                    <label>
                        Entrance
                        <select
                            value={clip.transition || 'cut'}
                            onChange={(e) =>
                                replace({ transition: e.target.value as SourceClip['transition'] })
                            }
                        >
                            <option value="cut">Straight cut</option>
                            <option value="fade">Fade from black</option>
                            <option value="wipe">Lime wipe</option>
                        </select>
                    </label>
                    <div className={css.row}>
                        <button
                            type="button"
                            disabled={!part.scan.hasAudio}
                            onClick={() => replace({ muted: !clip.muted })}
                        >
                            {clip.muted ? <VolumeX /> : <Volume2 />}
                            {clip.muted ? 'Unmute' : 'Mute'}
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                modify(
                                    [
                                        ...clips.slice(0, active + 1),
                                        { ...clip },
                                        ...clips.slice(active + 1),
                                    ],
                                    active + 1,
                                )
                            }
                        >
                            <Copy />
                            Duplicate
                        </button>
                        <button
                            type="button"
                            aria-label="Remove selected shot"
                            disabled={clips.length === 1}
                            onClick={() => modify(clips.filter((_, i) => i !== active))}
                        >
                            <Trash2 />
                        </button>
                    </div>
                    <label>
                        Source media
                        <select value={source} onChange={(e) => setSource(Number(e.target.value))}>
                            {library.map((s, i) => (
                                <option key={i} value={i}>
                                    {s.file.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <div className={css.row}>
                        <button
                            type="button"
                            onClick={() =>
                                modify(
                                    clips.map((c, i) =>
                                        i === active
                                            ? {
                                                  ...library[source],
                                                  heading: c.heading,
                                                  transition: c.transition,
                                                  muted: c.muted,
                                              }
                                            : c,
                                    ),
                                )
                            }
                        >
                            Replace shot
                        </button>
                        <button
                            type="button"
                            onClick={() => modify([...clips, library[source]], clips.length)}
                        >
                            + Add to end
                        </button>
                    </div>
                </div>
            </div>
            {!!part.captions.length && (
                <details className={css.transcript}>
                    <summary>
                        Cut by transcript · {part.captions.length} lines in shot {active + 1}
                    </summary>
                    <small>
                        Choose a line to jump to it. Cut line removes that stretch of picture and sound.
                        Undo brings it back.
                    </small>
                    <div className={css.lines}>
                        {part.captions.map((c, i) => {
                            const from = Math.max(start, c.start + start),
                                to = Math.min(end, c.end + start);
                            return (
                                <div key={i} data-now={at >= from && at < to}>
                                    <button type="button" onClick={() => scrub(from)}>
                                        <span>{clock(part.first / fps + c.start)}</span>
                                        {c.text}
                                    </button>
                                    <button
                                        type="button"
                                        aria-label={'Cut line ' + (i + 1)}
                                        disabled={
                                            clips.length === 1 && from - start < 0.1 && end - to < 0.1
                                        }
                                        onClick={() =>
                                            modify([
                                                ...clips.slice(0, active),
                                                ...removeLine(clip, trim, { start: from, end: to }),
                                                ...clips.slice(active + 1),
                                            ])
                                        }
                                    >
                                        Cut line
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </details>
            )}
        </section>
    );
}
