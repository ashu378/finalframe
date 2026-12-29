import {
    AudioBufferSink,
    AudioBufferSource,
    BufferTarget,
    CanvasSource,
    Mp4OutputFormat,
    Output,
    VideoSampleSink,
    type InputAudioTrack,
} from 'mediabunny';
import { copyPcm, planAssembly, type SourceClip } from './assembly';
import { formats, type FilmFormat } from './catalog';
import { openMovie, maxSeconds } from './inspect-media';
import { paint } from './paint-cut';

type Part = ReturnType<typeof planAssembly>['parts'][number];

async function prepareSound(
    track: InputAudioTrack | null,
    part: Part,
    fps: number,
    signal: AbortSignal,
) {
    const length = part.count * (48000 / fps);
    const combined = new AudioBuffer({ length, sampleRate: 48000, numberOfChannels: 2 });
    if (!track) return combined;
    const begin = part.scan.origin + part.start,
        end = part.scan.origin + part.end;
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(begin, end)) {
        signal.throwIfAborted();
        if (buffer.numberOfChannels > 2) throw Error('Choose a stereo or mono track for this edit.');
        for (let c = 0; c < 2; c++) {
            copyPcm(
                combined.getChannelData(c),
                buffer.getChannelData(c % buffer.numberOfChannels),
                buffer.sampleRate,
                timestamp - begin,
            );
        }
    }
    return combined;
}

export async function assembleFilm(
    clips: SourceClip[],
    trim: boolean,
    format: FilmFormat,
    title: string,
    signal: AbortSignal,
    update: (percent: number) => void,
) {
    const { parts, fps, frames, hasAudio } = planAssembly(clips, trim);
    if (frames / fps > maxSeconds) throw Error('Keep each automatic edit within five minutes.');
    const { width, height } = formats[format];
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw Error('This browser cannot draw video frames.');
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const picture = new CanvasSource(canvas, {
        codec: 'avc',
        bitrate: fps > 30 ? 9_000_000 : 6_000_000,
    });
    const audio = hasAudio ? new AudioBufferSource({ codec: 'aac', bitrate: 192000 }) : null;
    output.addVideoTrack(picture, { frameRate: fps });
    if (audio) output.addAudioTrack(audio);
    try {
        await output.start();
        for (const part of parts) {
            signal.throwIfAborted();
            const input = openMovie(part.file);
            try {
                const track = await input.getPrimaryVideoTrack();
                if (!track) throw Error('A picture track is missing.');
                const sound = audio
                    ? await prepareSound(
                          part.muted ? null : await input.getPrimaryAudioTrack(),
                          part,
                          fps,
                          signal,
                      )
                    : null;
                if (sound && audio) await audio.add(sound);
                const start = part.scan.origin + part.start;
                const times = Array.from(
                    { length: part.count },
                    (_, i) => start + Math.min(part.end - part.start - 0.000001, (i + 0.5) / fps),
                );
                let i = 0;
                for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times)) {
                    if (!sample)
                        throw Error('A source frame is missing. Review the clip before joining it.');
                    try {
                        signal.throwIfAborted();
                        const frame = part.first + i;
                        paint(ctx, sample, part, i / fps, title, frame / fps, frames / fps, sound);
                        await picture.add(frame / fps, 1 / fps);
                        if (i % 8 === 0) update(Math.floor((100 * (frame + 1)) / frames));
                        i++;
                    } finally {
                        sample.close();
                    }
                }
                if (i !== part.count)
                    throw Error('The picture ended early. The incomplete export was discarded.');
            } finally {
                input.dispose();
            }
        }
        picture.close();
        audio?.close();
        await output.finalize();
    } catch (error) {
        await output.cancel().catch(() => {});
        throw error;
    }
    signal.throwIfAborted();
    if (!target.buffer) throw Error('The export returned no frames.');
    const name =
        (title
            .trim()
            .replace(/[^\p{L}\p{N} _-]+/gu, '')
            .trim() || 'Final Frame') + ' - Auto edit.mp4';
    const file = new File([target.buffer], name, { type: 'video/mp4' });
    const check = openMovie(file);
    try {
        const video = await check.getPrimaryVideoTrack(),
            sound = await check.getPrimaryAudioTrack();
        if (
            !video ||
            (await video.computePacketStats()).packetCount !== frames ||
            Math.abs((await video.computeDuration()) - frames / fps) > 1 / fps ||
            (hasAudio && (!sound || Math.abs((await sound.computeDuration()) - frames / fps) > 0.05))
        )
            throw Error('Export timing needs review. Keep the originals and try a different browser.');
    } finally {
        check.dispose();
    }
    return file;
}
