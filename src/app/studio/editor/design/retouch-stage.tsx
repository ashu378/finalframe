import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
    Brush,
    Eraser,
    Eye,
    Hand,
    Lasso,
    Maximize,
    Minus,
    Move,
    Plus,
    SquareDashed,
    Wand,
} from 'lucide-react';
import { clamp, type Point } from './document';
import {
    bounds,
    colorRegion,
    drawSelection,
    noMargins,
    regions,
    viewport,
    type Mark,
    type MaskTool,
    type Margins,
} from './retouch-selection';
import { tintSelection, type RetouchOptions } from './retouch';
import s from './design.module.css';
import css from './retouch.module.css';

const tools = [
    ['Brush', Brush],
    ['Subtract', Eraser],
    ['Lasso', Lasso],
    ['Wand', Wand],
    ['Rectangle', SquareDashed],
] as const;
type Gesture = {
    start: Point;
    id: number;
    offset: Point;
    margins: Margins;
    mark?: Mark;
    positioning: boolean;
};
type Props = {
    options: RetouchOptions;
    source: HTMLCanvasElement;
    diameter: number;
    tolerance: number;
    showTolerance: (v: boolean) => void;
    add: (mark: Mark) => void;
    expand: (value: Margins) => void;
};
const origin = { x: 0, y: 0 };
export function RetouchStage({
    options,
    source,
    diameter,
    tolerance,
    showTolerance,
    add,
    expand,
}: Props) {
    const { mode, selection, ingredient, placement } = options;
    const [tool, setTool] = useState<MaskTool | 'Hand' | 'Subtract'>('Brush');
    const choose = (next: typeof tool) => {
        setTool(next);
        showTolerance(next === 'Wand');
    };
    const [compare, compareToOriginal] = useState(false);
    const [zoom, scaleBy] = useState(1);
    const [offset, pan] = useState(origin);
    const [size, measure] = useState({ w: 0, h: 0 });
    const [draft, draw] = useState<Mark>();
    const container = useRef<HTMLDivElement>(null),
        canvas = useRef<HTMLCanvasElement>(null),
        overlay = useRef<HTMLCanvasElement>(null);
    const cursor = useRef<HTMLDivElement>(null);
    const gesture = useRef<Gesture | null>(null);
    const marking = regions(mode),
        expanding = mode === 'Expand canvas';
    const paint = marking && tool !== 'Hand';
    const margins = expanding ? options.margins : noMargins;
    const { width: w, height: h } = source;
    const view = viewport({ w, h }, margins);
    const padding = size.w < 500 ? 28 : 72;
    const scale = Math.max(
        0.001,
        Math.min((size.w - padding) / view.w, (size.h - padding) / view.h) * zoom,
    );
    const ratio = Math.min(1, scale * (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1));
    const width = Math.max(1, Math.round(view.w * ratio)),
        height = Math.max(1, Math.round(view.h * ratio));
    const insert = mode === 'Inpaint' ? ingredient : undefined;
    const showOverlay = !compare && (expanding || marking);
    useEffect(() => {
        const observer = new ResizeObserver(([e]) =>
            measure({ w: e.contentRect.width, h: e.contentRect.height }),
        );
        observer.observe(container.current!);
        return () => observer.disconnect();
    }, []);
    useEffect(() => {
        const c = canvas.current!.getContext('2d')!;
        c.clearRect(0, 0, width, height);
        c.save();
        c.scale(width / view.w, height / view.h);
        c.imageSmoothingQuality = 'high';
        c.drawImage(source, view.x, view.y);
        c.restore();
    }, [height, source, view.h, view.w, view.x, view.y, width]);
    useEffect(() => {
        if (!showOverlay) return;
        const animation = requestAnimationFrame(() => {
            const c = overlay.current?.getContext('2d');
            if (!c) return;
            const marks = draft ? [...selection.marks, draft] : selection.marks;
            if (!expanding && !marks.length) {
                c.clearRect(0, 0, width, height);
                return;
            }
            drawSelection(c, { w, h }, margins, marks, selection.invert);
            tintSelection(c, insert, insert ? (bounds(c) ?? undefined) : undefined, placement);
            if (draft && draft.kind === 'Lasso') {
                c.save();
                c.strokeStyle = '#fff';
                c.setLineDash([5, 5]);
                c.beginPath();
                for (const point of draft.path) c.lineTo((point.x * width) / w, (point.y * height) / h);
                c.closePath();
                c.stroke();
                c.restore();
            }
        });
        return () => cancelAnimationFrame(animation);
    }, [selection, draft, showOverlay, expanding, margins, w, h, width, height, insert, placement]);
    function point(e: PointerEvent) {
        const r = canvas.current!.getBoundingClientRect();
        return {
            x: ((e.clientX - r.left) * view.w) / r.width,
            y: ((e.clientY - r.top) * view.h) / r.height,
        };
    }
    function start(e: PointerEvent) {
        if (gesture.current || (e.button !== 0 && e.button !== 1)) return;
        const p = point(e),
            hand = tool === 'Hand' || e.button === 1;
        if (!hand && (p.x < 0 || p.y < 0 || p.x > view.w || p.y > view.h)) return;
        const g: Gesture = {
            id: e.pointerId,
            start: { x: e.clientX, y: e.clientY },
            offset,
            margins,
            positioning: !hand && expanding,
        };
        if (paint && !hand) {
            g.mark = {
                kind: tool === 'Subtract' ? 'Brush' : tool,
                subtract: e.altKey || tool === 'Subtract',
                diameter,
                path: [p],
            };
            compareToOriginal(false);
            if (tool === 'Wand') {
                e.preventDefault();
                const data = source.getContext('2d')!.getImageData(0, 0, w, h);
                const seed = { x: clamp(p.x, 0, w - 1), y: clamp(p.y, 0, h - 1) };
                add({ ...g.mark, spans: colorRegion(data, seed, tolerance) });
                return;
            }
            draw(g.mark);
        }
        gesture.current = g;
        e.preventDefault();
        container.current!.setPointerCapture(e.pointerId);
    }
    function move(e: PointerEvent) {
        const p = point(e),
            g = gesture.current;
        if (cursor.current) {
            cursor.current.style.visibility = 'visible';
            cursor.current.style.transform =
                'translate(' +
                (p.x - diameter / 2) * scale +
                'px,' +
                (p.y - diameter / 2) * scale +
                'px)';
        }
        if (!g || g.id !== e.pointerId) return;
        const dx = e.clientX - g.start.x,
            dy = e.clientY - g.start.y;
        if (g.mark) {
            const last = g.mark.path.at(-1)!;
            if (p.x === last.x && p.y === last.y) return;
            const path = g.mark.kind === 'Rectangle' ? [g.mark.path[0], p] : [...g.mark.path, p];
            g.mark = { ...g.mark, path };
            draw(g.mark);
        } else if (g.positioning) {
            const left = clamp(g.margins.left + Math.round(dx / scale), 0, view.w - w);
            const top = clamp(g.margins.top + Math.round(dy / scale), 0, view.h - h);
            expand({ left, top, right: view.w - w - left, bottom: view.h - h - top });
        } else pan({ x: g.offset.x + dx, y: g.offset.y + dy });
    }
    function stop(e: PointerEvent, commit: boolean) {
        const g = gesture.current;
        if (!g || g.id !== e.pointerId) return;
        if (commit && g.mark) {
            move(e);
            const { kind, path } = g.mark;
            if (
                kind === 'Brush' ||
                (kind === 'Lasso' && path.length >= 3) ||
                (kind === 'Rectangle' && path.length === 2)
            )
                add(g.mark);
        }
        gesture.current = null;
        draw(undefined);
    }
    function fit() {
        scaleBy(1);
        pan(origin);
    }
    return (
        <section className={s.center}>
            <div className={s.tools}>
                {marking &&
                    tools.map(([name, Icon]) => (
                        <button
                            key={name}
                            title={name === 'Wand' ? 'Select connected colors' : name}
                            aria-label={name}
                            aria-pressed={tool === name}
                            onClick={() => choose(name)}
                        >
                            <Icon />
                            <span>{name}</span>
                        </button>
                    ))}
                {expanding && (
                    <button aria-pressed={tool !== 'Hand'} onClick={() => choose('Brush')}>
                        <Move />
                        Position
                    </button>
                )}
                {!marking && !expanding && <span className={css.hint}>Original artwork</span>}
                <button
                    aria-label="Pan"
                    title="Pan"
                    aria-pressed={tool === 'Hand' || (!marking && !expanding)}
                    onClick={() => choose('Hand')}
                >
                    <Hand />
                    <span>Pan</span>
                </button>
                {(marking || expanding) && (
                    <button
                        aria-label="Show original"
                        title="Show original"
                        aria-pressed={compare}
                        onClick={() => compareToOriginal(!compare)}
                    >
                        <Eye />
                        <span>Original</span>
                    </button>
                )}
            </div>
            <div
                className={s.viewport}
                data-tool={paint ? 'Erase' : expanding && tool !== 'Hand' ? 'Crop' : 'Pan'}
                ref={container}
                onPointerDown={start}
                onPointerMove={move}
                onPointerLeave={() => {
                    if (cursor.current) cursor.current.style.visibility = 'hidden';
                }}
                onPointerUp={(e) => stop(e, true)}
                onPointerCancel={(e) => stop(e, false)}
                onLostPointerCapture={(e) => stop(e, false)}
            >
                <div
                    className={s.page}
                    style={{
                        width: view.w * scale,
                        height: view.h * scale,
                        left: 'calc(50% + ' + offset.x + 'px)',
                        top: 'calc(50% + ' + offset.y + 'px)',
                    }}
                >
                    <canvas width={width} height={height} ref={canvas} aria-label="Retouch source" />
                    <canvas
                        className={css.overlay}
                        width={width}
                        height={height}
                        ref={overlay}
                        aria-label="Edit selection"
                        style={{ opacity: !showOverlay ? 0 : insert ? 1 : 0.62 }}
                    />
                    {paint && (tool === 'Brush' || tool === 'Subtract') && (
                        <div
                            ref={cursor}
                            className={s.brush}
                            style={{
                                width: diameter * scale,
                                height: diameter * scale,
                                visibility: 'hidden',
                            }}
                        />
                    )}
                </div>
            </div>
            <div className={s.footer}>
                <span>
                    {view.w} × {view.h} px
                </span>
                <div className={s.row}>
                    <button
                        aria-label="Zoom out"
                        disabled={zoom <= 0.25}
                        onClick={() => scaleBy(Math.max(0.25, zoom / 1.25))}
                    >
                        <Minus />
                    </button>
                    <span>{Math.round(scale * 100)}%</span>
                    <button
                        aria-label="Zoom in"
                        disabled={zoom >= 8}
                        onClick={() => scaleBy(Math.min(8, zoom * 1.25))}
                    >
                        <Plus />
                    </button>
                    <button aria-label="Fit to window" title="Fit to window" onClick={fit}>
                        <Maximize />
                    </button>
                </div>
            </div>
        </section>
    );
}
