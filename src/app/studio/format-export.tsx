'use client';

import { useEffect, useRef, useState } from 'react';
import { paintEdit, type LocalEdit } from '@/lib/short-films/local-edit';
import type { Finding } from '@/lib/short-films/cut-analysis';
import { formats, type FilmFormat } from '@/lib/short-films/catalog';

export function FormatExport({
    slug,
    sourceFile,
    sourceUrl,
    initialFormat = 'vertical',
    edit,
    onBusy,
}: {
    slug: string;
    sourceFile?: File;
    sourceUrl?: string;
    initialFormat?: FilmFormat;
    edit?: LocalEdit;
    onBusy?: (busy: boolean) => void;
}) {
    const [format, setFormat] = useState<FilmFormat>(initialFormat);
    const [status, setStatus] = useState(''),
        [busy, setBusy] = useState(false);
    const [ready, setReady] = useState<{ file: File; url: string } | null>(null);
    const active = useRef<AbortController | null>(null);
    useEffect(() => () => active.current?.abort(), []);
    useEffect(
        () => () => {
            if (ready) URL.revokeObjectURL(ready.url);
        },
        [ready],
    );

    async function convert() {
        if (active.current) return;
        const controller = new AbortController();
        active.current = controller;
        setBusy(true);
        onBusy?.(true);
        setReady(null);
        setStatus('Preparing your export…');
        let input: import('mediabunny').Input | undefined;
        try {
            const { Input, BlobSource, MP4, Output, Mp4OutputFormat, BufferTarget, Conversion } =
                await import('mediabunny');
            let source: Blob;
            if (sourceFile) {
                source = sourceFile;
            } else {
                const response = await fetch(sourceUrl ?? '/performances/films/' + slug + '.mp4', {
                    signal: controller.signal,
                });
                if (!response.ok) throw Error('The source film could not be loaded.');
                source = await response.blob();
            }
            input = new Input({
                formats: [MP4],
                source: new BlobSource(source),
            });
            const target = new BufferTarget();
            const output = new Output({
                format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
                target,
            });
            const { width, height } = formats[format];
            const paint =
                edit && (edit.fade || edit.captions.length) ? paintEdit(width, height, edit) : undefined;
            if (!(await input.getPrimaryVideoTrack())) throw Error('Choose a file with a video track.');
            const conversion = await Conversion.init({
                input,
                output,
                ...(edit ? { trim: { start: edit.start, end: edit.end } } : {}),
                video: { width, height, fit: 'contain', codec: 'avc', process: paint },
                audio: { codec: 'aac' },
            });
            if (!conversion.isValid || conversion.discardedTracks.length)
                throw Error(
                    'This browser cannot export both picture and sound in this format. You can download the original film.',
                );
            controller.signal.throwIfAborted();
            controller.signal.addEventListener(
                'abort',
                () => {
                    void conversion.cancel();
                },
                { once: true },
            );
            conversion.onProgress = (value) => {
                if (!controller.signal.aborted)
                    setStatus('Exporting · ' + Math.round(value * 100) + '%');
            };
            await conversion.execute();
            controller.signal.throwIfAborted();
            if (!target.buffer) throw Error('The video encoder returned an empty file.');
            const file = new File([target.buffer], slug + '-' + format + '.mp4', {
                type: 'video/mp4',
            });
            setReady({ file, url: URL.createObjectURL(file) });
            setStatus('Your export is ready.');
        } catch (error) {
            if (!controller.signal.aborted)
                setStatus(error instanceof Error ? error.message : 'The export failed.');
        } finally {
            input?.dispose();
            active.current = null;
            if (!controller.signal.aborted) {
                setBusy(false);
                onBusy?.(false);
            }
        }
    }
    const controls = (
        <>
            <label>
                Frame format{' '}
                <select
                    value={format}
                    disabled={busy}
                    onChange={(e) => {
                        setFormat(e.target.value as FilmFormat);
                        setReady(null);
                        setStatus('');
                    }}
                >
                    {Object.entries(formats).map(([id, f]) => (
                        <option key={id} value={id}>
                            {f.name}
                        </option>
                    ))}
                </select>
            </label>
            <button
                type="button"
                disabled={busy}
                data-export={edit ? 'local' : undefined}
                onClick={() => void convert()}
            >
                {edit ? (busy ? 'Exporting…' : 'Export MP4 · 0 credits') : 'Export formatted MP4'}
            </button>
            <p role="status">{status}</p>
            {ready && (
                <>
                    {edit && <CheckedExport key={ready.url} file={ready.file} url={ready.url} />}
                    <a href={ready.url} download={ready.file.name}>
                        Save formatted video
                    </a>
                    {navigator.canShare?.({ files: [ready.file] }) && (
                        <button
                            type="button"
                            onClick={() => void navigator.share({ files: [ready.file] }).catch(() => {})}
                        >
                            Share to an app
                        </button>
                    )}
                </>
            )}
        </>
    );
    return edit ? (
        controls
    ) : (
        <details>
            <summary>Export for a platform</summary>
            {controls}
        </details>
    );
}

// A single-clip edit may introduce a silent or frozen export even if its
// original was healthy. Read the actual local output, never a remote URL.
function CheckedExport({ file, url }: { file: File; url: string }) {
    const ref = useRef<HTMLVideoElement>(null);
    const [findings, setFindings] = useState<Finding[]>();
    useEffect(() => {
        const controller = new AbortController();
        void import('@/lib/short-films/inspect-media')
            .then(({ scanMedia }) => scanMedia(file, controller.signal))
            .then(({ findings }) => {
                if (!controller.signal.aborted) setFindings(findings);
            })
            .catch(() => {
                if (!controller.signal.aborted)
                    setFindings([{ at: 0, note: 'Check this export manually with sound.' }]);
            });
        return () => controller.abort();
    }, [file]);
    return (
        <>
            <video
                ref={ref}
                controls
                playsInline
                preload="metadata"
                src={url}
                aria-label="Finished edit"
            />
            <p aria-live="polite">
                {findings
                    ? findings.length
                        ? 'Review these moments'
                        : 'Playback scan complete. Check the performance with sound.'
                    : 'Checking picture and sound…'}
            </p>
            {findings?.map(({ at, note }, index) => (
                <button
                    key={index}
                    type="button"
                    onClick={() => {
                        if (ref.current) ref.current.currentTime = Math.max(0, at - 0.5);
                    }}
                >
                    {at.toFixed(2)}s · {note}
                </button>
            ))}
        </>
    );
}
