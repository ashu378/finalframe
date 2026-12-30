import {
    clamp,
    frame,
    photo,
    empty,
    type Artwork,
    type Label,
    type Graphic,
    type Photo,
    type Layer,
    type Point,
    local,
} from './document';

type Context = CanvasRenderingContext2D;
export function surface(w: number, h: number) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d');
    if (!c) throw Error('Canvas unavailable. Try a smaller image.');
    return c;
}

export async function decode(file: File) {
    if (!/^image\/(png|jpe?g|webp|avif|gif|bmp)$/i.test(file.type))
        throw Error('Choose a PNG, JPG, WebP, AVIF, GIF or BMP file.');
    const bitmap = await createImageBitmap(file);
    const scale = 4096 / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1) return bitmap;
    try {
        return await createImageBitmap(bitmap, {
            resizeWidth: Math.max(1, Math.round(bitmap.width * scale)),
            resizeHeight: Math.max(1, Math.round(bitmap.height * scale)),
            resizeQuality: 'high',
        });
    } finally {
        bitmap.close();
    }
}
export function fromImage(image: ImageBitmap, name: string): Artwork {
    const doc = empty({ w: image.width, h: image.height });
    return { ...doc, transparent: true, layers: [photo(doc, image, name)] };
}

function grade(photo: Photo) {
    const { image, brightness, contrast, saturation, warmth } = photo;
    if (!(brightness || contrast || saturation || warmth)) return image;
    const c = surface(image.width, image.height);
    c.drawImage(image, 0, 0);
    const pixels = c.getImageData(0, 0, image.width, image.height);
    const d = pixels.data;
    const gain = 1 + contrast / 100,
        saturationFactor = (1 + saturation / 100) * gain,
        offset = 128 * (1 - gain) + brightness * 2;
    for (let i = 0; i < d.length; i += 4) {
        const gray = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        const base = gray * gain + offset;
        d[i] = base + (d[i] - gray) * saturationFactor + warmth;
        d[i + 1] = base + (d[i + 1] - gray) * saturationFactor;
        d[i + 2] = base + (d[i + 2] - gray) * saturationFactor - warmth;
    }
    c.putImageData(pixels, 0, 0);
    return c.canvas;
}
// One cached raster per source, independent of document history.
type Raster = ImageBitmap | HTMLCanvasElement;
const cache = new WeakMap<
    ImageBitmap,
    { key: string; graded: Raster; masked?: Raster; strokes?: Photo['mask'] }
>();
function raster(layer: Photo) {
    const { image, mask, brightness, contrast, saturation, warmth } = layer;
    const key = [brightness, contrast, saturation, warmth].join();
    let entry = cache.get(image);
    if (entry?.key !== key) {
        entry = { key, graded: grade(layer) };
        cache.set(image, entry);
    }
    if (!mask.length) return entry.graded;
    if (entry.masked && entry.strokes === mask) return entry.masked;
    const c =
        entry.masked instanceof HTMLCanvasElement
            ? entry.masked.getContext('2d')!
            : surface(image.width, image.height);
    c.clearRect(0, 0, image.width, image.height);
    paintMask(c, mask);
    c.globalCompositeOperation = 'source-out';
    c.drawImage(entry.graded, 0, 0);
    entry.strokes = mask;
    entry.masked = c.canvas;
    return c.canvas;
}
function path(layer: Graphic) {
    const { w, h, shape } = layer;
    const p = new Path2D();
    if (shape === 'Rectangle') p.roundRect(0, 0, w, h, layer.radius);
    else if (shape === 'Ellipse') p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
    else if (shape === 'Triangle') {
        p.moveTo(w / 2, 0);
        p.lineTo(w, h);
        p.lineTo(0, h);
    } else if (shape === 'Arrow') {
        for (const [x, y] of [
            [0, 0.34],
            [0.6, 0.34],
            [0.6, 0],
            [1, 0.5],
            [0.6, 1],
            [0.6, 0.66],
            [0, 0.66],
        ])
            p.lineTo(x * w, y * h);
    } else {
        const rays = shape === 'Star' ? 5 : 24;
        for (let i = 0; i < rays * 2; i++) {
            const angle = (i * Math.PI) / rays;
            const r = i % 2 === 0 ? 1 : rays === 5 ? 0.45 : 0.72;
            p.lineTo((w / 2) * (1 + r * Math.sin(angle)), (h / 2) * (1 - r * Math.cos(angle)));
        }
    }
    p.closePath();
    return p;
}
export function hit(layer: Layer, point: Point, c: Context) {
    const { x, y } = local(layer, point);
    if (x < 0 || y < 0 || x > layer.w || y > layer.h) return false;
    if (layer.kind !== 'shape') return true;
    c.save();
    c.resetTransform();
    c.lineWidth = Math.max(14, layer.outline);
    const match = layer.outline
        ? c.isPointInStroke(path(layer), x, y)
        : c.isPointInPath(path(layer), x, y);
    c.restore();
    return match;
}
function lettering(c: Context, l: Label) {
    const lines = l.text.split('\n');
    const lineHeight = 1 + (lines.length - 1) * l.leading;
    let size = l.h / lineHeight;
    const font = (size: number) => {
        c.font =
            (l.italic ? 'italic ' : '') +
            (l.bold ? '800 ' : '400 ') +
            size +
            'px "' +
            l.font +
            '", sans-serif';
        c.letterSpacing = (l.spacing * size) / 100 + 'px';
    };
    font(size);
    const longest = lines.reduce((max, s) => Math.max(max, c.measureText(s).width), 0);
    if (longest > l.w) {
        size *= l.w / longest;
        font(size);
    }
    c.fillStyle = l.color;
    c.textBaseline = 'middle';
    c.textAlign = l.align;
    const pos = l.align === 'center' ? l.w / 2 : l.align === 'right' ? l.w : 0;
    lines.forEach((line, i) =>
        c.fillText(line, pos, l.h / 2 + (i - (lines.length - 1) / 2) * l.leading * size, l.w),
    );
}
export function paint(c: Context, doc: Artwork, jpeg = false) {
    c.save();
    c.resetTransform();
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    c.scale(c.canvas.width / doc.w, c.canvas.height / doc.h);
    c.imageSmoothingQuality = 'high';
    if (!doc.transparent || jpeg) {
        c.fillStyle = doc.transparent ? '#ffffff' : doc.background;
        c.fillRect(0, 0, doc.w, doc.h);
    }
    for (const layer of doc.layers) {
        if (layer.hidden) continue;
        c.save();
        c.globalAlpha = layer.opacity / 100;
        c.translate(layer.x, layer.y);
        c.rotate((layer.angle * Math.PI) / 180);
        c.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1);
        c.translate(-layer.w / 2, -layer.h / 2);
        if (layer.kind === 'text') lettering(c, layer);
        else if (layer.kind === 'photo') {
            const f = frame(layer);
            c.beginPath();
            c.rect(0, 0, layer.w, layer.h);
            c.clip();
            c.drawImage(raster(layer), f.x, f.y, f.w, f.h);
        } else if (layer.outline) {
            c.lineWidth = layer.outline;
            c.strokeStyle = layer.color;
            c.lineJoin = 'round';
            c.stroke(path(layer));
        } else {
            c.fillStyle = layer.color;
            c.fill(path(layer));
        }
        c.restore();
    }
    c.restore();
}
let loaded: Promise<unknown> | undefined;
export function loadFonts() {
    return (loaded ??= Promise.allSettled(
        ['Bricolage Grotesque', 'Manrope'].map((name) => document.fonts.load('800 32px "' + name + '"')),
    ));
}
export async function output(doc: Artwork, format: 'png' | 'jpg', name: string) {
    await loadFonts();
    const c = surface(doc.w, doc.h);
    paint(c, doc, format === 'jpg');
    return imageFile(c.canvas, name, format);
}
export async function imageFile(
    canvas: HTMLCanvasElement,
    name: string,
    format: 'png' | 'jpg' = 'png',
    quality = 0.95,
) {
    const type = format === 'jpg' ? 'image/jpeg' : 'image/png';
    const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
            (b) => (b ? resolve(b) : reject(Error('Could not export. Try smaller dimensions.'))),
            type,
            quality,
        ),
    );
    return new File([blob], (name.trim() || 'Design') + '.' + format, { type });
}
export function cropDelta(layer: Photo, d: Point) {
    const f = frame(layer);
    return {
        focusX:
            f.w > layer.w ? clamp(layer.focusX - (100 * d.x) / (f.w - layer.w), 0, 100) : layer.focusX,
        focusY:
            f.h > layer.h ? clamp(layer.focusY - (100 * d.y) / (f.h - layer.h), 0, 100) : layer.focusY,
    };
}

function paintMask(c: Context, mask: Photo['mask']) {
    // Draw erased regions in an isolated surface, undo parts of the mask, then invert against the photo.
    c.lineCap = c.lineJoin = 'round';
    for (const { diameter, points, restore } of mask) {
        c.globalCompositeOperation = restore ? 'destination-out' : 'source-over';
        c.lineWidth = diameter;
        c.beginPath();
        if (points.length === 1) {
            c.arc(points[0].x, points[0].y, diameter / 2, 0, Math.PI * 2);
            c.fill();
        } else {
            for (const p of points) c.lineTo(p.x, p.y);
            c.stroke();
        }
    }
}
// Bake only the selected pixels. The source layer retains its editable brush mask.
export async function lift(layer: Photo): Promise<Photo> {
    const pixels = surface(layer.image.width, layer.image.height);
    paintMask(pixels, layer.mask);
    pixels.globalCompositeOperation = 'source-in';
    pixels.drawImage(layer.image, 0, 0);
    return {
        ...layer,
        id: crypto.randomUUID(),
        name: layer.name + ' · selection',
        mask: [],
        image: await createImageBitmap(pixels.canvas),
    };
}

// Round boundaries independently so odd dimensions never duplicate or drop a column.
export async function splitSheet(doc: Artwork, size: 2 | 3, name: string) {
    if (Math.min(doc.w, doc.h) < size)
        throw Error('Increase the canvas size before splitting this sheet.');
    await loadFonts();
    const source = surface(doc.w, doc.h);
    paint(source, doc);
    const files: File[] = [];
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const left = Math.round((x * doc.w) / size),
                top = Math.round((y * doc.h) / size);
            const w = Math.round(((x + 1) * doc.w) / size) - left,
                h = Math.round(((y + 1) * doc.h) / size) - top;
            const tile = surface(w, h);
            tile.drawImage(source.canvas, left, top, w, h, 0, 0, w, h);
            const blob = await new Promise<Blob>((resolve, reject) =>
                tile.canvas.toBlob(
                    (b) => (b ? resolve(b) : reject(Error('Could not extract this frame.'))),
                    'image/png',
                ),
            );
            files.push(
                new File([blob], name + ' · ' + (files.length + 1) + '.png', { type: blob.type }),
            );
        }
    }
    return files;
}
