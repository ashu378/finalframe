// Coordinates are in output pixels. Layer positions describe their centers.
export type Point = { x: number; y: number };
export type Box = { w: number; h: number };
type Base = Point &
    Box & {
        id: string;
        name: string;
        angle: number;
        opacity: number;
        locked: boolean;
        hidden: boolean;
        flipX: boolean;
        flipY: boolean;
    };
export type Shape = 'Rectangle' | 'Ellipse' | 'Triangle' | 'Burst' | 'Arrow' | 'Star';
export type Graphic = Base & {
    kind: 'shape';
    shape: Shape;
    color: string;
    radius: number;
    outline: number;
};
export type Label = Base & {
    kind: 'text';
    text: string;
    color: string;
    font: string;
    bold: boolean;
    italic: boolean;
    align: 'left' | 'center' | 'right';
    spacing: number;
    leading: number;
};
// Keeping strokes in source pixels means crop and flip never detach a mask from a photo.
export type Stroke = { diameter: number; points: Point[]; restore: boolean };
export const originalColor = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };
export const originalCrop = { zoom: 1, focusX: 50, focusY: 50 };
export type Photo = Base &
    typeof originalColor &
    typeof originalCrop & {
        kind: 'photo';
        image: ImageBitmap;
        mask: Stroke[];
    };
export type Layer = Graphic | Label | Photo;
export type Artwork = Box & { layers: Layer[]; background: string; transparent: boolean };
export type Tool = 'Move' | 'Pan' | 'Crop' | 'Erase' | 'Restore';
export const sizes = [
    ['Landscape', 1920, 1080],
    ['Story', 1080, 1920],
    ['Square', 1080, 1080],
    ['Portrait', 1080, 1350],
    ['Cinema', 2560, 1080],
    ['Thumbnail', 1280, 720],
] as const;
export const fonts = ['Bricolage Grotesque', 'Manrope', 'Georgia', 'Arial', 'Courier New', 'Impact'];
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export const base = (box: Box, name: string): Base => ({
    ...center(box),
    w: box.w * 0.33,
    h: box.h * 0.33,
    id: crypto.randomUUID(),
    name,
    angle: 0,
    opacity: 100,
    locked: false,
    hidden: false,
    flipX: false,
    flipY: false,
});
export const center = ({ w, h }: Box) => ({ x: w / 2, y: h / 2 });
export const empty = (box: Box = { w: 1920, h: 1080 }): Artwork => ({
    w: box.w,
    h: box.h,
    layers: [],
    background: '#17181c',
    transparent: false,
});
export function shape(box: Box, name: Shape): Graphic {
    const side = Math.min(box.w, box.h) * 0.4;
    return {
        ...base(box, name),
        kind: 'shape',
        w: side,
        h: name === 'Arrow' ? side / 2 : side,
        shape: name,
        color: '#c7f43c',
        radius: 0,
        outline: 0,
    };
}
export function title(box: Box, text = 'Your title'): Label {
    return {
        ...base(box, 'Text'),
        kind: 'text',
        text,
        font: fonts[0],
        color: '#ffffff',
        bold: true,
        italic: false,
        w: box.w * 0.78,
        h: Math.min(box.h * 0.22, box.w * 0.16),
        align: 'center',
        spacing: 0,
        leading: 1.08,
    };
}
export function fit(box: Box, image: Box, fill = false) {
    const scale = Math.min(box.w / image.w, box.h / image.h);
    return {
        ...center(box),
        w: fill ? box.w : image.w * scale,
        h: fill ? box.h : image.h * scale,
        ...originalCrop,
    };
}
export function photo(box: Box, image: ImageBitmap, name: string): Photo {
    return {
        ...base(box, name),
        ...fit(box, { w: image.width, h: image.height }),
        kind: 'photo',
        image,
        mask: [],
        ...originalColor,
    };
}
export function frame(photo: Photo) {
    const { image, w, h, zoom, focusX, focusY } = photo;
    const scale = Math.max(w / image.width, h / image.height) * zoom;
    const width = image.width * scale,
        height = image.height * scale;
    return {
        scale,
        w: width,
        h: height,
        x: ((w - width) * focusX) / 100,
        y: ((h - height) * focusY) / 100,
    };
}
export function extend(doc: Artwork, size: Box, scaleContent = false): Artwork {
    const factor = scaleContent ? Math.min(size.w / doc.w, size.h / doc.h) : 1;
    return {
        ...doc,
        w: size.w,
        h: size.h,
        layers: doc.layers.map((layer) => ({
            ...layer,
            x: size.w / 2 + (layer.x - doc.w / 2) * factor,
            y: size.h / 2 + (layer.y - doc.h / 2) * factor,
            w: layer.w * factor,
            h: layer.h * factor,
            ...(layer.kind === 'shape'
                ? { radius: layer.radius * factor, outline: layer.outline * factor }
                : {}),
        })),
    };
}
export function replace(doc: Artwork, layer: Layer): Artwork {
    return { ...doc, layers: doc.layers.map((l) => (l.id === layer.id ? layer : l)) };
}
export function reorder(doc: Artwork, id: string, to: number): Artwork {
    const layers = doc.layers.slice();
    const from = layers.findIndex((l) => l.id === id);
    if (from < 0 || from === to || to < 0 || to >= layers.length || layers[from].locked) return doc;
    layers.splice(to, 0, ...layers.splice(from, 1));
    return { ...doc, layers };
}
export function rotate(p: Point, degrees: number): Point {
    const a = (degrees * Math.PI) / 180;
    return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
}
export function local(layer: Layer, p: Point) {
    const delta = rotate({ x: p.x - layer.x, y: p.y - layer.y }, -layer.angle);
    return {
        x: layer.w / 2 + (layer.flipX ? -1 : 1) * delta.x,
        y: layer.h / 2 + (layer.flipY ? -1 : 1) * delta.y,
    };
}
export function contains(l: Layer, p: Point) {
    const { x, y } = local(l, p);
    return x >= 0 && y >= 0 && x <= l.w && y <= l.h;
}
export function sourcePoint(layer: Photo, p: Point) {
    const pos = local(layer, p),
        crop = frame(layer);
    return { x: (pos.x - crop.x) / crop.scale, y: (pos.y - crop.y) / crop.scale };
}
// Transform the pointer delta into the layer's axes and keep the opposite corner fixed.
export function resize(layer: Layer, delta: Point, handle: Point, proportional: boolean): Layer {
    const d = rotate(delta, -layer.angle);
    let w = clamp(layer.w + d.x * handle.x, 2, 16384);
    let h = clamp(layer.h + d.y * handle.y, 2, 16384);
    if (proportional && handle.x && handle.y) {
        const ratio = clamp(
            (w * layer.w + h * layer.h) / (layer.w ** 2 + layer.h ** 2),
            2 / Math.min(layer.w, layer.h),
            16384 / Math.max(layer.w, layer.h),
        );
        w = layer.w * ratio;
        h = layer.h * ratio;
    }
    const shift = rotate(
        { x: (handle.x * (w - layer.w)) / 2, y: (handle.y * (h - layer.h)) / 2 },
        layer.angle,
    );
    return { ...layer, w, h, x: layer.x + shift.x, y: layer.y + shift.y };
}
export const templates = ['After Hours', 'Red Shift', 'Interlude'] as const;
export function template(index: number): Artwork {
    const box = { w: 1920, h: 1080 };
    const layers: Layer[] = [];
    const add = (
        kind: Shape,
        x: number,
        y: number,
        w: number,
        h: number,
        color: string,
        outline = 0,
        angle = 0,
        name: string = kind,
    ) => layers.push({ ...shape(box, kind), name, x, y, w, h, color, outline, angle });
    const type = (
        text: string,
        x: number,
        y: number,
        w: number,
        h: number,
        color: string,
        style: Partial<Label> = {},
    ) =>
        layers.push({
            ...title(box, text),
            name: text.replace(/\n/g, ' '),
            x,
            y,
            w,
            h,
            color,
            ...style,
        });
    const white = '#f3efe4',
        lime = '#c7f43c',
        black = '#161719',
        red = '#fd542e';
    const small = { font: 'Courier New', spacing: 10 };
    if (index === 0) {
        add('Ellipse', 1440, 514, 666, 666, lime, 0, 0, 'Planet');
        for (let i = 0; i < 4; i++)
            add('Ellipse', 1440, 514, 882, 160 + i * 118, black, 7, -30, 'Orbit ' + (i + 1));
        add('Ellipse', 1664, 381, 105, 105, black, 0, 0, 'Moon');
        add('Rectangle', 963, 927, 1696, 3, white);
        type('VOL.   01    /    SHORT FILM', 559, 120, 890, 38, lime, { ...small, align: 'left' });
        type('After\nHours', 600, 532, 1020, 650, white, { align: 'left', leading: 0.86, spacing: -1 });
        type('A  FINAL  FRAME  PRODUCTION', 569, 991, 890, 34, white, { ...small, align: 'left' });
        type('00:01:24', 1582, 991, 452, 34, white, { ...small, align: 'right' });
    } else if (index === 1) {
        add('Burst', 960, 540, 902, 902, black);
        type('RED SHIFT', 960, 520, 1820, 386, white, { italic: true, spacing: -1 });
        type('MOTION STUDIES     •     02', 960, 981, 1600, 42, white, small);
    } else {
        add('Ellipse', 960, 540, 837, 837, '#566990');
        add('Ellipse', 960, 540, 930, 930, '#566990', 4);
        type('Interlude', 960, 525, 1740, 360, white, { font: 'Georgia', bold: false, italic: true });
        type('CHAPTER    III', 960, 718, 1090, 40, white, small);
    }
    return { ...empty(box), layers, background: [black, red, '#212d43'][index] };
}
