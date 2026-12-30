import { maxMeshes, readGLB } from './glb';
export const kinds = ['Can', 'Bottle', 'Carton', 'Tube', 'Plinth', 'Sphere', 'Ring', 'Cube'] as const;
export type Kind = (typeof kinds)[number] | 'Mesh';
export const shots = {
    Square: [1080, 1080],
    Wide: [1920, 1080],
    Vertical: [1080, 1920],
} as const;
export const fps = 30;
export const maxObjects = 12;
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export type Transform = {
    x: number;
    y: number;
    z: number;
    pitch: number;
    yaw: number;
    roll: number;
    size: number;
};
export type Ease = 'Linear' | 'Smooth' | 'Hold';
export type Key = Transform & { at: number; ease: Ease };
export type Part = {
    name: string;
    id: string;
    kind: Kind;
    hidden: boolean;
    color: string;
    metal: number;
    rough: number;
    label: string;
    description: string;
    details: string;
    motif: boolean;
    ink: string;
    artwork?: string;
    source?: string;
    print: number;
    pose: Transform;
    keys: Key[];
};
export type Shot = {
    // Optional normalized playhead used for the first frame in Scenes.
    labelAt?: number;
    name: string;
    format: keyof typeof shots;
    duration: number;
    background: string;
    light: string;
    rim: string;
    power: number;
    direction: number;
    shadows: boolean;
    orbit: number;
    elevation: number;
    distance: number;
    parts: Part[];
};
export const cameraHome = { orbit: 8, elevation: 12, distance: 6.95 };
export const colours = [
    '#3049c7',
    '#ed642c',
    '#aa4738',
    '#d7ff61',
    '#87cdb0',
    '#eee8db',
    '#a99ed3',
    '#292a32',
];
export const setups = [
    {
        name: 'Daylight',
        background: '#d7d8f3',
        light: '#fff7e8',
        rim: '#c3d3ff',
        direction: -46,
        power: 3,
    },
    {
        name: 'Sunset',
        background: '#ffb382',
        light: '#fff1d6',
        rim: '#ff8258',
        direction: 55,
        power: 3.4,
    },
    {
        name: 'Midnight',
        background: '#171b30',
        light: '#ccdcff',
        rim: '#f596ff',
        direction: -72,
        power: 2.2,
    },
];
export const printable = (kind: Kind) => ['Can', 'Bottle', 'Carton', 'Tube'].includes(kind);
export function makePart(kind: Kind): Part {
    const index = kind === 'Mesh' ? 7 : kinds.indexOf(kind);
    return {
        id: crypto.randomUUID(),
        kind,
        name: kind,
        hidden: false,
        color: ['#3049c7', '#1b6a5d', '#e88143', '#b5c2ff', '#e5e5ff', '#e3ff78', '#efa05f', '#f3c38c'][
            index
        ],
        metal: kind === 'Can' ? 0.38 : kind === 'Ring' ? 0.9 : 0.02,
        rough: kind === 'Plinth' ? 0.65 : 0.32,
        label: ['LUMA', 'MOSS', 'MILO', 'AURA'][index] ?? '',
        description:
            ['SPARKLING YUZU', 'BOTANICAL BLEND', 'DAILY ESSENTIALS', 'HAND CREAM'][index] ?? '',
        details:
            [
                '330 mL   /   11.2 FL OZ',
                '250 mL   /   8.4 FL OZ',
                '100 G   /   3.5 OZ',
                '90 mL   /   3 FL OZ',
            ][index] ?? '',
        motif: true,
        ink: kind === 'Tube' ? '#152057' : '#fffbe9',
        print: 100,
        pose: {
            x: 0,
            y: [1.61, 1.66, 1.55, 1.51, 0.15, 0.94, 1.18, 0.9][index],
            z: 0,
            pitch: 0,
            yaw: 0,
            roll: 0,
            size: 1,
        },
        keys: [],
    };
}
export function preset(part: Part, style: 'Spin' | 'Float' | 'Reveal' | 'Still', at = 0): Part {
    const pose = style === 'Still' ? sample(part, at) : { ...part.pose };
    pose.yaw = pose.yaw % 360;
    const key = (at: number, changes: Partial<Transform> = {}, ease: Ease = 'Smooth'): Key => ({
        ...pose,
        ...changes,
        at,
        ease,
    });
    const keys =
        style === 'Spin'
            ? [key(0), key(1, { yaw: pose.yaw + 360 }, 'Linear')]
            : style === 'Float'
              ? [
                    key(0),
                    key(0.5, { y: pose.y + 0.55, roll: pose.roll - 9, yaw: pose.yaw + 20 }),
                    key(1),
                ]
              : style === 'Reveal'
                ? [
                      key(0, { size: 0.05, yaw: pose.yaw - 140 }),
                      key(0.42),
                      key(1, { yaw: pose.yaw + 22 }),
                  ]
                : [];
    return { ...part, pose, keys };
}
export function initial(): Shot {
    return {
        ...setups[0],
        ...cameraHome,
        name: 'Luma studio',
        format: 'Square',
        duration: 4,
        shadows: true,
        parts: [preset(makePart('Can'), 'Spin'), makePart('Plinth')],
    };
}
export const same = (a: number, b: number) => Math.abs(a - b) < 1e-7;
export function sample(part: Part, t: number): Transform {
    const clean = ({ x, y, z, pitch, yaw, roll, size }: Transform) => ({
        x,
        y,
        z,
        pitch,
        yaw,
        roll,
        size,
    });
    if (!part.keys.length) return clean(part.pose);
    const i = part.keys.findIndex((k) => k.at >= t);
    if (i < 0) return clean(part.keys[part.keys.length - 1]);
    const b = part.keys[i];
    if (!i || same(t, b.at)) return clean(b);
    const a = part.keys[i - 1];
    const u = (t - a.at) / (b.at - a.at);
    const k = b.ease === 'Smooth' ? u * u * (3 - 2 * u) : b.ease === 'Hold' ? 0 : u;
    const value = (axis: keyof Transform) => a[axis] + (b[axis] - a[axis]) * k;
    return {
        x: value('x'),
        y: value('y'),
        z: value('z'),
        pitch: value('pitch'),
        yaw: value('yaw'),
        roll: value('roll'),
        size: value('size'),
    };
}
export function addKey(part: Part, at: number, changes: Partial<Transform> = {}): Part {
    const old = part.keys.find((k) => same(at, k.at));
    const key = { ...sample(part, at), ...changes, at, ease: old?.ease ?? ('Smooth' as Ease) };
    const keys = [...part.keys.filter((k) => k !== old), key].sort((a, b) => a.at - b.at);
    return { ...part, keys, pose: sample({ ...part, keys }, 0) };
}
export function updatePose(part: Part, at: number, edit: Partial<Transform>): Part {
    return part.keys.length ? addKey(part, at, edit) : { ...part, pose: { ...part.pose, ...edit } };
}
export function editPart(doc: Shot, part: Part) {
    return { ...doc, parts: doc.parts.map((old) => (old.id === part.id ? part : old)) };
}
export function stem(doc: Shot) {
    return doc.name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || '3D studio';
}
export function saveProject(doc: Shot) {
    return new File(
        [JSON.stringify({ type: 'Final Frame 3D', version: 1, scene: doc })],
        stem(doc) + '.ff3d',
        { type: 'application/octet-stream' },
    );
}
export async function readArtwork(file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 12 * 1024 ** 2)
        throw Error('Choose a PNG, JPG or WebP up to 12 MB.');
    const bitmap = await createImageBitmap(file);
    try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/png');
    } finally {
        bitmap.close();
    }
}
function valid(ok: unknown): asserts ok {
    if (!ok) throw Error('Open a valid Final Frame 3D project (.ff3d).');
}
function num(v: number, a: number, b: number) {
    valid(Number.isFinite(v) && v >= a && v <= b);
}
function colour(v: string) {
    valid(typeof v === 'string' && /^#[a-f\d]{6}$/i.test(v));
}
function text(v: string) {
    valid(typeof v === 'string' && v.length <= 100);
}
function transform(p: Transform) {
    for (const n of [p.x, p.y, p.z]) num(n, -20, 20);
    for (const n of [p.pitch, p.yaw, p.roll]) num(n, -100000, 100000);
    num(p.size, 0.01, 10);
}
export async function openProject(file: File): Promise<Shot> {
    if (file.size > 80 * 1024 ** 2) throw Error('Open a project up to 80 MB.');
    try {
        const raw = JSON.parse(await file.text());
        valid(raw.type === 'Final Frame 3D' && raw.version === 1);
        const d: Shot = raw.scene;
        text(d.name);
        if (d.labelAt !== undefined) num(d.labelAt, 0, 1);
        valid(Object.hasOwn(shots, d.format) && typeof d.shadows === 'boolean');
        colour(d.background);
        colour(d.light);
        colour(d.rim);
        num(d.duration, 1, 12);
        valid(Number.isInteger(d.duration));
        num(d.distance, 3, 14);
        num(d.elevation, 0, 80);
        num(d.orbit, -360, 360);
        num(d.direction, -180, 180);
        num(d.power, 0, 8);
        valid(Array.isArray(d.parts) && d.parts.length > 0 && d.parts.length <= maxObjects);
        const ids = new Set<string>();
        let meshes = 0;
        for (const p of d.parts) {
            text(p.id);
            valid(p.id && !ids.has(p.id));
            ids.add(p.id);
            valid(typeof p.hidden === 'boolean');
            if (p.kind === 'Mesh') {
                valid(p.source && ++meshes <= maxMeshes);
                readGLB(p.source).geometry.dispose();
            } else valid(kinds.includes(p.kind) && !p.source);
            text(p.name);
            text(p.label);
            text(p.description);
            text(p.details);
            valid(typeof p.motif === 'boolean');
            colour(p.color);
            colour(p.ink);
            num(p.metal, 0, 1);
            num(p.rough, 0, 1);
            num(p.print, 20, 150);
            transform(p.pose);
            valid(Array.isArray(p.keys) && p.keys.length <= 1000);
            let last = -1;
            for (const k of p.keys) {
                transform(k);
                num(k.at, 0, 1);
                valid(k.at - last > 1e-7 && ['Smooth', 'Linear', 'Hold'].includes(k.ease));
                last = k.at;
            }
            if (p.artwork !== undefined) {
                valid(
                    typeof p.artwork === 'string' &&
                        p.artwork.length < 6500000 &&
                        /^data:image\/png;base64,[a-z\d+/]+=*$/i.test(p.artwork),
                );
                const header = Uint8Array.from(atob(p.artwork.split(',')[1].slice(0, 32)), (c) =>
                    c.charCodeAt(0),
                );
                const view = new DataView(header.buffer);
                valid(
                    view.getUint32(0) === 0x89504e47 &&
                        view.getUint32(16) <= 1024 &&
                        view.getUint32(20) <= 1024,
                );
                const image = new Image();
                image.src = p.artwork;
                await image.decode();
                valid(image.width <= 1024 && image.height <= 1024);
            }
        }
        return d;
    } catch {
        throw Error('Open a valid Final Frame 3D project (.ff3d).');
    }
}
