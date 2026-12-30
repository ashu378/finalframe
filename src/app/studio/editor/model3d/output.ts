import { fps, stem, type Shot } from './document';
import type { SetRenderer } from './renderer';

export function download(file: File) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
export async function renderFile(
    renderer: SetRenderer,
    doc: Shot,
    at: number,
    format: 'png' | 'mp4' | 'alpha',
    signal: AbortSignal,
    progress: (message: string) => void,
) {
    if (doc.parts.every((part) => part.hidden)) throw Error('Show an object before exporting.');
    await renderer.prepare(doc);
    const canvas = renderer.gl.domElement;
    try {
        signal.throwIfAborted();
        if (format !== 'mp4') {
            renderer.draw(doc, at, 1, format === 'alpha');
            const image = await new Promise<Blob>((resolve, reject) =>
                canvas.toBlob(
                    (blob) => (blob ? resolve(blob) : reject(Error('Could not encode this frame.'))),
                    'image/png',
                ),
            );
            signal.throwIfAborted();
            return new File([image], stem(doc) + '.png', { type: 'image/png' });
        }
        const {
            BufferTarget,
            CanvasSource,
            Mp4OutputFormat,
            Output,
            BlobSource,
            Input,
            MP4,
            canEncodeVideo,
        } = await import('mediabunny');
        renderer.draw(doc, 0);
        if (
            !(await canEncodeVideo('avc', {
                width: canvas.width,
                height: canvas.height,
                bitrate: 5000000,
            }))
        )
            throw Error('MP4 needs H.264 encoding. Use a browser with WebCodecs or export a PNG.');
        const frames = doc.duration * fps;
        const target = new BufferTarget();
        const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
        const track = new CanvasSource(canvas, { codec: 'avc', bitrate: 5000000 });
        output.addVideoTrack(track, { frameRate: fps });
        try {
            await output.start();
            for (let i = 0; i < frames; i++) {
                signal.throwIfAborted();
                renderer.draw(doc, i / frames);
                await track.add(i / fps, 1 / fps);
                if (i % 4 === 0) {
                    progress('Rendering ' + (i + 1) + ' / ' + frames);
                    await new Promise((resolve) => setTimeout(resolve, 0));
                }
            }
            track.close();
            await output.finalize();
        } catch (error) {
            await output.cancel().catch(() => {});
            throw error;
        }
        signal.throwIfAborted();
        if (!target.buffer) throw Error('The video was empty. Try a shorter scene.');
        const file = new File([target.buffer], stem(doc) + '.mp4', { type: 'video/mp4' });
        const input = new Input({ source: new BlobSource(file), formats: [MP4] });
        try {
            const video = await input.getPrimaryVideoTrack();
            if (
                !video ||
                (await video.computePacketStats()).packetCount !== frames ||
                Math.abs((await video.computeDuration()) - doc.duration) > 1 / fps
            )
                throw Error('Could not verify the rendered video duration.');
        } finally {
            input.dispose();
        }
        return file;
    } finally {
        if (!signal.aborted || !renderer.gl.getContext().isContextLost()) renderer.draw(doc, at);
    }
}
