'use client';
import { compatiblePhoto, PHOTO_ACCEPT } from '@/lib/photo-input';
import { useEffect, useReducer, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowLeft,
    Box,
    Download,
    FolderOpen,
    Layers3,
    Move,
    Orbit,
    Redo2,
    Rotate3d,
    RotateCcw,
    ShieldCheck,
    Save,
    Undo2,
    X,
    Film,
    Image as ImageIcon,
} from 'lucide-react';
import { Inspector, Tray, type Tab } from './controls';
import {
    cameraHome,
    clamp,
    editPart,
    fps,
    initial,
    makePart,
    maxObjects,
    openProject,
    printable,
    readArtwork,
    sample,
    saveProject,
    shots,
    updatePose,
    type Kind,
    type Part,
    type Shot,
    type Transform,
} from './document';
import { Motion, toggleKey } from './motion';
import { download, renderFile } from './output';
import { maxMeshes, glbFile } from './glb';
import { SetRenderer } from './renderer';
import s from './model.module.css';

type Props = {
    onAnimate: (image: File, model: File) => Promise<void>;
    onClose: () => void;
    onUse: (file: File) => Promise<void>;
};
type State = { current: Shot; past: Shot[]; future: Shot[]; saved: Shot; group?: string };
type Action =
    | { kind: 'edit'; scene: Shot; group?: string }
    | { kind: 'load'; scene: Shot }
    | { kind: 'save' | 'undo' | 'redo' };
function fresh(scene: Shot): State {
    return { current: scene, past: [], future: [], saved: scene };
}
function history(state: State, action: Action): State {
    const { past, current, future } = state;
    switch (action.kind) {
        case 'edit':
            return {
                ...state,
                current: action.scene,
                past:
                    action.group && action.group === state.group ? past : [...past.slice(-49), current],
                future: [],
                group: action.group,
            };
        case 'load':
            return fresh(action.scene);
        case 'save':
            return { ...state, saved: current, group: undefined };
        case 'undo':
            return past.length
                ? {
                      ...state,
                      current: past[past.length - 1],
                      past: past.slice(0, -1),
                      future: [current, ...future],
                      group: undefined,
                  }
                : state;
        case 'redo':
            return future.length
                ? {
                      ...state,
                      current: future[0],
                      past: [...past, current],
                      future: future.slice(1),
                      group: undefined,
                  }
                : state;
    }
}
const tools = { Orbit, Move, Turn: Rotate3d };
type Tool = keyof typeof tools;
const message = (error: unknown) =>
    error instanceof Error ? error.message : 'Could not complete that operation.';
export function ModelStudio({ onClose, onUse, onAnimate }: Props) {
    const [state, dispatch] = useReducer(history, null, () => fresh(initial()));
    const doc = state.current;
    const [example] = useState(doc);
    const [selection, select] = useState('');
    const part = doc.parts.find((p) => p.id === selection) ?? doc.parts[0];
    const dirty = doc !== state.saved;
    const [at, time] = useState(0);
    const [playing, run] = useState(false),
        [loop, repeat] = useState(true);
    const [tab, pick] = useState<Tab>('Object'),
        [tool, chooseTool] = useState<Tool>('Orbit');
    const [assets, show] = useState(false);
    const [format, setFormat] = useState<'png' | 'mp4' | 'alpha'>('mp4');
    const [busy, work] = useState(''),
        [error, fail] = useState('');
    const [ready, setReady] = useState(false);
    const [discard, ask] = useState(false);
    const canvas = useRef<HTMLCanvasElement>(null),
        dialog = useRef<HTMLDialogElement>(null);
    const renderer = useRef<SetRenderer | null>(null);
    const abort = useRef<AbortController | null>(null);
    const project = useRef<HTMLInputElement>(null),
        art = useRef<HTMLInputElement>(null),
        mesh = useRef<HTMLInputElement>(null);
    const [w, h] = shots[doc.format];

    useEffect(() => {
        const el = dialog.current!;
        el.showModal();
        el.focus({ preventScroll: true });
        try {
            renderer.current = new SetRenderer(canvas.current!);
        } catch {
            fail('3D preview needs WebGL 2. Enable hardware acceleration and reopen this studio.');
        }
        return () => {
            abort.current?.abort();
            renderer.current?.dispose();
            renderer.current = null;
            el.close();
        };
    }, []);
    useEffect(() => {
        const stage = renderer.current;
        if (!stage || busy) return;
        let cancelled = false;
        void stage
            .prepare(doc)
            .then(() => {
                if (cancelled) return;
                stage.draw(doc, at);
                setReady(true);
            })
            .catch((e) => {
                if (!cancelled) {
                    fail(message(e));
                    run(false);
                    setReady(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [doc, at, busy]);
    useEffect(() => {
        if (!playing) return;
        let id = 0,
            last = performance.now();
        function tick(now: number) {
            const step = Math.max(0, now - last) / (1000 * doc.duration);
            last = now;
            time((value) => (loop ? (value + step) % 1 : Math.min(1, value + step)));
            id = requestAnimationFrame(tick);
        }
        id = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(id);
    }, [doc.duration, playing, loop]);
    useEffect(() => {
        if (playing && !loop && at >= 1) run(false);
    }, [playing, loop, at]);
    useEffect(() => {
        if (!dirty) return;
        function warn(e: BeforeUnloadEvent) {
            e.preventDefault();
            e.returnValue = '';
        }
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);

    function seek(t: number) {
        run(false);
        time(clamp(t, 0, 1));
    }
    function play() {
        if (at >= 1) time(0);
        run(!playing);
    }
    function edit(scene: Shot, group?: string) {
        run(false);
        dispatch({ kind: 'edit', scene, group });
    }
    function update(changes: Partial<Shot>, group?: string) {
        edit({ ...doc, ...changes }, group);
    }
    function change(p: Part, group?: string) {
        edit(editPart(doc, p), group ? p.id + '-' + group : undefined);
    }
    function patch(changes: Partial<Part>, group?: string) {
        change({ ...part, ...changes }, group);
    }
    function move(changes: Partial<Transform>, group?: string) {
        change(updatePose(part, at, changes), group ? group + '-' + at : undefined);
    }
    function choose(id: string) {
        select(id);
        show(false);
        pick('Object');
    }
    function add(kind: Kind, copy = false) {
        if (
            doc.parts.length >= maxObjects ||
            (kind === 'Mesh' && doc.parts.filter((p) => p.kind === 'Mesh').length >= maxMeshes)
        )
            return;
        const source = copy ? part : makePart(kind);
        const countVisible = doc.parts.filter((p) => !p.hidden && p.kind !== 'Plinth').length;
        const offset = copy
            ? 0.56
            : kind === 'Plinth' || !countVisible
              ? 0
              : countVisible % 2 === 1
                ? 1.38
                : -1.38;
        const offsetPose = <T extends Transform>(pose: T) => ({
            ...pose,
            x: clamp(pose.x + offset, -5, 5),
        });
        const count = doc.parts.filter((p) => p.kind === kind).length;
        const extra = {
            ...source,
            name: kind + (count ? ' ' + (count + 1) : ''),
            id: crypto.randomUUID(),
            hidden: false,
            pose: offsetPose(source.pose),
            keys: source.keys.map(offsetPose),
        };
        update({ parts: [...doc.parts, extra] });
        choose(extra.id);
    }
    function remove() {
        if (doc.parts.length < 2) return;
        const parts = doc.parts.filter((p) => p.id !== part.id);
        update({ parts });
        choose(parts[0].id);
    }
    function save() {
        download(saveProject(doc));
        dispatch({ kind: 'save' });
    }
    function close() {
        run(false);
        if (busy || abort.current) {
            abort.current?.abort();
            return;
        }
        if (assets) {
            show(false);
            return;
        }
        if (dirty) ask(true);
        else onClose();
    }
    async function job(title: string, action: (signal: AbortSignal) => Promise<void>) {
        if (abort.current) return;
        const controller = new AbortController();
        abort.current = controller;
        run(false);
        work(title);
        fail('');
        try {
            await action(controller.signal);
        } catch (e) {
            if (!controller.signal.aborted) fail(message(e));
        } finally {
            abort.current = null;
            work('');
        }
    }
    function open(file?: File) {
        if (!file) return;
        void job('Opening project…', async (signal) => {
            const scene = await openProject(file);
            signal.throwIfAborted();
            if (dirty && !window.confirm('Replace the current scene and discard unsaved edits?'))
                return;
            dispatch({ kind: 'load', scene });
            choose(scene.parts[0].id);
            seek(scene.labelAt ?? 0);
        });
    }
    function importMesh(file?: File) {
        if (
            !file ||
            doc.parts.length >= maxObjects ||
            doc.parts.filter((p) => p.kind === 'Mesh').length >= maxMeshes
        )
            return;
        void job('Reading geometry…', async (signal) => {
            const { source, height, color } = await glbFile(file);
            signal.throwIfAborted();
            const imported = makePart('Mesh');
            imported.source = source;
            imported.color = color;
            imported.name = file.name.replace(/\.glb$/i, '').slice(0, 48) || 'Model';
            imported.pose.y = height / 2 + 0.3;
            // Replace the initial example when importing into a fresh scene.
            const parts = doc === example ? [imported, doc.parts[1]] : [...doc.parts, imported];
            if (parts.length > 2) imported.pose.x = 1.3;
            update({ parts });
            choose(imported.id);
        });
    }
    function upload(file?: File) {
        if (!file) return;
        void job('Applying artwork…', async (signal) => {
            const artwork = await readArtwork(await compatiblePhoto(file));
            signal.throwIfAborted();
            patch({ artwork });
            seek(0);
        });
    }
    function animate() {
        const stage = renderer.current;
        if (!stage || !ready) return;
        void job('Preparing product scene…', async (signal) => {
            const visible = doc.parts.filter((p) => !p.hidden && printable(p.kind));
            if (visible.length !== 1 || (!visible[0].label.trim() && !visible[0].artwork))
                throw Error('Show one can, bottle, tube or carton with a label.');
            const file = await renderFile(stage, doc, at, 'png', signal, work);
            signal.throwIfAborted();
            if (file.size > 4000000)
                throw Error('Use a simpler design for a first frame under 4 MB.');
            await onAnimate(file, saveProject({ ...doc, labelAt: at }));
        });
    }
    function output(use: boolean) {
        const stage = renderer.current;
        if (!stage || !ready) return;
        void job('Preparing ' + format.toUpperCase() + '…', async (signal) => {
            const file = await renderFile(stage, doc, at, format, signal, work);
            signal.throwIfAborted();
            if (use) {
                work('Adding to timeline…');
                await onUse(file);
            } else download(file);
        });
    }
    function restore(kind: 'undo' | 'redo') {
        run(false);
        dispatch({ kind });
    }
    function keys(e: KeyboardEvent) {
        e.stopPropagation();
        if (
            busy ||
            discard ||
            (e.target instanceof HTMLElement && e.target.closest('input,select,textarea'))
        )
            return;
        const command = e.metaKey || e.ctrlKey;
        if (command && e.code === 'KeyZ') restore(e.shiftKey ? 'redo' : 'undo');
        else if (command && e.code === 'KeyS') save();
        else if (command && e.code === 'KeyD') add(part.kind, true);
        else if (e.key === 'Delete' || e.key === 'Backspace') remove();
        else if (e.code === 'Space') play();
        else if (e.code === 'KeyK') change(toggleKey(part, at));
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
            seek(at + (e.key === 'ArrowLeft' ? -1 : 1) / (fps * doc.duration));
        else return;
        e.preventDefault();
    }
    function drag(e: PointerEvent<HTMLCanvasElement>) {
        const stage = renderer.current;
        if (!stage || busy || !e.isPrimary || e.button !== 0) return;
        run(false);
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const startX = e.clientX,
            startY = e.clientY;
        const id = stage.pick(startX, startY);
        const target = doc.parts.find((p) => p.id === id) ?? part;
        if (tool !== 'Orbit' && id) choose(id);
        const initial = sample(target, at);
        const start = stage.project(startX, startY, target, at);
        const group = crypto.randomUUID();
        let moved = false;
        const updateDrag = (event: globalThis.PointerEvent) => {
            if (event.pointerId !== e.pointerId) return;
            const dx = event.clientX - startX,
                dy = event.clientY - startY;
            if (Math.hypot(dx, dy) < 2 && !moved) return;
            moved = true;
            if (tool === 'Orbit') {
                const orbit = doc.orbit - dx * 0.45;
                update(
                    { orbit: orbit % 360, elevation: clamp(doc.elevation + dy * 0.26, 0, 80) },
                    group,
                );
            } else if (tool === 'Turn') {
                change(
                    updatePose(target, at, {
                        yaw: clamp(initial.yaw + dx * 0.55, -720, 720),
                        pitch: clamp(initial.pitch + dy * 0.55, -180, 180),
                    }),
                    group,
                );
            } else if (start) {
                const end = stage.project(event.clientX, event.clientY, target, at);
                if (!end) return;
                const delta = end.sub(start);
                change(
                    updatePose(target, at, {
                        x: clamp(initial.x + delta.x, -5, 5),
                        y: clamp(initial.y + delta.y, -3, 6),
                        z: clamp(initial.z + delta.z, -5, 5),
                    }),
                    group,
                );
            }
        };
        el.addEventListener('pointermove', updateDrag);
        el.addEventListener(
            'lostpointercapture',
            () => {
                el.removeEventListener('pointermove', updateDrag);
                if (!moved && id) choose(id);
            },
            { once: true },
        );
    }
    return createPortal(
        <dialog
            className={s.studio}
            ref={dialog}
            aria-label="3D studio"
            onKeyDown={keys}
            onCancel={(e) => {
                e.preventDefault();
                if (discard) ask(false);
                else close();
            }}
        >
            <div className={s.shell} inert={!!busy || discard}>
                <input
                    ref={project}
                    hidden
                    type="file"
                    aria-label="3D project file"
                    accept=".ff3d"
                    onChange={(e) => {
                        open(e.target.files?.[0]);
                        e.target.value = '';
                    }}
                />
                <input
                    ref={mesh}
                    hidden
                    type="file"
                    aria-label="GLB model"
                    accept=".glb,model/gltf-binary"
                    onChange={(e) => {
                        importMesh(e.target.files?.[0]);
                        e.target.value = '';
                    }}
                />
                <input
                    ref={art}
                    hidden
                    type="file"
                    aria-label="Label artwork"
                    accept={PHOTO_ACCEPT}
                    onChange={(e) => {
                        upload(e.target.files?.[0]);
                        e.target.value = '';
                    }}
                />
                <header className={s.header}>
                    <button title="Back to editor" aria-label="Close 3D studio" onClick={close}>
                        <ArrowLeft />
                    </button>
                    <strong>
                        <Box />
                        3D studio
                    </strong>
                    <input
                        type="text"
                        aria-label="Project name"
                        value={doc.name}
                        maxLength={64}
                        onChange={(e) => update({ name: e.target.value }, 'name')}
                    />
                    <button
                        title="Open .ff3d project"
                        aria-label="Open project"
                        onClick={() => project.current?.click()}
                    >
                        <FolderOpen />
                    </button>
                    <button title="Save .ff3d project" aria-label="Save project" onClick={save}>
                        <Save />
                    </button>
                    <i />
                    <button
                        title="Undo"
                        aria-label="Undo"
                        onClick={() => restore('undo')}
                        disabled={!state.past.length}
                    >
                        <Undo2 />
                    </button>
                    <button
                        title="Redo"
                        aria-label="Redo"
                        onClick={() => restore('redo')}
                        disabled={!state.future.length}
                    >
                        <Redo2 />
                    </button>
                    <div className={s.spacer} />
                    <button
                        aria-label="Animate product"
                        title="Start a scene from this pose with label protection"
                        className={s.protect}
                        disabled={!ready}
                        onClick={animate}
                    >
                        <ShieldCheck />
                        <span>Animate</span>
                    </button>
                    <select
                        value={format}
                        title="PNG α exports a transparent background"
                        aria-label="Export format"
                        onChange={(e) => setFormat(e.target.value as 'png' | 'mp4' | 'alpha')}
                    >
                        <option value="mp4">MP4</option>
                        <option value="png">PNG</option>
                        <option value="alpha">PNG α</option>
                    </select>
                    <button
                        title={'Download ' + format.toUpperCase()}
                        disabled={!ready}
                        aria-label="Download render"
                        onClick={() => output(false)}
                    >
                        <Download />
                    </button>
                    <button
                        className={s.primary}
                        disabled={!ready}
                        title="Add the rendered file to the video timeline"
                        onClick={() => output(true)}
                    >
                        {format === 'mp4' ? <Film /> : <ImageIcon />}Use{' '}
                        {format === 'mp4' ? 'video' : 'image'}
                    </button>
                </header>
                <div className={s.workspace}>
                    {assets && (
                        <button
                            className={s.scrim}
                            aria-label="Dismiss objects"
                            onClick={() => show(false)}
                        />
                    )}
                    <aside className={s.assets} data-open={assets}>
                        <Tray
                            doc={doc}
                            part={part}
                            add={add}
                            choose={choose}
                            duplicate={() => add(part.kind, true)}
                            remove={remove}
                            close={() => show(false)}
                            importMesh={() => mesh.current?.click()}
                            rename={(name) => update({ name }, 'name')}
                            toggle={(p) => change({ ...p, hidden: !p.hidden })}
                        />
                    </aside>
                    <main className={s.main}>
                        <div className={s.toolbar}>
                            <button
                                className={s.mobile}
                                title="Add and manage objects"
                                aria-label="Objects"
                                onClick={() => show(true)}
                            >
                                <Layers3 />
                            </button>
                            {(Object.keys(tools) as Tool[]).map((name) => {
                                const Icon = tools[name];
                                return (
                                    <button
                                        key={name}
                                        aria-label={name + ' tool'}
                                        title={name === 'Orbit' ? 'Orbit camera' : name + ' object'}
                                        aria-pressed={tool === name}
                                        onClick={() => chooseTool(name)}
                                    >
                                        <Icon />
                                        <span>{name}</span>
                                    </button>
                                );
                            })}
                            <div className={s.spacer} />
                            <button
                                aria-label="Reset camera"
                                title="Reset camera"
                                onClick={() => update(cameraHome)}
                            >
                                <RotateCcw />
                            </button>
                            <select
                                value={doc.format}
                                aria-label="Scene shape"
                                onChange={(e) => update({ format: e.target.value as Shot['format'] })}
                            >
                                <option value="Square">1:1</option>
                                <option value="Wide">16:9</option>
                                <option value="Vertical">9:16</option>
                            </select>
                        </div>
                        <div className={s.preview}>
                            <canvas
                                ref={canvas}
                                aria-label="3D scene"
                                style={{
                                    aspectRatio: w + '/' + h,
                                    width: 'min(100%, ' + (100 * w) / h + 'cqh)',
                                }}
                                onPointerDown={drag}
                                onWheel={(e) =>
                                    update(
                                        { distance: clamp(doc.distance + e.deltaY * 0.008, 3, 14) },
                                        'distance',
                                    )
                                }
                            />
                        </div>
                        <div className={s.caption}>
                            <span>
                                {tool === 'Orbit'
                                    ? 'Drag to orbit · Click to select'
                                    : tool === 'Move'
                                      ? 'Drag an object to move it'
                                      : 'Drag an object to turn it'}
                            </span>
                            <span>
                                {format === 'mp4' ? (w * 2) / 3 : w} ×{' '}
                                {format === 'mp4' ? (h * 2) / 3 : h}
                                {format === 'mp4' ? ' · 30 fps' : ''}
                            </span>
                        </div>
                        <Motion
                            doc={doc}
                            part={part}
                            at={at}
                            playing={playing}
                            loop={loop}
                            seek={seek}
                            play={play}
                            repeat={() => repeat(!loop)}
                            update={edit}
                            change={change}
                        />
                    </main>
                    <aside className={s.inspector} key={part.id}>
                        <Inspector
                            doc={doc}
                            part={part}
                            tab={tab}
                            pick={pick}
                            at={at}
                            patch={patch}
                            update={update}
                            move={move}
                            upload={() => art.current?.click()}
                        />
                    </aside>
                </div>
            </div>
            {error && (
                <div role="alert" className={s.alert}>
                    {error}
                    <button aria-label="Dismiss error" onClick={() => fail('')}>
                        <X />
                    </button>
                </div>
            )}
            {busy && (
                <div className={s.backdrop}>
                    <div className={s.popup} role="status">
                        {busy}
                        {busy !== 'Adding to timeline…' && (
                            <button className={s.secondary} onClick={() => abort.current?.abort()}>
                                Cancel
                            </button>
                        )}
                    </div>
                </div>
            )}
            {discard && (
                <div className={s.backdrop}>
                    <div className={s.popup}>
                        <h3>Leave the 3D studio?</h3>
                        <p>Your scene has unsaved changes. Save a project to edit it later.</p>
                        <div className={s.row}>
                            <button onClick={() => ask(false)}>Stay</button>
                            <button onClick={onClose}>Discard</button>
                            <button
                                className={s.primary}
                                onClick={() => {
                                    save();
                                    onClose();
                                }}
                            >
                                Save &amp; close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </dialog>,
        document.body,
    );
}
