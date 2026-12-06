import {
    AudioBufferSource,
    BlobSource,
    BufferTarget,
    CanvasSink,
    CanvasSource,
    EncodedAudioPacketSource,
    EncodedPacketSink,
    canEncodeAudio,
    Input,
    MP4,
    Mp4OutputFormat,
    Output,
    QUALITY_HIGH,
} from 'mediabunny';
import { formats, type Film, type FilmFormat } from './catalog';
import { drawShot } from './picture';

async function asset(path: string, signal: AbortSignal) {
    const response = await fetch(path, { signal });
    if (!response.ok)
        throw new Error('A film asset could not be loaded. Try again.');
    return response.blob();
}
async function photo(blob: Blob) {
    const image = new Image(),
        url = URL.createObjectURL(blob);
    try {
        image.src = url;
        await image.decode();
        return image;
    } finally {
        URL.revokeObjectURL(url);
    }
}
export async function exportShort(
    film: Film,
    title: string,
    format: FilmFormat,
    musicOnly: boolean,
    portrait: File | null,
    voice: File | null,
    signal: AbortSignal,
    progress: (value: number) => void,
) {
    if (typeof VideoEncoder === 'undefined')
        throw new Error(
            'MP4 encoding is unavailable in this browser. Try a recent Safari or Chrome, or download a finished film.',
        );
    const { width, height } = formats[format],
        canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('The browser could not open the film canvas.');
    const fps = 24,
        total = film.seconds * fps;

    const useScore = musicOnly || voice || !film.voice;
    const score = await asset(
        '/studio/scores/' + film.id + (useScore ? '-music' : '') + '.m4a',
        signal,
    );
    async function mix(
        audio: OfflineAudioContext,
        blob: Blob,
        level: number,
        spoken: boolean,
    ) {
        const track = audio.createBufferSource();
        track.buffer = await audio.decodeAudioData(await blob.arrayBuffer());
        if (spoken && track.buffer.duration > film.seconds + 0.2)
            throw new Error(
                'Your recording is longer than this film. Use a shorter take or choose a longer film.',
            );
        const gain = audio.createGain();
        gain.gain.value = level;
        track.connect(gain).connect(audio.destination);
        track.start();
    }

    const personal = portrait ? await photo(portrait) : undefined;
    const target = new BufferTarget(),
        output = new Output({ format: new Mp4OutputFormat(), target });
    const video = new CanvasSource(canvas, {
        codec: 'avc',
        quality: QUALITY_HIGH,
        keyFrameInterval: 2,
    });
    const soundtrack = voice
        ? new AudioBufferSource({ codec: 'aac', bitrate: 128000 })
        : new EncodedAudioPacketSource('aac');
    output.addVideoTrack(video, { frameRate: fps });
    output.addAudioTrack(soundtrack);
    const pictures = new Map<string, HTMLImageElement>();
    await document.fonts.load('700 48px Bricolage').catch(() => undefined);
    try {
        signal.throwIfAborted();
        await output.start();
        if (voice && soundtrack instanceof AudioBufferSource) {
            if (
                !(await canEncodeAudio('aac', {
                    sampleRate: 48000,
                    numberOfChannels: 2,
                }))
            )
                throw new Error(
                    'This browser cannot encode a new voice recording. Open the studio in a browser with AAC encoding, or use the demo soundtrack.',
                );
            const audio = new OfflineAudioContext(
                2,
                48000 * film.seconds,
                48000,
            );
            await mix(audio, score, 0.32, false);
            await mix(audio, voice, 0.94, true);
            await soundtrack.add(await audio.startRendering());
        } else if (soundtrack instanceof EncodedAudioPacketSource) {
            const source = new Input({
                formats: [MP4],
                source: new BlobSource(score),
            });
            try {
                const track = await source.getPrimaryAudioTrack();
                if (!track)
                    throw new Error('The soundtrack could not be read.');
                const config = await track.getDecoderConfig();
                if (!config)
                    throw new Error(
                        'The soundtrack has no decoder configuration.',
                    );
                let first = true;
                for await (const packet of new EncodedPacketSink(
                    track,
                ).packets()) {
                    signal.throwIfAborted();
                    await soundtrack.add(
                        packet,
                        first ? { decoderConfig: config } : undefined,
                    );
                    first = false;
                }
            } finally {
                source.dispose();
            }
        }
        soundtrack.close();
        for (let k = 0; k < film.shots.length; k++) {
            const path = film.shots[k][2],
                start = Math.round((k * total) / film.shots.length),
                end = Math.round(((k + 1) * total) / film.shots.length);
            let input: Input | undefined;
            try {
                let frames:
                    | ReturnType<CanvasSink['canvasesAtTimestamps']>
                    | undefined;
                if (!personal && path.startsWith('/')) {
                    if (path.endsWith('.mp4')) {
                        input = new Input({
                            formats: [MP4],
                            source: new BlobSource(await asset(path, signal)),
                        });
                        const track = await input.getPrimaryVideoTrack();
                        if (!track)
                            throw new Error('This clip has no picture track.');
                        const length = await track.computeDuration(),
                            first = await track.getFirstTimestamp();
                        const sink = new CanvasSink(track, { poolSize: 2 });
                        frames = sink.canvasesAtTimestamps(
                            Array.from(
                                { length: end - start },
                                (_, j) =>
                                    first +
                                    ((length - 0.05) * j) / (end - start),
                            ),
                        );
                    } else if (!pictures.has(path))
                        pictures.set(
                            path,
                            await photo(await asset(path, signal)),
                        );
                }
                for (let j = start; j < end; j++) {
                    signal.throwIfAborted();
                    const item = frames ? await frames.next() : undefined;
                    const visual =
                        personal ||
                        (!item?.done && item?.value?.canvas) ||
                        pictures.get(path);
                    drawShot(
                        ctx,
                        film,
                        title,
                        k,
                        (j - start) / fps,
                        visual,
                        !!personal,
                    );
                    await video.add(j / fps, 1 / fps);
                    if (j % 8 === 0) progress(Math.floor((j * 100) / total));
                }
            } finally {
                input?.dispose();
            }
        }
        video.close();
        await output.finalize();
        progress(100);
        return new File([target.buffer!], film.id + '-' + format + '.mp4', {
            type: 'video/mp4',
        });
    } finally {
        if (output.state !== 'finalized' && output.state !== 'canceled')
            await output.cancel();
    }
}
