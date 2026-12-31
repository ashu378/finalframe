import { compatiblePhoto, PHOTO_ACCEPT } from '@/lib/photo-input';
import { useState, useRef, useEffect } from 'react';
import {
    ArrowDown,
    ArrowUp,
    ArrowRight,
    Camera,
    Check,
    ChevronLeft,
    ChevronRight,
    Clapperboard,
    Copy,
    Film,
    FolderOpen,
    Image as Picture,
    Layers,
    Music2,
    Plus,
    RefreshCw,
    Scissors,
    Shapes,
    ShieldCheck,
    SlidersHorizontal,
    Sparkles,
    Trash2,
    Upload,
    Video,
    X,
} from 'lucide-react';
import { type Asset, type Project, uid, tc, duration } from '@/lib/timeline/model';
import {
    type Shot,
    type Take,
    type Story,
    story,
    shot,
    pick,
    films,
    coverage,
    breakdown,
    assetFor,
    inputFor,
    needsFirst,
    assemble,
    connectResult,
    missing,
    outdated,
    selectedLength,
    maxScenes,
} from '@/lib/timeline/story';
import { importBatch } from '@/lib/timeline/project';
import type { Run } from '@/lib/timeline/production/run';
import type { CanvasKind } from '@/lib/timeline/production/types';
import { type Review, SceneJobs } from './scene-jobs';
import { LabelDialog } from './label-dialog';
import s from './scenes.module.css';
type Props = {
    append: boolean;
    addTo: (value: boolean) => void;
    target?: string;
    p: Project;
    wrap: (a: Asset) => Asset;
    change: (p: Project) => boolean;
    commit: (p: Project, saved?: boolean) => void;
    run: (label: string, task: () => Promise<void>) => Promise<boolean>;
    design: (scene?: string, file?: File) => void;
    edit: (p: Project, exportNow?: boolean) => void;
    notice: (message: string) => void;
    openDemo: () => void;
};
type Pick = { kind: CanvasKind | 'reference' | 'voice'; id?: string };
function Player({
    take,
    asset,
    seconds,
    close,
}: {
    take: Take;
    asset: Asset;
    seconds: number;
    close: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const start = take.offset || 0,
        stop = Math.min(asset.duration, start + (take.length ?? seconds));
    useEffect(() => {
        const el = dialog.current!;
        el.showModal();
        return () => el.close();
    }, []);
    return (
        <dialog ref={dialog} onCancel={close} className={s.modal}>
            <header>
                <h2>{asset.file.name}</h2>
                <button aria-label="Close preview" onClick={close}>
                    <X />
                </button>
            </header>
            {asset.kind === 'image' ? (
                <div
                    role="img"
                    aria-label={asset.file.name}
                    className={s.fullImage}
                    style={{ backgroundImage: 'url(' + asset.url + ')' }}
                />
            ) : (
                <video
                    controls
                    playsInline
                    aria-label="Scene playback"
                    src={asset.url}
                    onLoadedMetadata={(e) => {
                        e.currentTarget.currentTime = start;
                    }}
                    onPlay={(e) => {
                        const el = e.currentTarget;
                        if (el.currentTime >= stop || el.currentTime < start) el.currentTime = start;
                    }}
                    onTimeUpdate={(e) => {
                        const el = e.currentTarget;
                        if (!el.paused && el.currentTime >= stop) {
                            el.pause();
                            el.currentTime = start;
                        }
                    }}
                />
            )}
            {asset.kind === 'video' && (
                <p>
                    Selected range {tc(start)} – {tc(stop)}
                    {take.protectedFrom && (
                        <a className={s.takeLink} href={asset.url} download={asset.file.name}>
                            Download full protected take
                        </a>
                    )}
                </p>
            )}
        </dialog>
    );
}
function Picker({
    choose,
    p,
    close,
    apply,
}: {
    choose: Pick;
    p: Project;
    close: () => void;
    apply: (m?: Asset, file?: File) => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null),
        file = useRef<HTMLInputElement>(null);
    useEffect(() => {
        const el = dialog.current!;
        el.showModal();
        return () => el.close();
    }, []);
    const kind = choose.kind === 'reference' ? 'image' : choose.kind === 'voice' ? 'audio' : choose.kind;
    const assets = p.media.filter((m) => m.kind === kind);
    return (
        <dialog ref={dialog} className={s.modal} onCancel={close}>
            <header>
                <h2>Choose {kind === 'image' ? 'an image' : kind === 'audio' ? 'audio' : 'a video'}</h2>
                <button aria-label="Close media picker" onClick={close}>
                    <X />
                </button>
            </header>
            <input
                aria-label="Upload scene file"
                ref={file}
                type="file"
                hidden
                accept={
                    kind === 'image'
                        ? PHOTO_ACCEPT
                        : kind === 'audio'
                          ? 'audio/wav,audio/mpeg,audio/mp4'
                          : 'video/mp4'
                }
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) apply(undefined, f);
                }}
            />
            <button className={s.cta} onClick={() => file.current?.click()}>
                <Upload />
                Upload {kind}
            </button>
            <div className={s.library}>
                {assets.map((m) => (
                    <button key={m.id} aria-label={'Use ' + m.file.name} onClick={() => apply(m)}>
                        <span
                            style={{
                                backgroundImage:
                                    m.kind !== 'audio'
                                        ? 'url(' + (m.thumbs[0] || m.url) + ')'
                                        : undefined,
                            }}
                        >
                            {m.kind === 'audio' && <Music2 />}
                        </span>
                        {m.file.name}
                    </button>
                ))}
            </div>
            {!assets.length && <p>Upload a file to add it to this project.</p>}
        </dialog>
    );
}
export function Scenes({
    append,
    addTo,
    target,
    p,
    wrap,
    change,
    commit,
    run,
    design,
    edit,
    notice,
    openDemo,
}: Props) {
    const st = p.story ?? story(p.cards.find((c) => c.type === 'prompt')?.body);
    const { shots } = st;
    const [protection, protect] = useState<{ id: string; automatic: boolean }>();
    const selectedProduct = shots.find((q) => q.id === protection?.id);
    const [picker, select] = useState<Pick>(),
        [preview, view] = useState<{ take: Take; asset: Asset; seconds: number }>();
    const [review, reviewJobs] = useState<Review>(),
        [compact, toggle] = useState(!!target);
    const [count, setCount] = useState(0);
    const [focus, focusOn] = useState(target || '');
    useEffect(() => {
        if (!target) return;
        const id = requestAnimationFrame(() =>
            document.getElementById(target)?.scrollIntoView({ block: 'center' }),
        );
        return () => cancelAnimationFrame(id);
    }, [target]);
    const column = useRef<HTMLDivElement>(null);
    const running = shots.filter((q) => q.pending);
    const ready = shots.filter((x) => selectedLength(p, x) > 0 && !x.pending);
    const lengths = shots.reduce((a, v) => a + selectedLength(p, v), 0);
    const missingImages = shots.length ? missing(p, 'image').filter((s) => !needsFirst(p, s)) : [];
    const missingVideos = shots.length ? missing(p, 'video') : [];
    const hasEdit = duration(p) > 0;
    const template = (v: (typeof films)[number]) => {
        setCount(0);
        patch({ script: v.script, look: v.look });
    };
    function patch(patch: Partial<Story>) {
        if (running.length) {
            notice('Collect the queued scenes first.');
            return;
        }
        const next = { ...st, ...patch };
        if (next.shots.length > maxScenes) {
            notice('Use up to ' + maxScenes + ' scenes in this edit.');
            return;
        }
        change({
            ...p,
            story: next,
            cards: p.cards.map((c) =>
                c.id === 'brief' && patch.script !== undefined ? { ...c, body: patch.script } : c,
            ),
        });
    }
    function modify(v: Shot, data: Partial<Shot>) {
        patch({ shots: shots.map((q) => (q === v ? { ...q, ...data } : q)) });
    }
    function arrange(index: number, other: number) {
        const next = shots.slice(),
            [v] = next.splice(index, 1);
        next.splice(other, 0, v);
        patch({ shots: next });
    }
    function split(produce = false) {
        try {
            let parts = count ? coverage(st.script, count) : breakdown(st.script);
            if (
                produce &&
                !count &&
                parts.length === 1 &&
                st.script.trim().length <= 640 &&
                !/^\s*(\[\d+s\]|scene\s*\d+)/i.test(st.script)
            )
                parts = coverage(st.script, 3);
            if (
                shots.length &&
                !confirm(
                    'Rebuild the scenes? Matching scenes keep their takes. Other media stays in your library.',
                )
            )
                return;
            const pool = shots.slice();
            const next = parts.map((s) => {
                const i = pool.findIndex((a) => a.text === s.text);
                return i === -1 ? s : pool.splice(i, 1)[0];
            });
            patch({ shots: next });
            if (produce) workflow({ ...p, story: { ...st, shots: next } });
            focusOn(next[0].id);
            column.current?.scrollTo(0, 0);
            if (innerWidth < 900) toggle(true);
        } catch (e) {
            notice((e as Error).message);
        }
    }
    function add(v?: Shot) {
        const clone = v ? { ...v, id: uid(), pending: undefined } : shot('', shots.length);
        const next = shots.slice();
        next.splice(v ? shots.indexOf(v) + 1 : shots.length, 0, clone);
        patch({ shots: next });
        focusOn(clone.id);
        requestAnimationFrame(() =>
            document.getElementById(clone.id)?.scrollIntoView({ block: 'nearest' }),
        );
    }
    function generate(kind: CanvasKind, list: Shot[]) {
        if (!list.length) return;
        if (Math.min(3, list.length) + p.media.length > 48) {
            notice('Remove unused media first. The project holds 48 files.');
            return;
        }
        reviewJobs({ kind, ids: list.slice(0, 3).map((q) => q.id) });
    }
    function applyAsset(m?: Asset, file?: File) {
        const target = picker!;
        select(undefined);
        void run('Reading media…', async () => {
            const next = file ? await importBatch(p, [await compatiblePhoto(file)], false, 0, wrap) : p;
            const a = m || next.media[next.media.length - 1];
            const kind = target.kind;
            if (!a || a.kind !== (kind === 'voice' ? 'audio' : kind === 'reference' ? 'image' : kind))
                throw Error('Choose a matching file.');
            if (kind === 'reference' || kind === 'voice')
                change({
                    ...next,
                    story: {
                        ...st,
                        ...(kind === 'voice'
                            ? { voice: a.id }
                            : { reference: { id: uid(), media: a.id } }),
                    },
                });
            else {
                const connected = connectResult(next, target.id!, kind, a);
                if (
                    change(connected) &&
                    kind === 'video' &&
                    connected.story?.shots.find((q) => q.id === target.id)?.labelModel
                )
                    protect({ id: target.id!, automatic: true });
            }
        });
    }
    function fromEdit() {
        if (
            shots.length &&
            !confirm(
                'Use the current video clips in place of this scene list? Your timeline and media stay intact.',
            )
        )
            return;
        void run('Extracting scene frames…', async () => {
            const { withFrames } = await import('@/lib/timeline/scene-frames');
            const next = await withFrames(p, wrap);
            change(next);
            if (innerWidth < 900) toggle(true);
        });
    }
    function workflow(next: Project, unattended?: Run) {
        if (!next.story?.shots.length) return;
        const needs = missing(next, 'image').filter((v) => !selectedLength(next, v));
        const images = needs.filter((v) => !needsFirst(next, v));
        if (needs.length && !images.length) {
            reviewJobs(undefined);
            notice('Choose an image for the first scene, or turn off Match first image.');
            return;
        }
        const videos = missing(next, 'video');
        const work = images.length ? images : videos;
        if (!work.length) {
            reviewJobs(undefined);
            if (next.story.shots.some((s) => !selectedLength(next, s)))
                return notice('Finish selecting your takes to assemble.');
            if (
                duration(next) &&
                !append &&
                !confirm('Replace the timeline with the selected scenes? You can undo this change.')
            )
                return;
            try {
                edit(assemble(next, append), !!unattended);
            } catch (e) {
                notice((e as Error).message);
            }
            return;
        }
        if (next.media.length + Math.min(3, work.length) > 48) {
            reviewJobs(undefined);
            notice('Remove unused media to make room for these takes.');
            return;
        }
        reviewJobs({
            kind: images.length ? 'image' : 'video',
            ids: work.slice(0, 3).map((q) => q.id),
            workflow: true,
            append,
            unattended,
        });
    }
    function assembleNow(exportNow = false) {
        try {
            if (
                hasEdit &&
                !append &&
                !confirm(
                    'Replace the timeline with the chosen takes and scene captions? You can undo this change.',
                )
            )
                return;
            edit(assemble(p, append), exportNow);
        } catch (e) {
            notice((e as Error).message);
        }
    }
    function node(q: Shot, kind: CanvasKind, i: number) {
        const video = kind === 'video',
            takes = q[kind],
            take = takes[0],
            m = assetFor(p, take),
            stale = outdated(p, q, kind);
        const alternate =
            video && take
                ? takes.find((t) =>
                      take.protectedFrom
                          ? t.id === take.protectedFrom
                          : t.protectedFrom === take.id,
                  )
                : undefined;
        const blocked = video ? !q.image.length || outdated(p, q, 'image') : needsFirst(p, q);
        const ref = !video && (!m || q.retouch) ? assetFor(p, inputFor(p, q, 'image')) : undefined;
        const thumb = video
            ? m?.thumbs[
                  Math.min(
                      m.thumbs.length - 1,
                      Math.floor((((take?.offset ?? 0) + q.seconds / 2) / m.duration) * m.thumbs.length),
                  )
              ]
            : (ref?.url ?? m?.url);
        const choose = () => {
            if (running.length) return notice('Collect the queued scenes first.');
            select({ kind, id: q.id });
        };
        return (
            <section
                className={s.node}
                data-kind={kind}
                data-stale={stale}
                aria-label={'Scene ' + (i + 1) + ' ' + kind}
            >
                <header>
                    {video ? <Video /> : <Picture />}
                    <strong>{video ? 'Video' : 'Image'}</strong>
                    {takes.length > 1 && (
                        <>
                            <button
                                aria-label={'Previous ' + kind + ' take'}
                                onClick={() => modify(q, { [kind]: [...takes.slice(1), take] })}
                            >
                                <ChevronLeft />
                            </button>
                            <small>{takes.length} takes</small>
                            <button
                                aria-label={'Next ' + kind + ' take'}
                                onClick={() =>
                                    modify(q, {
                                        [kind]: [takes[takes.length - 1], ...takes.slice(0, -1)],
                                    })
                                }
                            >
                                <ChevronRight />
                            </button>
                        </>
                    )}
                    <button
                        title="Choose project media or upload"
                        aria-label={'Choose ' + kind + ' ' + (i + 1)}
                        onClick={choose}
                    >
                        <FolderOpen />
                    </button>
                </header>
                <button
                    className={s.thumb}
                    data-product={!!take?.protectedFrom || (!!q.labelModel && !video)}
                    style={thumb ? { backgroundImage: 'url(' + thumb + ')' } : undefined}
                    onClick={() =>
                        ref && q.retouch
                            ? view({ take: q.retouch.guide, asset: ref, seconds: q.seconds })
                            : m
                              ? view({ take, asset: m, seconds: q.seconds })
                              : choose()
                    }
                >
                    {m ? (
                        <>
                            <span>
                                {video ? 'Play take' : q.retouch ? 'Retouch guide' : 'View image'}
                            </span>
                            {video && (
                                <small>
                                    {(take.length || Math.min(m.duration, q.seconds)).toFixed(1)}s
                                </small>
                            )}
                        </>
                    ) : ref ? (
                        <span>{q.retouch ? 'Retouch guide' : 'Reference · change'}</span>
                    ) : (
                        <>
                            <Plus />
                            Add {kind}
                        </>
                    )}
                </button>
                <footer>
                    {!video && (q.reference || q.retouch) && (
                        <button
                            aria-label={(q.retouch ? 'Cancel retouch ' : 'Clear reference ') + (i + 1)}
                            onClick={() =>
                                modify(q, q.retouch ? { retouch: undefined } : { reference: undefined })
                            }
                        >
                            <X />
                        </button>
                    )}
                    {!video && (
                        <button
                            title="Open Design"
                            aria-label={'Design image ' + (i + 1)}
                            disabled={!!running.length}
                            onClick={() => design(q.id, m?.file)}
                        >
                            <Shapes />
                            {m ? 'Edit' : 'Design'}
                        </button>
                    )}
                    {video && m && !q.image.length && (
                        <button
                            title="Use a frame as the scene image"
                            onClick={() =>
                                void run('Reading frame…', async () => {
                                    const { extract } = await import('@/lib/timeline/scene-frames');
                                    const img = wrap(await extract(m, (take.offset ?? 0) + 0.05, i));
                                    change(connectResult(p, q.id, 'image', img));
                                })
                            }
                        >
                            <Camera />
                            Frame
                        </button>
                    )}
                    {stale && !(kind === 'image' && q.retouch) ? (
                        <button
                            onClick={() =>
                                modify(q, { [kind]: [{ ...take, input: undefined }, ...takes.slice(1)] })
                            }
                        >
                            Keep take
                        </button>
                    ) : null}
                    {q.pending?.kind === kind ? (
                        <small>In progress</small>
                    ) : (
                        <button
                            aria-label={'Price ' + kind + ' ' + (i + 1)}
                            title={
                                blocked
                                    ? 'Choose a current image first'
                                    : 'Review cost before generation'
                            }
                            disabled={blocked || !q.text.trim() || !!running.length}
                            onClick={() => generate(kind, [q])}
                        >
                            {m ? <RefreshCw /> : <Sparkles />}
                            {!video && q.retouch
                                ? 'Price edit'
                                : m
                                  ? 'Retake'
                                  : video
                                    ? 'Animate'
                                    : 'Generate'}
                        </button>
                    )}
                </footer>
                {video && (m || q.labelModel || q.image.length > 0) && (
                    <div className={s.labelBar}>
                        <button
                            title="Label protection settings"
                            disabled={!!running.length}
                            data-on={!!take?.protectedFrom || !!q.labelModel}
                            onClick={() => protect({ id: q.id, automatic: false })}
                        >
                            <ShieldCheck />
                            {take?.protectedFrom
                                ? 'Protected'
                                : alternate
                                  ? 'Original'
                                  : q.labelModel
                                    ? 'Label linked'
                                    : 'Protect label'}
                        </button>
                        {alternate && (
                            <button
                                disabled={!!running.length}
                                onClick={() => modify(q, pick(q, 'video', alternate))}
                            >
                                {take.protectedFrom ? 'Use original' : 'Use protected'}
                            </button>
                        )}
                    </div>
                )}
            </section>
        );
    }
    return (
        <div className={s.studio}>
            <div className={s.bar}>
                <button onClick={() => toggle(!compact)} aria-pressed={!compact}>
                    <SlidersHorizontal />
                    Script
                </button>
                <strong>
                    {ready.length} of {shots.length} clips
                </strong>
                <span>{tc(lengths)}</span>
                <div />
                {running.length ? (
                    <button
                        className={s.cta}
                        onClick={() =>
                            reviewJobs({
                                kind: running[0].pending!.kind,
                                ids: running.map((q) => q.id),
                                resume: true,
                            })
                        }
                    >
                        <RefreshCw />
                        Check jobs · {running.length}
                    </button>
                ) : (
                    <>
                        {!!shots.length && ready.length !== shots.length && (
                            <button className={s.cta} onClick={() => workflow(p)}>
                                <Sparkles />
                                Run workflow
                            </button>
                        )}
                        {missingImages.length > 0 && (
                            <button className={s.batch} onClick={() => generate('image', missingImages)}>
                                <Picture />
                                Price images · {Math.min(3, missingImages.length)}
                            </button>
                        )}
                        {missingVideos.length > 0 && (
                            <button className={s.batch} onClick={() => generate('video', missingVideos)}>
                                <Clapperboard />
                                Price clips · {Math.min(3, missingVideos.length)}
                            </button>
                        )}
                    </>
                )}
                {!!shots.length && ready.length === shots.length && (
                    <button
                        onClick={() => assembleNow(true)}
                        title="Assemble and export this cut using your existing clips"
                    >
                        <Film />
                        Finish MP4
                    </button>
                )}
                {hasEdit && shots.length > 0 && (
                    <label>
                        <input
                            type="checkbox"
                            checked={append}
                            onChange={(e) => addTo(e.target.checked)}
                        />
                        Append
                    </label>
                )}
                <button
                    className={s.cta}
                    disabled={!shots.length || ready.length !== shots.length}
                    onClick={() => assembleNow()}
                >
                    <Scissors />
                    Assemble <ArrowRight />
                </button>
            </div>
            <div className={s.space} data-collapsed={compact}>
                {!compact && (
                    <aside className={s.side}>
                        <div>
                            <strong>Script to video</strong>
                            <button title="Collapse script" onClick={() => toggle(true)}>
                                <X />
                            </button>
                        </div>
                        <label>
                            Start from
                            <select
                                aria-label="Start from"
                                value={count}
                                onChange={(e) => setCount(+e.target.value)}
                            >
                                <option value={0}>Script · Detect scenes</option>
                                {[3, 4, 6].map((n) => (
                                    <option value={n} key={n}>
                                        One idea · {n} shots
                                    </option>
                                ))}
                            </select>
                        </label>
                        <p>
                            {count
                                ? 'Describe your subject and what happens. Edit each shot before generating.'
                                : 'Write one scene per line or separate longer scenes with a blank line.'}
                        </p>
                        <textarea
                            aria-label="Scene script"
                            placeholder={count ? 'Describe your idea…' : 'Paste your script here…'}
                            maxLength={24000}
                            rows={6}
                            value={st.script}
                            onChange={(e) => patch({ script: e.target.value })}
                        />
                        <button
                            className={s.cta}
                            disabled={!!running.length || !st.script.trim()}
                            onClick={() => split()}
                        >
                            <Layers />
                            {shots.length ? 'Rebuild scenes' : 'Build scenes'}
                        </button>
                        {!shots.length && (
                            <button
                                className={s.produce}
                                onClick={() => split(true)}
                                disabled={!st.script.trim()}
                            >
                                <Sparkles />
                                Produce from prompt
                            </button>
                        )}
                        <label>
                            Shared direction
                            <textarea
                                aria-label="Shared direction"
                                rows={4}
                                value={st.look}
                                maxLength={350}
                                onChange={(e) => patch({ look: e.target.value })}
                            />
                        </label>
                        <label>
                            Output
                            <select
                                aria-label="Scene format"
                                value={p.format}
                                disabled={!!running.length}
                                onChange={(e) =>
                                    change({ ...p, format: e.target.value as Project['format'] })
                                }
                            >
                                <option value="wide">16:9 · Landscape</option>
                                <option value="vertical">9:16 · Portrait</option>
                                <option value="square">1:1 · Square</option>
                            </select>
                        </label>
                        <div className={s.attach}>
                            <button
                                onClick={() => select({ kind: 'reference' })}
                                disabled={!!running.length}
                            >
                                <Picture />
                                {assetFor(p, st.reference)?.file.name || 'Shared reference'}
                            </button>
                            {st.reference && (
                                <button
                                    aria-label="Clear shared reference"
                                    onClick={() => patch({ reference: undefined })}
                                >
                                    <X />
                                </button>
                            )}
                        </div>
                        {!st.reference && (
                            <label className={s.continuity}>
                                <span>
                                    <input
                                        type="checkbox"
                                        checked={!!st.matchFirst}
                                        disabled={!!running.length}
                                        onChange={(e) => patch({ matchFirst: e.target.checked })}
                                    />
                                    Match first image
                                </span>
                                <small>
                                    Use the first scene’s image as a reference for later images without
                                    their own reference.
                                </small>
                            </label>
                        )}
                        <div className={s.attach}>
                            <button
                                disabled={!!running.length}
                                onClick={() => select({ kind: 'voice' })}
                            >
                                <Music2 />
                                {p.media.find((m) => m.id === st.voice)?.file.name ||
                                    'Voice or soundtrack'}
                            </button>
                            {st.voice && (
                                <button
                                    aria-label="Clear soundtrack"
                                    onClick={() => patch({ voice: undefined })}
                                >
                                    <X />
                                </button>
                            )}
                        </div>
                        {hasEdit && (
                            <button disabled={!!running.length} onClick={fromEdit}>
                                <Film />
                                Use timeline footage
                            </button>
                        )}
                        <p>Start with an example</p>
                        <div className={s.examples}>
                            {films.map((x) => (
                                <button onClick={() => template(x)} key={x.name}>
                                    {x.name}
                                </button>
                            ))}
                        </div>
                        <p>
                            Up to 24 scenes. Review batches of up to three prices at a time. Local
                            editing uses no credits.
                        </p>
                    </aside>
                )}
                <div className={s.scroll} ref={column}>
                    {!shots.length ? (
                        <div className={s.welcome}>
                            <div className={s.sample}>
                                <span>01 · Script</span>
                                <span>02 · Image</span>
                                <span>03 · Video</span>
                            </div>
                            <h2>One script, many scenes</h2>
                            <p>
                                Choose a frame for each scene. Animate the ones you like or bring your
                                own clips, then assemble your cut.
                            </p>
                            <button className={s.cta} onClick={hasEdit ? fromEdit : openDemo}>
                                <Film />
                                {hasEdit ? 'Build from timeline' : 'Explore Table Seven'}
                            </button>
                            <button onClick={() => add()}>
                                <Plus />
                                Add a blank scene
                            </button>
                        </div>
                    ) : (
                        <>
                            <div className={s.grid}>
                                {shots.map((q, i) => (
                                    <article
                                        className={s.row}
                                        id={q.id}
                                        key={q.id}
                                        data-active={focus === q.id}
                                        onFocus={() => focusOn(q.id)}
                                    >
                                        <section className={s.node} data-kind="script">
                                            <header>
                                                <span>{String(i + 1).padStart(2, '0')}</span>
                                                <strong>Scene</strong>
                                                <button
                                                    aria-label={'Move scene ' + (i + 1) + ' up'}
                                                    disabled={!i}
                                                    onClick={() => arrange(i, i - 1)}
                                                >
                                                    <ArrowUp />
                                                </button>
                                                <button
                                                    aria-label={'Move scene ' + (i + 1) + ' down'}
                                                    disabled={i === shots.length - 1}
                                                    onClick={() => arrange(i, i + 1)}
                                                >
                                                    <ArrowDown />
                                                </button>
                                                <button
                                                    aria-label={'Duplicate scene ' + (i + 1)}
                                                    onClick={() => add(q)}
                                                >
                                                    <Copy />
                                                </button>
                                                <button
                                                    aria-label={'Remove scene ' + (i + 1)}
                                                    onClick={() =>
                                                        patch({ shots: shots.filter((v) => v !== q) })
                                                    }
                                                >
                                                    <Trash2 />
                                                </button>
                                            </header>
                                            <textarea
                                                aria-label={'Scene ' + (i + 1) + ' direction'}
                                                placeholder="Describe the action or dialogue…"
                                                maxLength={950}
                                                value={q.text}
                                                onChange={(e) => modify(q, { text: e.target.value })}
                                            />
                                            <input
                                                aria-label={'Camera ' + (i + 1)}
                                                placeholder="Camera move"
                                                maxLength={190}
                                                value={q.camera}
                                                onChange={(e) => modify(q, { camera: e.target.value })}
                                            />
                                            <footer>
                                                <input
                                                    aria-label={'Caption ' + (i + 1)}
                                                    placeholder="Add caption"
                                                    maxLength={170}
                                                    value={q.caption}
                                                    onChange={(e) =>
                                                        modify(q, { caption: e.target.value })
                                                    }
                                                />
                                                <select
                                                    aria-label={'Duration ' + (i + 1)}
                                                    value={q.seconds}
                                                    onChange={(e) =>
                                                        modify(q, {
                                                            seconds: +e.target.value,
                                                            video: q.video.map((v) => ({
                                                                ...v,
                                                                length: undefined,
                                                            })),
                                                        })
                                                    }
                                                >
                                                    {Array.from({ length: 15 }, (_, i) => (
                                                        <option key={i} value={i + 1}>
                                                            {i + 1}s
                                                        </option>
                                                    ))}
                                                </select>
                                            </footer>
                                        </section>
                                        {node(q, 'image', i)}
                                        {node(q, 'video', i)}
                                        <div className={s.state}>
                                            {selectedLength(p, q) > 0 ? <Check /> : <ArrowRight />}
                                        </div>
                                    </article>
                                ))}
                                <button className={s.create} onClick={() => add()}>
                                    <Plus />
                                    Add scene
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
            {protection && selectedProduct && (
                <LabelDialog
                    p={p}
                    scene={selectedProduct}
                    automatic={protection.automatic}
                    wrap={wrap}
                    change={change}
                    close={() => protect(undefined)}
                />
            )}
            {preview && <Player {...preview} close={() => view(undefined)} />}
            {picker && (
                <Picker choose={picker} p={p} apply={applyAsset} close={() => select(undefined)} />
            )}
            {review && (
                <SceneJobs
                    key={review.kind + review.ids.join('-')}
                    advance={workflow}
                    p={p}
                    request={review}
                    close={() => reviewJobs(undefined)}
                    wrap={wrap}
                    commit={commit}
                />
            )}
        </div>
    );
}
