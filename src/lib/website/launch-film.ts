import type { WebsiteScene } from './types';

export const FILM_SECONDS = 24;
export interface FilmCopy {
    opening: string;
    feature: string;
    ending: string;
}
export function defaultFilmCopy(scenes: WebsiteScene[]): FilmCopy {
    const first = scenes[0];
    return {
        opening: first.headline,
        feature: scenes[1]?.headline || first.description || first.brand,
        ending: first.callToAction,
    };
}
const decodeImage = (data: string) => {
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + data;
    return image.decode().then(() => image);
};
export async function prepareFilm(scenes: WebsiteScene[]) {
    const [desktop, mobile, feature, product, logo, photo, backing] =
        await Promise.all([
            decodeImage(scenes[0].desktop),
            decodeImage(scenes[0].mobile),
            decodeImage((scenes[1] || scenes[0]).desktop),
            scenes[0].turntable ? decodeImage(scenes[0].turntable) : undefined,
            scenes[0].logo ? decodeImage(scenes[0].logo) : undefined,
            scenes[0].productImage
                ? decodeImage(scenes[0].productImage)
                : undefined,
            scenes[0].supportingImage
                ? decodeImage(scenes[0].supportingImage)
                : undefined,
        ]);
    let devices:
        | ReturnType<typeof import('./devices').deviceImages>
        | undefined;
    try {
        const { deviceImages } = await import('./devices');
        devices = deviceImages(desktop, mobile, feature);
    } catch {
        /* A browser without WebGL can still composite the exact screens in 2D. */
    }
    return { desktop, mobile, feature, product, devices, logo, photo, backing };
}
type Frames = Awaited<ReturnType<typeof prepareFilm>>;
type Device = 'laptop' | 'monitor' | 'phone';
function rectangle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string | CanvasGradient,
) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
}
function drawDevice(
    ctx: CanvasRenderingContext2D,
    device: Device,
    image: HTMLImageElement,
    width: number,
) {
    const phone = device === 'phone';
    const edge = phone ? 6 : 8;
    const height = (width * image.height) / image.width;
    const x = -width / 2,
        y = -height / 2;
    const metal = ctx.createLinearGradient(x, y, -x, -y);
    metal.addColorStop(0, '#edeef2');
    metal.addColorStop(0.23, '#797d86');
    metal.addColorStop(0.53, '#33353b');
    metal.addColorStop(1, '#dadbe0');
    if (device === 'monitor') {
        rectangle(
            ctx,
            -width * 0.04,
            height / 2,
            width * 0.08,
            height * 0.17,
            3,
            metal,
        );
        rectangle(ctx, -width * 0.13, height * 0.65, width * 0.26, 8, 4, metal);
    }
    ctx.shadowColor = '#0008';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 14;
    rectangle(
        ctx,
        x - edge,
        y - edge,
        width + edge * 2,
        height + edge * 2,
        phone ? 35 : 13,
        metal,
    );
    ctx.shadowColor = 'transparent';
    ctx.shadowOffsetY = 0;
    rectangle(
        ctx,
        x - edge + 2,
        y - edge + 2,
        width + 2 * edge - 4,
        height + 2 * edge - 4,
        phone ? 32 : 11,
        '#111216',
    );
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, phone ? 26 : 4);
    ctx.clip();
    ctx.drawImage(image, x, y, width, height);
    ctx.restore();
    if (device === 'laptop') {
        ctx.fillStyle = metal;
        ctx.beginPath();
        ctx.moveTo(x - 3, -y + edge);
        ctx.lineTo(-x + 3, -y + edge);
        ctx.lineTo(-x + width * 0.09, -y + edge + 12);
        ctx.lineTo(x - width * 0.09, -y + edge + 12);
        ctx.closePath();
        ctx.fill();
        rectangle(
            ctx,
            x - width * 0.09,
            -y + edge + 11,
            width * 1.18,
            5,
            2,
            '#63666c',
        );
    }
}
function drawText(
    ctx: CanvasRenderingContext2D,
    value: string,
    x: number,
    y: number,
    maxWidth: number,
    size: number,
    color: string,
    font: string,
    maxLines = 3,
) {
    const words = value.trim().split(/\s+/);
    let lines: string[] = [];
    for (; size >= 16; size -= 2) {
        ctx.font = '600 ' + size + 'px ' + font;
        lines = [];
        let current = '';
        for (const word of words) {
            if (
                current &&
                ctx.measureText(current + ' ' + word).width > maxWidth
            ) {
                lines.push(current);
                current = '';
            }
            current = current ? current + ' ' + word : word;
        }
        if (current) lines.push(current);
        if (lines.length <= maxLines) break;
    }
    ctx.fillStyle = color;
    lines.forEach((line, i) =>
        ctx.fillText(line, x, y + i * (size + 5), maxWidth),
    );
}
export function drawFilm(
    ctx: CanvasRenderingContext2D,
    time: number,
    scene: WebsiteScene,
    frames: Frames,
    copy: FilmCopy,
) {
    const shot = Math.min(3, Math.floor(time / 6));
    const phase = Math.min(1, (time - shot * 6) / 6);
    const enter = 1 - Math.pow(1 - Math.min(1, phase * 7), 3);
    const light = shot === 1 || shot === 3;
    const ink = light ? '#14171c' : '#ffffff';
    const accent = CSS.supports('color', scene.color) ? scene.color : '#bce86b';
    const font = scene.font || 'Arial, sans-serif';
    ctx.save();
    ctx.scale(ctx.canvas.width / 1280, ctx.canvas.height / 720);
    ctx.fillStyle = light ? '#e9ece8' : '#101316';
    ctx.fillRect(0, 0, 1280, 720);
    ctx.save();
    if (frames.backing) {
        ctx.globalAlpha = light ? 0.18 : 0.36;
        ctx.drawImage(frames.backing, 0, 0, 1280, 720);
    }
    ctx.globalAlpha = light ? 0.19 : 0.27;
    const glow = ctx.createRadialGradient(1020, 280, 10, 1020, 280, 720);
    glow.addColorStop(0, accent);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1280, 720);
    ctx.restore();
    ctx.fillStyle = ink;
    ctx.font = '600 24px ' + font;
    if (frames.logo) {
        const scale = Math.min(
            130 / frames.logo.width,
            40 / frames.logo.height,
        );
        const width = frames.logo.width * scale,
            height = frames.logo.height * scale;
        ctx.drawImage(frames.logo, 64, 54 - height / 2, width, height);
    } else ctx.fillText(scene.brand, 64, 72, 500);
    const device: Device =
        shot === 1 ? 'monitor' : shot === 2 ? 'phone' : 'laptop';
    const image =
        shot === 1
            ? frames.feature
            : shot === 2
              ? frames.mobile
              : frames.desktop;
    const wide = shot === 1;
    const x = wide ? 640 : 900,
        y = wide ? 374 : 377;
    ctx.save();
    ctx.translate(x + (1 - enter) * 52, y);
    ctx.scale(0.98 + phase * 0.04, 0.98 + phase * 0.04);
    if (shot === 2 && frames.product) {
        const frame = Math.min(35, Math.floor(phase * 36));
        ctx.drawImage(
            frames.product,
            (frame % 6) * 400,
            Math.floor(frame / 6) * 400,
            400,
            400,
            -230,
            -230,
            460,
            460,
        );
    } else if (shot === 2 && frames.photo) {
        const scale = Math.min(
            530 / frames.photo.width,
            500 / frames.photo.height,
        );
        const width = frames.photo.width * scale,
            height = frames.photo.height * scale;
        ctx.drawImage(frames.photo, -width / 2, -height / 2, width, height);
    } else if (frames.devices) {
        const view = frames.devices[device];
        const width = wide ? 845 : device === 'phone' ? 328 : 655;
        const height = (width * view.height) / view.width;
        ctx.drawImage(view, -width / 2, -height / 2, width, height);
    } else
        drawDevice(
            ctx,
            device,
            image,
            wide ? 775 : device === 'phone' ? 244 : 563,
        );
    ctx.restore();
    const text =
        shot === 0 ? copy.opening : shot === 3 ? copy.ending : copy.feature;
    if (wide) {
        drawText(ctx, text, 64, 660, 1140, 34, ink, font, 2);
    } else {
        ctx.save();
        ctx.translate(0, (1 - enter) * 16);
        ctx.globalAlpha = 0.35 + 0.65 * enter;
        drawText(ctx, text, 64, 295, 475, shot === 2 ? 43 : 62, ink, font, 4);
        ctx.restore();
        if (shot === 3)
            drawText(
                ctx,
                new URL(scene.source).hostname.replace(/^www\./, ''),
                66,
                538,
                450,
                25,
                ink,
                font,
                2,
            );
    }
    ctx.restore();
}
function score(ctx: AudioContext, dest: AudioNode) {
    const pitches = [146.83, 174.61, 220, 196];
    const beginning = ctx.currentTime;
    for (let beat = 0; beat < 48; beat++) {
        const bar = Math.floor(beat / 12),
            t = beginning + 0.5 * beat;
        const osc = ctx.createOscillator(),
            gain = ctx.createGain();
        osc.type = beat % 3 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = pitches[bar] * [1, 2, 1.5, 2.5][beat % 4];
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(
            beat % 3 === 0 ? 0.13 : 0.055,
            t + 0.025,
        );
        gain.gain.exponentialRampToValueAtTime(
            0.0001,
            Math.min(t + 0.47, beginning + FILM_SECONDS),
        );
        osc.connect(gain);
        gain.connect(dest);
        osc.start(t);
        osc.stop(t + 0.48);
    }
}
export async function exportFilm(
    scene: WebsiteScene,
    frames: Frames,
    copy: FilmCopy,
    signal: AbortSignal,
) {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext('2d');
    const mimeType = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4',
    ].find(
        (type) =>
            typeof MediaRecorder !== 'undefined' &&
            MediaRecorder.isTypeSupported(type),
    );
    if (!ctx || !mimeType || !canvas.captureStream)
        throw new Error(
            'Open this project in a browser with MP4 recording support, such as Chrome or Safari.',
        );
    signal.throwIfAborted();
    const audio = new AudioContext();
    const stream = canvas.captureStream(30);
    let frame = 0;
    try {
        await audio.resume();
        const dest = audio.createMediaStreamDestination();
        stream.addTrack(dest.stream.getAudioTracks()[0]);
        drawFilm(ctx, 0, scene, frames, copy);
        const recorder = new MediaRecorder(stream, {
            mimeType,
            videoBitsPerSecond: 5_000_000,
        });
        const chunks: Blob[] = [];
        const complete = new Promise<Blob>((resolve, reject) => {
            recorder.ondataavailable = (e) => {
                if (e.data.size) chunks.push(e.data);
            };
            recorder.onerror = () =>
                reject(new Error('The browser could not encode this film.'));
            recorder.onstop = () =>
                signal.aborted
                    ? reject(new Error('Export cancelled.'))
                    : resolve(new Blob(chunks, { type: 'video/mp4' }));
        });
        const stop = () => {
            if (recorder.state !== 'inactive') recorder.stop();
        };
        signal.addEventListener('abort', stop, { once: true });
        try {
            signal.throwIfAborted();
            recorder.start(1000);
            score(audio, dest);
            const start = audio.currentTime;
            const tick = () => {
                if (recorder.state === 'inactive') return;
                const elapsed = audio.currentTime - start;
                drawFilm(
                    ctx,
                    Math.min(elapsed, FILM_SECONDS - 0.001),
                    scene,
                    frames,
                    copy,
                );
                if (elapsed >= FILM_SECONDS) stop();
                else frame = requestAnimationFrame(tick);
            };
            tick();
            return await complete;
        } finally {
            signal.removeEventListener('abort', stop);
            stop();
        }
    } finally {
        cancelAnimationFrame(frame);
        stream.getTracks().forEach((track) => track.stop());
        await audio.close();
    }
}
