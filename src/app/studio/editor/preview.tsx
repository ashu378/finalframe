import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
    type Project,
    bound,
    duration,
    editPose,
    pose,
    localFrame,
    visible,
    sourceTime,
    volumeAt,
    fps,
} from '@/lib/timeline/model';
import { transitionMix } from '@/lib/timeline/transitions';
import { draw, type Frame } from '@/lib/timeline/paint';
import { formats } from '@/lib/short-films/catalog';
import { drag, type Controls } from './controls';
import css from './editor.module.css';
type Box = { x: number; y: number; w: number; h: number; r: number };

function release(el: HTMLImageElement | HTMLMediaElement) {
    el.onload = el.onerror = null;
    if (el instanceof HTMLMediaElement) {
        el.onseeked = el.onloadeddata = null;
        el.pause();
        el.removeAttribute('src');
        el.load();
    }
}
export function Preview({ ctl, stage }: { ctl: Controls; stage: RefObject<HTMLCanvasElement | null> }) {
    const { p, selected, t, playing, choose, seek, change, ghost, notice } = ctl;
    const size = formats[p.format];
    const { speed } = ctl.transport;
    const blend = useMemo(() => transitionMix(p), [p]);
    const boxes = useRef(new Map<string, Box>());
    const [box, setBox] = useState<Box>();
    const sources = useRef(new Map<string, HTMLMediaElement | HTMLImageElement>());
    const [refresh, reload] = useState(0);
    useEffect(() => {
        const cache = sources.current;
        return () => {
            for (const el of cache.values()) {
                release(el);
            }
            cache.clear();
        };
    }, []);
    useEffect(() => {
        const ctx = stage.current?.getContext('2d');
        if (!ctx) return;
        const cache = sources.current;
        const time = Math.min(Math.floor(t * fps + 1e-6) / fps, Math.max(0, duration(p) - 1 / fps));
        const forward = playing && speed > 0;
        const active = visible(p, time);
        const needed = new Set(active.map((c) => c.id));
        for (const [id, el] of cache) {
            if (
                !needed.has(id) ||
                el.src !== p.media.find((a) => a.id === active.find((c) => c.id === id)?.asset)?.url
            ) {
                release(el);
                cache.delete(id);
            }
        }
        for (const c of active) {
            const m = p.media.find((a) => a.id === c.asset);
            if (!m) continue;
            let el = cache.get(c.id);
            if (!el) {
                const update = () => reload((n) => n + 1);
                if (m.kind === 'image') {
                    el = new Image();
                    el.onload = update;
                } else {
                    const media = document.createElement(m.kind === 'video' ? 'video' : 'audio');
                    if (media instanceof HTMLVideoElement) media.playsInline = true;
                    media.preload = 'auto';
                    media.onseeked = update;
                    media.onloadeddata = update;
                    el = media;
                }
                el.onerror = () =>
                    notice('Cannot preview ' + m.file.name + '. Try H.264 and AAC in an MP4.');
                cache.set(c.id, el);
                el.src = m.url;
            }
            if (el instanceof HTMLMediaElement) {
                el.muted = !c.volume || speed < 0;
                el.volume = volumeAt(c, time - c.start) * blend(c, time - c.start);
                el.playbackRate = forward ? c.rate * speed : c.rate;
                el.preservesPitch = false;
                const when = Math.min(m.duration - 0.001, sourceTime(c, time + 0.5 / fps));
                if (!forward) el.pause();
                if (
                    !el.seeking &&
                    el.readyState >= 1 &&
                    Math.abs(el.currentTime - when) > (forward ? 0.095 : 0.002)
                )
                    el.currentTime = when;
                if (forward && el.paused && !el.ended)
                    void el.play().catch((err) => {
                        if (err.name !== 'AbortError' && cache.has(c.id))
                            notice('Press play to resume playback.');
                    });
            }
        }
        const available = (id: string): Frame | undefined => {
            const el = cache.get(id);
            if (el instanceof HTMLImageElement && el.naturalWidth) return el;
            if (el instanceof HTMLVideoElement && el.readyState >= 2) return el;
        };
        // Keep the last decoded picture while reverse playback seeks.
        if (
            speed < 0 &&
            active.some((c) => {
                const el = cache.get(c.id);
                return el instanceof HTMLVideoElement && el.seeking && el.readyState < 2;
            })
        )
            return;
        boxes.current = draw(ctx, p, time, (c) => available(c.id));
        const handle = requestAnimationFrame(() =>
            setBox(selected ? boxes.current.get(selected.id) : undefined),
        );
        return () => cancelAnimationFrame(handle);
    }, [p, t, playing, selected, stage, refresh, notice, speed, blend]);
    function position(e: React.PointerEvent<HTMLElement>, resize = false) {
        if (playing) return;
        const rect = stage.current!.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * size.width,
            y = ((e.clientY - rect.top) / rect.height) * size.height;
        const key = resize
            ? selected?.id
            : [...boxes.current].reverse().find(([, b]) => {
                  const r = (b.r * Math.PI) / 180,
                      dx = x - b.x,
                      dy = y - b.y;
                  return (
                      Math.abs(dx * Math.cos(r) + dy * Math.sin(r)) <= b.w / 2 &&
                      Math.abs(dy * Math.cos(r) - dx * Math.sin(r)) <= b.h / 2
                  );
              })?.[0];
        if (!key) {
            choose('');
            return;
        }
        const c = p.items.find((v) => v.id === key)!;
        choose(key);
        if (p.locked.includes(c.lane)) return;
        const b = boxes.current.get(key)!;
        let next: Project = p;
        drag(
            e,
            (dx, dy) => {
                const k = bound(1 + (dx * size.width) / rect.width / Math.max(1, b.w / 2), 0.1, 8);
                const translate = (a: { x: number; y: number; scale: number }) =>
                    resize
                        ? { scale: bound(a.scale * k, 5, 400) }
                        : {
                              x: bound(a.x + (dx / rect.width) * 100, -50, 150),
                              y: bound(a.y + (dy / rect.height) * 100, -50, 150),
                          };
                const edit = c.keyframes?.length
                    ? editPose(c, t, translate(pose(c, localFrame(c, t) / c.length)))
                    : {
                          ...translate(c),
                          endPose: c.endPose ? { ...c.endPose, ...translate(c.endPose) } : undefined,
                      };
                next = { ...p, items: p.items.map((v) => (v === c ? { ...c, ...edit } : v)) };
                ghost(next);
            },
            (cancel) => {
                ghost(p);
                if (!cancel && next !== p) change(next, key);
            },
        );
    }
    return (
        <div
            className={css.monitor}
            onDoubleClick={() => {
                if (!document.fullscreenElement) void stage.current?.requestFullscreen?.();
                else void document.exitFullscreen();
            }}
        >
            <div
                className={css.frame}
                style={{
                    aspectRatio: size.width + '/' + size.height,
                    width: 'min(100%, ' + (100 * size.width) / size.height + 'cqh)',
                }}
            >
                <canvas
                    ref={stage}
                    width={size.width}
                    height={size.height}
                    onPointerDown={(e) => position(e)}
                    aria-label="Timeline preview"
                />
                {!playing && box && selected && (
                    <div
                        className={css.bounds}
                        style={{
                            left: ((box.x - box.w / 2) * 100) / size.width + '%',
                            top: ((box.y - box.h / 2) * 100) / size.height + '%',
                            width: (box.w * 100) / size.width + '%',
                            height: (box.h * 100) / size.height + '%',
                            transform: 'rotate(' + box.r + 'deg)',
                        }}
                    >
                        <i />
                        <i />
                        <i />
                        <button aria-label="Resize layer" onPointerDown={(e) => position(e, true)} />
                    </div>
                )}
                {!p.items.length && <div className={css.emptyStage}>Add media to start editing</div>}
                {playing && (
                    <button className={css.stop} aria-label="Pause preview" onClick={() => seek(t)} />
                )}
            </div>
        </div>
    );
}
