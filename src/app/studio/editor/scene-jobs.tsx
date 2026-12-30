import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, RefreshCw, X } from 'lucide-react';
import { type Project, type Asset, check } from '@/lib/timeline/model';
import { requestFor, signature, updateShot, connectResult } from '@/lib/timeline/story';
import type { CanvasKind, CanvasQuote } from '@/lib/timeline/production/types';
import css from './scenes.module.css';

export type Review = { kind: CanvasKind; ids: string[]; resume?: boolean; workflow?: boolean };
type Entry = {
    id: string;
    label: string;
    status?: string;
    quote?: CanvasQuote;
    error?: string;
    done?: boolean;
};
function explain(e: unknown) {
    return e instanceof Error ? e.message : 'Unable to connect to the studio. Try again.';
}
export function SceneJobs({
    p,
    request,
    close,
    commit,
    wrap,
    advance,
}: {
    advance: (p: Project) => void;
    p: Project;
    request: Review;
    close: () => void;
    commit: (next: Project, saved?: boolean) => void;
    wrap: (a: Asset) => Asset;
}) {
    const dialog = useRef<HTMLDialogElement>(null),
        lock = useRef(false);
    const latest = useRef(p);
    const [rows, update] = useState<Entry[]>(() =>
        request.ids.map((id) => ({
            id,
            label: 'Scene ' + (p.story!.shots.findIndex((x) => x.id === id) + 1),
        })),
    );
    const [phase, step] = useState<'review' | 'pricing' | 'quote' | 'submitting' | 'watch' | 'finished'>(
        request.resume ? 'watch' : 'review',
    );
    const [error, fail] = useState(''),
        [clock, tick] = useState(0);
    const kind = request.kind;
    const active = phase === 'pricing' || phase === 'submitting';
    const quoted = rows.filter((v) => v.quote);
    const seconds = Math.floor((Math.min(...quoted.map((v) => v.quote!.expiresAt)) - clock) / 1000);
    const total = quoted.reduce((a, v) => a + v.quote!.credits, 0);
    function patch(id: string, changes: Partial<Entry>) {
        update((all) => all.map((v) => (v.id === id ? { ...v, ...changes } : v)));
    }
    useEffect(() => {
        const d = dialog.current!;
        d.showModal();
        return () => d.close();
    }, []);
    useEffect(() => {
        if (phase !== 'quote') return;
        const id = setInterval(() => tick(Date.now()), 400);
        return () => clearInterval(id);
    }, [phase]);
    const checkpoint = useCallback(
        async (next: Project) => {
            const { storeProject } = await import('@/lib/timeline/media');
            check(next);
            latest.current = next;
            try {
                await storeProject(next);
            } catch (e) {
                commit(next);
                throw e;
            }
            commit(next, true);
        },
        [commit],
    );
    async function price() {
        if (lock.current) return;
        lock.current = true;
        fail('');
        step('pricing');
        update((r) => r.map((x) => ({ id: x.id, label: x.label })));
        try {
            const { previewCanvasBatch } = await import('@/lib/timeline/production/actions');
            const data = latest.current;
            const inputs = rows.map((r) =>
                requestFor(
                    data,
                    data.story!.shots.find((s) => s.id === r.id)!,
                    kind,
                ),
            );
            // Check browser persistence before creating projects or approving a paid job.
            await checkpoint(data);
            let projectId = data.story!.projectId;
            for (let i = 0; i < inputs.length;) {
                let bytes = 0,
                    count = 0;
                while (i + count < inputs.length && count < 3) {
                    bytes += inputs[i + count].referenceFile?.size || 0;
                    if (bytes > 4000000) break;
                    count++;
                }
                if (!count) throw Error('Use an image under 4 MB.');
                const batch = inputs.slice(i, i + count).map((r) => ({ ...r, projectId }));
                const results = await previewCanvasBatch(batch);
                for (const [j, r] of results.entries()) {
                    const id = rows[i + j].id;
                    if (r.ok) {
                        projectId = r.quote.projectId;
                        patch(id, { quote: r.quote });
                    } else {
                        projectId ??= r.projectId;
                        patch(id, { error: r.error });
                    }
                }
                if (projectId && latest.current.story!.projectId !== projectId)
                    await checkpoint({
                        ...latest.current,
                        story: { ...latest.current.story!, projectId },
                    });
                i += count;
                if (results.some((r) => !r.ok) || results.length !== count)
                    throw Error('No generation started. Check the scenes below before trying again.');
            }
            tick(Date.now());
            step('quote');
        } catch (e) {
            step('review');
            fail(explain(e));
        } finally {
            lock.current = false;
        }
    }
    async function confirm() {
        if (
            phase !== 'quote' ||
            lock.current ||
            quoted.length !== rows.length ||
            quoted.some((q) => q.quote!.expiresAt <= Date.now())
        )
            return;
        lock.current = true;
        fail('');
        step('submitting');
        try {
            const { confirmCanvasBatch } = await import('@/lib/timeline/production/actions');
            for (let i = 0; i < quoted.length; i += 3) {
                const batch = quoted.slice(i, i + 3);
                if (batch.some((x) => x.quote!.expiresAt <= Date.now()))
                    throw Error('A price expired. Review unsubmitted scenes again.');
                const confirmed = await confirmCanvasBatch(batch.map((v) => v.quote!));
                let next = latest.current;
                for (const [j, r] of confirmed.entries()) {
                    const id = batch[j].id;
                    if (r.ok) {
                        next = updateShot(next, id, (s) => ({
                            ...s,
                            pending: { kind, id: r.jobId, input: signature(next, s, kind) },
                        }));
                        patch(id, { status: 'Queued', quote: undefined });
                    } else patch(id, { error: r.error, quote: undefined });
                }
                if (next !== latest.current) await checkpoint(next);
                if (confirmed.some((r) => !r.ok) || confirmed.length !== batch.length) break;
            }
        } catch (e) {
            fail(explain(e) + ' Check your project jobs before requesting another take.');
        } finally {
            lock.current = false;
            step(latest.current.story!.shots.some((s) => s.pending) ? 'watch' : 'finished');
        }
    }
    useEffect(() => {
        if (phase !== 'watch') return;
        let disposed = false,
            timer: ReturnType<typeof setTimeout>;
        async function poll() {
            const waiting = latest.current.story!.shots.filter(
                (s) => s.pending && request.ids.includes(s.id),
            );
            if (!waiting.length) {
                step('finished');
                return;
            }
            try {
                const [{ pollCanvasBatch }, { downloadCanvasResult }, { inspect }] = await Promise.all([
                    import('@/lib/timeline/production/actions'),
                    import('@/lib/timeline/production/download'),
                    import('@/lib/timeline/media'),
                ]);
                const progress = await pollCanvasBatch(waiting.map((s) => s.pending!.id));
                if (progress.length !== waiting.length) throw Error('Job status unavailable.');
                for (const [i, r] of progress.entries()) {
                    if (disposed) return;
                    const s = waiting[i],
                        job = s.pending!;
                    if (!r.ok) {
                        patch(s.id, { error: r.error, status: undefined });
                        if (r.retryable)
                            throw Error('Check project status again. No retry will be charged.');
                        await checkpoint(
                            updateShot(latest.current, s.id, (old) => ({ ...old, pending: undefined })),
                        );
                    } else if (r.status === 'completed') {
                        const file = await downloadCanvasResult(
                            r.url,
                            job.kind,
                            'Scene ' + (latest.current.story!.shots.findIndex((n) => n.id === s.id) + 1),
                        );
                        const info = await inspect(file);
                        if (disposed) return;
                        const next = connectResult(
                            latest.current,
                            s.id,
                            job.kind,
                            wrap(info),
                            job.input,
                            r.assetId,
                        );
                        await checkpoint(next);
                        patch(s.id, { status: 'Ready', done: true, error: undefined });
                    } else
                        patch(s.id, {
                            status: r.progress ? Math.round(r.progress) + '%' : 'Processing',
                            error: undefined,
                        });
                }
                if (!disposed) {
                    if (latest.current.story!.shots.some((s) => s.pending && request.ids.includes(s.id)))
                        timer = setTimeout(poll, 5500);
                    else step('finished');
                }
            } catch (e) {
                if (!disposed) {
                    fail(explain(e) + ' Use Check jobs to resume.');
                    step('finished');
                }
            }
        }
        timer = setTimeout(poll, 200);
        return () => {
            disposed = true;
            clearTimeout(timer);
        };
    }, [phase, request, wrap, checkpoint]);
    return (
        <dialog
            ref={dialog}
            className={css.modal}
            onCancel={(e) => {
                e.preventDefault();
                if (!active) close();
            }}
            aria-label="Review scene jobs"
        >
            <header>
                <h2>
                    {request.resume ? 'Scene jobs' : kind === 'image' ? 'Scene images' : 'Video takes'}
                </h2>
                <button aria-label="Close review" disabled={active} onClick={close}>
                    <X />
                </button>
            </header>
            {phase === 'review' && (
                <p>
                    Getting prices saves this project in this browser, sends the selected instructions
                    and references to your signed-in studio and approves those references for this
                    production. Generation starts only when you confirm the cost.
                </p>
            )}
            {phase === 'review' && (
                <p>
                    {kind === 'image'
                        ? 'Images are square at 1K. Keep essential details in the centre for the video crop.'
                        : 'Each video starts from the selected image. The timeline trims each clip to the scene length.'}
                </p>
            )}
            {phase === 'watch' && (
                <p>
                    You can close this window. Jobs keep running. Use Check jobs to collect completed
                    takes on this device.
                </p>
            )}
            {rows.map((row) => (
                <div className={css.quote} key={row.id}>
                    <div>
                        <strong>{row.label}</strong>{' '}
                        <span>{p.story!.shots.find((s) => s.id === row.id)?.text.slice(0, 100)}</span>
                    </div>
                    <small>
                        {row.error ||
                            row.status ||
                            (row.quote && phase === 'quote'
                                ? row.quote.model + ' · ' + row.quote.credits + ' credits'
                                : null)}
                        {row.done && <Check />}
                    </small>
                </div>
            ))}
            {rows.some((v) => v.error?.includes('Sign in')) && (
                <a href="/login" target="_blank" rel="noreferrer">
                    Sign in to Final Frame ↗
                </a>
            )}
            {request.workflow && (
                <p>
                    Each batch needs price approval. Completed takes are reused. After the last batch you
                    can assemble the scenes in order.
                </p>
            )}
            {error && (
                <p role="alert" className={css.warning}>
                    {error}
                </p>
            )}
            {phase === 'quote' && (
                <p>
                    {total} credits total · Estimated provider ceiling $
                    {quoted.reduce((a, v) => a + v.quote!.maximumProviderCostUsd, 0).toFixed(6)} USD ·{' '}
                    {seconds > 0 ? seconds + 's left' : 'Expired'}
                </p>
            )}
            <footer>
                {phase === 'finished' && request.workflow && rows.every((r) => r.done) && (
                    <button className={css.cta} onClick={() => advance(latest.current)}>
                        Continue workflow
                    </button>
                )}
                {active ? (
                    <span>
                        <LoaderCircle className={css.spin} />
                        {phase === 'pricing' ? 'Getting prices…' : 'Submitting approved jobs…'}
                    </span>
                ) : phase === 'review' || (phase === 'quote' && seconds <= 0) ? (
                    <button className={css.cta} onClick={price}>
                        <RefreshCw />
                        Get prices
                    </button>
                ) : phase === 'quote' ? (
                    <button className={css.cta} onClick={confirm}>
                        Generate for {total} credits
                    </button>
                ) : (
                    <button className={css.cta} onClick={close}>
                        Back to scenes
                    </button>
                )}
            </footer>
        </dialog>
    );
}
