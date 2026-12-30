import { useRef, useState, useEffect } from 'react';
import {
    ArrowUpRight,
    Clapperboard,
    FileText,
    Film,
    Focus,
    ImagePlus,
    MousePointer2,
    Move,
    Plus,
    Minus,
    Sparkles,
    Trash2,
    Download,
    GripHorizontal,
    X,
    Music,
    Video,
    Image as Picture,
} from 'lucide-react';
import {
    type Project,
    type Card,
    type Point,
    bound,
    vacant,
    attach,
    tc,
    duration,
    uid,
} from '@/lib/timeline/model';
import { drag, type Controls } from './controls';
import { Wave } from './timeline';
import s from './editor.module.css';

const ports = (a: Point, b: Point) => {
    const bend = Math.max(56, Math.abs(b.x - a.x) / 2);
    return (
        'M' +
        a.x +
        ' ' +
        a.y +
        ' C' +
        (a.x + bend) +
        ' ' +
        a.y +
        ' ' +
        (b.x - bend) +
        ' ' +
        b.y +
        ' ' +
        b.x +
        ' ' +
        b.y
    );
};
const colors = {
    prompt: '#c6afff',
    source: '#f2bd72',
    plan: '#60dbc8',
    edit: '#fb91ac',
    output: '#c9f451',
};
export function Board({
    ctl,
    design,
    scenes,
    upload,
    openEdit,
    exportFilm,
    plan,
    still,
}: {
    still?: string;
    scenes: (id?: string) => void;
    design: (file?: File) => void;
    ctl: Controls;
    upload: () => void;
    openEdit: () => void;
    exportFilm: () => void;
    plan: (id: string) => void;
}) {
    const { p, change, ghost, notice, t } = ctl;
    const host = useRef<HTMLDivElement>(null);
    const [view, setView] = useState({ x: 0, y: 0, k: 1 });
    const [wire, wireFrom] = useState(''),
        [cursor, aim] = useState<Point>();
    const [highlight, select] = useState('');
    function fit() {
        const el = host.current!;
        const left = Math.min(...p.cards.map((c) => c.x)),
            top = Math.min(...p.cards.map((c) => c.y));
        const w = Math.max(...p.cards.map((c) => c.x)) - left + 238,
            h = Math.max(...p.cards.map((c) => c.y)) - top + 212;
        const k = bound(Math.min((el.clientWidth - 52) / w, (el.clientHeight - 120) / h), 0.66, 1.15);
        setView({
            k,
            x: Math.max(20, (el.clientWidth - w * k) / 2) - left * k,
            y: Math.max(56, (el.clientHeight - h * k) / 2 - 8) - top * k,
        });
    }
    useEffect(() => {
        const id = requestAnimationFrame(() => {
            fit();
            if (!highlight) return;
            const node = p.cards.find((c) => c.id === highlight);
            if (node)
                setView((v) => {
                    const width = host.current?.clientWidth ?? 0,
                        height = host.current?.clientHeight ?? 0;
                    const left = node.x * v.k + v.x,
                        top = node.y * v.k + v.y;
                    const x =
                        left < 14 || left + 238 * v.k > width - 14
                            ? (width - 238 * v.k) / 2 - node.x * v.k
                            : v.x;
                    const y =
                        top < 47 || top + 212 * v.k > height - 68
                            ? (height - 212 * v.k) / 2 - node.y * v.k
                            : v.y;
                    return { ...v, x, y };
                });
        });
        return () => cancelAnimationFrame(id);
        // Keep the user's pan while they move cards.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [p.id, p.cards.length]);
    function zoom(
        factor: number,
        x = host.current!.clientWidth / 2,
        y = host.current!.clientHeight / 2,
    ) {
        setView((v) => {
            const k = bound(v.k * factor, 0.18, 2.5);
            return { x: x - ((x - v.x) * k) / v.k, y: y - ((y - v.y) * k) / v.k, k };
        });
    }
    function link(from: string, to: string) {
        try {
            if (p.links.some((e) => e.from === from && e.to === to))
                throw Error('Already connected. Use the media panel for another copy.');
            const next = attach(p, from, to, t);
            if (change(next)) notice(to === 'cut' ? 'Added to the timeline.' : 'Connected.');
        } catch (e) {
            notice((e as Error).message);
        }
        wireFrom('');
        aim(undefined);
    }
    function add(type: 'plan' | 'prompt', from?: Card) {
        const id = uid();
        const node: Card = {
            id,
            type,
            x: from ? from.x + 310 : (host.current!.clientWidth * 0.5 - view.x) / view.k - 114,
            y: from ? from.y + 245 : (host.current!.clientHeight * 0.5 - view.y) / view.k - 90,
            body: '',
        };
        const next = { ...p, cards: [...p.cards, vacant(p.cards, node)] };
        change(from ? attach(next, from.id, id) : next);
        select(id);
    }
    function detach(to: string, from: string) {
        if (to === 'cut') {
            const node = p.cards.find((c) => c.id === from)!;
            if (node.asset && p.items.some((c) => c.asset === node.asset)) {
                notice('Remove the source clips in Timeline to disconnect this media.');
                return;
            }
        }
        change({ ...p, links: p.links.filter((e) => e.to !== to || e.from !== from) });
    }
    function move(e: React.PointerEvent<HTMLElement>, node: Card) {
        e.stopPropagation();
        select(node.id);
        let next = p;
        drag(
            e,
            (dx, dy) => {
                next = {
                    ...p,
                    cards: p.cards.map((c) =>
                        c === node ? { ...c, x: node.x + dx / view.k, y: node.y + dy / view.k } : c,
                    ),
                };
                ghost(next);
            },
            (cancel) => {
                ghost(p);
                if (!cancel && next !== p) change(next);
            },
        );
    }
    const get = (id: string) => p.cards.find((c) => c.id === id);
    const anchor = get(wire);
    const chosen = get(highlight);
    const reference = chosen?.type === 'prompt' || chosen?.type === 'source' ? chosen : undefined;
    const preview = p.items
        .filter((c) => c.asset && c.lane === 'Video')
        .map((c) => p.media.find((m) => m.id === c.asset))
        .find(Boolean);
    const poster = still || preview?.thumbs[0] || preview?.url;
    return (
        <div
            className={s.board}
            ref={host}
            style={{
                backgroundPosition: view.x + 'px ' + view.y + 'px',
                backgroundSize: 24 * view.k + 'px ' + 24 * view.k + 'px',
            }}
            onPointerDown={(e) => {
                if (e.target !== e.currentTarget) return;
                wireFrom('');
                select('');
                drag(
                    e,
                    (dx, dy) => setView({ ...view, x: view.x + dx, y: view.y + dy }),
                    () => {},
                );
            }}
            onWheel={(e) => {
                const rect = host.current!.getBoundingClientRect();
                zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
            }}
        >
            <div className={s.flowMenu}>
                <button onClick={() => scenes()}>
                    <Sparkles />
                    Script to scenes
                </button>
                <button
                    onClick={() =>
                        design(
                            chosen?.asset
                                ? p.media.find((m) => m.id === chosen.asset && m.kind === 'image')?.file
                                : undefined,
                        )
                    }
                >
                    <Picture />
                    Design
                </button>
            </div>
            <div className={s.boardNav}>
                <span>
                    <Move /> Drag to pan
                </span>
                <button onClick={() => zoom(0.82)} aria-label="Zoom out">
                    <Minus />
                </button>
                <button onClick={fit} title="Fit canvas">
                    <Focus />
                    {Math.round(view.k * 100)}%
                </button>
                <button onClick={() => zoom(1.22)} aria-label="Zoom in">
                    <Plus />
                </button>
            </div>
            <div
                className={s.world}
                style={{
                    transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.k + ')',
                }}
            >
                <svg className={s.wires} aria-hidden="true">
                    {p.links.map((e) => {
                        const a = get(e.from),
                            b = get(e.to);
                        if (!a || !b) return null;
                        return (
                            <path
                                key={a.id + b.id}
                                d={ports({ x: a.x + 238, y: a.y + 106 }, { x: b.x, y: b.y + 106 })}
                                stroke={colors[a.type]}
                                opacity={highlight && ![a.id, b.id].includes(highlight) ? 0.24 : 0.78}
                            />
                        );
                    })}
                    {anchor && cursor && (
                        <path
                            d={ports({ x: anchor.x + 238, y: anchor.y + 106 }, cursor)}
                            stroke="white"
                            strokeDasharray="5 5"
                        />
                    )}
                </svg>
                {p.cards.map((n) => {
                    const asset = p.media.find((m) => m.id === n.asset),
                        source = n.type === 'source',
                        edit = n.type === 'edit',
                        out = n.type === 'output',
                        ai = n.type === 'plan';
                    const pic = source ? asset?.thumbs[0] || asset?.url : edit || out ? poster : null;
                    const Icon = edit
                        ? Clapperboard
                        : out
                          ? Download
                          : ai
                            ? Sparkles
                            : !source
                              ? FileText
                              : asset?.kind === 'video'
                                ? Video
                                : asset?.kind === 'audio'
                                  ? Music
                                  : Picture;
                    const label = edit
                        ? 'Video edit'
                        : out
                          ? 'Export'
                          : ai
                            ? 'Video plan'
                            : source
                              ? asset?.file.name
                              : 'Brief';
                    return (
                        <section
                            key={n.id}
                            className={s.card}
                            data-selected={highlight === n.id || wire === n.id}
                            style={
                                { left: n.x, top: n.y, '--tone': colors[n.type] } as React.CSSProperties
                            }
                            onPointerDown={() => select(n.id)}
                        >
                            <header onPointerDown={(e) => move(e, n)}>
                                <Icon />
                                <strong>{label}</strong>
                                <GripHorizontal />
                            </header>
                            {n.type !== 'prompt' && (
                                <button
                                    className={s.port}
                                    data-to={n.id}
                                    aria-label={'Connect to ' + label}
                                    onClick={() =>
                                        wire ? link(wire, n.id) : notice('Choose an output dot first.')
                                    }
                                />
                            )}
                            {!out && !ai && (
                                <button
                                    className={s.port}
                                    data-send
                                    aria-label={'Connect from ' + label}
                                    onPointerDown={(e) => {
                                        e.stopPropagation();
                                        wireFrom(n.id);
                                        let id = '';
                                        drag(
                                            e,
                                            (dx, dy) => {
                                                const r = host.current!.getBoundingClientRect();
                                                aim({
                                                    x: (e.clientX + dx - r.left - view.x) / view.k,
                                                    y: (e.clientY + dy - r.top - view.y) / view.k,
                                                });
                                                id =
                                                    document
                                                        .elementFromPoint(e.clientX + dx, e.clientY + dy)
                                                        ?.closest('[data-to]')
                                                        ?.getAttribute('data-to') || '';
                                            },
                                            (cancel) => {
                                                aim(undefined);
                                                if (cancel) wireFrom('');
                                                else if (id) link(n.id, id);
                                            },
                                        );
                                    }}
                                    onClick={(e) => {
                                        if (!e.detail) wireFrom(n.id);
                                    }}
                                />
                            )}
                            {ai || n.type === 'prompt' ? (
                                <textarea
                                    aria-label={label}
                                    placeholder={
                                        ai
                                            ? 'Describe movement, light and camera…'
                                            : 'What should the viewer see?'
                                    }
                                    maxLength={4000}
                                    value={n.body}
                                    onChange={(e) =>
                                        change({
                                            ...p,
                                            cards: p.cards.map((v) =>
                                                v === n ? { ...v, body: e.target.value } : v,
                                            ),
                                        })
                                    }
                                />
                            ) : (
                                <div
                                    className={s.cardImage}
                                    style={{
                                        backgroundImage:
                                            pic && asset?.kind !== 'audio'
                                                ? 'url(' + pic + ')'
                                                : undefined,
                                    }}
                                >
                                    {asset?.kind === 'audio' ? (
                                        <Wave asset={asset} />
                                    ) : !pic ? (
                                        <Film />
                                    ) : null}
                                    {out && <span>MP4</span>}
                                </div>
                            )}
                            <footer>
                                {ai || n.type === 'prompt' ? (
                                    <>
                                        <button
                                            aria-label={'Delete ' + label}
                                            onClick={() =>
                                                change({
                                                    ...p,
                                                    cards: p.cards.filter((c) => c !== n),
                                                    links: p.links.filter(
                                                        (e) => e.from !== n.id && e.to !== n.id,
                                                    ),
                                                })
                                            }
                                        >
                                            <Trash2 />
                                        </button>
                                        {ai ? (
                                            <>
                                                <button
                                                    title="Build scenes from this plan"
                                                    aria-label="Build linked scenes"
                                                    onClick={() => scenes(n.id)}
                                                >
                                                    <Sparkles />
                                                </button>
                                                <button onClick={() => plan(n.id)}>
                                                    Save & review AI plan <ArrowUpRight />
                                                </button>
                                            </>
                                        ) : (
                                            <button onClick={() => add('plan', n)}>
                                                Add video plan <Plus />
                                            </button>
                                        )}
                                    </>
                                ) : source ? (
                                    <>
                                        <button onClick={() => add('plan', n)}>
                                            <Sparkles /> Video plan
                                        </button>
                                        <button
                                            onClick={() =>
                                                p.items.some((c) => c.asset === n.id)
                                                    ? openEdit()
                                                    : link(n.id, 'cut')
                                            }
                                        >
                                            {p.items.some((c) => c.asset === n.id)
                                                ? 'In timeline'
                                                : 'Add to edit'}{' '}
                                            <ArrowUpRight />
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <small>
                                            {edit ? p.items.length + ' clips' : tc(duration(p))}
                                        </small>
                                        <button onClick={edit ? openEdit : exportFilm}>
                                            {edit ? 'Open timeline' : 'Export video'} <ArrowUpRight />
                                        </button>
                                    </>
                                )}
                            </footer>
                            {highlight === n.id &&
                                p.links
                                    .filter((e) => e.to === n.id && e.to !== 'cut' && e.to !== 'out')
                                    .map((e, i) => (
                                        <button
                                            key={e.from}
                                            className={s.unlink}
                                            style={{ top: 215 + i * 29 }}
                                            onClick={() => detach(e.to, e.from)}
                                        >
                                            <X />{' '}
                                            {get(e.from)?.type === 'prompt'
                                                ? 'Brief'
                                                : p.media.find((m) => m.id === e.from)?.file.name}
                                        </button>
                                    ))}
                        </section>
                    );
                })}
            </div>
            <div className={s.dock}>
                {wire ? (
                    <button
                        onClick={() => {
                            wireFrom('');
                            aim(undefined);
                        }}
                    >
                        Choose an input dot <X />
                    </button>
                ) : (
                    <>
                        <button onClick={() => add('prompt')}>
                            <FileText />
                            Brief
                        </button>
                        <button onClick={upload}>
                            <ImagePlus />
                            Media
                        </button>
                        <button
                            onClick={() => add('plan', reference)}
                            title={
                                reference
                                    ? 'Use the selected card'
                                    : 'Add a blank plan and connect its inputs'
                            }
                        >
                            <Sparkles />
                            {reference ? 'Link plan' : 'New plan'}
                        </button>
                        <button onClick={openEdit}>
                            <Film />
                            Timeline
                        </button>
                    </>
                )}
            </div>
            <div className={s.hint} hidden>
                <MousePointer2 /> Link the dots to pass a brief or media into an edit.
            </div>
        </div>
    );
}
