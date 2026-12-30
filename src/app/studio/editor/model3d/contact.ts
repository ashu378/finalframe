import { Matrix4, Vector3 } from 'three';
import { canRadius } from './can';
import { clamp, type Part } from './document';
import type { Shot as Scene } from '@/lib/timeline/story';

export function shouldChill(part: Part, finish: Scene['labelFinish'], direction: string) {
    const round = part.kind === 'Can' || part.kind === 'Bottle';
    if (!round || finish === 'original') return false;
    if (finish === 'chilled') return true;
    const product = [part.label, part.description, part.name].join(' ');
    const brief = direction + ' ' + product;
    if (
        /\b(dry (?:can|drink|bottle|surface)|(?:hot|warm) (?:drink|beverage|tea|coffee)|room temperature|no condensation|without condensation)\b/i.test(
            brief,
        )
    )
        return false;
    return /\b(cola|soda|lemonade|sparkling|lager|iced|cold brew|soft drink|chilled|ice[- ]cold|energy drink|seltzer|tonic water)\b/i.test(
        brief,
    );
}

// The live frame owns depth. A difference between the 3D proof and the shot
// may be water, a hand, or a reflection. Never flatten it with an opaque model.
const tile = 8;
const unit = (x: number) => clamp(x, 0, 1);
function smooth(x: number) {
    const v = unit(x);
    return v * v * (3 - 2 * v);
}

export function preserveForeground(frame: ImageData, proof: ImageData) {
    const { width: w, height: h, data: a } = frame;
    const b = proof.data;
    const cols = Math.ceil(w / tile);
    const rows = Math.ceil(h / tile);
    const cover = new Float32Array(cols * rows);
    const splashes = new Float32Array(cols * rows);
    // Measure change over a neighbourhood so a transparent sheet of water
    // also protects the spaces between its specular highlights.
    for (let y = 0; y < h; y += tile)
        for (let x = 0; x < w; x += tile) {
            let n = 0,
                diff = 0,
                glints = 0;
            for (let j = y; j < Math.min(y + tile, h); j += 2) {
                for (let i = x; i < Math.min(x + tile, w); i += 2) {
                    const k = 4 * (j * w + i);
                    if (b[k + 3] < 250) continue;
                    n++;
                    const d =
                        Math.abs(a[k] - b[k]) +
                        Math.abs(a[k + 1] - b[k + 1]) +
                        Math.abs(a[k + 2] - b[k + 2]);
                    diff += Math.min(d, 360);
                    if (Math.min(a[k], a[k + 1], a[k + 2]) > 125 && d > 200) glints++;
                }
            }
            const cell = (y / tile) * cols + x / tile;
            if (!n) {
                cover[cell] = 1;
                continue;
            }
            const amount = smooth((diff / n - 65) / 100);
            cover[cell] = amount;
            if (glints >= 2) splashes[cell] = amount;
            // Reinforce only ink that is already aligned and visible. Limit the
            // change even in a perfect match to avoid a cutout at the boundary.
            if (amount >= 1) continue;
            for (let j = y; j < Math.min(y + tile, h); j++) {
                for (let i = x; i < Math.min(x + tile, w); i++) {
                    const k = 4 * (j * w + i);
                    if (b[k + 3] < 250) continue;
                    const d =
                        Math.abs(a[k] - b[k]) +
                        Math.abs(a[k + 1] - b[k + 1]) +
                        Math.abs(a[k + 2] - b[k + 2]);
                    const mix = 0.4 * (1 - amount) * (1 - smooth((d - 40) / 105));
                    for (let c = k; c < k + 3; c++) a[c] += (b[c] - a[c]) * mix;
                }
            }
        }
    return (x: number, y: number, splash = false) => {
        if (x < 0 || y < 0 || x >= w || y >= h) return splash ? 0 : 1;
        const contact = splash ? splashes : cover;
        const u = x / tile - 0.5,
            v = y / tile - 0.5;
        const ix = Math.floor(u),
            iy = Math.floor(v);
        const dx = u - ix,
            dy = v - iy;
        const at = (x: number, y: number) =>
            contact[clamp(y, 0, rows - 1) * cols + clamp(x, 0, cols - 1)];
        return (
            (1 - dy) * ((1 - dx) * at(ix, iy) + dx * at(ix + 1, iy)) +
            dy * ((1 - dx) * at(ix, iy + 1) + dx * at(ix + 1, iy + 1))
        );
    };
}
type Bead = {
    angle: number;
    y: number;
    size: number;
    born: number;
    run: number;
    delay: number;
    speed: number;
    phase: number;
};
type Point = { x: number; y: number };

// A small refracting spherical cap. Work in the projected tangent frame
// so beads foreshorten at the sides and the studio reflections stay lit.
function cap(
    frame: ImageData,
    source: Uint8ClampedArray,
    center: Point,
    rx: number,
    ry: number,
    tilt: number,
    alpha: number,
    side: number,
) {
    const { width: w, height: h, data } = frame;
    if (rx < 0.28 || ry < 0.28 || alpha <= 0) return;
    const { x, y } = center;
    const r = ry * 1.28 + 1;
    const lightX = -0.38 - side * 0.28;
    const cos = Math.cos(tilt),
        sin = Math.sin(tilt);
    for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(h - 1, y + r); j++) {
        for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(w - 1, x + r); i++) {
            const dx = i + 0.5 - x,
                dy = j + 0.5 - y;
            const v = (dy * cos - dx * sin) / ry;
            const u = (dx * cos + dy * sin) / (rx * (1 + 0.12 * v));
            const d2 = u * u + v * v;
            if (d2 > 1.5) continue;
            const coverage = unit(0.5 + (1 - Math.sqrt(d2)) * rx);
            const nz = Math.sqrt(Math.max(0, 1 - d2));
            const nx = u * cos - v * sin,
                ny = v * cos + u * sin;
            const spec = (nx - lightX) ** 2 + (ny + 0.51) ** 2;
            const glint =
                1.1 * Math.exp(-spec * 13) +
                0.42 * Math.exp(-((nx - 0.54) ** 2 + (ny + 0.29) ** 2) * 27);
            const caustic = 0.62 * Math.exp(-((nx - 0.21) ** 2 * 3 + (ny - 0.64) ** 2 * 23));
            const rim = (1 - nz) ** 3 * unit(0.52 - 0.67 * ny);
            const reflection = unit(glint + caustic + rim);
            const k = (j * w + i) * 4;
            const shadow = 0.4 * unit(1.7 - d2) * unit(0.86 + ny);
            const at =
                (clamp(Math.floor(y + dy * 0.48 - ry * 0.22), 0, h - 1) * w +
                    clamp(Math.floor(x + dx * 0.5), 0, w - 1)) *
                4;
            const gain = 0.62 + 0.36 * nz - 0.16 * ny;
            for (let c = 0; c < 3; c++) {
                const base = source[k + c];
                const transmitted = (source[at + c] * 0.72 + base * 0.28) * gain;
                const color = transmitted + (255 - transmitted) * reflection;
                data[k + c] +=
                    alpha * ((color - data[k + c]) * coverage - base * shadow * (1 - coverage));
            }
        }
    }
}

export function condensation(part: Part) {
    if (part.kind !== 'Can' && part.kind !== 'Bottle') return;
    const can = part.kind === 'Can';
    const radius = can ? canRadius : 0.6,
        top = can ? 0.96 : 0.37,
        bottom = can ? -1.09 : -1.24;
    let seed = 183;
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    // Sample once on the actual cylinder, not once per video frame.
    const drops: Bead[] = [];
    for (let i = 0; i < 3650; i++) {
        const angle = (random() - 0.5) * Math.PI * 2,
            y = bottom + random() * (top - bottom);
        const fresh = random() < 0.29;
        let size = 0.003 + random() ** 4 * (fresh ? 0.026 : 0.021);
        if (Math.abs(angle) < 0.68 && y > -0.18 && y < 0.72) size *= 0.56;
        const nearSide = Math.abs(angle) > 0.72 && Math.abs(angle) < 1.21;
        if (nearSide && random() < 0.4) size *= 1.27;
        if (y - bottom < size || top - y < size) continue;
        if (
            drops.some(
                (p) =>
                    Math.abs(p.y - y) < size + p.size &&
                    Math.hypot((angle - p.angle) * radius, y - p.y) < (size + p.size) * 1.1,
            )
        )
            continue;
        // Surface tension pins most beads. Larger beads can coalesce
        // and slide, leaving a tapered trail before settling independently.
        const run =
            size > 0.021 && random() < 0.32
                ? Math.min(0.25 + random() * 0.78, (y - bottom - size) * (0.55 + random() * 0.42))
                : 0;
        drops.push({
            angle,
            y,
            size,
            run,
            delay: fresh ? 0.18 + random() * 0.64 : 1.35 + random() * 3.25,
            speed: 0.32 + random() * 0.68,
            phase: random() * 6.28,
            born: fresh ? Infinity : -1,
        });
    }
    const point = new Vector3();
    return (
        frame: ImageData,
        projection: Matrix4,
        seconds: number,
        contact: ReturnType<typeof preserveForeground>,
    ) => {
        const { width: w, height: h } = frame;
        const source = frame.data.slice();
        function project(angle: number, y: number) {
            point
                .set(radius * Math.sin(angle), y, radius * Math.cos(angle))
                .applyMatrix4(projection);
            return { x: ((point.x + 1) * w) / 2, y: ((1 - point.y) * h) / 2 };
        }
        for (const bead of drops) {
            const { size, run, phase, angle, y } = bead;
            const origin = project(angle, y);
            if (bead.born === Infinity) {
                if (contact(origin.x, origin.y, true) > 0.58) bead.born = seconds;
                continue;
            }
            const age = seconds - bead.born;
            const time = Math.max(0, age - bead.delay) * bead.speed;
            const progress = run > 0 ? smooth(time) : 0;
            const slide = progress * run;
            const a = angle + 0.018 * Math.sin(phase + slide * 13) * progress;
            const center = slide ? project(a, y - slide) : origin;
            if (center.x < 0 || center.y < 0 || center.x >= w || center.y >= h) continue;
            const up = project(a, y - slide + size);
            const right = project(a + size / radius, y - slide);
            const dx = up.x - center.x,
                dy = up.y - center.y;
            const ry = Math.hypot(dx, dy);
            const rx = ((right.y - center.y) * dx - (right.x - center.x) * dy) / ry;
            if (rx < ry * 0.22) continue;
            const tilt = Math.atan2(dx, -dy);
            const strength =
                unit((rx / ry - 0.22) * 3) * smooth(age / 0.16) * (1 - contact(center.x, center.y));
            if (slide > 0 && strength > 0) {
                const length =
                    Math.min(slide, 0.21 + run * 0.16) * Math.exp(-Math.max(0, time - 1) * 2.3);
                for (let d = length; d > size * 0.45; d -= size * 0.48) {
                    const trail = slide - d;
                    const q = project(
                        angle + (0.018 * Math.sin(phase + trail * 13) * trail) / run,
                        y - trail,
                    );
                    cap(
                        frame,
                        source,
                        q,
                        rx * 0.4,
                        ry * 0.61,
                        tilt,
                        strength * 0.48 * (1 - d / length) * (1 - contact(q.x, q.y)),
                        Math.sin(a),
                    );
                }
            }
            const elongation = 1.06 + 0.11 * Math.sin(phase) + 0.55 * Math.sin(progress * Math.PI);
            cap(
                frame,
                source,
                center,
                rx,
                ry * elongation,
                tilt,
                strength * unit(rx * 0.5 + 0.18),
                Math.sin(a),
            );
        }
    };
}
