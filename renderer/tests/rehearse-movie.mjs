// Local rehearsal with existing canonical MP4s. No upload, credentials or provider.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { InjectableFFmpegAdapter, InjectableFFprobeAdapter } from '../dist/media/ffmpeg.js';
import { composeMovie, planMovieExport, MOVIE_LIMITS } from '../dist/movie/contracts.js';
import { mergeMovie } from '../dist/movie/merge.js';

const inputs = process.argv.slice(2);
const storageUrl = checksum => 'https://fixture.convex.cloud/api/storage/' + checksum;
assert(inputs.length >= 2 && inputs.length <= MOVIE_LIMITS.maxComponents,
    'Pass two or more local MP4 components in playback order.');
const ffmpeg = new InjectableFFmpegAdapter();
const ffprobe = new InjectableFFprobeAdapter();
const components = [];
const files = new Map();
let output;
let startFrame = 0;
let bytes = 0;
for (const [index, arg] of inputs.entries()) {
    const file = resolve(arg);
    const info = await stat(file);
    bytes += info.size;
    assert(info.isFile() && bytes <= MOVIE_LIMITS.maxInputBytes, 'Invalid or oversized input');
    const { streams } = await ffprobe.probe(file);
    const video = streams.find(s => s.codec_type === 'video');
    const audio = streams.find(s => s.codec_type === 'audio');
    assert(video?.codec_name === 'h264' && audio?.codec_name === 'aac' &&
        Number(audio.sample_rate) === 48000 && audio.channels === 2,
        'Each clip must have H.264 picture and 48 kHz stereo AAC.');
    assert(info.size > 16, 'Incomplete MP4');
    const [n, d] = video.avg_frame_rate.split('/').map(Number);
    const preset = { width: video.width, height: video.height, fps: n / d,
        codec: 'h264', audioSampleRate: 48000, audioChannels: 2 };
    output ??= preset;
    assert.deepEqual(preset, output, 'Use one picture size and frame rate.');
    const durationInFrames = Number(video.nb_frames);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    const checksum = hash.digest('hex');
    const url = storageUrl(checksum);
    if (!files.has(url)) files.set(url, { file, byteSize: info.size, downloads: 0 });
    components.push({
        componentId: 'clip-' + index, orderIndex: index, chapterId: 'chapter-' + index,
        chapterTitle: 'Clip ' + (index + 1), productionId: 'production-' + index,
        productionVersionId: 'version-' + index, timelineId: 'timeline-' + index,
        timelineVersionNumber: 1, manifestId: 'manifest-' + index, manifestVersion: 5,
        sourceManifestSha256: checksum, startFrame, durationInFrames,
        sourceMap: [{ itemId: 'item-' + index, kind: 'VIDEO', trackId: 'picture',
            startFrame: 0, durationInFrames, sourceTimelineStartFrame: 0 }],
    });
    startFrame += durationInFrames;
}

const projectId = 'rehearsal';
const movieVersionId = 'local-v1';
const header = await composeMovie({ projectId, movieVersionId, output, components });
const plan = await planMovieExport(header, components, { scope: 'MOVIE' });
const parts = plan.parts.map((part, orderIndex) => {
    const component = components[orderIndex];
    assert.equal(component.componentId, part.componentId);
    const checksum = component.sourceManifestSha256;
    const url = storageUrl(checksum);
    return { ...part, partId: 'part-' + orderIndex, orderIndex, url, checksum,
        sourceManifestId: component.manifestId, storageId: checksum, byteSize: files.get(url).byteSize,
        renderJobId: 'completed-' + orderIndex, sourceDurationInFrames: component.durationInFrames };
});
const request = {
    version: 1, kind: 'finalframe.movie-merge', mediaAbi: 'fixture-pcm-v1', jobId: 'local-job',
    projectId, movieVersionId, movieExportId: 'local-export', planHash: plan.planHash,
    idempotencyKey: 'local-export', attempt: 1, leaseId: 'local-first',
    callbackUrl: 'https://fixture.convex.site/renderer/movie-callback',
    heartbeatUrl: 'https://fixture.convex.site/renderer/movie-heartbeat',
    storageUploadUrl: 'https://fixture.convex.cloud/api/storage/upload',
    output: { ...output, durationInFrames: plan.durationInFrames }, parts,
};

// Simulate a truncated last unique download. Reuse all verified sources on retry.
const directory = await mkdtemp(join(tmpdir(), 'finalframe-rehearsal-'));
const workRoot = join(directory, 'work');
const outputPath = join(directory, 'movie.mp4');
const last = [...files.values()].at(-1);
const options = {
    allowedHosts: ['fixture.convex.cloud'], workRoot, outputPath, ffmpeg, ffprobe,
    allowRamFilesystem: true,
    fetch: async (url, init) => {
        assert.equal(init.redirect, 'error');
        const source = files.get(String(url));
        assert(source, 'Unexpected source');
        source.downloads++;
        const truncate = source === last && source.downloads === 1;
        const stream = createReadStream(source.file, truncate ? { end: 15 } : {});
        return new Response(Readable.toWeb(stream));
    },
};
try {
    await assert.rejects(mergeMovie(request, options), /checksum changed/);
    const result = await mergeMovie({ ...request, attempt: 2, leaseId: 'local-retry' }, options);
    for (const source of files.values()) assert.equal(source.downloads, source === last ? 2 : 1);
    assert(result.verification.hasAudio);
    const probe = await ffprobe.probe(outputPath);
    const picture = probe.streams.find(s => s.codec_type === 'video');
    const audio = probe.streams.find(s => s.codec_type === 'audio');
    assert.equal(Number(picture.nb_frames), startFrame);
    assert(Math.abs(Number(audio.duration) - startFrame / output.fps) <= 1024 / 48000);
    await ffmpeg.execute(['-v', 'error', '-xerror', '-protocol_whitelist', 'file,pipe', '-i', outputPath, '-map', '0:v:0',
        '-map', '0:a:0', '-f', 'null', '-'], { timeoutMs: MOVIE_LIMITS.workTimeoutMs, maxOutputBytes: 8192 });
    console.log(JSON.stringify({ outputPath, frames: startFrame, ...output, seconds: startFrame / output.fps,
        uniqueSources: files.size, retries: 1, reusedAfterRetry: files.size - 1, checksum: result.checksum }));
} catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
} finally {
    await rm(workRoot, { recursive: true, force: true });
}
