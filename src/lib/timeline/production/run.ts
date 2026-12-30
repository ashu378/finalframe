import { type Project, duration, limit } from '../model';
import { missing, selectedLength } from '../story';
import type { CanvasQuote, CanvasKind } from './types';

// This authorization lives in one dialog chain only. It is never restored from
// browser storage, a URL, a saved project, or a completed provider job.
export type Run = {
    id: string;
    projectId: string;
    scope: string;
    ceiling: number;
    reserved: number;
    remaining: string[];
    quotes: string[];
};
export function pendingSteps(p: Project) {
    const shots = p.story!.shots.filter((s) => !selectedLength(p, s));
    const images = missing(p, 'image').filter((s) => shots.includes(s));
    return {
        images,
        clips: shots,
        keys: [...images.map((s) => 'image/' + s.id), ...shots.map((s) => 'video/' + s.id)],
    };
}
function scope(p: Project) {
    const st = p.story!;
    return JSON.stringify([
        p.id,
        st.projectId,
        p.format,
        st.look,
        st.matchFirst,
        st.reference?.id,
        st.voice,
        st.shots.map((q) => [q.id, q.text, q.camera, q.seconds, q.reference?.id]),
    ]);
}
export function authorizeRun(p: Project, ceiling: number, append: boolean): Run {
    const st = p.story;
    if (!st?.projectId || !st.shots.length || st.shots.some((q) => q.pending))
        throw Error('Review the outstanding jobs before starting a run.');
    if (!Number.isSafeInteger(ceiling) || ceiling < 1)
        throw Error('Enter a whole number of credits as your limit.');
    if (duration(p) && !append)
        throw Error('Choose Append to keep your existing timeline, or finish the edit manually.');
    if (p.locked.length) throw Error('Unlock the timeline before automatic assembly.');
    const { keys, clips } = pendingSteps(p);
    if (!keys.length || new Set(keys).size !== keys.length)
        throw Error('Reopen the scene list to check the plan.');
    if (clips.some((q) => !q.text.trim())) throw Error('Describe each unfinished scene first.');
    if (p.media.length + keys.length + clips.filter((q) => q.labelModel).length > 48)
        throw Error('Remove unused files to make room for all the shots.');
    if (
        st.shots.reduce(
            (sum, q) => sum + (selectedLength(p, q) || q.seconds),
            append ? duration(p) : 0,
        ) > limit
    )
        throw Error('This edit would exceed five minutes.');
    return {
        id: p.id,
        projectId: st.projectId,
        scope: scope(p),
        ceiling,
        reserved: 0,
        remaining: keys,
        quotes: [],
    };
}
// Reject a repeated step even if the provider gives the same shot a new price.
// Reserve the entire maximum before submission. Ambiguous failures stop the run.
export function reserveBatch(
    run: Run,
    p: Project,
    kind: CanvasKind,
    ids: string[],
    quotes: CanvasQuote[],
    now: number,
): Run {
    if (
        run.scope !== scope(p) ||
        p.id !== run.id ||
        p.story!.projectId !== run.projectId ||
        p.story!.shots.some((q) => q.pending)
    )
        throw Error('The project changed. Review a new run.');
    if (
        ids.length < 1 ||
        ids.length > 3 ||
        ids.length !== quotes.length ||
        new Set(ids).size !== ids.length
    )
        throw Error('Check the batch before continuing.');
    const available = missing(p, kind);
    const keys = ids.map((id) => kind + '/' + id);
    const receipts = new Set(run.quotes);
    let reserved = run.reserved;
    for (const [i, q] of quotes.entries()) {
        if (
            !run.remaining.includes(keys[i]) ||
            !available.some((s) => s.id === ids[i]) ||
            q.kind !== kind ||
            q.projectId !== run.projectId ||
            !q.estimateId ||
            receipts.has(q.estimateId)
        )
            throw Error('A scene or quote is outside the approved run.');
        if (
            !Number.isFinite(q.expiresAt) ||
            q.expiresAt <= now ||
            !Number.isSafeInteger(q.credits) ||
            q.credits <= 0
        )
            throw Error('A price is no longer valid. Review remaining jobs.');
        reserved += q.credits;
        if (!Number.isSafeInteger(reserved) || reserved > run.ceiling)
            throw Error(
                'Credit limit reached. This batch was not submitted. Completed takes are saved.',
            );
        receipts.add(q.estimateId);
    }
    return {
        ...run,
        reserved,
        remaining: run.remaining.filter((k) => !keys.includes(k)),
        quotes: [...receipts],
    };
}
