import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
    Crop,
    Eraser,
    Hand,
    Maximize,
    Minus,
    MousePointer2,
    Plus,
    RotateCw,
    Brush,
    WandSparkles,
} from 'lucide-react';
import {
    clamp,
    contains,
    frame,
    local,
    replace,
    resize,
    sourcePoint,
    type Artwork,
    type Layer,
    type Point,
    type Tool,
} from './document';
import { cropDelta, hit, loadFonts, paint } from './render';
import s from './design.module.css';

const modes = [
    ['Move', MousePointer2],
    ['Pan', Hand],
    ['Crop', Crop],
    ['Erase', Eraser],
    ['Restore', Brush],
] as const;
type Gesture = {
    base: Artwork;
    layer?: Layer;
    start: Point;
    tool: Tool;
    key: string;
    pointer: number;
    handle?: Point | 'rotate';
    stroke: Point[];
};
type Props = {
    doc: Artwork;
    layer?: Layer;
    tool: Tool;
    brush: number;
    onTool: (t: Tool) => void;
    select: (id: string, edit?: boolean) => void;
    change: (next: Artwork, key?: string) => void;
    importFiles: (files: FileList) => void;
    onRetouch?: () => void;
};
export function Stage({
    doc,
    layer,
    tool,
    brush,
    onTool,
    select,
    change,
    importFiles,
    onRetouch,
}: Props) {
    const viewport = useRef<HTMLDivElement>(null),
        canvas = useRef<HTMLCanvasElement>(null),
        cursor = useRef<HTMLDivElement>(null);
    const gesture = useRef<Gesture | null>(null);
    const [size, measure] = useState({ w: 0, h: 0 });
    const [zoom, setZoom] = useState(1),
        [offset, pan] = useState({ x: 0, y: 0 });
    const [guides, snap] = useState({ x: false, y: false });
    const [over, drop] = useState(false);
    const available = Math.min(size.w, size.h);
    const margin = available < 360 ? 27 : 64;
    const scale = Math.max(
        0.001,
        Math.min((size.w - margin) / doc.w, (size.h - margin * 1.5) / doc.h) * zoom,
    );
    const masking = tool === 'Erase' || tool === 'Restore';
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) =>
            measure({ w: entry.contentRect.width, h: entry.contentRect.height }),
        );
        observer.observe(viewport.current!);
        return () => observer.disconnect();
    }, []);
    useEffect(() => {
        setZoom(1);
        pan({ x: 0, y: 0 });
    }, [doc.w, doc.h]);
    useEffect(() => {
        const c = canvas.current!.getContext('2d')!;
        let raf = requestAnimationFrame(() => paint(c, doc));
        let alive = true;
        void loadFonts().then(() => {
            if (alive) {
                cancelAnimationFrame(raf);
                raf = requestAnimationFrame(() => paint(c, doc));
            }
        });
        return () => {
            alive = false;
            cancelAnimationFrame(raf);
        };
    }, [doc, scale]);
    function point(e: PointerEvent) {
        const rect = canvas.current!.getBoundingClientRect();
        return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
    }
    function begin(e: PointerEvent, handle?: Point | 'rotate') {
        if (gesture.current || (e.button !== 0 && e.button !== 1)) return;
        const p = point(e);
        const mode = e.button === 1 ? 'Pan' : tool;
        let current = layer;
        if (mode === 'Move' && !handle) {
            const c = canvas.current!.getContext('2d')!;
            current = [...doc.layers].reverse().find((l) => !l.locked && !l.hidden && hit(l, p, c));
            select(current?.id || '');
        }
        if (
            mode !== 'Pan' &&
            (!current ||
                current.locked ||
                current.hidden ||
                (!handle && mode !== 'Move' && !contains(current, p)))
        )
            return;
        e.preventDefault();
        e.stopPropagation();
        viewport.current!.setPointerCapture(e.pointerId);
        const drag: Gesture = {
            base: doc,
            layer: current,
            tool: mode,
            key: crypto.randomUUID(),
            pointer: e.pointerId,
            start: p,
            handle,
            stroke: [],
        };
        gesture.current = drag;
        if (masking && mode !== 'Pan') move(e);
    }
    function move(e: PointerEvent) {
        const p = point(e);
        if (cursor.current) {
            cursor.current.style.transform =
                'translate(' + (p.x - brush / 2) * scale + 'px,' + (p.y - brush / 2) * scale + 'px)';
        }
        const g = gesture.current;
        if (!g || e.pointerId !== g.pointer) return;
        if (g.tool === 'Pan') {
            pan({
                x: offset.x + (p.x - g.start.x) * scale,
                y: offset.y + (p.y - g.start.y) * scale,
            });
            return;
        }
        const l = g.layer;
        if (!l) return;
        let next: Layer = l;
        const delta = { x: p.x - g.start.x, y: p.y - g.start.y };
        if (g.handle === 'rotate') {
            const angle = (p: Point) => (Math.atan2(p.y - l.y, p.x - l.x) * 180) / Math.PI;
            const increment = e.shiftKey ? 15 : 1;
            const rot = Math.round((angle(p) - angle(g.start) + l.angle) / increment) * increment;
            next = { ...l, angle: ((rot + 540) % 360) - 180 };
        } else if (g.handle) next = resize(l, delta, g.handle, !e.shiftKey);
        else if (g.tool === 'Move') {
            let x = l.x + delta.x,
                y = l.y + delta.y;
            const v = !e.altKey && Math.abs(x - doc.w / 2) * scale < 5,
                h = !e.altKey && Math.abs(y - doc.h / 2) * scale < 5;
            if (v) x = doc.w / 2;
            if (h) y = doc.h / 2;
            snap({ x: v, y: h });
            next = { ...l, x, y };
        } else if (l.kind === 'photo') {
            if (g.tool === 'Crop') {
                const from = local(l, g.start),
                    to = local(l, p);
                next = { ...l, ...cropDelta(l, { x: to.x - from.x, y: to.y - from.y }) };
            } else {
                g.stroke.push(sourcePoint(l, p));
                next = {
                    ...l,
                    mask: [
                        ...l.mask,
                        {
                            diameter: brush / frame(l).scale,
                            points: g.stroke.slice(),
                            restore: g.tool === 'Restore',
                        },
                    ],
                };
            }
        }
        change(replace(g.base, next), g.key);
    }
    const previewScale = Math.min(
        1,
        scale * (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1),
    );
    const photo = layer?.kind === 'photo' && !layer.locked && !layer.hidden;
    return (
        <section className={s.center}>
            <div className={s.tools}>
                {modes.map(([name, Icon], i) => (
                    <button
                        key={name}
                        aria-label={name}
                        title={i > 1 && !photo ? 'Select an unlocked photo' : name}
                        aria-pressed={tool === name}
                        onClick={() => onTool(name)}
                        disabled={i > 1 && !photo}
                    >
                        <Icon />
                        <span>{name}</span>
                    </button>
                ))}
                {onRetouch && (
                    <button
                        className={s.aiEdit}
                        aria-label="AI edit"
                        title="AI edit"
                        onClick={onRetouch}
                    >
                        <WandSparkles />
                        AI edit
                    </button>
                )}
            </div>
            <div
                ref={viewport}
                className={s.viewport}
                data-tool={tool}
                data-over={over}
                onPointerDown={(e) => begin(e)}
                onPointerMove={move}
                onLostPointerCapture={() => {
                    gesture.current = null;
                    snap({ x: false, y: false });
                }}
                onDoubleClick={() => {
                    if (tool !== 'Move') return;
                    if (layer?.kind === 'text') select(layer.id, true);
                    else if (photo) onTool('Crop');
                }}
                onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('Files')) {
                        e.preventDefault();
                        drop(true);
                    }
                }}
                onDragLeave={() => drop(false)}
                onDrop={(e) => {
                    e.preventDefault();
                    drop(false);
                    if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files);
                }}
            >
                <div
                    className={s.page}
                    style={{
                        width: doc.w * scale,
                        height: doc.h * scale,
                        left: 'calc(50% + ' + offset.x + 'px)',
                        top: 'calc(50% + ' + offset.y + 'px)',
                    }}
                >
                    <canvas
                        ref={canvas}
                        aria-label="Design preview"
                        width={Math.max(1, Math.round(doc.w * previewScale))}
                        height={Math.max(1, Math.round(doc.h * previewScale))}
                    />
                    {guides.x && <div className={s.guideX} />}
                    {guides.y && <div className={s.guideY} />}
                    {layer && !layer.hidden && !layer.locked && (tool === 'Move' || tool === 'Crop') && (
                        <div
                            className={s.selection}
                            data-crop={tool === 'Crop'}
                            style={{
                                left: layer.x * scale,
                                top: layer.y * scale,
                                width: layer.w * scale,
                                height: layer.h * scale,
                                transform: 'translate(-50%, -50%) rotate(' + layer.angle + 'deg)',
                            }}
                        >
                            {tool === 'Move' && (
                                <button
                                    aria-label="Rotate layer"
                                    title="Rotate · Shift snaps to 15°"
                                    className={s.spin}
                                    onPointerDown={(e) => begin(e, 'rotate')}
                                >
                                    <RotateCw />
                                </button>
                            )}
                            {[-1, 0, 1].flatMap((x) =>
                                [-1, 0, 1].map((y) =>
                                    x || y ? (
                                        <button
                                            key={x + ':' + y}
                                            aria-label={
                                                'Resize ' +
                                                ['left', 'center', 'right'][x + 1] +
                                                ' ' +
                                                ['top', 'middle', 'bottom'][y + 1]
                                            }
                                            onPointerDown={(e) => begin(e, { x, y })}
                                            style={{
                                                left: 50 * (1 + x) + '%',
                                                top: 50 * (1 + y) + '%',
                                                cursor: !x
                                                    ? 'ns-resize'
                                                    : !y
                                                      ? 'ew-resize'
                                                      : x === y
                                                        ? 'nwse-resize'
                                                        : 'nesw-resize',
                                            }}
                                        />
                                    ) : null,
                                ),
                            )}
                        </div>
                    )}
                    {masking && (
                        <div
                            ref={cursor}
                            className={s.brush}
                            style={{ width: brush * scale, height: brush * scale }}
                        />
                    )}
                </div>
            </div>
            <div className={s.footer}>
                <span>
                    {doc.w} × {doc.h} px
                </span>
                <div className={s.row}>
                    <button
                        title="Zoom out"
                        aria-label="Zoom out"
                        disabled={zoom <= 0.25}
                        onClick={() => setZoom(Math.max(0.25, zoom / 1.25))}
                    >
                        <Minus />
                    </button>
                    <span>{Math.round(scale * 100)}%</span>
                    <button
                        title="Zoom in"
                        aria-label="Zoom in"
                        disabled={zoom >= 6}
                        onClick={() => setZoom(Math.min(6, zoom * 1.25))}
                    >
                        <Plus />
                    </button>
                    <button
                        title="Fit to window"
                        aria-label="Fit to window"
                        onClick={() => {
                            setZoom(1);
                            pan({ x: 0, y: 0 });
                        }}
                    >
                        <Maximize />
                    </button>
                </div>
            </div>
        </section>
    );
}
