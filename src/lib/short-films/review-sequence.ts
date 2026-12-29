import type { Finding } from './cut-analysis';
import { inspectSound, scanMedia } from './inspect-media';

interface Window {
    startSeconds: number;
    trimStartSeconds: number;
    durationSeconds: number;
    assetId: string;
    mimeType: string;
}

export interface SavedSequence {
    clips: (Window & { audioPolicy: 'MUTE' | 'KEEP_SOURCE' })[];
    audio: (Window & { gain?: number; kind?: string })[];
}

// Only the authenticated same-origin asset route can supply the bytes. The
// signed preview URL and user-entered text are never used as fetch targets.
export async function loadSavedAsset(id: string, signal: AbortSignal, remaining: number) {
    if (!/^[a-z0-9]{20,40}$/.test(id)) throw Error('Missing media identifier.');
    const response = await fetch('/api/download/asset/' + id, {
        cache: 'no-store',
        redirect: 'error',
        signal,
    });
    const declared = response.headers.get('content-length');
    const size = declared === null ? undefined : Number(declared);
    if (
        !response.ok ||
        !response.body ||
        (size != null && (!Number.isSafeInteger(size) || size <= 0 || size > remaining))
    ) {
        await response.body?.cancel();
        throw Error('The media cannot be checked here.');
    }
    // A streamed download can omit Content-Length. Enforce the limit on the
    // bytes received as well, before constructing a media blob.
    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let bytes = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            signal.throwIfAborted();
            bytes += value.byteLength;
            if (bytes > remaining) throw Error('Selection exceeds the size limit.');
            chunks.push(value as Uint8Array<ArrayBuffer>);
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
    if (!bytes || (size != null && bytes !== size)) throw Error('Incomplete transfer.');
    return new Blob(chunks, { type: response.headers.get('content-type') ?? '' });
}

export async function reviewSequence(
    cut: SavedSequence,
    signal: AbortSignal,
    status: (message: string) => void,
) {
    const issues: Finding[] = [];
    const cache = new Map<string, Blob>();
    let remaining = 256 * 1024 * 1024;
    let checked = 0,
        skipped = 0;
    const jobs = [
        ...cut.clips.map((clip, i) => ({
            clip,
            label: 'Shot ' + (i + 1),
            sound: false,
            muted: clip.audioPolicy === 'MUTE',
        })),
        ...cut.audio.map((clip, i) => ({
            clip,
            label: 'Audio ' + (i + 1),
            sound: true,
            muted: clip.gain === 0,
        })),
    ];
    for (const { clip, label, sound, muted } of jobs) {
        signal.throwIfAborted();
        if ((sound && muted) || (!sound && !clip.mimeType.startsWith('video/'))) {
            skipped++;
            continue;
        }
        status('Checking ' + label.toLowerCase() + '…');
        const { assetId, startSeconds, trimStartSeconds: start, durationSeconds: duration } = clip;
        try {
            if (!cache.has(assetId)) {
                const blob = await loadSavedAsset(assetId, signal, remaining);
                remaining -= blob.size;
                cache.set(assetId, blob);
            }
            const file = cache.get(assetId)!;
            const findings = sound
                ? await inspectSound(file, start, duration, signal)
                : (await scanMedia(file, signal, false, { start, duration, muted })).findings;
            for (const item of findings)
                issues.push({ at: startSeconds + item.at, note: label + ' · ' + item.note });
            checked++;
        } catch {
            signal.throwIfAborted();
            issues.push({
                at: startSeconds,
                note: label + ' · Could not check this source. Play it manually.',
            });
        }
    }
    return { checked, skipped, issues: issues.sort((a, b) => a.at - b.at) };
}
