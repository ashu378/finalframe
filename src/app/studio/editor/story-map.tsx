import { useState, useRef, useEffect, useCallback } from 'react';
import {
    Clapperboard,
    FileText,
    Images,
    Video,
    Plus,
    Minus,
    Network,
    Focus,
    ArrowUpRight,
    Film,
} from 'lucide-react';
import { type Project, bound, tc } from '@/lib/timeline/model';
import { assetFor, selectedLength, outdated } from '@/lib/timeline/story';
import { drag } from './controls';
import s from './story-map.module.css';
const curve = (x: number, y: number, x2: number, y2: number) =>
    'M' +
    x +
    ' ' +
    y +
    ' C' +
    (x + (x2 - x) * 0.63) +
    ' ' +
    y +
    ' ' +
    (x2 - (x2 - x) * 0.63) +
    ' ' +
    y2 +
    ' ' +
    x2 +
    ' ' +
    y2;
export function StoryMap({
    p,
    scene,
    files,
    timeline,
}: {
    p: Project;
    scene: (id?: string) => void;
    files: () => void;
    timeline: () => void;
}) {
    const wrap = useRef<HTMLDivElement>(null);
    const [v, move] = useState({ x: 0, y: 0, k: 1 });
    const [focus, mark] = useState('');
    const st = p.story!,
        list = st.shots;
    const height = Math.max(320, list.length * 164 - 16),
        half = height / 2;
    const count = list.filter((x) => selectedLength(p, x) > 0 && !x.pending).length;
    const seconds = list.reduce((t, x) => t + selectedLength(p, x), 0);
    const fit = useCallback(() => {
        const el = wrap.current!;
        const k = bound(
            Math.min((el.clientWidth - 45) / 1220, (el.clientHeight - 145) / height),
            el.clientWidth < 720 ? 0.64 : 0.59,
            1.25,
        );
        move({
            k,
            x: Math.max(16, (el.clientWidth - k * 1220) / 2),
            y: Math.max(68, (el.clientHeight - height * k) / 2),
        });
    }, [height]);
    useEffect(() => {
        const r = new ResizeObserver(fit);
        r.observe(wrap.current!);
        return () => r.disconnect();
    }, [fit]);
    function zoom(
        factor: number,
        x = wrap.current!.clientWidth / 2,
        y = wrap.current!.clientHeight / 2,
    ) {
        move((old) => {
            const k = bound(old.k * factor, 0.18, 2.25);
            return { k, x: x - ((x - old.x) * k) / old.k, y: y - ((y - old.y) * k) / old.k };
        });
    }
    const base = assetFor(p, list[0]?.image[0]);
    return (
        <section
            ref={wrap}
            className={s.map}
            aria-label="Connected story canvas"
            style={{
                backgroundSize: 23 * v.k + 'px ' + 23 * v.k + 'px',
                backgroundPosition: v.x + 'px ' + v.y + 'px',
            }}
            onWheel={(e) => {
                const r = wrap.current!.getBoundingClientRect();
                zoom(Math.exp(-e.deltaY * 0.00135), e.clientX - r.left, e.clientY - r.top);
            }}
            onPointerDown={(e) => {
                if (e.target === e.currentTarget)
                    drag(
                        e,
                        (dx, dy) => move({ ...v, x: v.x + dx, y: v.y + dy }),
                        () => {},
                    );
            }}
        >
            <div
                className={s.world}
                style={{ transform: 'translate(' + v.x + 'px,' + v.y + 'px) scale(' + v.k + ')' }}
            >
                <svg className={s.wires} aria-hidden="true">
                    {list.map((q, i) => {
                        const y = height / 2 - (list.length - 1) * 82 + i * 164;
                        return (
                            <g key={q.id} opacity={focus && focus !== q.id ? 0.2 : 1}>
                                <path d={curve(228, half, 345, y)} stroke="#b9a1ef" />
                                <path d={curve(567, y, 667, y)} stroke="#f2bf74" />
                                <path
                                    d={curve(889, y, 1000, half)}
                                    stroke={selectedLength(p, q) ? '#90c9ab' : '#707682'}
                                    strokeDasharray={selectedLength(p, q) ? undefined : '5 7'}
                                />
                            </g>
                        );
                    })}
                </svg>
                <button className={s.root} style={{ top: half - 112 }} onClick={() => scene()}>
                    <strong>
                        <FileText />
                        Script <ArrowUpRight />
                    </strong>
                    <b>{p.name === 'Untitled edit' ? 'Story outline' : p.name}</b>
                    <p>{list.map((v) => v.text).join(' ')}</p>
                    <small>{list.length} scenes · Edit script</small>
                </button>
                {list.map((q, i) => {
                    const image = assetFor(p, q.image[0]),
                        take = q.video[0],
                        m = assetFor(p, take);
                    const still =
                        m?.thumbs[
                            Math.min(
                                m.thumbs.length - 1,
                                Math.floor(
                                    (((take?.offset || 0) + q.seconds / 2) / m.duration) *
                                        m.thumbs.length,
                                ),
                            )
                        ];
                    const y = half - (list.length - 1) * 82 + i * 164;
                    return (
                        <div
                            key={q.id}
                            onPointerEnter={() => mark(q.id)}
                            onPointerLeave={() => mark('')}
                        >
                            {(['image', 'video'] as const).map((kind) => {
                                const img = kind === 'image';
                                const url = img ? image?.url : still;
                                const stale = outdated(p, q, kind);
                                return (
                                    <button
                                        key={kind}
                                        onClick={() => scene(q.id)}
                                        className={s.node}
                                        style={{ top: y - 73, left: img ? 345 : 667 }}
                                        data-kind={kind}
                                        data-focus={focus === q.id}
                                    >
                                        <strong>
                                            {img ? <Images /> : <Video />}
                                            {img ? 'Image' : 'Clip'} {String(i + 1).padStart(2, '0')}{' '}
                                            <small>
                                                {q.pending?.kind === kind
                                                    ? 'Queued'
                                                    : stale
                                                      ? 'Review'
                                                      : img
                                                        ? image
                                                            ? q.image.length +
                                                              ' take' +
                                                              (q.image.length === 1 ? '' : 's')
                                                            : ''
                                                        : (selectedLength(p, q) || q.seconds).toFixed(
                                                              1,
                                                          ) + 's'}
                                            </small>
                                        </strong>
                                        <span
                                            style={
                                                url ? { backgroundImage: 'url(' + url + ')' } : undefined
                                            }
                                        >
                                            {!url &&
                                                (img ? 'Choose or generate an image' : 'Add a take')}
                                        </span>
                                        <p>{q.text || 'Edit scene ' + (i + 1)}</p>
                                    </button>
                                );
                            })}
                        </div>
                    );
                })}
                <button className={s.out} style={{ top: half - 109 }} onClick={() => scene()}>
                    <strong>
                        <Clapperboard />
                        Assembly <ArrowUpRight />
                    </strong>
                    <span style={base ? { backgroundImage: 'url(' + base.url + ')' } : undefined}>
                        {!base && <Film />}
                    </span>
                    <p>
                        {count} of {list.length} ready · {tc(seconds)}
                    </p>
                    <small>
                        {count === list.length ? 'Review and assemble' : 'Complete your scenes'}
                    </small>
                </button>
            </div>
            <div className={s.left}>
                <button onClick={files}>
                    <Network />
                    Free canvas
                </button>
                <button onClick={() => scene()}>Edit scenes</button>
            </div>
            <div className={s.right}>
                <button aria-label="Zoom out" onClick={() => zoom(0.8)}>
                    <Minus />
                </button>
                <button aria-label="Fit scene map" onClick={fit}>
                    <Focus />
                    {Math.round(v.k * 100)}%
                </button>
                <button aria-label="Zoom in" onClick={() => zoom(1.2)}>
                    <Plus />
                </button>
            </div>
            <div className={s.bottom}>
                <span>Drag to pan · Select any card to edit</span>
                <button onClick={timeline}>
                    <Clapperboard />
                    Timeline
                </button>
            </div>
        </section>
    );
}
