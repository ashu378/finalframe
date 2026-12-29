'use client';

import { PerformancePanel } from '@/components/production-workspace/performance-panel';

import { useEffect, useRef, useState } from 'react';
import { formats, type FilmFormat } from '@/lib/short-films/catalog';
import { readSubtitles } from '@/lib/short-films/local-edit';
import type { SourceClip } from '@/lib/short-films/assembly';
import styles from './auto-edit.module.css';

const stem = (file: File) => file.name.replace(/\.[^.]+$/, '').toLowerCase();
const clock = (at: number) => {
    const cs = Math.round(Math.max(0, at) * 100);
    return Math.floor(cs / 6000) + ':' + ((cs % 6000) / 100).toFixed(2).padStart(5, '0');
};

function InspectMoment({ file, at }: { file: File; at: number }) {
    const preview = useRef<HTMLVideoElement>(null);
    useEffect(() => {
        const el = preview.current;
        if (!el) return;
        const url = URL.createObjectURL(file);
        el.src = url;
        el.currentTime = Math.max(0, at - 0.5);
        return () => {
            el.pause();
            URL.revokeObjectURL(url);
        };
    }, [file, at]);
    return (
        <video
            ref={preview}
            aria-label="Inspect source moment"
            className={styles.moment}
            controls
            playsInline
            preload="auto"
        />
    );
}

export function AutoEdit({ saved }: { saved: string }) {
    const [clips, setClips] = useState<SourceClip[]>([]);
    const [title, setTitle] = useState('');
    const [autoReview, setAutoReview] = useState(false);
    const [startScan, setStartScan] = useState(false);
    const [order, setOrder] = useState(0);
    const [trim, setTrim] = useState(true);
    const [format, setFormat] = useState<FilmFormat>('wide');
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [result, setResult] = useState<{ file: File; url: string }>();
    const active = useRef<AbortController | null>(null);
    const [moment, setMoment] = useState<{ file: File; at: number }>();
    useEffect(() => () => active.current?.abort(), []);
    useEffect(
        () => () => {
            if (result) URL.revokeObjectURL(result.url);
        },
        [result],
    );

    async function run(job: (signal: AbortSignal) => Promise<void>) {
        if (active.current) return;
        const controller = new AbortController();
        active.current = controller;
        setError('');
        setResult(undefined);
        try {
            await job(controller.signal);
        } catch (e) {
            if (!controller.signal.aborted)
                setError(
                    e instanceof Error
                        ? e.message
                        : 'This edit could not finish. Your source files are unchanged.',
                );
        } finally {
            if (active.current === controller) {
                active.current = null;
                setBusy('');
            }
        }
    }

    async function openSaved(signal: AbortSignal) {
        setBusy('Opening saved videos…');
        const ids = saved.split(',');
        const files: File[] = [];
        let remaining = 512 * 1024 * 1024;
        const { loadSavedAsset } = await import('@/lib/short-films/review-sequence');
        for (const id of ids) {
            signal.throwIfAborted();
            setBusy('Opening saved clip ' + (files.length + 1) + ' of ' + ids.length + '…');
            const blob = await loadSavedAsset(id, signal, remaining);
            if (blob.type.split(';')[0] !== 'video/mp4')
                throw Error('Choose MP4 videos in your media library.');
            remaining -= blob.size;
            files.push(
                new File([blob], 'Saved clip ' + (files.length + 1) + '.mp4', { type: 'video/mp4' }),
            );
        }
        await prepare(files, signal);
    }

    async function prepare(selection: File[], signal: AbortSignal) {
        const videos = selection.filter((f) => /\.mp4$/i.test(f.name));
        const subtitles = selection.filter((f) => /\.srt$/i.test(f.name));
        if (!videos.length || videos.length + subtitles.length !== selection.length)
            throw Error('Choose MP4 clips with optional matching SRT files in one selection.');
        if (videos.length > 32 || selection.reduce((n, f) => n + f.size, 0) > 512 * 1024 * 1024)
            throw Error('Choose up to 32 clips and 512 MB per edit.');
        if (
            subtitles.some(
                (f) => f.size > 512 * 1024 || videos.filter((v) => stem(v) === stem(f)).length !== 1,
            ) ||
            new Set(subtitles.map(stem)).size !== subtitles.length
        )
            throw Error('Use a single SRT under 512 KB with the same filename as its MP4.');
        setMoment(undefined);
        setBusy('Reading clips…');
        setClips([]);
        const { scanMedia, maxSeconds } = await import('@/lib/short-films/inspect-media');
        const list: SourceClip[] = [];
        let duration = 0;
        for (const file of videos) {
            signal.throwIfAborted();
            const srt = subtitles.find((f) => stem(f) === stem(file));
            const captions = srt ? readSubtitles(await srt.text()) : [];
            setBusy('Checking picture and sound · ' + (list.length + 1) + ' of ' + videos.length);
            const scan = await scanMedia(file, signal, true, undefined, captions);
            if (captions.length && captions[captions.length - 1].end > scan.duration + 0.05)
                throw Error('Check the final caption time for ' + file.name + '.');
            // Never remove captioned material, even on a black screen.
            if (captions.length) {
                scan.start = Math.min(scan.start, captions[0].start);
                scan.end = Math.max(
                    scan.end,
                    Math.min(scan.duration, captions[captions.length - 1].end),
                );
            }
            duration += scan.duration;
            if (duration > maxSeconds) throw Error('Keep the selection within five minutes.');
            list.push({ file, scan, captions });
        }
        signal.throwIfAborted();
        setFormat(
            list.some((c) => c.scan.width > c.scan.height)
                ? 'wide'
                : list.every((c) => c.scan.width === c.scan.height)
                  ? 'square'
                  : 'vertical',
        );
        setStartScan(autoReview);
        setOrder((n) => n + 1);
        setClips(list);
    }
    const seconds = clips.reduce(
        (sum, c) => sum + (trim ? c.scan.end - c.scan.start : c.scan.duration),
        0,
    );
    const anyTrim = clips.some((c) => c.scan.start > 0 || c.scan.end < c.scan.duration);
    function move(i: number, by: number) {
        const list = [...clips];
        setStartScan(false);
        list.splice(i + by, 0, ...list.splice(i, 1));
        setOrder((n) => n + 1);
        setClips(list);
        setResult(undefined);
    }
    async function render(signal: AbortSignal) {
        setMoment(undefined);
        setBusy('Starting export…');
        const { assembleFilm } = await import('@/lib/short-films/assemble-film');
        const file = await assembleFilm(clips, trim, format, title.trim(), signal, (p) =>
            setBusy('Editing · ' + p + '%'),
        );
        signal.throwIfAborted();
        setResult({ file, url: URL.createObjectURL(file) });
    }
    return (
        <section className={styles.panel} aria-label="Automatic edit">
            <div className={styles.intro}>
                <div>
                    <h2>Auto edit</h2>
                    <p>
                        Join clips, keep their sound and check for playback problems on this device. Up
                        to five minutes · 0 credits.
                    </p>
                </div>
                {saved && !clips.length ? (
                    <button
                        className={styles.primary}
                        disabled={!!busy}
                        type="button"
                        onClick={() => void run(openSaved)}
                    >
                        Check selected videos ({saved.split(',').length})
                    </button>
                ) : (
                    <label className={styles.choose}>
                        {clips.length ? 'Replace clips' : 'Choose clips'}
                        <input
                            aria-label="Choose clips for auto edit"
                            type="file"
                            accept=".mp4,.srt"
                            multiple
                            disabled={!!busy}
                            onChange={(e) => {
                                const files = Array.from(e.target.files ?? []);
                                e.target.value = '';
                                if (files.length) void run((signal) => prepare(files, signal));
                            }}
                        />
                    </label>
                )}
            </div>
            <p className={styles.help}>
                {saved
                    ? 'Review your media library selection in the order you chose it. You can change the order below.'
                    : 'Select MP4s together. Include matching captions if you have them, e.g. Film.mp4 and Film.srt.'}
            </p>
            <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                    type="checkbox"
                    checked={autoReview}
                    disabled={!!busy}
                    onChange={(e) => setAutoReview(e.target.checked)}
                />
                Automatically run performance checks on the next clips I choose · 0 credits · up to 32 MB
                on first use
            </label>
            {!!clips.length && (
                <fieldset disabled={!!busy} className={styles.options}>
                    <legend>
                        Sequence · {clips.length} {clips.length === 1 ? 'clip' : 'clips'} ·{' '}
                        {clock(seconds)}
                    </legend>
                    <ol>
                        {clips.map(({ file, scan, captions }, i) => (
                            <li key={i}>
                                <div className={styles.row}>
                                    <div>
                                        <strong>
                                            {i + 1}. {file.name}
                                        </strong>
                                        <p>
                                            {clock(trim ? scan.end - scan.start : scan.duration)} ·{' '}
                                            {scan.width} × {scan.height} ·{' '}
                                            {scan.hasAudio ? 'Source audio' : 'Silent'}
                                            {captions.length
                                                ? ' · ' + captions.length + ' captions'
                                                : ''}
                                        </p>
                                    </div>
                                    {clips.length > 1 && (
                                        <div className={styles.buttons}>
                                            <button
                                                type="button"
                                                aria-label={'Move clip ' + (i + 1) + ' earlier'}
                                                disabled={!i}
                                                onClick={() => move(i, -1)}
                                            >
                                                ↑
                                            </button>
                                            <button
                                                type="button"
                                                aria-label={'Move clip ' + (i + 1) + ' later'}
                                                disabled={i === clips.length - 1}
                                                onClick={() => move(i, 1)}
                                            >
                                                ↓
                                            </button>
                                        </div>
                                    )}
                                </div>
                                {!!scan.findings.length && (
                                    <details>
                                        <summary>
                                            {scan.findings.length}{' '}
                                            {scan.findings.length === 1 ? 'moment' : 'moments'} to check
                                        </summary>
                                        {scan.findings.map((f, k) => (
                                            <button
                                                className={styles.issue}
                                                type="button"
                                                key={k}
                                                onClick={() => setMoment({ file, at: f.at })}
                                            >
                                                {clock(f.at)} · {f.note}
                                            </button>
                                        ))}
                                        {moment?.file === file && (
                                            <InspectMoment file={file} at={moment.at} />
                                        )}
                                    </details>
                                )}
                            </li>
                        ))}
                    </ol>
                    <p className={styles.help}>
                        Checked for blank or frozen frames, repeated movement, silence and audio timing.
                        Review faces, lip sync and actions during playback.
                    </p>
                    {anyTrim && (
                        <label>
                            <input
                                type="checkbox"
                                checked={trim}
                                onChange={(e) => {
                                    setStartScan(false);
                                    setTrim(e.target.checked);
                                    setResult(undefined);
                                }}
                            />{' '}
                            Trim quiet black edges ·{' '}
                            {clips
                                .reduce((n, c) => n + c.scan.duration - c.scan.end + c.scan.start, 0)
                                .toFixed(2)}
                            s
                        </label>
                    )}
                    <PerformancePanel
                        key={order + '-' + trim}
                        autoStart={startScan}
                        disabled={!!busy}
                        source={clips.map(({ file, scan, captions }) => ({
                            file,
                            captions,
                            start: trim ? scan.start : 0,
                            duration: trim ? scan.end - scan.start : scan.duration,
                        }))}
                    />
                    <div className={styles.fields}>
                        <label>
                            Film title (optional)
                            <input
                                type="text"
                                maxLength={64}
                                value={title}
                                onChange={(e) => {
                                    setTitle(e.target.value);
                                    setResult(undefined);
                                }}
                            />
                        </label>
                        <label>
                            Output size
                            <select
                                value={format}
                                onChange={(e) => {
                                    setFormat(e.target.value as FilmFormat);
                                    setResult(undefined);
                                }}
                            >
                                {Object.entries(formats).map(([id, f]) => (
                                    <option key={id} value={id}>
                                        {f.name} · {f.width} × {f.height}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                    {format === 'wide' &&
                        clips.some(
                            (c) => c.scan.width < c.scan.height && (c.captions.length || title.trim()),
                        ) && <p>Portrait clips keep their full frame beside animated text.</p>}
                    <button className={styles.primary} type="button" onClick={() => void run(render)}>
                        Create MP4 · 0 credits
                    </button>
                </fieldset>
            )}
            {busy && (
                <div className={styles.row}>
                    <p role="status">{busy}</p>
                    <button
                        type="button"
                        onClick={() => {
                            active.current?.abort();
                            setBusy('Stopping…');
                        }}
                    >
                        Cancel
                    </button>
                </div>
            )}
            {error && <p role="alert">{error}</p>}
            {result && (
                <div className={styles.ready}>
                    <video controls playsInline src={result.url} aria-label="Automatic edit preview" />
                    <p role="status">Frame count and track timing verified.</p>
                    <a className={styles.primary} download={result.file.name} href={result.url}>
                        Save automatic edit
                    </a>
                </div>
            )}
        </section>
    );
}
