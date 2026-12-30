import { Matrix4, Object3D, Vector3 } from 'three';
import { clamp, type Transform } from './document';
import type { SetRenderer } from './renderer';

type Registration = ReturnType<SetRenderer['registration']>;
type Feature = { point: Vector3; index: number };
const axes = ['x', 'y', 'size', 'roll', 'pitch', 'yaw'] as const;
const rad = Math.PI / 180;
const lost =
    'Couldn’t follow the product. Use one clearly visible label, the matching first frame and a gentle camera move.';

// Compare packaging colors, including the small printed details. Ignore the set
// and tolerate some reflections, compression and foreground splashes.
export function checkMatch(model: ImageData, video: ImageData, first: boolean) {
    let details = 0,
        matchingDetails = 0;
    let total = 0,
        matched = 0;
    const a = model.data,
        b = video.data;
    for (let i = 0; i < a.length; i += 4) {
        if (a[i + 3] < 248) continue;
        total++;
        const error =
            Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        if (error < (first ? 92 : 144)) matched++;
        // A different design can share the body color. Check the printed
        // edges separately before trusting the reference for the whole clip.
        if (first) {
            const right = i + 4,
                below = i + 4 * model.width;
            if (
                (i / 4 + 1) % model.width === 0 ||
                below >= a.length ||
                a[right + 3] < 248 ||
                a[below + 3] < 248
            )
                continue;
            let edge = 0;
            for (let c = 0; c < 3; c++)
                edge += Math.abs(a[i + c] - a[right + c]) + Math.abs(a[i + c] - a[below + c]);
            if (edge > 185) {
                details++;
                if (error < 154) matchingDetails++;
            }
        }
    }
    if (
        total < 800 ||
        matched / total < (first ? 0.76 : 0.53) ||
        (first && (details < 12 || matchingDetails / details < 0.58))
    )
        throw Error(
            first
                ? 'This model doesn’t match the opening frame. Choose the 3D project used to start this clip.'
                : lost,
        );
}

function landmarks(model: ImageData, frame: ImageData, view: Registration) {
    const { width: w, height: h, data } = frame;
    const points: Feature[] = [];
    // Spread samples over the product instead of concentrating on the wordmark.
    for (let y = 5; y < h - 5; y += 12)
        for (let x = 5; x < w - 5; x += 12) {
            let best = 32,
                bx = 0,
                by = 0;
            for (let j = y; j < Math.min(y + 12, h - 5); j++)
                for (let i = x; i < Math.min(x + 12, w - 5); i++) {
                    const k = (j * w + i) * 4;
                    if (model.data[k + 3] < 250) continue;
                    let dx = 0,
                        dy = 0;
                    for (let c = k; c < k + 3; c++) {
                        dx += Math.abs(data[c + 4] - data[c - 4]);
                        dy += Math.abs(data[c + w * 4] - data[c - w * 4]);
                    }
                    const score = Math.max(dx, dy) + 2 * Math.min(dx, dy);
                    if (score > best) {
                        best = score;
                        bx = i;
                        by = j;
                    }
                }
            if (bx) {
                const point = view.surface(bx, by);
                if (point) points.push({ index: 4 * (by * w + bx), point });
            }
        }
    if (points.length < 14) throw Error(lost);
    return points;
}

// Direct reference matching avoids accumulating optical flow drift across the shot.
function findPatch(ref: ImageData, frame: ImageData, index: number, x: number, y: number) {
    const { width: w, height: h, data: a } = ref,
        b = frame.data;
    let best = 49 * 3 * 40,
        bx = -1,
        by = -1;
    const cx = Math.round(x),
        cy = Math.round(y);
    for (let j = Math.max(3, cy - 10); j <= Math.min(h - 4, cy + 10); j++)
        for (let i = Math.max(3, cx - 10); i <= Math.min(w - 4, cx + 10); i++) {
            const k = (j * w + i) * 4;
            let error = 4 * ((i - x) ** 2 + (j - y) ** 2);
            for (let dy = -3; dy <= 3 && error < best; dy++) {
                for (let d = (dy * w - 3) * 4; d <= (dy * w + 3) * 4; d += 4) {
                    error +=
                        Math.abs(a[index + d] - b[k + d]) +
                        Math.abs(a[index + d + 1] - b[k + d + 1]) +
                        Math.abs(a[index + d + 2] - b[k + d + 2]);
                }
            }
            if (error < best) {
                best = error;
                bx = i;
                by = j;
            }
        }
    return bx < 0 ? undefined : { x: bx, y: by };
}

// Damped least squares, six unknowns. Keep depth fixed since zoom and depth
// changes are almost indistinguishable in a single product shot.
function solve(rows: number[][]) {
    for (let i = 0; i < axes.length; i++) {
        const pivot = rows[i][i];
        for (let k = i; k <= axes.length; k++) rows[i][k] /= pivot;
        for (let j = 0; j < axes.length; j++) {
            if (i === j) continue;
            const m = rows[j][i];
            for (let k = i; k <= axes.length; k++) rows[j][k] -= m * rows[i][k];
        }
    }
    return rows.map((row) => row[axes.length]);
}
export function createTracker(
    model: ImageData,
    ref: ImageData,
    view: Registration,
    start: Transform,
) {
    checkMatch(model, ref, true);
    const features = landmarks(model, ref, view);
    const object = new Object3D();
    function coordinates(p: Transform) {
        object.position.set(p.x, p.y, p.z);
        object.scale.setScalar(p.size);
        object.rotation.set(p.pitch * rad, p.yaw * rad, p.roll * rad, 'ZXY');
        object.updateMatrix();
        const matrix = new Matrix4().multiplyMatrices(view.projection, object.matrix);
        return features.map(({ point }) => {
            const q = point.clone().applyMatrix4(matrix);
            return { x: ((q.x + 1) * ref.width) / 2 - 0.5, y: ((1 - q.y) * ref.height) / 2 - 0.5 };
        });
    }
    let previous = start;
    return (frame: ImageData) => {
        const projected = coordinates(previous);
        const pairs = features.map(({ index }, i) =>
            findPatch(ref, frame, index, projected[i].x, projected[i].y),
        );
        const p = { ...previous };
        const units = [0.01 * start.size, 0.01 * start.size, 0.01 * start.size, 1, 1, 1];
        for (let pass = 0; pass < 4; pass++) {
            const base = coordinates(p);
            const test = axes.map((axis, i) => coordinates({ ...p, [axis]: p[axis] + units[i] }));
            const rows = axes.map((_, i) => [...axes.map((_, j) => (i === j ? 0.5 : 0)), 0]);
            let inliers = 0;
            pairs.forEach((match, i) => {
                if (!match) return;
                const distance = Math.hypot(match.x - base[i].x, match.y - base[i].y);
                if (distance < 3) inliers++;
                const weight = 1 / (1 + (distance / (pass === 0 ? 4 : 1.8)) ** 2);
                for (const dim of ['x', 'y'] as const) {
                    const jac = test.map((t) => t[i][dim] - base[i][dim]);
                    const delta = [...jac, match[dim] - base[i][dim]];
                    rows.forEach((row, j) => {
                        for (let k = 0; k < row.length; k++) row[k] += weight * jac[j] * delta[k];
                    });
                }
            });
            if (pass === 3 && inliers < Math.max(10, features.length * 0.33)) throw Error(lost);
            const step = solve(rows);
            axes.forEach((axis, i) => {
                p[axis] += units[i] * clamp(step[i], -6, 6);
            });
        }
        if (
            p.size < start.size * 0.65 ||
            p.size > start.size * 1.45 ||
            Math.abs(p.yaw - start.yaw) > 30 ||
            Math.abs(p.pitch - start.pitch) > 30
        )
            throw Error(lost);
        previous = p;
        return p;
    };
}

export function smoothTrack(track: Transform[]) {
    return track.map((p, i) => {
        if (!i || i === track.length - 1) return p;
        const value = { ...p };
        for (const key of axes)
            value[key] = (track[i - 1][key] + 2 * p[key] + track[i + 1][key]) / 4;
        return value;
    });
}
