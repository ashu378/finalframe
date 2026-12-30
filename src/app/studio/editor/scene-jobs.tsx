import { useCallback, useEffectEvent, useEffect, useRef, useState } from 'react';
import { Check, LoaderCircle, RefreshCw, X } from 'lucide-react';
import { type Project, type Asset, check } from '@/lib/timeline/model';
import {
    assetFor,
    inputFor,
    requestFor,
    signature,
    updateShot,
    connectResult,
} from '@/lib/timeline/story';
import type { CanvasKind, CanvasQuote } from '@/lib/timeline/production/types';
import css from './scenes.module.css';

import { authorizeRun, reserveBatch, pendingSteps, type Run } from '@/lib/timeline/production/run';
export type Review = {
    unattended?: Run;
    append?: boolean;
    kind: CanvasKind;
    ids: string[];
    resume?: boolean;
    workflow?: boolean;
};
function creditLabel(value: number | string) {
    return value + (Number(value) === 1 ? ' credit' : ' credits');
}
type Entry = {
    id: string;
    label: string;
    status?: string;
    quote?: CanvasQuote;
    error?: string;
    done?: boolean;
};
// Keep full-resolution artwork on the device. Only downsize a copy for
// reference upload when the original exceeds the server's per-batch limit.
async function requestWithGuide(data: Project, id: string, kind: CanvasKind) {
    const scene = data.story!.shots.find((s) => s.id === id)!;
    const ref = inputFor(data, scene, kind);
    const image = assetFor(data, ref);
    if (!image || ref?.remote || image.file.size <= 4000000) return requestFor(data, scene, kind);
    const bitmap = await createImageBitmap(image.file);
    try {
        for (const side of [2048, 1280, 960]) {
            const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const c = canvas.getContext('2d')!;
            c.imageSmoothingQuality = 'high';
            c.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise<Blob | null>((resolve) =>
                canvas.toBlob(resolve, 'image/webp', 0.96),
            );
            if (!blob || blob.size > 4000000) continue;
            const file = new File([blob], 'Frame.' + (blob.type === 'image/webp' ? 'webp' : 'png'), {
                type: blob.type,
            });
            return requestFor(
                { ...data, media: data.media.map((m) => (m === image ? { ...m, file } : m)) },
                scene,
                kind,
            );
        }
    } finally {
        bitmap.close();
    }
    throw Error('Reduce the size of this reference in Design.');
}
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
    advance: (p: Project, run?: Run) => void;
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
    const [automatic, automaticMode] = useState(false),
        [budget, setBudget] = useState('');
    const [pass, setPass] = useState(request.unattended);
    const [halted, halt] = useState(false);
    const schedule = request.workflow ? pendingSteps(p) : undefined;
    const linked = !!request.unattended && !halted;
    const live = !!pass && !halted;
    const canFinish = !p.items.length || !!request.append;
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
            const extra = kind === 'video'
                ? data.story!.shots.filter(q => q.labelModel && request.ids.includes(q.id)).length
                : 0;
            if (data.media.length + rows.length + extra > 48)
                throw Error('Free up media slots for the original and protected takes first.');
            const inputs = [];
            for (const row of rows) inputs.push(await requestWithGuide(data, row.id, kind));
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
            step(request.unattended ? 'finished' : 'review');
            if (request.unattended) halt(true);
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
        if (request.unattended || automatic) {
            try {
                const permit =
                    request.unattended ?? authorizeRun(latest.current, Number(budget), !!request.append);
                const reserved = reserveBatch(
                    permit,
                    latest.current,
                    kind,
                    request.ids,
                    quoted.map((r) => r.quote!),
                    Date.now(),
                );
                setPass(reserved);
            } catch (e) {
                fail(explain(e));
                if (request.unattended) {
                    halt(true);
                    step('finished');
                }
                return;
            }
        }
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
            halt(true);
            fail(explain(e) + ' Check your project jobs before requesting another take.');
        } finally {
            lock.current = false;
            step(latest.current.story!.shots.some((s) => s.pending) ? 'watch' : 'finished');
        }
    }
    useEffect(() => {
        if (phase !== 'watch') return;
        const controller = new AbortController();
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
                        let output = file;
                        if (job.kind === 'image' && s.retouch) {
                            const reference = assetFor(latest.current, s.retouch.guide)?.file;
                            if (!reference)
                                throw Error('Reopen the project containing the retouch guide.');
                            const { compositeRetouch } = await import('./design/retouch');
                            output = await compositeRetouch({ ...s.retouch, reference }, file);
                        }
                        const info = await inspect(output);
                        if (disposed) return;
                        const next = connectResult(
                            latest.current,
                            s.id,
                            job.kind,
                            wrap(info),
                            job.input,
                            r.assetId,
                        );
                        // Save the paid original and clear its pending job before local
                        // processing. Cancellation or a lost track must never resubmit it.
                        await checkpoint(next);
                        if (disposed) return;
                        if (job.kind === 'video' && s.labelModel) {
                            try {
                                const { protectScene } = await import('./model3d/protect');
                                const protectedProject = await protectScene(
                                    next,
                                    s.id,
                                    s.labelModel,
                                    wrap,
                                    controller.signal,
                                    (status) => {
                                        if (!disposed) patch(s.id, { status });
                                    },
                                );
                                if (disposed) return;
                                await checkpoint(protectedProject);
                            } catch (e) {
                                if (disposed) return;
                                halt(true);
                                patch(s.id, {
                                    status: undefined,
                                    error: 'Original saved. ' + explain(e),
                                });
                                continue;
                            }
                        }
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
            controller.abort();
            clearTimeout(timer);
        };
    }, [phase, request, wrap, checkpoint]);
    // An unattended step can only be reached through an explicit capped approval
    // on the first quote. No timers or approvals survive closing the dialog.
    const moveOn = useEffectEvent(() => {
        if (lock.current || halted || error) return;
        if (request.unattended && phase === 'review') void price();
        else if (request.unattended && phase === 'quote') {
            if (quoted.some((r) => r.quote!.expiresAt <= Date.now())) {
                halt(true);
                fail('A price expired. Review the remaining scenes.');
                step('finished');
                return;
            }
            void confirm();
        } else if (phase === 'finished' && pass && rows.every((r) => r.done))
            advance(latest.current, pass);
    });
    useEffect(() => {
        if (!pass || halted || error || !['quote', 'review', 'finished'].includes(phase)) return;
        const timer = setTimeout(() => moveOn(), 80);
        return () => clearTimeout(timer);
    }, [phase, pass, halted, error]);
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
            {live && pass && (
                <div className={css.runBox}>
                    <strong>
                        Automatic finish · {pass.reserved} of {creditLabel(pass.ceiling)} reserved
                    </strong>
                    <progress value={pass.reserved} max={pass.ceiling} />
                    <p>Keep this tab open. Closing stops future batches. Submitted jobs still finish.</p>
                </div>
            )}
            {phase === 'review' && !live && (
                <p>
                    Getting prices saves locally, sends your instructions to your studio and approves the
                    selected references for this project. Generation waits for your approval.
                </p>
            )}
            {phase === 'review' && (
                <p>
                    {kind === 'image' &&
                    rows.some((r) => p.story!.shots.find((q) => q.id === r.id)?.retouch)
                        ? 'The model receives the marked guide. For masked edits, Final Frame restores the original pixels outside the selection on this device.'
                        : kind === 'image'
                          ? 'Images are square at 1K. Keep essential details in the centre for the video crop.'
                          : 'Each video starts from the selected image. The timeline trims each clip to the scene length.'}
                </p>
            )}
            {phase === 'review' &&
                rows.some((r) => {
                    const guide = inputFor(
                        p,
                        p.story!.shots.find((s) => s.id === r.id)!,
                        kind,
                    );
                    return !guide?.remote && (assetFor(p, guide)?.file.size || 0) > 4000000;
                }) && (
                    <p>
                        Large references are resized for upload. Your full-resolution originals stay in
                        this project.
                    </p>
                )}
            {phase === 'watch' && (
                <p>
                    Provider jobs continue if you close this window. Use Check jobs to collect
                    takes.
                    {kind === 'video' &&
                        p.story?.shots.some((q) => q.labelModel && request.ids.includes(q.id)) &&
                        ' Keep this window open for local label protection.'}
                </p>
            )}
            {rows.map((row) => (
                <div className={css.quote} key={row.id}>
                    <div>
                        <strong>{row.label}</strong>{' '}
                        <span>
                            {(
                                (kind === 'image' &&
                                    p.story!.shots.find((s) => s.id === row.id)?.retouch?.instruction) ||
                                p.story!.shots.find((s) => s.id === row.id)?.text
                            )?.slice(0, 170)}
                        </span>
                    </div>
                    <small>
                        {row.error ||
                            row.status ||
                            (row.quote && phase === 'quote'
                                ? row.quote.model + ' · ' + creditLabel(row.quote.credits)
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
            {schedule && !pass && (phase === 'quote' || phase === 'review') && (
                <div className={css.runBox}>
                    <strong>
                        Remaining work · {schedule.images.length} images · {schedule.clips.length} clips
                    </strong>
                    {canFinish ? (
                        <label>
                            <input
                                type="checkbox"
                                checked={automatic}
                                onChange={(e) => automaticMode(e.target.checked)}
                            />{' '}
                            Finish automatically
                        </label>
                    ) : (
                        <p>To finish automatically and keep your edit, choose Append in Scenes.</p>
                    )}
                    {automatic ? (
                        <>
                            <label>
                                Maximum total credits
                                <input
                                    aria-label="Maximum total credits"
                                    type="number"
                                    inputMode="numeric"
                                    min={1}
                                    step={1}
                                    value={budget}
                                    onChange={(e) => setBudget(e.target.value)}
                                    placeholder="Set limit"
                                />
                            </label>
                            <p>
                                This limit covers all remaining images and videos, including this batch.
                                Later prices and models can vary. The editor stops before exceeding your
                                limit. Keep this tab open to finish the MP4.
                            </p>
                        </>
                    ) : (
                        <p>Review each batch separately. Finished takes are reused.</p>
                    )}
                </div>
            )}
            {error && (
                <p role="alert" className={css.warning}>
                    {error}
                </p>
            )}
            {phase === 'quote' && (
                <p>
                    {creditLabel(total)} total · Estimated provider ceiling $
                    {quoted.reduce((a, v) => a + v.quote!.maximumProviderCostUsd, 0).toFixed(6)} USD ·{' '}
                    {seconds > 0 ? seconds + 's left' : 'Expired'}
                </p>
            )}
            <footer>
                {phase === 'finished' &&
                    request.workflow &&
                    !pass &&
                    !error &&
                    rows.every((r) => r.done) && (
                        <button className={css.cta} onClick={() => advance(latest.current)}>
                            Continue workflow
                        </button>
                    )}
                {active ? (
                    <span>
                        <LoaderCircle className={css.spin} />
                        {phase === 'pricing' ? 'Getting prices…' : 'Submitting approved jobs…'}
                    </span>
                ) : live && phase !== 'finished' ? (
                    <button onClick={close}>Stop after submitted jobs</button>
                ) : linked && !error && rows.every((r) => r.done) ? (
                    <span>Preparing the next step…</span>
                ) : phase === 'review' || (phase === 'quote' && seconds <= 0) ? (
                    <button className={css.cta} onClick={price}>
                        <RefreshCw />
                        Get prices
                    </button>
                ) : phase === 'quote' ? (
                    <button
                        className={css.cta}
                        disabled={
                            automatic &&
                            (!Number.isSafeInteger(Number(budget)) || Number(budget) < total)
                        }
                        onClick={confirm}
                    >
                        {automatic
                            ? 'Approve up to ' + creditLabel(budget || '…') + ' and run'
                            : 'Generate for ' + creditLabel(total)}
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
