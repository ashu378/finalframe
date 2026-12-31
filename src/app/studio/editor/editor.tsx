'use client';
import { compatibleFiles, PHOTO_ACCEPT } from '@/lib/photo-input';
import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import {
    Box,
    Globe,
    LayoutGrid,
    Camera,
    Shapes,
    ArrowLeft,
    ArrowRight,
    Copy as CopyIcon,
    Captions,
    Clapperboard,
    Download,
    FolderOpen,
    ImagePlus,
    Keyboard,
    Maximize,
    Network,
    Pause,
    Play,
    Plus,
    Save,
    Scissors,
    SkipBack,
    SkipForward,
    Sparkles,
    Trash2,
    Type,
    Upload,
    Video,
    X,
} from 'lucide-react';
import {
    type Asset,
    type Project,
    type Lane,
    type Item,
    blank,
    check,
    frame,
    fps,
    item,
    uid,
    duration,
    end,
    split,
    tc,
    cutRange,
} from '@/lib/timeline/model';
import { brief, example, fromCut, importBatch } from '@/lib/timeline/project';
import type { Cut } from '@/lib/short-films/cut-board';
import { formats, type FilmFormat } from '@/lib/short-films/catalog';
import { showcaseItems } from '@/content/marketing';
import { Recorder } from '../review-take/recorder';
import { SocialDesk } from '../social/social-desk';
import { type Controls, mediaType } from './controls';
import { Timeline, Wave } from './timeline';
import { useTransport } from './transport';
import { Inspector } from './inspector';
import { Preview } from './preview';
import dynamic from 'next/dynamic';
import { assemble, linkedStory, connectResult, removeSource, shot, story } from '@/lib/timeline/story';
import { Board } from './board';
import s from './editor.module.css';

import type { RetouchPlan } from './design/retouch';
import { productScene, attachRetouch } from '@/lib/timeline/story';
function Opening() {
    return (
        <div className={s.loadingTool} role="status">
            Opening studio…
        </div>
    );
}
const ModelStudio = dynamic(() => import('./model3d/model-studio').then((m) => m.ModelStudio), {
    ssr: false,
    loading: Opening,
});
const WebStudio = dynamic(() => import('./web/web-studio').then((m) => m.WebStudio), {
    ssr: false,
    loading: Opening,
});
const StoryMap = dynamic(() => import('./story-map').then((m) => m.StoryMap), {
    ssr: false,
    loading: Opening,
});
const Scenes = dynamic(() => import('./scenes').then((m) => m.Scenes), { ssr: false, loading: Opening });
const DesignStudio = dynamic(() => import('./design/design-studio').then((m) => m.DesignStudio), {
    ssr: false,
});
type Panel = 'Media' | 'Insert' | 'Captions' | 'Record' | 'Inspector';
type Pop =
    'Creative tools' | 'Files' | 'Export' | 'Shortcuts' | 'Social' | 'Record' | 'AI plan' | 'Add media';
const tabs: Panel[] = ['Media', 'Insert', 'Captions', 'Record', 'Inspector'];
const icons = [FolderOpen, Type, Captions, Video, Clapperboard];
type Props = {
    workspace?: '3d' | 'web';
    board?: boolean;
    design?: boolean;
    scenes?: boolean;
    map?: boolean;
    demo?: boolean;
    local?: string;
    saved?: string;
    cut?: Cut;
    close?: () => void;
};
const sample = showcaseItems.find((i) => i.id === 'late-order')!;
const fresh = (): Project => ({ ...blank(), id: 'new' });
function Popup({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const d = dialog.current!;
        d.showModal();
        return () => d.close();
    }, []);
    return (
        <dialog
            className={s.pop}
            data-pop={title}
            aria-label={title}
            ref={dialog}
            onCancel={(e) => {
                e.preventDefault();
                close();
            }}
        >
            <header>
                <h2>{title}</h2>
                <button aria-label="Close dialog" onClick={close}>
                    <X />
                </button>
            </header>
            {children}
        </dialog>
    );
}
function briefError(e: unknown) {
    return e instanceof Error ? e.message : 'Could not finish. Try a smaller file.';
}

export function Editor({
    workspace,
    map = false,
    scenes = false,
    design = false,
    board = false,
    demo = false,
    cut,
    saved,
    local,
    close,
}: Props) {
    const [tool, setTool] = useState(workspace);
    const [append, setAppend] = useState(false);
    const [sceneView, setSceneView] = useState(scenes);
    const [freeBoard, free] = useState(false);
    const [target, targetScene] = useState<string>();
    const [art, designFor] = useState<{ file?: File; scene?: string } | undefined>(
        design ? {} : undefined,
    );
    const [p, set] = useState<Project>(fresh),
        [draft, preview] = useState<Project>();
    const [still, setStill] = useState<string>();
    const [graph, mode] = useState(board),
        [panel, tab] = useState<Panel>('Media');
    const [selection, choose] = useState(''),
        [t, setT] = useState(0),
        [playing, run] = useState(false);
    const [popup, open] = useState<Pop>(),
        [status, notice] = useState(''),
        [busy, working] = useState('');
    const [hd, quality] = useState(false),
        [planNode, selectPlan] = useState('');
    const [result, ready] = useState<{ file: File; url: string }>();
    const [projects, list] = useState<{ id: string; name: string; when: number }[]>([]);
    const [savedVersion, mark] = useState<Project>();
    const [sampleVersion, rememberSample] = useState<Project>();
    const past = useRef<Project[]>([]),
        future = useRef<Project[]>([]);
    const picker = useRef<HTMLInputElement>(null),
        stage = useRef<HTMLCanvasElement>(null),
        urls = useRef(new Set<string>());
    const abort = useRef<AbortController | null>(null),
        active = useRef(false);
    const [error, fail] = useState('');
    const current = draft || p,
        total = duration(current);
    const selected = current.items.find((c) => c.id === selection);
    const dirty =
        !!(
            p.story ||
            p.media.length ||
            p.items.length ||
            p.cards.length > 3 ||
            p.cards.some((n) => n.body)
        ) &&
        p !== savedVersion &&
        p !== sampleVersion;
    const wrap = useCallback((m: Asset) => {
        const url = URL.createObjectURL(m.file);
        urls.current.add(url);
        return { ...m, url };
    }, []);
    useEffect(() => {
        const cache = urls.current;
        return () => {
            for (const url of cache) URL.revokeObjectURL(url);
            cache.clear();
            abort.current?.abort();
        };
    }, []);
    useEffect(() => {
        if (!dirty) return;
        const warn = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = true;
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);
    useEffect(() => {
        if (!status) return;
        const stop = setTimeout(() => notice(''), 4200);
        return () => clearTimeout(stop);
    }, [status]);
    useEffect(
        () => () => {
            if (result) URL.revokeObjectURL(result.url);
        },
        [result],
    );
    const transport = useTransport({
        t,
        setT,
        playing,
        run,
        total,
        projectId: p.id,
        disabled: !!(sceneView || tool || art || graph || popup || busy || draft),
    });
    const { seek, play } = transport;
    function change(next: Project, key?: string) {
        try {
            check(next);
            const used = new Set(next.items.map((c) => c.asset).filter(Boolean));
            const links = next.links.filter(
                (e) => e.to !== 'cut' || !next.media.some((m) => m.id === e.from) || used.has(e.from),
            );
            for (const a of used)
                if (a && !links.some((e) => e.from === a && e.to === 'cut'))
                    links.push({ from: a, to: 'cut' });
            const after = { ...next, id: next.id === 'new' ? uid() : next.id, links };
            past.current = [...past.current.slice(-69), p];
            future.current = [];
            set(after);
            run(false);
            ready(undefined);
            if (
                next.items !== p.items ||
                next.hidden !== p.hidden ||
                next.background !== p.background ||
                next.format !== p.format
            )
                setStill(undefined);
            setT((n) => Math.min(n, duration(after)));
            if (key !== undefined) choose(key);
            return true;
        } catch (e) {
            notice(briefError(e));
            return false;
        }
    }
    function restore(back: boolean) {
        const from = back ? past : future,
            to = back ? future : past;
        const next = from.current.pop();
        if (!next) return;
        to.current.push(p);
        set(next);
        setStill(undefined);
        ready(undefined);
        run(false);
        setT((n) => Math.min(n, duration(next)));
    }
    const checkpoint = useCallback((next: Project, saved = false) => {
        // A reload after a handoff should return to the saved jobs, not a new
        // design, a blank compose screen, or a fresh copy of the sample.
        if (saved && location.pathname === '/studio/editor' && /^[0-9a-f-]{36}$/.test(next.id)) {
            const path = '/studio/editor?view=scenes&local=' + next.id;
            if (location.pathname + location.search !== path)
                window.history.replaceState(null, '', path);
        }
        // Undo must never roll back a provider job or turn a retry into a new charge.
        past.current = [];
        future.current = [];
        set(next);
        ready(undefined);
        mark(saved ? next : undefined);
    }, []);
    function replace(next: Project, saved = false, sample = false) {
        setAppend(false);
        targetScene(undefined);
        past.current = [];
        future.current = [];
        set(next);
        preview(undefined);
        run(false);
        setT(0);
        choose(next.items[0]?.id || '');
        ready(undefined);
        setStill(undefined);
        mark(saved ? next : undefined);
        rememberSample(sample ? next : undefined);
        open(undefined);
        tab('Media');
        fail('');
    }
    async function job(label: string, task: () => Promise<void>) {
        if (active.current) return false;
        active.current = true;
        working(label);
        fail('');
        run(false);
        try {
            await task();
            return true;
        } catch (e) {
            fail(briefError(e));
            return false;
        } finally {
            working('');
            active.current = false;
        }
    }
    useEffect(() => {
        const timer = setTimeout(() => {
            if (demo)
                void job('Opening Table Seven…', async () => {
                    const next = await example(wrap);
                    replace(
                        scenes || map
                            ? await (await import('@/lib/timeline/scene-frames')).withFrames(next, wrap)
                            : next,
                        false,
                        true,
                    );
                });
            else if (cut) void job('Opening your edit…', async () => replace(await fromCut(cut, wrap)));
            else if (local)
                void job('Opening edit…', async () => {
                    const { loadProject } = await import('@/lib/timeline/media');
                    const next = await loadProject(local);
                    replace({ ...next, media: next.media.map(wrap) }, true);
                });
            else if (saved)
                void job('Opening library…', async () => {
                    const { loadSavedAsset } = await import('@/lib/short-films/review-sequence');
                    const files: File[] = [];
                    let room = 512 * 1024 ** 2;
                    for (const id of saved.split(',')) {
                        const blob = await loadSavedAsset(id, new AbortController().signal, room);
                        room -= blob.size;
                        files.push(
                            new File([blob], 'Shot ' + (files.length + 1) + '.mp4', {
                                type: 'video/mp4',
                            }),
                        );
                    }
                    replace(await importBatch(blank(), files, true, 0, wrap));
                });
        }, 0);
        return () => clearTimeout(timer);
    }, [demo, cut, local, saved, wrap, scenes, map]);
    // Release deleted files after their last undo state has gone away.
    useEffect(() => {
        const keep = new Set(
            [p, ...past.current, ...future.current].flatMap((x) => x.media.map((m) => m.url)),
        );
        if (!busy)
            for (const url of urls.current)
                if (!keep.has(url)) {
                    URL.revokeObjectURL(url);
                    urls.current.delete(url);
                }
    }, [p, busy]);
    function importFiles(files: File[], force = false) {
        return job('Reading media…', async () => {
            const next = await importBatch(p, await compatibleFiles(files), force || (!p.items.length && !graph), t, wrap);
            const index = next.items[p.items.length];
            if (!change(next, index?.id)) throw Error('Could not add this selection.');
            tab('Media');
            open(undefined);
            if (!index)
                notice(
                    graph
                        ? 'Media added. Link its output dot to a video plan or edit.'
                        : 'Drag media to a track or use + to append.',
                );
        });
    }
    function discard(asset: Asset) {
        if (p.story?.shots.some((s) => s.pending)) {
            notice('Collect current jobs before removing media.');
            return;
        }
        const clips = p.items.filter((c) => c.asset === asset.id);
        if (clips.some((c) => p.locked.includes(c.lane))) {
            notice('Unlock the tracks using this file first.');
            return;
        }
        if (
            clips.length &&
            !window.confirm(
                'Remove ' +
                    asset.file.name +
                    ' and its ' +
                    clips.length +
                    ' clips from this edit? The source file will stay on your device.',
            )
        )
            return;
        change(
            {
                ...p,
                story: removeSource(p.story, asset.id),
                media: p.media.filter((m) => m !== asset),
                items: p.items.filter((c) => c.asset !== asset.id),
                cards: p.cards.filter((n) => n.asset !== asset.id),
                links: p.links.filter((l) => l.from !== asset.id && l.to !== asset.id),
            },
            clips.some((c) => c.id === selection) ? '' : selection,
        );
    }
    function patch(changes: Partial<Item>) {
        if (!selected || p.locked.includes(selected.lane)) return;
        change({ ...p, items: p.items.map((c) => (c.id === selected.id ? { ...c, ...changes } : c)) });
    }
    function insert(m: Asset | undefined, lane: Lane, at?: number, text = '') {
        if (p.locked.includes(lane)) {
            notice('Unlock ' + lane + ' first.');
            return;
        }
        const audio = lane === 'Audio' || lane === 'Voice';
        if (
            m &&
            ((audio && !m.audio) ||
                (!audio && (m.kind === 'audio' || lane === 'Titles' || lane === 'Captions')))
        ) {
            notice('Choose a matching media track.');
            return;
        }
        const pos =
            at ??
            (lane === 'Video' ? Math.max(0, ...p.items.filter((c) => c.lane === lane).map(end)) : t);
        const c = item(lane, pos, m, text);
        if (change({ ...p, items: [...p.items, c] }, c.id)) {
            setT(c.start);
            if (!m && window.innerWidth < 961) tab('Inspector');
        }
    }
    function remove() {
        if (!selected || p.locked.includes(selected.lane)) return;
        change({ ...p, items: p.items.filter((c) => c !== selected) }, '');
    }
    function duplicate() {
        if (!selected || p.locked.includes(selected.lane)) return;
        const copy = { ...selected, id: uid(), start: frame(end(selected)) };
        if (change({ ...p, items: [...p.items, copy] }, copy.id)) setT(copy.start);
    }
    function slice() {
        if (!selected || p.locked.includes(selected.lane)) return;
        try {
            const [a, b] = split(selected, t);
            change({ ...p, items: p.items.flatMap((c) => (c === selected ? [a, b] : [c])) }, b.id);
        } catch (e) {
            notice(briefError(e));
        }
    }
    function safe() {
        return !dirty || window.confirm('Discard unsaved changes to this edit?');
    }
    function save(asCopy = false) {
        return job('Saving on this device…', async () => {
            const { storeProject } = await import('@/lib/timeline/media');
            const project = asCopy
                ? { ...p, id: uid(), name: p.name + ' copy' }
                : p.id === 'new'
                  ? { ...p, id: uid() }
                  : p;
            await storeProject(project);
            set(project);
            mark(project);
            notice('Saved in this browser.');
            open(undefined);
            if (asCopy) {
                past.current = [];
                future.current = [];
            }
        });
    }
    async function files() {
        run(false);
        open('Files');
        await job('Finding projects…', async () => {
            list(await (await import('@/lib/timeline/media')).listProjects());
        });
    }
    async function animateProduct(image: File, model: File) {
        const next = await importBatch(p, [image], false, 0, wrap);
        const current = productScene(next, next.media.at(-1)!, model);
        openShots(current, current.story!.shots.at(-1)!.id);
        notice('Label protection is on. Add a clip or choose Animate to review the price.');
    }
    async function useModel(file: File) {
        const next = await importBatch(p, [file], true, t, wrap);
        const asset = next.media.at(-1)!;
        const clip = next.items.find((c) => c.asset === asset.id);
        if (!change(next, clip?.id)) throw Error('Could not import your model render.');
        setT(clip?.start ?? 0);
        setTool(undefined);
        setSceneView(false);
        mode(false);
        tab('Media');
        notice('3D render added to the timeline.');
    }
    function openShots(next: Project, id: string) {
        if (!change(next)) throw Error('Could not add this to Scenes.');
        setTool(undefined);
        designFor(undefined);
        targetScene(id);
        setSceneView(true);
        tab('Media');
    }
    async function useWebsite(content: string, files: File[]) {
        if (p.story?.shots.some((q) => q.pending))
            throw Error('Collect current jobs before adding a page.');
        const script = content
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean)
            .map((s, i) => 'Scene ' + (i + 1) + ': ' + s)
            .join('\n');
        if (!script) throw Error('Add a section with text to your site first.');
        const next = await importBatch(p, files, false, 0, wrap);
        const st = linkedStory(
            next,
            script,
            next.media.slice(p.media.length).map((a) => a.file),
        );
        openShots({ ...next, story: st }, st.shots[p.story?.shots.length || 0].id);
    }
    async function useRetouch(plan: RetouchPlan) {
        if (p.story?.shots.some((q) => q.pending))
            throw Error('Collect your current jobs before editing another image.');
        const next = await importBatch(p, [plan.reference], false, 0, wrap);
        const updated = attachRetouch(next, next.media.at(-1)!, plan, art?.scene);
        openShots(updated, art?.scene || updated.story!.shots.at(-1)!.id);
        notice('Retouch prepared. Review the image price in Scenes before generating.');
    }
    async function acceptGrid(files: File[], instruction: string) {
        if (p.story?.shots.some((v) => v.pending))
            throw Error('Collect your jobs before adding a new sheet.');
        const next = await importBatch(p, files, false, t, wrap);
        const directions = instruction
            .split(/\n+/)
            .map((l) => l.trim())
            .filter(Boolean);
        if (directions.length > 1 && directions.length !== files.length)
            throw Error('Write one shared direction or one line per image.');
        const text = files
            .map(
                (_, i) =>
                    'Scene ' +
                    (i + 1) +
                    ': ' +
                    (directions[i] || directions[0] || 'Animate this frame naturally.'),
            )
            .join('\n');
        const linked = linkedStory(
            next,
            text,
            next.media.slice(-files.length).map((a) => a.file),
        );
        if (!change({ ...next, story: linked })) throw Error('Could not add the storyboard.');
        targetScene(linked.shots[linked.shots.length - files.length].id);
        setSceneView(true);
        designFor(undefined);
    }
    async function acceptArtwork(file: File, instruction?: string, angles = false) {
        let next = await importBatch(p, [file], false, t, wrap);
        const m = next.media[next.media.length - 1];
        if (instruction !== undefined) {
            const st = next.story ?? story();
            if (st.shots.length + (angles ? 4 : 1) > 24) throw Error('Use up to 24 scenes.');
            if (st.shots.some((v) => v.pending))
                throw Error('Collect your current jobs before adding a design plan.');
            const views = angles
                ? [
                      'Wide shot showing the whole environment.',
                      'Medium shot at eye level.',
                      'Close-up with a tight crop on the main subject.',
                      'Low angle looking up from below the subject.',
                  ]
                : [''];
            const added = views.map((view, i) => {
                const q = shot(
                    instruction ||
                        'Reframe the reference from the specified camera angle. Preserve the subject and setting.',
                    st.shots.length + i,
                );
                return {
                    ...q,
                    camera: view || 'Keep the composition of the reference.',
                    reference: { media: m.id, id: uid() },
                };
            });
            next = {
                ...next,
                story: {
                    ...st,
                    script: [st.script, ...added.map((q) => q.text)].filter(Boolean).join('\n'),
                    shots: [...st.shots, ...added],
                },
            };
            targetScene(added[0].id);
            setSceneView(true);
        } else if (art?.scene) next = connectResult(next, art.scene, 'image', m);
        if (!change(next)) throw Error('Could not add the design to this project.');
        designFor(undefined);
        tab('Media');
        notice('Design added to project media.');
    }
    function newStory(node?: string) {
        targetScene(undefined);
        run(false);
        if (node) {
            if (p.story?.shots.some((q) => q.pending)) {
                notice('Collect the queued scenes first.');
                return;
            }
            try {
                const data = brief(p, node);
                change({ ...p, story: linkedStory(p, data.prompt, data.files) });
            } catch (e) {
                notice(briefError(e));
                return;
            }
        }
        setSceneView(true);
    }
    function showBoard() {
        free(false);
        setSceneView(false);
        run(false);
        if (stage.current) setStill(stage.current.toDataURL('image/jpeg', 0.8));
        mode(true);
    }
    function capture() {
        run(false);
        const canvas = stage.current;
        if (!canvas) return;
        const name = 'Frame ' + tc(t).replaceAll(':', '-') + '.png';
        void job('Saving frame…', async () => {
            const blob = await new Promise<Blob>((resolve, reject) =>
                canvas.toBlob((data) => (data ? resolve(data) : reject(Error('Could not read frame.')))),
            );
            const next = await importBatch(
                p,
                [new File([blob], name, { type: 'image/png' })],
                false,
                t,
                wrap,
            );
            if (change(next)) {
                tab('Media');
                notice('Added the frame to Media and Canvas.');
            }
        });
    }
    function startExport() {
        run(false);
        if ((sceneView || (graph && !freeBoard)) && p.story?.shots.length) {
            try {
                const next = assemble(p, append);
                if (
                    total &&
                    !append &&
                    !confirm(
                        'Assemble these scenes and replace the current timeline before export? You can undo. To export the existing edit, open Timeline.',
                    )
                )
                    return;
                if (!change(next, next.items[0]?.id)) return;
                setT(0);
                setSceneView(false);
                mode(false);
                tab('Media');
            } catch (e) {
                notice(briefError(e));
                return;
            }
        } else if (!total) {
            notice('Add media or text to your timeline first.');
            return;
        }
        open('Export');
        fail('');
    }
    async function render(source = p) {
        await job('Starting export…', async () => {
            const task = new AbortController();
            abort.current = task;
            try {
                const { renderProject } = await import('@/lib/timeline/render');
                const file = await renderProject(source, hd, task.signal, working);
                task.signal.throwIfAborted();
                ready({ file, url: URL.createObjectURL(file) });
            } finally {
                abort.current = null;
            }
        });
    }
    function ai(id: string) {
        try {
            brief(p, id);
            selectPlan(id);
            open('AI plan');
            fail('');
        } catch (e) {
            notice(briefError(e));
        }
    }
    function handoff() {
        void job('Saving this edit…', async () => {
            const { storeProject } = await import('@/lib/timeline/media');
            const data = brief(p, planNode);
            await storeProject(p);
            mark(p);
            sessionStorage.setItem('ff-plan', JSON.stringify({ project: p.id, node: planNode }));
            setTimeout(() => location.assign('/dashboard/create?mode=' + data.mode + '&canvas=1'), 100);
        });
    }
    const ctl: Controls = {
        transport,
        p: current,
        selected,
        t,
        playing,
        choose,
        seek,
        play,
        change,
        ghost: (v) => preview(v === p ? undefined : v),
        patch,
        notice,
        remove,
        duplicate,
        split: slice,
        insert,
    };
    useEffect(() => {
        function keys(e: KeyboardEvent) {
            if (
                tool ||
                art ||
                popup ||
                document.querySelector('dialog[open]') ||
                busy ||
                draft ||
                (e.target instanceof HTMLElement &&
                    e.target.closest('input,textarea,select,[contenteditable=true]'))
            )
                return;
            const command = e.metaKey || e.ctrlKey;
            if (command && e.key.toLowerCase() === 'z') restore(!e.shiftKey);
            else if (command && e.key.toLowerCase() === 's') void save();
            else if (sceneView || graph) return;
            else if (command && e.key.toLowerCase() === 'd') duplicate();
            else if (e.key === 'Delete' || e.key === 'Backspace') remove();
            else if (e.code === 'Space') play();
            else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
                seek(t + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : 1 / fps));
            else if (!command && e.key.toLowerCase() === 's') slice();
            else return;
            e.preventDefault();
        }
        window.addEventListener('keydown', keys);
        return () => window.removeEventListener('keydown', keys);
    });
    const captions = p.items.filter((c) => c.lane === 'Captions').sort((a, b) => a.start - b.start);
    const err = error && (
        <div role="alert" className={s.error}>
            {error}
            <button onClick={() => fail('')} aria-label="Dismiss">
                <X />
            </button>
        </div>
    );
    const upload = () => picker.current?.click();
    const bin = (
        <>
            {panel === 'Media' && (
                <>
                    <button className={s.import} onClick={upload}>
                        <Upload />
                        Import media
                    </button>
                    <button
                        className={s.listButton}
                        onClick={() => {
                            run(false);
                            designFor({});
                        }}
                    >
                        <Shapes />
                        Design an image
                    </button>
                    <div className={s.binHead}>
                        Project media <span>{p.media.length}</span>
                    </div>
                    <div className={s.assets}>
                        {p.media.map((m) => (
                            <article
                                key={m.id}
                                draggable
                                onDragStart={(e) => {
                                    e.dataTransfer.setData(mediaType, m.id);
                                    e.dataTransfer.effectAllowed = 'copy';
                                }}
                            >
                                <button
                                    className={s.tile}
                                    onClick={() => insert(m, m.kind === 'audio' ? 'Audio' : 'Video')}
                                    title={'Add ' + m.file.name}
                                    aria-label={'Add ' + m.file.name}
                                >
                                    <span
                                        style={{
                                            backgroundImage:
                                                m.kind !== 'audio'
                                                    ? 'url(' + (m.thumbs[0] || m.url) + ')'
                                                    : undefined,
                                        }}
                                    >
                                        {m.kind === 'audio' && <Wave asset={m} />}
                                        <small>
                                            {m.kind === 'image' ? 'Image' : tc(m.duration).slice(0, 5)}
                                        </small>
                                        <Plus />
                                    </span>
                                    <strong>{m.file.name}</strong>
                                </button>
                                {m.kind === 'image' && (
                                    <button
                                        className={s.overlay}
                                        onClick={() => {
                                            run(false);
                                            designFor({ file: m.file });
                                        }}
                                    >
                                        <Shapes />
                                        Edit image
                                    </button>
                                )}
                                <div className={s.assetActions}>
                                    <button
                                        className={s.overlay}
                                        aria-label={'Remove ' + m.file.name + ' from project'}
                                        title="Remove from project"
                                        onClick={() => discard(m)}
                                    >
                                        <Trash2 />
                                    </button>
                                    {m.kind !== 'audio' && (
                                        <button
                                            className={s.overlay}
                                            onClick={() => insert(m, 'Overlay', t)}
                                        >
                                            + Overlay
                                        </button>
                                    )}
                                </div>
                            </article>
                        ))}
                    </div>
                    {!p.media.length ? (
                        <p>
                            Drop MP4, HEIC, HEIF, JPG, PNG, WebP, MP3, WAV or subtitles here. Up to five minutes and
                            512 MB.
                        </p>
                    ) : (
                        <p>Drag to a track or tap a thumbnail to add it.</p>
                    )}
                    <button
                        className={s.listButton}
                        onClick={() => {
                            run(false);
                            open('Record');
                        }}
                    >
                        <Video />
                        Record a take
                    </button>
                    <button
                        className={s.listButton}
                        onClick={() => insert(undefined, 'Titles', t, 'Your title')}
                    >
                        <Type />
                        Add title
                    </button>
                    <button className={s.listButton} onClick={showBoard}>
                        <Network />
                        Build on canvas
                    </button>
                    <button className={s.listButton} onClick={() => void files()}>
                        <FolderOpen />
                        Open saved project
                    </button>
                </>
            )}
            {panel === 'Insert' && (
                <>
                    <h4>Text & graphics</h4>
                    {['Title', 'Lower third', 'Caption'].map((label, i) => (
                        <button
                            key={label}
                            className={s.preset}
                            onClick={() => {
                                const c = item(i === 2 ? 'Captions' : 'Titles', t, undefined, label);
                                if (p.locked.includes(c.lane)) {
                                    notice('Unlock this track first.');
                                    return;
                                }
                                if (
                                    change(
                                        {
                                            ...p,
                                            items: [
                                                ...p.items,
                                                i === 1
                                                    ? {
                                                          ...c,
                                                          y: 74,
                                                          scale: 70,
                                                          box: true,
                                                          enter: 'slide',
                                                      }
                                                    : c,
                                            ],
                                        },
                                        c.id,
                                    ) &&
                                    innerWidth < 961
                                )
                                    tab('Inspector');
                            }}
                        >
                            {label}
                            <Plus />
                        </button>
                    ))}
                    <button className={s.listButton} onClick={upload}>
                        <ImagePlus />
                        Import picture
                    </button>
                    <p>Drag text on the preview. Change its style in Inspector.</p>
                </>
            )}
            {panel === 'Captions' && (
                <>
                    <button className={s.import} onClick={upload}>
                        <Upload />
                        Import SRT or VTT
                    </button>
                    <button
                        className={s.listButton}
                        onClick={() => insert(undefined, 'Captions', t, 'Caption')}
                    >
                        <Plus />
                        New caption
                    </button>
                    <p>Choose a line to edit. Scissors remove its time from every track.</p>
                    {captions.map((c, i) => (
                        <div className={s.line} key={c.id} data-current={selection === c.id}>
                            <button
                                onClick={() => {
                                    choose(c.id);
                                    seek(c.start);
                                }}
                            >
                                <small>{tc(c.start)}</small>
                                {c.text}
                            </button>
                            <button
                                title="Cut this time from all tracks"
                                aria-label={'Cut line ' + (i + 1)}
                                onClick={() => {
                                    try {
                                        change(cutRange(p, c.start, end(c)), '');
                                        seek(c.start);
                                    } catch (e) {
                                        notice(briefError(e));
                                    }
                                }}
                            >
                                <Scissors />
                            </button>
                        </div>
                    ))}
                </>
            )}
            {panel === 'Inspector' && <Inspector ctl={ctl} />}
        </>
    );
    return (
        <main
            className={s.editor}
            onDragOver={(e) => {
                if (e.dataTransfer.types.includes('Files')) e.preventDefault();
            }}
            onDrop={(e) => {
                e.preventDefault();
                if (
                    !tool &&
                    !art &&
                    !busy &&
                    !popup &&
                    !document.querySelector('dialog[open]') &&
                    e.dataTransfer.files.length
                )
                    void importFiles([...e.dataTransfer.files]);
            }}
        >
            {tool === '3d' && (
                <ModelStudio
                    onClose={() => setTool(undefined)}
                    onUse={useModel}
                    onAnimate={animateProduct}
                />
            )}
            {tool === 'web' && <WebStudio onClose={() => setTool(undefined)} onScenes={useWebsite} />}
            {art && (
                <DesignStudio
                    source={art.file}
                    onClose={() => designFor(undefined)}
                    onUse={(file) => acceptArtwork(file)}
                    onRetouch={useRetouch}
                    onGrid={acceptGrid}
                    onPlan={acceptArtwork}
                />
            )}
            <input
                hidden
                aria-label="Import files"
                ref={picker}
                multiple
                type="file"
                accept={'video/mp4,' + PHOTO_ACCEPT + ',audio/mpeg,audio/wav,audio/mp4,.srt,.vtt'}
                onChange={(e) => {
                    const chosen = [...(e.target.files || [])];
                    e.target.value = '';
                    if (chosen.length) void importFiles(chosen);
                }}
            />
            <header className={s.top}>
                {close ? (
                    <button
                        aria-label="Back to quick edit"
                        onClick={() => {
                            if (safe()) close();
                        }}
                    >
                        <ArrowLeft />
                    </button>
                ) : (
                    <a href="/dashboard" title="Dashboard" aria-label="Final Frame dashboard">
                        <span className={s.logo}>
                            F<span>F</span>
                        </span>
                    </a>
                )}
                <button
                    aria-label="Creative tools"
                    title="Creative tools"
                    className={s.toolPicker}
                    onClick={() => {
                        run(false);
                        open('Creative tools');
                    }}
                >
                    <LayoutGrid />
                    <span>Tools</span>
                </button>
                <button onClick={() => void files()} title="Project files" aria-label="Project files">
                    <FolderOpen />
                </button>
                <input
                    className={s.name}
                    aria-label="Project name"
                    value={p.name}
                    maxLength={60}
                    onChange={(e) => change({ ...p, name: e.target.value })}
                />
                <small>
                    {p === savedVersion
                        ? 'Saved locally'
                        : p === sampleVersion
                          ? 'Sample edit'
                          : dirty
                            ? 'Unsaved'
                            : 'Local edit'}
                </small>
                <nav>
                    <button aria-pressed={graph && !sceneView} onClick={showBoard}>
                        <Network />
                        Canvas
                    </button>
                    <button aria-pressed={sceneView} onClick={() => newStory()}>
                        <Sparkles />
                        Scenes
                    </button>
                    <button
                        aria-pressed={!graph && !sceneView}
                        onClick={() => {
                            setSceneView(false);
                            mode(false);
                        }}
                    >
                        <Clapperboard />
                        Timeline
                    </button>
                </nav>
                <div>
                    <button
                        className={s.shortcut}
                        title="Keyboard shortcuts"
                        aria-label="Keyboard shortcuts"
                        onClick={() => open('Shortcuts')}
                    >
                        <Keyboard />
                    </button>
                    <button
                        onClick={() => void save()}
                        title="Save on this device"
                        aria-label="Save project"
                    >
                        <Save />
                        <span>Save</span>
                    </button>
                    <button className={s.primary} onClick={startExport}>
                        <Download />
                        Export
                    </button>
                </div>
            </header>
            {sceneView ? (
                <Scenes
                    append={append}
                    addTo={setAppend}
                    target={target}
                    p={p}
                    wrap={wrap}
                    change={change}
                    commit={checkpoint}
                    run={job}
                    notice={notice}
                    design={(scene, file) => designFor({ scene, file })}
                    edit={(next, exportNow) => {
                        if (change(next, next.items[0]?.id)) {
                            setT(0);
                            setSceneView(false);
                            mode(false);
                            tab('Media');
                            if (exportNow) {
                                open('Export');
                                void render(next);
                            }
                        }
                    }}
                    openDemo={() => {
                        if (safe())
                            void job('Opening sample scenes…', async () => {
                                const { withFrames } = await import('@/lib/timeline/scene-frames');
                                replace(await withFrames(await example(wrap), wrap), false, true);
                            });
                    }}
                />
            ) : graph && p.story?.shots.length && !freeBoard ? (
                <StoryMap
                    p={p}
                    scene={(id) => {
                        targetScene(id);
                        setSceneView(true);
                    }}
                    files={() => free(true)}
                    timeline={() => mode(false)}
                />
            ) : graph ? (
                <Board
                    scenes={newStory}
                    design={(file) => designFor({ file })}
                    still={still}
                    ctl={ctl}
                    openEdit={() => mode(false)}
                    upload={upload}
                    exportFilm={startExport}
                    plan={ai}
                />
            ) : (
                <>
                    <section className={s.workspace}>
                        <aside className={s.library}>
                            <div className={s.tabs}>
                                {tabs.map((name, i) => {
                                    const Icon = icons[i];
                                    return (
                                        <button
                                            key={name}
                                            onClick={() => {
                                                if (name === 'Record') {
                                                    run(false);
                                                    open('Record');
                                                } else tab(name);
                                            }}
                                            aria-pressed={panel === name}
                                        >
                                            <Icon />
                                            {name}
                                        </button>
                                    );
                                })}
                            </div>
                            <div className={s.bin}>{bin}</div>
                        </aside>
                        <div className={s.viewer}>
                            {p.items.length ? (
                                <Preview ctl={ctl} stage={stage} />
                            ) : (
                                <div className={s.intro}>
                                    {p.media.length > 0 ? (
                                        <p>Open Media and tap a thumbnail to add it to the timeline.</p>
                                    ) : (
                                        <button
                                            className={s.sample}
                                            style={{
                                                backgroundImage:
                                                    'linear-gradient(#0002,#000a),url(' +
                                                    sample.image +
                                                    ')',
                                            }}
                                            onClick={() => {
                                                if (safe())
                                                    void job('Opening sample…', async () =>
                                                        replace(await example(wrap), false, true),
                                                    );
                                            }}
                                        >
                                            <Play fill="currentColor" />
                                            <strong>Try Table Seven</strong>
                                            <small>Open a 1-minute sample edit · 7 MB</small>
                                        </button>
                                    )}
                                    <button onClick={upload}>
                                        <Upload />
                                        Add your footage
                                    </button>
                                </div>
                            )}
                            <div className={s.transport}>
                                <span>
                                    {tc(t)} <small>/ {tc(total)}</small>
                                </span>
                                <div>
                                    <button
                                        title="Previous frame"
                                        aria-label="Previous frame"
                                        onClick={() => seek(t - 1 / fps)}
                                    >
                                        <SkipBack />
                                    </button>
                                    <button
                                        className={s.play}
                                        aria-label={playing ? 'Pause' : 'Play'}
                                        onClick={play}
                                        disabled={!total}
                                    >
                                        {playing ? (
                                            <Pause fill="currentColor" />
                                        ) : (
                                            <Play fill="currentColor" />
                                        )}
                                    </button>
                                    <button
                                        title="Next frame"
                                        aria-label="Next frame"
                                        onClick={() => seek(t + 1 / fps)}
                                    >
                                        <SkipForward />
                                    </button>
                                </div>
                                <div>
                                    <select
                                        aria-label="Aspect ratio"
                                        value={p.format}
                                        onChange={(e) =>
                                            change({ ...p, format: e.target.value as FilmFormat })
                                        }
                                    >
                                        <option value="wide">16:9</option>
                                        <option value="vertical">9:16</option>
                                        <option value="square">1:1</option>
                                    </select>
                                    <button
                                        title="Save frame to media"
                                        aria-label="Save frame to media"
                                        onClick={capture}
                                        disabled={!total}
                                    >
                                        <Camera />
                                    </button>
                                    <button
                                        title="Full screen"
                                        aria-label="Full screen"
                                        disabled={!total}
                                        onClick={() => void stage.current?.requestFullscreen?.()}
                                    >
                                        <Maximize />
                                    </button>
                                </div>
                            </div>
                        </div>
                        <aside className={s.details}>
                            <div className={s.inspectorHead}>
                                Inspector
                                <label title="Canvas background">
                                    <input
                                        type="color"
                                        aria-label="Canvas background"
                                        value={p.background}
                                        onChange={(e) => change({ ...p, background: e.target.value })}
                                    />{' '}
                                    Background
                                </label>
                            </div>
                            <Inspector ctl={ctl} />
                        </aside>
                    </section>
                    <Timeline
                        ctl={ctl}
                        undo={past.current.length ? () => restore(true) : undefined}
                        redo={future.current.length ? () => restore(false) : undefined}
                    />
                </>
            )}
            {!popup && err}
            {status && !popup && (
                <div className={s.toast} role="status">
                    {status}
                </div>
            )}
            {!!busy && !popup && (
                <div className={s.loading} role="status">
                    {busy}
                </div>
            )}
            {popup && (
                <Popup
                    title={popup}
                    close={() => {
                        if (busy) abort.current?.abort();
                        else {
                            open(undefined);
                            fail('');
                        }
                    }}
                >
                    {popup === 'Shortcuts' && (
                        <div className={s.keys}>
                            {[
                                ['Play or pause', 'Space'],
                                ['Split clip', 'S'],
                                ['Step a frame', '←  →'],
                                ['Step a second', 'Shift + ←  →'],
                                ['Delete clip', 'Backspace'],
                                ['Undo / redo', '⌘ Z / ⇧ ⌘ Z'],
                                ['Duplicate', '⌘ D'],
                                ['Save locally', '⌘ S'],
                                ['Shuttle / pause', 'J K L'],
                                ['Range in / out', 'I O'],
                                ['Loop range', 'Shift + L'],
                                ['Clear range', 'Alt + X'],
                            ].map(([a, b]) => (
                                <div key={a}>
                                    {a}
                                    <kbd>{b}</kbd>
                                </div>
                            ))}
                            <p>Use Ctrl on Windows.</p>
                        </div>
                    )}
                    {popup === 'Record' && (
                        <Recorder disabled={!!busy} onUse={(file) => importFiles([file], true)} />
                    )}
                    {popup === 'Files' && (
                        <>
                            <p>
                                Projects include source media. Saved on this browser, accessible to
                                anyone using this profile.
                            </p>
                            <label>
                                Project name
                                <input
                                    aria-label="Rename project"
                                    value={p.name}
                                    maxLength={60}
                                    onChange={(e) => change({ ...p, name: e.target.value })}
                                />
                            </label>
                            <div className={s.fileActions}>
                                <button
                                    disabled={!!busy}
                                    onClick={() => {
                                        if (safe()) replace(blank());
                                    }}
                                >
                                    <Plus />
                                    New edit
                                </button>
                                <button disabled={!!busy} onClick={() => void save(true)}>
                                    <CopyIcon />
                                    Save a copy
                                </button>
                            </div>
                            {projects.map((v) => (
                                <div className={s.project} key={v.id}>
                                    <button
                                        disabled={!!busy}
                                        onClick={() => {
                                            if (safe())
                                                void job('Opening…', async () => {
                                                    const { loadProject } =
                                                        await import('@/lib/timeline/media');
                                                    const data = await loadProject(v.id);
                                                    replace(
                                                        { ...data, media: data.media.map(wrap) },
                                                        true,
                                                    );
                                                });
                                        }}
                                    >
                                        {v.name || 'Untitled'}
                                        <small>{new Date(v.when).toLocaleString()}</small>
                                    </button>
                                    <button
                                        disabled={!!busy}
                                        aria-label={'Delete local project ' + v.name}
                                        onClick={() => {
                                            if (
                                                confirm(
                                                    'Delete this saved project and its local media from this browser?',
                                                )
                                            )
                                                void job('Deleting…', async () => {
                                                    const { forgetProject } =
                                                        await import('@/lib/timeline/media');
                                                    await forgetProject(v.id);
                                                    list(projects.filter((o) => o.id !== v.id));
                                                    if (p.id === v.id) mark(undefined);
                                                });
                                        }}
                                    >
                                        <Trash2 />
                                    </button>
                                </div>
                            ))}
                            <a href="/dashboard/assets">Online media library ↗</a>
                            <a href="/studio/review-take">Quick edit & performance checks ↗</a>
                        </>
                    )}
                    {popup === 'Creative tools' && (
                        <div className={s.toolsMenu}>
                            <button
                                onClick={() => {
                                    open(undefined);
                                    designFor({});
                                }}
                            >
                                <Shapes />
                                <span>
                                    Design studio<small>Layers, retouching and storyboard sheets</small>
                                </span>
                                <ArrowRight />
                            </button>
                            <button
                                onClick={() => {
                                    open(undefined);
                                    setTool('3d');
                                }}
                            >
                                <Box />
                                <span>
                                    3D studio<small>Light a product and animate the camera</small>
                                </span>
                                <ArrowRight />
                            </button>
                            <button
                                onClick={() => {
                                    open(undefined);
                                    setTool('web');
                                }}
                            >
                                <Globe />
                                <span>
                                    Website studio<small>Build a page or turn it into scenes</small>
                                </span>
                                <ArrowRight />
                            </button>
                            <button
                                onClick={() => {
                                    open(undefined);
                                    newStory();
                                }}
                            >
                                <Sparkles />
                                <span>
                                    Script to video<small>Plan scenes and produce a finished cut</small>
                                </span>
                                <ArrowRight />
                            </button>
                        </div>
                    )}
                    {popup === 'AI plan' && (
                        <>
                            <p>
                                Save this project on this browser and open the connected brief and
                                references in Final Frame’s planner. Review the files before submitting.
                                No generation starts here.
                            </p>
                            <button className={s.primary} disabled={!!busy} onClick={handoff}>
                                <Sparkles />
                                Save & open planner
                            </button>
                        </>
                    )}
                    {popup === 'Export' && (
                        <>
                            {result ? (
                                <>
                                    <video
                                        src={result.url}
                                        controls
                                        playsInline
                                        aria-label="Finished MP4"
                                    />
                                    <p>Frame count and track timing verified.</p>
                                    <div className={s.fileActions}>
                                        <a
                                            className={s.primary}
                                            download={result.file.name}
                                            href={result.url}
                                        >
                                            <Download />
                                            Download MP4
                                        </a>
                                        <button onClick={() => open('Social')}>
                                            Social studio <ArrowRight />
                                        </button>
                                        <button onClick={() => ready(undefined)}>Export again</button>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <p>MP4 · H.264 · 30 fps · {tc(total)} · 0 credits</p>
                                    <label>
                                        Resolution
                                        <select
                                            disabled={!!busy}
                                            value={hd ? 'hd' : 'standard'}
                                            onChange={(e) => quality(e.target.value === 'hd')}
                                        >
                                            <option value="standard">
                                                {formats[p.format].width} × {formats[p.format].height}
                                            </option>
                                            <option value="hd">
                                                {p.format === 'wide'
                                                    ? '1920 × 1080'
                                                    : p.format === 'vertical'
                                                      ? '1080 × 1920'
                                                      : '1080 × 1080'}
                                            </option>
                                        </select>
                                    </label>
                                    {!busy ? (
                                        <button className={s.primary} onClick={() => void render()}>
                                            Create MP4
                                        </button>
                                    ) : (
                                        <button onClick={() => abort.current?.abort()}>
                                            Cancel export
                                        </button>
                                    )}
                                </>
                            )}
                        </>
                    )}
                    {popup === 'Social' && result && (
                        <SocialDesk
                            movie={result.file}
                            title={p.name}
                            lines={captions.map((c) => c.text)}
                        />
                    )}
                    {busy && <p role="status">{busy}</p>}
                    {err}
                </Popup>
            )}
        </main>
    );
}
