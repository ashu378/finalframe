import { fonts, type Artwork, type Layer, type Photo } from './document';

// Four-byte little-endian JSON length, UTF-8 manifest, then lossless PNG sources.
// Duplicated layers can reference the same embedded image.
type StoredLayer = Exclude<Layer, Photo> | (Omit<Photo, 'image'> & { image: number });
type Design = { doc: Artwork; name: string; brief: string };
type Manifest = {
    format: 'ffdesign-1';
    name: string;
    brief: string;
    doc: Omit<Artwork, 'layers'> & { layers: StoredLayer[] };
    sizes: number[];
};
async function encode(image: ImageBitmap) {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const c = canvas.getContext('2d');
    if (!c) throw Error('Could not save the photo. Try a smaller design.');
    c.drawImage(image, 0, 0);
    return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(Error('Could not save the photo.'))),
            'image/png',
        ),
    );
}
export async function saveDesign({ doc, name, brief }: Design) {
    const ids = new Map<ImageBitmap, number>();
    const images: Blob[] = [];
    const layers: StoredLayer[] = [];
    for (const layer of doc.layers) {
        if (layer.kind !== 'photo') {
            layers.push(layer);
            continue;
        }
        let image = ids.get(layer.image);
        if (image === undefined) {
            image = images.length;
            ids.set(layer.image, image);
            images.push(await encode(layer.image));
        }
        layers.push({ ...layer, image });
    }
    const manifest: Manifest = {
        format: 'ffdesign-1',
        name,
        brief,
        doc: { ...doc, layers },
        sizes: images.map((b) => b.size),
    };
    const json = new TextEncoder().encode(JSON.stringify(manifest));
    const header = new ArrayBuffer(4);
    new DataView(header).setUint32(0, json.length, true);
    const file = new File([header, json, ...images], (name.trim() || 'Design') + '.ffdesign', {
        type: 'application/octet-stream',
    });
    if (json.length > 32 * 1024 * 1024)
        throw Error('Too much mask data to save. Clear some strokes and try again.');
    return file;
}
function check(condition: unknown): asserts condition {
    if (!condition) throw Error('This file is damaged or uses an unsupported design format.');
}
const color = (value: string) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const numeric = (...values: number[]) => values.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e9);
function validate(l: StoredLayer, count: number) {
    check(typeof l.id === 'string' && l.id && typeof l.name === 'string');
    check(numeric(l.w, l.h, l.x, l.y, l.angle, l.opacity) && l.w > 0 && l.h > 0);
    check([l.locked, l.hidden, l.flipX, l.flipY].every((v) => typeof v === 'boolean'));
    if (l.kind === 'photo') {
        check(
            numeric(l.focusX, l.focusY, l.zoom, l.brightness, l.contrast, l.saturation, l.warmth) &&
                l.zoom >= 1 &&
                l.zoom <= 6,
        );
        check(Number.isInteger(l.image) && l.image >= 0 && l.image < count && Array.isArray(l.mask));
        for (const stroke of l.mask) {
            check(
                typeof stroke.restore === 'boolean' && numeric(stroke.diameter) && stroke.diameter > 0,
            );
            check(Array.isArray(stroke.points) && stroke.points.every((p) => numeric(p.x, p.y)));
        }
    } else if (l.kind === 'text') {
        check(
            color(l.color) &&
                typeof l.text === 'string' &&
                l.text.length <= 2000 &&
                fonts.includes(l.font),
        );
        check(
            numeric(l.spacing, l.leading) &&
                l.leading > 0 &&
                ['left', 'center', 'right'].includes(l.align),
        );
        check(typeof l.bold === 'boolean' && typeof l.italic === 'boolean');
    } else {
        check(
            l.kind === 'shape' &&
                ['Rectangle', 'Ellipse', 'Triangle', 'Burst', 'Arrow', 'Star'].includes(l.shape),
        );
        check(color(l.color) && numeric(l.radius, l.outline) && l.radius >= 0 && l.outline >= 0);
    }
}
export async function openDesign(file: File): Promise<Design> {
    check(file.size > 4);
    const size = new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0, true);
    check(size <= 32 * 1024 * 1024 && size + 4 <= file.size);
    const manifest: Manifest = JSON.parse(await file.slice(4, size + 4).text());
    const { doc, name, brief, sizes } = manifest;
    check(
        manifest.format === 'ffdesign-1' &&
            typeof name === 'string' &&
            typeof brief === 'string' &&
            Array.isArray(sizes),
    );
    check(
        doc &&
            Array.isArray(doc.layers) &&
            typeof doc.transparent === 'boolean' &&
            color(doc.background),
    );
    check([doc.w, doc.h].every((side) => Number.isInteger(side) && side > 0 && side <= 4096));
    check(new Set(doc.layers.map((l) => l.id)).size === doc.layers.length);
    for (const layer of doc.layers) validate(layer, sizes.length);
    const images: ImageBitmap[] = [];
    let start = size + 4;
    try {
        for (const length of sizes) {
            check(Number.isSafeInteger(length) && length >= 24 && start + length <= file.size);
            const data = file.slice(start, start + length, 'image/png');
            const header = new DataView(await data.slice(0, 24).arrayBuffer());
            check(
                header.getUint32(0) === 0x89504e47 &&
                    header.getUint32(16) <= 4096 &&
                    header.getUint32(20) <= 4096,
            );
            images.push(await createImageBitmap(data));
            start += length;
        }
        check(start === file.size);
        const layers: Layer[] = doc.layers.map((l) =>
            l.kind === 'photo' ? { ...l, image: images[l.image] } : l,
        );
        return { doc: { ...doc, layers }, name, brief };
    } catch (e) {
        images.forEach((i) => i.close());
        throw e;
    }
}
