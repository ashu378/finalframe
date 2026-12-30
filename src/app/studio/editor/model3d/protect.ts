import { BufferTarget, CanvasSink, Conversion, Mp4OutputFormat, Output } from 'mediabunny';
import { inspect, input } from '@/lib/timeline/media';
import { assetFor, protectedTake, type Shot as Scene } from '@/lib/timeline/story';
import type { Asset, Project } from '@/lib/timeline/model';
import { openProject, printable, sample, shots, type Shot, type Transform } from './document';
import { condensation, preserveForeground, shouldChill } from './contact';
import { SetRenderer } from './renderer';
import { checkMatch, createTracker, smoothTrack } from './tracking';

export async function productModel(file: File) {
    const doc = await openProject(file);
    const parts = doc.parts.filter((p) => !p.hidden && printable(p.kind));
    if (parts.length !== 1) throw Error('Show one can, bottle, tube or carton in the 3D project.');
    const part = parts[0];
    if (!part.label.trim() && !part.artwork)
        throw Error('Add text or artwork to the product first.');
    return {
        ...doc,
        shadows: false,
        parts: [{ ...part, pose: sample(part, doc.labelAt ?? 0), keys: [] }],
    } as Shot;
}

function surface(width: number, height: number, read = false) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: read });
    if (!ctx) throw Error('Canvas unavailable on this device.');
    return ctx;
}
type Progress = (text: string) => void;
export async function protectLabel(
    asset: Asset,
    model: File,
    signal: AbortSignal,
    progress: Progress,
    finish: Scene['labelFinish'] = 'auto',
    direction = '',
) {
    const doc = await productModel(model);
    const [w, h] = shots[doc.format];
    const { width, height, duration, origin } = asset;
    if (asset.kind !== 'video' || duration > 16 || width * height > 2560 * 1440)
        throw Error('Use a product shot up to 16 seconds and 1440p.');
    if (Math.abs((width * h) / height / w - 1) > 0.01)
        throw Error('Match the clip shape to your 3D project.');
    signal.throwIfAborted();
    const renderer = new SetRenderer(document.createElement('canvas'));
    const layer = renderer.gl.domElement;
    const source = input(asset.file);
    try {
        await renderer.prepare(doc);
        const video = await source.getPrimaryVideoTrack();
        if (!video) throw Error('Select a video clip.');
        const scale = 256 / Math.max(w, h);
        const part = doc.parts[0];
        const small = surface(Math.round(w * scale), Math.round(h * scale), true);
        const read = (image: CanvasImageSource) => {
            const { width, height } = small.canvas;
            small.clearRect(0, 0, width, height);
            small.drawImage(image, 0, 0, width, height);
            return small.getImageData(0, 0, width, height);
        };
        const sink = new CanvasSink(video, {
            width: small.canvas.width,
            height: small.canvas.height,
            fit: 'fill',
            poolSize: 1,
        });
        const count = Math.max(1, Math.ceil(duration * 8));
        const times = Array.from({ length: count + 1 }, (_, i) => origin + (duration * i) / count);
        times[count] -= Math.min(0.005, duration / 4);
        const poses: Transform[] = [];
        let track: ReturnType<typeof createTracker> | undefined;
        for await (const frame of sink.canvasesAtTimestamps(times)) {
            signal.throwIfAborted();
            if (!frame) throw Error('Couldn’t read a frame of this clip.');
            progress('Tracking label · ' + Math.round((poses.length / count) * 100) + '%');
            const pixels = read(frame.canvas);
            if (!track) {
                renderer.draw(doc, 0, scale, true);
                track = createTracker(
                    read(layer),
                    pixels,
                    renderer.registration(part.id),
                    part.pose,
                );
            } else {
                part.pose = track(pixels);
                renderer.draw(doc, 0, scale, true);
                checkMatch(read(layer), pixels, false);
            }
            poses.push(part.pose);
        }
        if (poses.length !== times.length) throw Error('Couldn’t track the entire clip.');
        part.keys = smoothTrack(smoothTrack(poses)).map((p, i) => ({
            ...p,
            at: i / count,
            ease: 'Linear',
        }));
        signal.throwIfAborted();
        const result = surface(width, height, true);
        const proof = surface(width, height, true);
        const wet = shouldChill(part, finish, direction) ? condensation(part) : undefined;
        const target = new BufferTarget();
        const output = new Output({
            format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
            target,
        });
        const conversion = await Conversion.init({
            input: source,
            output,
            tracks: 'primary',
            video: {
                codec: 'avc',
                bitrate: Math.min(30000000, Math.max(6000000, width * height * 14)),
                allowTransformationMetadata: false,
                process(frame) {
                    signal.throwIfAborted();
                    const t = Math.min(1, Math.max(0, (frame.timestamp - origin) / duration));
                    frame.draw(result, 0, 0, width, height);
                    renderer.draw(doc, t, width / w, true);
                    if (renderer.gl.getContext().isContextLost())
                        throw Error('The 3D renderer stopped.');
                    proof.clearRect(0, 0, width, height);
                    proof.drawImage(layer, 0, 0, width, height);
                    const live = result.getImageData(0, 0, width, height);
                    const contact = preserveForeground(
                        live,
                        proof.getImageData(0, 0, width, height),
                    );
                    wet?.(live, renderer.modelProjection(part.id), t * duration, contact);
                    result.putImageData(live, 0, 0);
                    return result.canvas;
                },
            },
            audio: { codec: 'aac' },
            showWarnings: false,
        });
        if (!conversion.isValid || conversion.discardedTracks.length)
            throw Error(
                'Unable to preserve the video and audio. Try an H.264 MP4 with AAC audio in Chrome.',
            );
        conversion.onProgress = (f) => progress('Rendering label · ' + Math.round(f * 100) + '%');
        const cancel = () => {
            void conversion.cancel();
        };
        signal.throwIfAborted();
        signal.addEventListener('abort', cancel, { once: true });
        try {
            await conversion.execute();
        } finally {
            signal.removeEventListener('abort', cancel);
        }
        signal.throwIfAborted();
        if (!target.buffer) throw Error('Couldn’t encode the protected clip.');
        return new File(
            [target.buffer],
            asset.file.name.replace(/\.[^.]*$/, '') + ' · Protected.mp4',
            { type: 'video/mp4' },
        );
    } finally {
        source.dispose();
        renderer.dispose();
        renderer.gl.forceContextLoss();
    }
}

export async function protectScene(
    p: Project,
    id: string,
    model: File,
    wrap: (m: Asset) => Asset,
    signal: AbortSignal,
    progress: Progress,
) {
    const scene = p.story?.shots.find((s) => s.id === id);
    const take = scene?.video[0];
    const source = assetFor(p, take);
    if (!source || !take || take.protectedFrom) throw Error('Choose the original video first.');
    if (p.media.length >= 48) throw Error('Make room in the media library for another take.');
    const clip = await protectLabel(source, model, signal, progress, scene.labelFinish, scene.text);
    signal.throwIfAborted();
    const corrected = await inspect(clip, 'contain');
    signal.throwIfAborted();
    if (
        corrected.audio !== source.audio ||
        Math.abs(corrected.duration - source.duration) > 0.045 ||
        corrected.width !== source.width ||
        corrected.height !== source.height
    )
        throw Error('Couldn’t preserve the source audio, size or timing.');
    return protectedTake(p, id, take, wrap(corrected), model);
}
