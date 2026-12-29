import { type Item, type Project, pose, bound, visible } from './model';
import type { VideoSample } from 'mediabunny';
export type Frame = HTMLVideoElement | HTMLImageElement | VideoSample;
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
    const boxes = new Map<string, { x: number; y: number; w: number; h: number; r: number }>();
    for (const c of visible(p, t)) {
        const asset = p.media.find((m) => m.id === c.asset);
        if (asset?.kind === 'audio' || c.lane === 'Voice' || c.lane === 'Audio') continue;
        const local = t - c.start;
        const u = pose(c, local / c.length);
        const k = 1 - Math.pow(1 - bound(local / Math.min(0.5, c.length / 2), 0, 1), 3);
        const x = w * (u.x / 100 - (c.enter === 'slide' ? (1 - k) * 0.3 : 0));
        const y = h * (u.y / 100 + (c.enter === 'rise' ? (1 - k) * 0.14 : 0));
        const s = (u.scale / 100) * (c.enter === 'zoom' ? 0.55 + 0.45 * k : 1);
        ctx.save();
        try {
            ctx.translate(x, y);
            ctx.rotate((u.rotation * Math.PI) / 180);
            ctx.globalAlpha =
                c.opacity *
                (c.enter === 'none' ? 1 : k) *
                (c.exit ? bound((c.length - local) / c.exit, 0, 1) : 1);
            if (asset) {
                const f = get(c);
                if (!f) continue;
                const ratio =
                    (c.fit === 'fit' ? Math.min : Math.max)(w / asset.width, h / asset.height) * s;
                const width = asset.width * ratio,
                    height = asset.height * ratio;
                boxes.set(c.id, { x, y, w: width, h: height, r: u.rotation });
                if (c.brightness !== 100 || c.saturation !== 100)
                    ctx.filter = 'brightness(' + c.brightness + '%) saturate(' + c.saturation + '%)';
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
                    ctx.fillText(
                        line,
                        0,
                        size * ((j - (lines.length - 1) / 2) * 1.19 + 0.025),
                        w * 0.88,
                    ),
                );
            }
        } finally {
            ctx.restore();
        }
    }
    return boxes;
}
