'use client';

import { PerformancePanel } from '@/components/production-workspace/performance-panel';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { createPortal } from 'react-dom';
import { formats, type FilmFormat } from '@/lib/short-films/catalog';
import { readSubtitles } from '@/lib/short-films/local-edit';
import { bounds, type SourceClip } from '@/lib/short-films/assembly';
import { fresh, revise, duration, clock, rearrange, type Cut } from '@/lib/short-films/cut-board';
import { decodeCut } from '@/lib/short-films/cut-file';
import { showcaseItems } from '@/content/marketing';
import { Play, Upload, Plus, FileText, Globe, UserRound, CalendarDays } from 'lucide-react';
import { SocialDesk } from '../social/social-desk';
import { Recorder } from './recorder';
import { ShotCanvas } from './shot-canvas';
import styles from './auto-edit.module.css';

const ManualEditor = dynamic(() => import('../editor/editor').then((m) => m.Editor), { ssr: false });
const stem = (file: File) => file.name.replace(/\.[^.]+$/, '').toLowerCase();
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

export function AutoEdit({ saved, demo = false }: { saved: string; demo?: boolean }) {
    const [history, setHistory] = useState(() =>
        fresh({ clips: [], trim: true, title: '', format: 'wide' }),
    );
    const [library, setLibrary] = useState<SourceClip[]>([]);
    const [generation, setGeneration] = useState(0);
    const [versions, setVersions] = useState<Cut[]>([]);
    const { clips, title, trim, format } = history.now;
    const [manual, setManual] = useState(false);
    const [showSocial, setShowSocial] = useState(false);
    const [autoReview, setAutoReview] = useState(false);
    const [startScan, setStartScan] = useState(false);
    const [order, setOrder] = useState(0);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [result, setResult] = useState<{ file: File; url: string }>();
    const exampleButton = useRef<HTMLButtonElement>(null);
    const output = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!demo) return;
        const timer = setTimeout(() => exampleButton.current?.click(), 0);
        return () => clearTimeout(timer);
    }, [demo]);
    useEffect(() => {
        if (result) output.current?.scrollIntoView({ block: 'center' });
    }, [result]);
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
        if (active.current) return false;
        const controller = new AbortController();
        active.current = controller;
        setError('');
        try {
            await job(controller.signal);
            return !controller.signal.aborted;
        } catch (e) {
            if (!controller.signal.aborted)
                setError(
                    e instanceof Error
                        ? e.message
                        : 'This edit could not finish. Your source files are unchanged.',
                );
            return false;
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

    async function example(signal: AbortSignal) {
        setBusy('Opening Table Seven…');
        const item = showcaseItems.find((i) => i.id === 'late-order')!;
        const [mp4, vtt] = await Promise.all(
            [item.video, item.captions].map((path) => fetch(path, { signal })),
        );
        if (!mp4.ok || !vtt.ok) throw Error('Could not load Table Seven. Choose your own MP4 instead.');
        await prepare(
            [
                new File([await mp4.blob()], 'Table Seven.mp4', { type: 'video/mp4' }),
                new File([(await vtt.text()).replace(/^WEBVTT\s*/, '')], 'Table Seven.srt'),
            ],
            signal,
        );
    }
    async function prepare(selection: File[], signal: AbortSignal, append = false) {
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
        const media = append ? [...library.map((c) => c.file), ...videos] : videos;
        if (new Set(media.map((file) => file.size + '-' + file.name)).size !== media.length)
            throw Error(
                'This file is already in your edit. Use Duplicate for another copy or rename a different source.',
            );
        setMoment(undefined);
        setBusy('Reading clips…');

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
        if (append && library.length) {
            if (
                library.length + list.length > 32 ||
                [...library, ...list].reduce((n, c) => n + c.file.size, 0) > 512 * 1024 * 1024
            )
                throw Error('Keep your source media within 32 files and 512 MB.');
            if (!change({ clips: [...clips, ...list] }))
                throw Error(
                    'Trim the edit before adding more footage. Your cut can use up to 64 shots and five minutes.',
                );
            setLibrary([...library, ...list]);
            return;
        }
        const next: Cut = {
            clips: list,
            trim: true,
            title: '',
            format: list.some((c) => c.scan.width > c.scan.height)
                ? 'wide'
                : list.every((c) => c.scan.width === c.scan.height)
                  ? 'square'
                  : 'vertical',
        };
        revise(fresh(next), next);
        setStartScan(autoReview);
        setOrder((n) => n + 1);
        setLibrary(list);
        setHistory(fresh(next));
        setGeneration((n) => n + 1);
        setVersions([next]);
        setResult(undefined);
    }
    const seconds = duration(history.now);
    const anyTrim = clips.some((c) => !c.cut && (c.scan.start > 0 || c.scan.end < c.scan.duration));
    function change(edit: Partial<Cut> | 'undo' | 'redo') {
        try {
            const full = typeof edit === 'object' && versions.includes(edit as Cut);
            const next = revise(
                history,
                typeof edit === 'string' ? edit : full ? (edit as Cut) : { ...history.now, ...edit },
            );
            const changedSource =
                next.now.clips.length !== clips.length ||
                next.now.clips.some((c, i) => {
                    const old = clips[i];
                    return (
                        c.file !== old.file ||
                        c.muted !== old.muted ||
                        c.cut?.start !== old.cut?.start ||
                        c.cut?.end !== old.cut?.end
                    );
                });
            if (changedSource || trim !== next.now.trim) {
                setStartScan(false);
                setMoment(undefined);
                setOrder((n) => n + 1);
            }
            setHistory(next);
            setResult(undefined);
            setError('');
            return true;
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not apply that change.');
            return false;
        }
    }
    function move(i: number, by: number) {
        change({ clips: rearrange(clips, i, i + by) });
    }
    async function render(signal: AbortSignal) {
        setMoment(undefined);
        setBusy('Starting export…');
        const { assembleFilm } = await import('@/lib/short-films/assemble-film');
        const file = await assembleFilm(clips, trim, format, title.trim(), signal, (p) =>
            setBusy('Editing · ' + p + '%'),
        );
        signal.throwIfAborted();
        setShowSocial(false);
        setResult({ file, url: URL.createObjectURL(file) });
    }
    if (manual)
        return createPortal(
            <ManualEditor cut={history.now} close={() => setManual(false)} />,
            document.body,
        );
    return (
        <>
            <section className={styles.panel} aria-label="Automatic edit" data-loaded={!!clips.length}>
                <div className={styles.start} data-empty={!clips.length && !saved}>
                    <div
                        className={styles.intro}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                            e.preventDefault();
                            if (!busy && e.dataTransfer.files.length)
                                void run((signal) =>
                                    prepare(Array.from(e.dataTransfer.files), signal, !!clips.length),
                                );
                        }}
                    >
                        <div>
                            <h2>
                                {clips.length
                                    ? 'Your cut'
                                    : saved
                                      ? 'Your selected videos'
                                      : 'Add your footage'}
                            </h2>
                            {!clips.length && (
                                <p>
                                    {saved
                                        ? 'Review your clips together before exporting.'
                                        : 'Drop MP4s here or choose files. Include matching SRT files for captions.'}
                                </p>
                            )}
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
                                {clips.length ? <Plus size={18} /> : <Upload size={18} />}
                                {clips.length ? 'Add footage' : 'Choose clips'}
                                <input
                                    aria-label="Choose clips for auto edit"
                                    type="file"
                                    accept=".mp4,.srt"
                                    multiple
                                    disabled={!!busy}
                                    onChange={(e) => {
                                        const files = Array.from(e.target.files ?? []);
                                        e.target.value = '';
                                        if (files.length)
                                            void run((signal) => prepare(files, signal, !!clips.length));
                                    }}
                                />
                            </label>
                        )}
                        {!clips.length && (
                            <span className={styles.limit}>5 min max · 512 MB · 0 credits</span>
                        )}
                    </div>
                    {!saved && !clips.length && (
                        <button
                            type="button"
                            className={styles.example}
                            ref={exampleButton}
                            style={{
                                backgroundImage:
                                    'linear-gradient(0deg, #000c,transparent 90%),url(' +
                                    showcaseItems[0].image +
                                    ')',
                            }}
                            onClick={() => void run(example)}
                            disabled={!!busy}
                        >
                            <span>
                                <Play size={18} fill="currentColor" />
                                Try with Table Seven
                            </span>
                            <small>Use our sample film · 1 min · 7 MB</small>
                        </button>
                    )}
                </div>
                {clips.length > 0 && (
                    <button
                        type="button"
                        className={styles.fileButton}
                        disabled={!!busy}
                        onClick={() => setManual(true)}
                    >
                        Open cut in timeline ↗
                    </button>
                )}
                <Recorder
                    disabled={!!busy}
                    onUse={(file) => run((signal) => prepare([file], signal, !!clips.length))}
                />
                {!clips.length && (
                    <label className="mt-3 flex items-center gap-2 text-sm">
                        <input
                            type="checkbox"
                            checked={autoReview}
                            disabled={!!busy}
                            onChange={(e) => setAutoReview(e.target.checked)}
                        />
                        Automatically run performance checks · up to 32 MB on first use
                    </label>
                )}
                {!!clips.length && (
                    <fieldset disabled={!!busy} className={styles.options}>
                        <legend>
                            Sequence · {clips.length} {clips.length === 1 ? 'clip' : 'clips'} ·{' '}
                            {clock(seconds)}
                        </legend>
                        <ShotCanvas
                            key={generation}
                            library={library}
                            history={history}
                            busy={!!busy}
                            change={change}
                            versions={versions}
                            saveVersion={() => setVersions([...versions, history.now])}
                            warn={setError}
                        />
                        <div className={styles.fields}>
                            <label>
                                Film title (optional)
                                <input
                                    type="text"
                                    maxLength={64}
                                    value={title}
                                    onChange={(e) => {
                                        change({ title: e.target.value });
                                    }}
                                />
                            </label>
                            <label>
                                Output size
                                <select
                                    value={format}
                                    onChange={(e) => {
                                        change({ format: e.target.value as FilmFormat });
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
                                (c) =>
                                    c.scan.width < c.scan.height && (c.captions.length || title.trim()),
                            ) && <p>Portrait clips keep their full frame beside animated text.</p>}
                        <button
                            className={styles.primary}
                            type="button"
                            onClick={() => void run(render)}
                        >
                            Create MP4 · 0 credits
                        </button>
                        <div className={styles.actions}>
                            <button
                                type="button"
                                className={styles.fileButton}
                                onClick={() => {
                                    if (
                                        !window.confirm(
                                            'Start a fresh cut? Save any versions, downloads and social drafts you want first.',
                                        )
                                    )
                                        return;
                                    setLibrary([]);
                                    setVersions([]);
                                    setHistory(
                                        fresh({ clips: [], title: '', trim: true, format: 'wide' }),
                                    );
                                    setError('');
                                    setMoment(undefined);
                                    setResult(undefined);
                                }}
                            >
                                Start over
                            </button>
                            <label className={styles.fileButton}>
                                Open saved cut
                                <input
                                    type="file"
                                    accept=".ffcut"
                                    aria-label="Open saved cut"
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        e.target.value = '';
                                        if (file)
                                            void run(async (signal) => {
                                                if (file.size > 128 * 1024)
                                                    throw Error(
                                                        'Choose a Final Frame cut under 128 KB.',
                                                    );
                                                const next = decodeCut(await file.text(), library);
                                                signal.throwIfAborted();
                                                change(next);
                                            });
                                    }}
                                />
                            </label>
                        </div>
                        <details className={styles.reports} open={!!saved && clips.length <= 2}>
                            <summary>Shot details and playback checks</summary>
                            <ol>
                                {clips.map(({ file, scan, captions }, i) => (
                                    <li key={i}>
                                        <div className={styles.row}>
                                            <div>
                                                <strong>
                                                    {i + 1}. {file.name}
                                                </strong>
                                                <p>
                                                    {clock(
                                                        bounds(clips[i], trim).end -
                                                            bounds(clips[i], trim).start,
                                                    )}{' '}
                                                    · {scan.width} × {scan.height} ·{' '}
                                                    {clips[i].muted
                                                        ? 'Muted'
                                                        : scan.hasAudio
                                                          ? 'Source audio'
                                                          : 'Silent'}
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
                                                    {scan.findings.length === 1 ? 'moment' : 'moments'}{' '}
                                                    to check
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
                        </details>
                        <p className={styles.help}>
                            Checked for blank or frozen frames, repeated movement, silence and audio
                            timing. Review faces, lip sync and actions during playback.
                        </p>
                        {anyTrim && (
                            <label>
                                <input
                                    type="checkbox"
                                    checked={trim}
                                    onChange={(e) => {
                                        change({ trim: e.target.checked });
                                    }}
                                />{' '}
                                Trim quiet black edges ·{' '}
                                {clips
                                    .reduce(
                                        (n, c) =>
                                            n +
                                            (c.cut ? 0 : c.scan.duration - c.scan.end + c.scan.start),
                                        0,
                                    )
                                    .toFixed(2)}
                                s
                            </label>
                        )}
                        <PerformancePanel
                            key={order + '-' + trim}
                            autoStart={startScan}
                            disabled={!!busy}
                            source={clips.map((clip) => {
                                const { start, end } = bounds(clip, trim);
                                return {
                                    file: clip.file,
                                    captions: clip.captions,
                                    muted: clip.muted,
                                    start,
                                    duration: end - start,
                                };
                            })}
                        />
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
                {error && (
                    <p role="alert" className={styles.alert}>
                        {error}
                    </p>
                )}
                {result && (
                    <div ref={output} className={styles.ready}>
                        <video
                            controls
                            playsInline
                            src={result.url}
                            aria-label="Automatic edit preview"
                        />
                        <p role="status">Frame count and track timing verified.</p>
                        <a className={styles.primary} download={result.file.name} href={result.url}>
                            Save automatic edit
                        </a>
                    </div>
                )}
            </section>
            {result && (
                <div className={styles.launch}>
                    <button
                        type="button"
                        aria-expanded={showSocial}
                        className={styles.fileButton}
                        onClick={() => setShowSocial(!showSocial)}
                    >
                        <CalendarDays size={18} /> Prepare social posts
                    </button>
                    {showSocial && (
                        <SocialDesk
                            key={result.url}
                            movie={result.file}
                            title={title}
                            lines={clips.flatMap((c) => {
                                const { start, end } = bounds(c, trim);
                                return [
                                    c.heading || '',
                                    ...c.captions
                                        .filter((t) => t.end > start && t.start < end)
                                        .map((t) => t.text),
                                ];
                            })}
                        />
                    )}
                </div>
            )}
            {!clips.length && !saved && (
                <div className={styles.shortcuts}>
                    <a href="/dashboard/create?mode=SCRIPT">
                        <FileText />
                        Start from a script
                    </a>
                    <a href="/dashboard/website">
                        <Globe />
                        Use a website
                    </a>
                    <a href="/dashboard/presenter">
                        <UserRound />
                        My presenter
                    </a>
                    <a href="/studio/social">
                        <CalendarDays />
                        Social studio
                    </a>
                </div>
            )}
        </>
    );
}
