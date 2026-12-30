import { type Item, type Project, pose, bound, visible } from './model';
import { overlap } from './transitions';
import type { VideoSample } from 'mediabunny';
export type Frame = HTMLVideoElement | HTMLImageElement | VideoSample;
type Boxes = Map<string, { x: number; y: number; w: number; h: number; r: number }>;
const buffers = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();

function effect(ctx: CanvasRenderingContext2D, c: Item, w: number, h: number) {
    if (c.flipX || c.flipY) ctx.scale(c.flipX ? -1 : 1, c.flipY ? -1 : 1);
    if (c.blend) ctx.globalCompositeOperation = c.blend;
    const mask = c.mask;
    if (mask) {
        const x = w * (mask.x / 100 - 0.5),
            y = h * (mask.y / 100 - 0.5);
        const rx = (w * mask.width) / 200,
            ry = (h * mask.height) / 200;
        ctx.beginPath();
        if (mask.invert) ctx.rect(-w / 2, -h / 2, w, h);
        if (mask.shape === 'rect') ctx.rect(x - rx, y - ry, 2 * rx, 2 * ry);
        else if (mask.shape === 'diamond') {
            ctx.moveTo(x, y - ry);
            ctx.lineTo(x + rx, y);
            ctx.lineTo(x, y + ry);
            ctx.lineTo(x - rx, y);
            ctx.closePath();
        } else {
            ctx.moveTo(x + rx, y);
            ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
        }
        ctx.clip('evenodd');
    }
    const filters = [];
    if (c.brightness !== 100) filters.push('brightness(' + c.brightness + '%)');
    if (c.saturation !== 100) filters.push('saturate(' + c.saturation + '%)');
    if (c.contrast !== undefined && c.contrast !== 100) filters.push('contrast(' + c.contrast + '%)');
    if (c.hue) filters.push('hue-rotate(' + c.hue + 'deg)');
    if (c.blur)
        filters.push('blur(' + (c.blur * Math.min(ctx.canvas.width, ctx.canvas.height)) / 720 + 'px)');
    if (filters.length) ctx.filter = filters.join(' ');
}
export function draw(
    ctx: CanvasRenderingContext2D,
    p: Project,
    t: number,
    get: (c: Item) => Frame | undefined,
) {
    const w = ctx.canvas.width,
        h = ctx.canvas.height;
    ctx.fillStyle = p.background;
    ctx.fillRect(0, 0, w, h);
    const boxes: Boxes = new Map();
    const active = visible(p, t);
    for (let i = 0; i < active.length; i++) {
        const c = active[i],
            next = active[i + 1];
        const join = next?.transition ? overlap(p, next) : undefined;
        if (!join?.length || join.before !== c) {
            layer(ctx, c, p, t, get, boxes);
            continue;
        }
        // Give both shots the same lower layers, even for masks, blend
        // modes, titles and mismatched aspect ratios. Reuse the buffer.
        let back = buffers.get(ctx.canvas);
        if (!back || back.canvas.width !== w || back.canvas.height !== h) {
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            back = canvas.getContext('2d')!;
            buffers.set(ctx.canvas, back);
        }
        const k = bound((t - next.start) / join.length, 0, 1);
        back.drawImage(ctx.canvas, 0, 0);
        const shift = next.transition === 'push' ? Math.round(w * k) : 0;
        layer(ctx, c, p, t, get, boxes, -shift);
        layer(back, next, p, t, get, boxes, next.transition === 'push' ? w - shift : 0);
        ctx.save();
        if (next.transition === 'crossfade') ctx.globalAlpha = k;
        else {
            ctx.beginPath();
            if (next.transition === 'iris')
                ctx.arc(w / 2, h / 2, (k * Math.hypot(w, h)) / 2, 0, 2 * Math.PI);
            else ctx.rect(next.transition === 'push' ? w - shift : 0, 0, k * w, h);
            ctx.clip();
        }
        ctx.drawImage(back.canvas, 0, 0);
        ctx.restore();
        i++;
    }
    return boxes;
}

function layer(
    ctx: CanvasRenderingContext2D,
    c: Item,
    p: Project,
    t: number,
    get: (c: Item) => Frame | undefined,
    boxes: Boxes,
    offset = 0,
) {
    const { width: w, height: h } = ctx.canvas;
    const asset = p.media.find((m) => m.id === c.asset);
    if (asset?.kind === 'audio' || c.lane === 'Voice' || c.lane === 'Audio') return;
    const local = t - c.start;
    const u = pose(c, local / c.length);
    const k = 1 - Math.pow(1 - bound(local / Math.min(0.5, c.length / 2), 0, 1), 3);
    const x = offset + w * (u.x / 100 - (c.enter === 'slide' ? (1 - k) * 0.3 : 0));
    const y = h * (u.y / 100 + (c.enter === 'rise' ? (1 - k) * 0.14 : 0));
    const s = (u.scale / 100) * (c.enter === 'zoom' ? 0.55 + 0.45 * k : 1);
    ctx.save();
    try {
        ctx.translate(x, y);
        ctx.rotate((u.rotation * Math.PI) / 180);
        ctx.globalAlpha =
            u.opacity *
            (c.enter === 'none' ? 1 : k) *
            (c.exit ? bound((c.length - local) / c.exit, 0, 1) : 1);
        if (asset) {
            const f = get(c);
            if (!f) return;
            const ratio = (c.fit === 'fit' ? Math.min : Math.max)(w / asset.width, h / asset.height) * s;
            const width = asset.width * ratio,
                height = asset.height * ratio;
            boxes.set(c.id, { x, y, w: width, h: height, r: u.rotation });
            effect(ctx, c, width, height);
            if ('draw' in f) f.draw(ctx, -width / 2, -height / 2, width, height);
            else ctx.drawImage(f, -width / 2, -height / 2, width, height);
        } else {
            const size = Math.min(w, h) * (c.lane === 'Captions' ? 0.049 : 0.085) * s;
            ctx.font = 'bold ' + size + 'px ' + c.font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const lines: string[] = [];
            for (const row of c.text.split('\n')) {
                let line = '';
                for (const word of row.split(' ')) {
                    if (line && ctx.measureText(line + ' ' + word).width > w * 0.84) {
                        lines.push(line);
                        line = '';
                    }
                    line += (line ? ' ' : '') + word;
                }
                lines.push(line);
            }
            const width = Math.min(
                w * 0.93,
                Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 0.85,
            );
            const height = size * (1.19 * lines.length + 0.45);
            boxes.set(c.id, { x, y, w: width, h: height, r: u.rotation });
            effect(ctx, c, width, height);
            if (c.box) {
                ctx.fillStyle = '#090a10d9';
                ctx.beginPath();
                ctx.roundRect(-width / 2, -height / 2, width, height, size * 0.19);
                ctx.fill();
            }
            ctx.fillStyle = c.color;
            ctx.shadowColor = '#08090a88';
            ctx.shadowBlur = size * 0.12;
            ctx.shadowOffsetY = size * 0.05;
            lines.forEach((line, j) =>
                ctx.fillText(line, 0, size * ((j - (lines.length - 1) / 2) * 1.19 + 0.025), w * 0.88),
            );
        }
    } finally {
        ctx.restore();
    }
}
