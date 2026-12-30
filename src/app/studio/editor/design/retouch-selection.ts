import type { Box, Point } from './document';

export const editModes = [
    'Inpaint',
    'Remove object',
    'Expand canvas',
    'Replace background',
    'Change angle',
    'Relight',
    'Restyle',
] as const;
export type Mode = (typeof editModes)[number];
export const regions = (mode: Mode) =>
    mode === 'Inpaint' || mode === 'Remove object' || mode === 'Replace background';
export type MaskTool = 'Brush' | 'Lasso' | 'Rectangle' | 'Wand';
export type Mark = {
    kind: MaskTool;
    subtract: boolean;
    diameter: number;
    path: Point[];
    spans?: Uint32Array;
};
export type Margins = { left: number; right: number; top: number; bottom: number };
export const noMargins: Margins = { left: 0, right: 0, top: 0, bottom: 0 };
export function viewport(box: Box, margins: Margins) {
    const { left, right, top, bottom } = margins;
    return { x: left, y: top, w: box.w + left + right, h: box.h + top + bottom };
}
export function expansion(box: Box, ratio?: number): Margins {
    const scale = Math.min(1.3, Math.sqrt(24_000_000 / (box.w * box.h)), 6144 / Math.max(box.w, box.h));
    const extraW = ratio
        ? Math.max(0, Math.round(box.h * ratio) - box.w)
        : Math.floor(box.w * scale) - box.w;
    const extraH = ratio
        ? Math.max(0, Math.round(box.w / ratio) - box.h)
        : Math.floor(box.h * scale) - box.h;
    return {
        left: Math.floor(extraW / 2),
        right: Math.ceil(extraW / 2),
        top: Math.floor(extraH / 2),
        bottom: Math.ceil(extraH / 2),
    };
}
export function sizeLimit(box: Box) {
    return box.w > 6144 || box.h > 6144 || box.w * box.h > 24_000_000;
}
type Context = CanvasRenderingContext2D;
function drawMark(c: Context, { kind, subtract, diameter, path, spans }: Mark) {
    if (!path.length) return;
    const p = path[0],
        end = path[path.length - 1];
    c.globalCompositeOperation = subtract ? 'destination-out' : 'source-over';
    c.beginPath();
    if (kind === 'Wand' && spans) {
        for (let i = 0; i < spans.length; i += 3) c.rect(spans[i], spans[i + 1], spans[i + 2], 1);
        c.fill();
    } else if (kind === 'Rectangle') {
        c.fillRect(p.x, p.y, end.x - p.x, end.y - p.y);
    } else if (kind === 'Brush' && path.length === 1) {
        c.arc(p.x, p.y, diameter / 2, 0, Math.PI * 2);
        c.fill();
    } else {
        c.moveTo(p.x, p.y);
        for (const v of path.slice(1)) c.lineTo(v.x, v.y);
        if (kind === 'Lasso') c.fill();
        else {
            c.lineCap = c.lineJoin = 'round';
            c.lineWidth = diameter;
            c.stroke();
        }
    }
}

// The preview and full-size PNG both replay the same vector paths. No
// coordinates depend on the display zoom or the window's pixel density.
export function drawSelection(c: Context, box: Box, margins: Margins, marks: Mark[], invert: boolean) {
    const view = viewport(box, margins);
    c.save();
    c.resetTransform();
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    c.scale(c.canvas.width / view.w, c.canvas.height / view.h);
    c.fillStyle = c.strokeStyle = '#ffffff';
    if (view.w !== box.w || view.h !== box.h) {
        c.fillRect(0, 0, view.w, view.h);
        c.clearRect(view.x, view.y, box.w, box.h);
    } else {
        for (const mark of marks) drawMark(c, mark);
        if (invert) {
            c.globalCompositeOperation = 'xor';
            c.fillRect(0, 0, box.w, box.h);
        }
    }
    c.restore();
}
export function bounds(c: Context) {
    const { width: w, height: h } = c.canvas;
    const { data } = c.getImageData(0, 0, w, h);
    let left = w,
        right = -1,
        top = h,
        bottom = -1;
    for (let y = 0; y < h; y++) {
        for (let x = 0, i = y * w * 4 + 3; x < w; x++, i += 4) {
            if (!data[i]) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = y;
        }
    }
    return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

export type Selection = { marks: Mark[]; invert: boolean };
export type SelectionState = { current: Selection; undo: Selection[]; redo: Selection[] };
export type Change = { type: 'add'; mark: Mark } | { type: 'clear' | 'undo' | 'redo' | 'invert' };
export function blankSelection(invert = false): SelectionState {
    return { current: { marks: [], invert }, undo: [], redo: [] };
}
export function editSelection(state: SelectionState, edit: Change): SelectionState {
    const { current, undo, redo } = state;
    if (edit.type === 'undo') {
        const previous = undo.at(-1);
        return previous
            ? { current: previous, undo: undo.slice(0, -1), redo: [...redo, current] }
            : state;
    }
    if (edit.type === 'redo') {
        const next = redo.at(-1);
        return next ? { current: next, undo: [...undo, current], redo: redo.slice(0, -1) } : state;
    }
    const next =
        edit.type === 'add'
            ? { ...current, marks: [...current.marks, edit.mark] }
            : edit.type === 'clear'
              ? { ...current, marks: [] }
              : { ...current, invert: !current.invert };
    return { current: next, undo: [...undo.slice(-60), current], redo: [] };
}

// Scan contiguous horizontal spans on the full-resolution source. Keeping
// spans instead of an image per click makes undo inexpensive on large photos.
export function colorRegion(image: ImageData, point: Point, tolerance: number) {
    const { width, height, data } = image;
    const seed = Math.floor(point.y) * width + Math.floor(point.x);
    if (point.x < 0 || point.y < 0 || point.x >= width || point.y >= height) return new Uint32Array();
    const status = new Uint8Array(width * height);
    const pending = [seed],
        runs: number[] = [];
    const target = seed * 4;
    const limit = ((tolerance * 255) / 100) ** 2 * 3;
    function matches(i: number) {
        if (status[i] === 2) return false;
        const offset = i * 4;
        const r = data[offset] - data[target],
            g = data[offset + 1] - data[target + 1],
            b = data[offset + 2] - data[target + 2];
        const a = data[offset + 3] - data[target + 3];
        return r * r + g * g + b * b + 3 * a * a <= limit;
    }
    while (pending.length) {
        const p = pending.pop()!;
        if (status[p] === 2) continue;
        const y = Math.floor(p / width),
            row = y * width;
        let x = p - row;
        while (x > 0 && matches(row + x - 1)) x--;
        const start = x;
        let above = false,
            below = false;
        for (; x < width && matches(row + x); x++) {
            const i = row + x;
            status[i] = 2;
            const up = y > 0 && matches(i - width),
                down = y < height - 1 && matches(i + width);
            if (!above && up && !status[i - width]) {
                pending.push(i - width);
                status[i - width] = 1;
            }
            if (!below && down && !status[i + width]) {
                pending.push(i + width);
                status[i + width] = 1;
            }
            above = up;
            below = down;
        }
        runs.push(start, y, x - start);
    }
    return Uint32Array.from(runs);
}
