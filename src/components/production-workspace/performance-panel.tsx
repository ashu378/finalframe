'use client';

import { useEffect, useRef, useState } from 'react';
import type { LocalPart, scanPerformance } from '@/lib/short-films/performance-scan';
import type { SavedSequence } from '@/lib/short-films/review-sequence';
import { categories } from '@/lib/short-films/performance-signals';

type Report = Awaited<ReturnType<typeof scanPerformance>>;
type Props = {
    source: LocalPart[] | SavedSequence;
    jump?: (at: number) => void;
    disabled?: boolean;
    autoStart?: boolean;
};
const time = (s: number) => {
    const ticks = Math.round(s * 100);
    return Math.floor(ticks / 6000) + ':' + ((ticks % 6000) / 100).toFixed(2).padStart(5, '0');
};

function Replay({ file, at }: { file: File; at: number }) {
    const video = useRef<HTMLVideoElement>(null);
    useEffect(() => {
        const el = video.current;
        if (!el) return;
        const url = URL.createObjectURL(file);
        el.src = url;
        el.currentTime = at;
        return () => {
            el.pause();
            URL.revokeObjectURL(url);
        };
    }, [file, at]);
    return (
        <video
            ref={video}
            controls
            playsInline
            preload="auto"
            aria-label="Performance replay"
            className="w-full max-h-[48vh] rounded-lg bg-black"
        />
    );
}
export function PerformancePanel({ source, jump, disabled, autoStart = false }: Props) {
    const [solo, setSolo] = useState(false);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [report, setReport] = useState<Report>();
    const [replay, setReplay] = useState<{ file: File; at: number }>();
    const controller = useRef<AbortController | null>(null);
    useEffect(() => () => controller.current?.abort(), []);
    function reset() {
        setReport(undefined);
        setError('');
        setReplay(undefined);
    }
    async function review() {
        if (controller.current) return;
        const job = new AbortController();
        controller.current = job;
        reset();
        setBusy('Starting local review…');
        try {
            const { scanPerformance } = await import('@/lib/short-films/performance-scan');
            job.signal.throwIfAborted();
            const result = await scanPerformance(source, solo, job.signal, setBusy);
            if (!job.signal.aborted) setReport(result);
        } catch (e) {
            if (!job.signal.aborted)
                setError(
                    e instanceof Error ? e.message : 'Review incomplete. Play this cut with sound.',
                );
        } finally {
            if (controller.current === job) {
                controller.current = null;
                setBusy('');
            }
        }
    }
    // This component is keyed to the exact selected cut. A fresh selection
    // may request one scan, never a retry on cancel, re-render or approval.
    const [initialReview] = useState(() => review);
    const started = useRef(false);
    useEffect(() => {
        if (!autoStart || disabled || started.current) return;
        const id = setTimeout(() => {
            started.current = true;
            void initialReview();
        }, 0);
        return () => clearTimeout(id);
    }, [autoStart, disabled, initialReview]);
    function inspect(at: number) {
        if (jump) {
            jump(Math.max(0, at - 0.4));
            return;
        }
        if (Array.isArray(source)) {
            for (const part of source) {
                if (at < part.duration) {
                    setReplay({ file: part.file, at: part.start + Math.max(0, at - 0.4) });
                    return;
                }
                at -= part.duration;
            }
        }
    }
    const coverage = report
        ? [
              report.speech
                  ? report.speech + ' sound and mouth comparisons'
                  : 'No reliable speech comparison',
              report.expressive ? report.expressive + ' expression windows' : 'No long, clear face view',
              report.hand || report.pose || report.shoulders
                  ? report.hand +
                    ' hand, ' +
                    report.pose +
                    ' wrist, ' +
                    report.shoulders +
                    ' shoulder samples'
                  : 'No clear hands or upper body',
              report.comparisons
                  ? report.comparisons + ' frontal comparisons'
                  : 'Too few comparable face views',
          ]
        : [];
    return (
        <section
            className="my-4 rounded-xl border border-current/25 p-4 space-y-3 text-sm"
            aria-label="Performance checks"
        >
            <h3 className="font-semibold text-base">Performance checks</h3>
            <p>
                Check lip timing, expression, movement and character continuity on this device. Up to 32
                MB of models on first use. No AI credits or automatic retakes.
            </p>
            {!Array.isArray(source) && <p>Loads saved media up to 256 MB.</p>}
            <label className="flex gap-2 items-center">
                <input
                    type="checkbox"
                    disabled={!!busy || disabled}
                    checked={solo}
                    onChange={(e) => {
                        reset();
                        setSolo(e.target.checked);
                    }}
                />
                Follow one presenter across cuts
            </label>
            {busy ? (
                <div>
                    <span role="status">{busy}</span>{' '}
                    <button
                        type="button"
                        className="underline min-h-11"
                        onClick={() => controller.current?.abort()}
                    >
                        Cancel scan
                    </button>
                </div>
            ) : (
                <button
                    type="button"
                    disabled={disabled}
                    className="rounded-lg px-4 min-h-11 font-semibold border border-current/40 hover:bg-white/10"
                    onClick={() => void review()}
                >
                    Run all four checks · 0 credits
                </button>
            )}
            {error && <p role="alert">{error}</p>}
            {report && (
                <>
                    <p role="status">
                        Reviewed {report.frames} frames · {report.findings.length}{' '}
                        {report.findings.length === 1 ? 'moment' : 'moments'} flagged
                    </p>
                    <dl className="grid gap-2 sm:grid-cols-2">
                        {categories.map((type, index) => (
                            <div key={type} className="border-t border-current/20 pt-2">
                                <dt className="font-semibold">{type}</dt>
                                <dd>{coverage[index]}</dd>
                            </div>
                        ))}
                    </dl>
                    <p>
                        {report.face} frames with one trackable face.{' '}
                        {report.multiple > 0
                            ? report.multiple + ' multi-face frames excluded from speech checks. '
                            : ''}
                        {report.skipped ? report.skipped + ' non-MP4 shots skipped. ' : ''}
                        {solo
                            ? 'Comparing frontal views across cuts.'
                            : 'Comparing frontal views within shots.'}
                    </p>
                    <p>
                        Phone calls and voiceovers can trigger lip warnings. Poor visibility can hide
                        problems. The scan estimates movement and timing. It cannot verify every word,
                        emotion or identity.
                    </p>
                    {report.findings.length > 0 && (
                        <div className="max-h-64 overflow-y-auto">
                            {report.findings.map((f, i) => (
                                <button
                                    type="button"
                                    className="block w-full py-2 text-left underline underline-offset-2 min-h-11"
                                    key={i}
                                    onClick={() => inspect(f.at)}
                                >
                                    {time(f.at)} · {f.type} · {f.note}
                                </button>
                            ))}
                        </div>
                    )}
                    {replay && <Replay {...replay} />}
                </>
            )}
        </section>
    );
}
