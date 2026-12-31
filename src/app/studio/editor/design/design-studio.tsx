'use client';
import { compatibleFiles, PHOTO_ACCEPT } from '@/lib/photo-input';
import { useEffect, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    Circle,
    Copy,
    Download,
    Eye,
    EyeOff,
    FolderOpen,
    Save,
    Image as ImageIcon,
    ImagePlus,
    Layers3,
    Lock,
    LockOpen,
    PanelLeft,
    RectangleHorizontal,
    Redo2,
    Shapes,
    Sparkles,
    SquareDashed,
    Star,
    Sun,
    Trash2,
    Triangle,
    Type,
    Undo2,
    X,
} from 'lucide-react';
import { CanvasSettings, LayerSettings } from './inspector';
import { Stage } from './stage';
import {
    empty,
    photo,
    reorder,
    replace,
    shape,
    template,
    title,
    type Artwork,
    type Layer,
    type Tool,
} from './document';
import { history, initial } from './history';
import { saveDesign, openDesign } from './project';
import { decode, fromImage, lift, output, splitSheet } from './render';
import type { RetouchPlan } from './retouch';
import { RetouchEditor } from './retouch-editor';
import s from './design.module.css';

type Props = {
    source?: File;
    onClose: () => void;
    onUse: (file: File) => Promise<void>;
    onGrid: (files: File[], instruction: string) => Promise<void>;
    onRetouch?: (request: RetouchPlan) => Promise<void>;
    onPlan?: (file: File, instruction: string, angles?: boolean) => Promise<void>;
};
const graphics = {
    Rectangle: RectangleHorizontal,
    Ellipse: Circle,
    Triangle,
    Burst: Sun,
    Star,
    Arrow: ArrowRight,
};
function message(error: unknown) {
    return error instanceof Error ? error.message : 'Could not complete the edit.';
}
export function DesignStudio({ source, onClose, onUse, onPlan, onGrid, onRetouch }: Props) {
    const [editing, retouch] = useState(false);
    const projectPicker = useRef<HTMLInputElement>(null);
    const dialog = useRef<HTMLDialogElement>(null),
        picker = useRef<HTMLInputElement>(null);
    const [state, dispatch] = useReducer(history, source, (file) =>
        initial(file ? empty() : template(0)),
    );
    const doc = state.current;
    const [original, mark] = useState(doc);
    const [selection, choose] = useState('');
    const [tool, setTool] = useState<Tool>('Move'),
        [brush, setBrush] = useState(80);
    const [assets, showAssets] = useState(false),
        [showShapes, toggle] = useState(false);
    const [tab, panel] = useState<'Canvas' | 'Layer' | 'Brief'>('Canvas');
    const [brief, write] = useState(''),
        [format, pickFormat] = useState<'png' | 'jpg'>('png');
    const [name, rename] = useState(
        source ? source.name.replace(/\.[^.]+$/, '') + ' edit' : 'Untitled design',
    );
    const [savedMeta, snapshot] = useState({ name, brief });
    const dirty = doc !== original || name !== savedMeta.name || brief !== savedMeta.brief;
    const [busy, work] = useState(source ? 'Opening photo…' : ''),
        [error, fail] = useState('');
    const [discard, confirmClose] = useState(false);
    const index = doc.layers.findIndex((l) => l.id === selection);
    const layer = doc.layers[index] as Layer | undefined;
    const active =
        layer?.kind !== 'photo' || layer.locked || layer.hidden
            ? tool === 'Pan'
                ? tool
                : 'Move'
            : tool;
    const currentTab = tab === 'Layer' && !layer ? 'Canvas' : tab;
    useEffect(() => {
        const el = dialog.current!;
        el.showModal();
        el.focus({ preventScroll: true });
        return () => el.close();
    }, []);
    useEffect(() => {
        if (!source) return;
        let cancelled = false;
        void decode(source)
            .then((image) => {
                if (cancelled) {
                    image.close();
                    return;
                }
                const doc = fromImage(image, source.name);
                dispatch({ type: 'reset', doc });
                mark(doc);
                choose(doc.layers[0].id);
                panel('Layer');
            })
            .catch((e) => {
                if (!cancelled) fail(message(e));
            })
            .finally(() => {
                if (!cancelled) work('');
            });
        return () => {
            cancelled = true;
        };
    }, [source]);
    useEffect(() => {
        if (!dirty) return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);
    function select(id: string, edit = false) {
        choose(id);
        panel(id ? 'Layer' : 'Canvas');
        showAssets(false);
        setTool('Move');
        if (edit)
            requestAnimationFrame(() =>
                dialog.current
                    ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Text content"]')
                    ?.select(),
            );
    }
    function change(next: Artwork, key?: string) {
        dispatch({ type: 'edit', doc: next, key, time: performance.now() });
    }
    function patch(update: Partial<Layer>, key?: string, target = layer) {
        if (!target) return;
        change(replace(doc, { ...target, ...update } as Layer), key ? target.id + key : undefined);
    }
    function add(...layers: Layer[]) {
        const last = layers.at(-1);
        if (!last) return;
        change({ ...doc, layers: [...doc.layers, ...layers] });
        select(last.id, last.kind === 'text');
        toggle(false);
    }
    async function importFiles(files: FileList) {
        if (busy || !files.length || discard) return;
        if (files.length === 1 && files[0].name.toLowerCase().endsWith('.ffdesign')) {
            await loadProject(files[0]);
            return;
        }
        fail('');
        work('Adding photos…');
        try {
            const results = await Promise.all(
                (await compatibleFiles(files)).map(async (file) => photo(doc, await decode(file), file.name)),
            );
            add(...results);
        } catch (e) {
            fail(message(e));
        } finally {
            work('');
        }
    }
    function duplicate() {
        if (layer)
            add({
                ...layer,
                id: crypto.randomUUID(),
                locked: false,
                name: layer.name + ' copy',
                x: layer.x + doc.w * 0.02,
                y: layer.y + doc.h * 0.02,
            });
    }
    function remove() {
        if (!layer || layer.locked) return;
        change({ ...doc, layers: doc.layers.filter((l) => l !== layer) });
        select('');
    }
    function restore(undo: boolean) {
        dispatch({ type: undo ? 'undo' : 'redo' });
    }
    function close() {
        if (busy) return;
        if (dirty && !discard) confirmClose(true);
        else onClose();
    }
    async function loadProject(file: File) {
        if (
            busy ||
            (dirty && !window.confirm('Replace the current design? Unsaved edits will be discarded.'))
        )
            return;
        work('Opening layers…');
        fail('');
        try {
            const result = await openDesign(file);
            dispatch({ type: 'reset', doc: result.doc });
            mark(result.doc);
            rename(result.name);
            write(result.brief);
            snapshot({ name: result.name, brief: result.brief });
            select(result.doc.layers.at(-1)?.id || '');
        } catch (e) {
            fail(message(e));
        } finally {
            work('');
        }
    }
    async function separate() {
        if (layer?.kind !== 'photo' || !layer.mask.length || busy) return;
        work('Separating layers…');
        fail('');
        try {
            const cut = await lift(layer);
            const layers = doc.layers.slice();
            layers.splice(index + 1, 0, cut);
            change({ ...doc, layers });
            select(cut.id);
            setTool('Move');
        } catch (e) {
            fail(message(e));
        } finally {
            work('');
        }
    }
    async function sheet(n: 2 | 3) {
        if (busy) return;
        work('Splitting storyboard…');
        fail('');
        try {
            await onGrid(await splitSheet(doc, n, name), brief.trim());
        } catch (e) {
            fail(message(e));
        } finally {
            work('');
        }
    }
    async function exportFile(action: 'angles' | 'use' | 'save' | 'plan' | 'project') {
        if (busy) return;
        work('Rendering design…');
        fail('');
        try {
            const file =
                action === 'project'
                    ? await saveDesign({ doc, name, brief })
                    : await output(doc, action === 'save' ? format : 'png', name);
            if (action === 'use') await onUse(file);
            if (action === 'plan' || action === 'angles')
                await onPlan?.(file, brief.trim(), action === 'angles');
            if (action === 'save' || action === 'project') {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(file);
                a.download = file.name;
                a.click();
                if (action === 'project') {
                    mark(doc);
                    snapshot({ name, brief });
                }
                setTimeout(() => URL.revokeObjectURL(a.href), 30000);
            }
        } catch (e) {
            fail(message(e));
        } finally {
            work('');
        }
    }
    function keys(e: KeyboardEvent) {
        e.stopPropagation();
        if (busy || discard) return;
        const cmd = e.metaKey || e.ctrlKey;
        const key = e.key.toLowerCase();
        const step = e.shiftKey ? 10 : 1;
        if (cmd && key === 's') void exportFile('project');
        else if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select')) return;
        else if (cmd && key === 'z') restore(!e.shiftKey);
        else if (cmd && key === 'y') restore(false);
        else if (cmd && key === 'd') duplicate();
        else if (!cmd && key === 't') add(title(doc));
        else if (!cmd && key === 'v') setTool('Move');
        else if (key === 'delete' || key === 'backspace') remove();
        else if (!layer || layer.locked || cmd) return;
        else if (key === 'arrowleft' || key === 'arrowright')
            patch({ x: layer.x + (key === 'arrowleft' ? -step : step) }, 'nudge');
        else if (key === 'arrowup' || key === 'arrowdown')
            patch({ y: layer.y + (key === 'arrowup' ? -step : step) }, 'nudge');
        else return;
        e.preventDefault();
    }
    if (typeof document === 'undefined') return null;
    return createPortal(
        <dialog
            className={s.studio}
            aria-label="Design studio"
            ref={dialog}
            onKeyDown={keys}
            onCancel={(e) => {
                e.preventDefault();
                if (discard) confirmClose(false);
                else if (assets) showAssets(false);
                else close();
            }}
            onPaste={(e) => {
                if (e.clipboardData.files.length) {
                    e.preventDefault();
                    void importFiles(e.clipboardData.files);
                }
            }}
        >
            <div className={s.shell} inert={!!busy || discard}>
                <header className={s.header}>
                    <button title="Back to editor" aria-label="Back to editor" onClick={close}>
                        <ArrowLeft />
                    </button>
                    <strong>Design</strong>
                    <input
                        ref={projectPicker}
                        hidden
                        type="file"
                        accept=".ffdesign"
                        aria-label="Layered design file"
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void loadProject(file);
                            e.target.value = '';
                        }}
                    />
                    <button
                        title="Open a layered .ffdesign file"
                        aria-label="Open design"
                        onClick={() => projectPicker.current?.click()}
                    >
                        <FolderOpen />
                        <span>Open</span>
                    </button>
                    <button
                        title="Save editable layers as .ffdesign"
                        aria-label="Save design"
                        onClick={() => exportFile('project')}
                    >
                        <Save />
                        <span>Save</span>
                    </button>
                    <input
                        className={s.name}
                        value={name}
                        aria-label="Design name"
                        onChange={(e) => rename(e.target.value)}
                        maxLength={90}
                    />
                    <button
                        title="Undo"
                        aria-label="Undo"
                        disabled={!state.undo.length}
                        onClick={() => restore(true)}
                    >
                        <Undo2 />
                    </button>
                    <button
                        title="Redo"
                        aria-label="Redo"
                        disabled={!state.redo.length}
                        onClick={() => restore(false)}
                    >
                        <Redo2 />
                    </button>
                    <span className={s.spacer} />
                    <select
                        aria-label="Download format"
                        value={format}
                        onChange={(e) => pickFormat(e.target.value === 'jpg' ? 'jpg' : 'png')}
                    >
                        <option value="png">PNG</option>
                        <option value="jpg">JPG</option>
                    </select>
                    <button
                        className={s.secondary}
                        aria-label="Download design"
                        title={
                            format === 'jpg'
                                ? 'Download JPG · transparency becomes white'
                                : 'Download PNG'
                        }
                        onClick={() => exportFile('save')}
                    >
                        <Download />
                        <span>Download</span>
                    </button>
                    <button className={s.primary} onClick={() => exportFile('use')}>
                        Use image <ArrowRight />
                    </button>
                </header>
                {error && (
                    <div role="alert" className={s.error}>
                        {error}
                        <button aria-label="Dismiss error" onClick={() => fail('')}>
                            <X />
                        </button>
                    </div>
                )}
                <div className={s.workspace}>
                    <button
                        className={s.drawer}
                        aria-label="Add and manage layers"
                        aria-expanded={assets}
                        onClick={() => showAssets(!assets)}
                    >
                        <PanelLeft />
                    </button>
                    <aside className={s.assets} data-open={assets}>
                        <section>
                            <h3>
                                Add layer{' '}
                                <button
                                    className={s.dismiss}
                                    aria-label="Close layers"
                                    onClick={() => showAssets(false)}
                                >
                                    <X />
                                </button>
                            </h3>
                            <div className={s.add}>
                                <input
                                    ref={picker}
                                    hidden
                                    type="file"
                                    multiple
                                    accept={PHOTO_ACCEPT + ',image/gif,image/avif,image/bmp'}
                                    onChange={(e) => {
                                        if (e.target.files) void importFiles(e.target.files);
                                        e.target.value = '';
                                    }}
                                />
                                <button onClick={() => picker.current?.click()}>
                                    <ImagePlus />
                                    Photo
                                </button>
                                <button onClick={() => add(title(doc))}>
                                    <Type />
                                    Text
                                </button>
                                <button aria-expanded={showShapes} onClick={() => toggle(!showShapes)}>
                                    <Shapes />
                                    Shape
                                </button>
                            </div>
                            {showShapes && (
                                <div className={s.add}>
                                    {(Object.keys(graphics) as (keyof typeof graphics)[]).map((kind) => {
                                        const Icon = graphics[kind];
                                        return (
                                            <button
                                                key={kind}
                                                title={kind}
                                                aria-label={'Add ' + kind}
                                                onClick={() => add(shape(doc, kind))}
                                            >
                                                <Icon />
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </section>
                        <h3>
                            <Layers3 /> Layers <span>{doc.layers.length}</span>
                        </h3>
                        <div className={s.layers}>
                            {!doc.layers.length && (
                                <p>Add a layer above, paste a photo or drop an image onto the canvas.</p>
                            )}
                            {doc.layers
                                .map((l, i) => {
                                    const Icon =
                                        l.kind === 'text'
                                            ? Type
                                            : l.kind === 'photo'
                                              ? ImageIcon
                                              : graphics[l.shape];
                                    return (
                                        <div
                                            key={l.id}
                                            className={s.layer}
                                            data-selected={l.id === selection}
                                            draggable={!l.locked}
                                            onDragStart={(e) =>
                                                e.dataTransfer.setData(
                                                    'application/x-design-layer',
                                                    l.id,
                                                )
                                            }
                                            onDragOver={(e) => e.preventDefault()}
                                            onDrop={(e) => {
                                                e.preventDefault();
                                                change(
                                                    reorder(
                                                        doc,
                                                        e.dataTransfer.getData(
                                                            'application/x-design-layer',
                                                        ),
                                                        i,
                                                    ),
                                                );
                                            }}
                                        >
                                            <button
                                                title={l.name}
                                                onClick={() => select(l.id)}
                                                style={{ opacity: l.hidden ? 0.5 : 1 }}
                                            >
                                                <Icon
                                                    style={
                                                        l.kind === 'shape'
                                                            ? {
                                                                  color: l.color,
                                                                  filter: 'drop-shadow(0 0 1px #ffffff88)',
                                                              }
                                                            : undefined
                                                    }
                                                />
                                                <span>{l.name}</span>
                                            </button>
                                            <button
                                                title={l.locked ? 'Unlock' : 'Lock'}
                                                aria-label={(l.locked ? 'Unlock ' : 'Lock ') + l.name}
                                                onClick={() =>
                                                    patch({ locked: !l.locked }, undefined, l)
                                                }
                                            >
                                                {l.locked ? <Lock /> : <LockOpen />}
                                            </button>
                                            <button
                                                title={l.hidden ? 'Show' : 'Hide'}
                                                aria-label={(l.hidden ? 'Show ' : 'Hide ') + l.name}
                                                onClick={() =>
                                                    patch({ hidden: !l.hidden }, undefined, l)
                                                }
                                            >
                                                {l.hidden ? <EyeOff /> : <Eye />}
                                            </button>
                                        </div>
                                    );
                                })
                                .reverse()}
                        </div>
                        <div className={s.actions}>
                            <button
                                aria-label="Bring forward"
                                title="Bring forward"
                                disabled={!layer || layer.locked || index === doc.layers.length - 1}
                                onClick={() => change(reorder(doc, selection, index + 1))}
                            >
                                <ArrowUp />
                            </button>
                            <button
                                aria-label="Send backward"
                                title="Send backward"
                                disabled={!layer || layer.locked || index === 0}
                                onClick={() => change(reorder(doc, selection, index - 1))}
                            >
                                <ArrowDown />
                            </button>
                            <button
                                aria-label="Duplicate layer"
                                title="Duplicate layer"
                                disabled={!layer}
                                onClick={duplicate}
                            >
                                <Copy />
                            </button>
                            <button
                                aria-label="Delete layer"
                                title="Delete layer"
                                disabled={!layer || layer.locked}
                                onClick={remove}
                            >
                                <Trash2 />
                            </button>
                        </div>
                    </aside>
                    <Stage
                        doc={doc}
                        layer={layer}
                        tool={active}
                        brush={brush}
                        onTool={(t) => {
                            setTool(t);
                            if (layer) panel('Layer');
                        }}
                        select={select}
                        change={change}
                        importFiles={importFiles}
                        onRetouch={onRetouch ? () => retouch(true) : undefined}
                    />
                    <aside className={s.inspector}>
                        <nav>
                            <button
                                aria-pressed={currentTab === 'Layer'}
                                disabled={!layer}
                                onClick={() => panel('Layer')}
                            >
                                Layer
                            </button>
                            <button
                                aria-pressed={currentTab === 'Canvas'}
                                onClick={() => {
                                    setTool('Move');
                                    panel('Canvas');
                                }}
                            >
                                <SquareDashed />
                                Canvas
                            </button>
                            {onPlan && (
                                <button
                                    aria-pressed={currentTab === 'Brief'}
                                    onClick={() => panel('Brief')}
                                >
                                    <Sparkles />
                                    Brief
                                </button>
                            )}
                        </nav>
                        <div key={currentTab + selection} className={s.settings}>
                            {currentTab === 'Layer' && layer && (
                                <LayerSettings
                                    doc={doc}
                                    layer={layer}
                                    tool={active}
                                    brush={brush}
                                    setBrush={setBrush}
                                    patch={patch}
                                />
                            )}
                            {currentTab === 'Layer' &&
                                layer?.kind === 'photo' &&
                                !!layer.mask.length &&
                                !layer.locked &&
                                !layer.hidden && (
                                    <section>
                                        <button className={s.secondary} onClick={separate}>
                                            <Layers3 />
                                            Lift erased pixels
                                        </button>
                                        <p>
                                            Move the erased area onto a new layer. The original mask
                                            stays editable.
                                        </p>
                                    </section>
                                )}
                            {currentTab === 'Canvas' && (
                                <CanvasSettings
                                    doc={doc}
                                    change={change}
                                    start={(i) => {
                                        change(i === -1 ? empty(doc) : template(i));
                                        select('');
                                    }}
                                />
                            )}
                            {currentTab === 'Brief' && (
                                <section>
                                    <h3>Plan an image edit</h3>
                                    <p>
                                        Send the current design and your instructions to the production
                                        canvas for review.
                                    </p>
                                    <textarea
                                        aria-label="Edit brief"
                                        maxLength={820}
                                        placeholder="Describe the changes to make…"
                                        value={brief}
                                        rows={6}
                                        onChange={(e) => write(e.target.value)}
                                    />
                                    <button
                                        className={s.primary}
                                        disabled={!brief.trim()}
                                        onClick={() => exportFile('plan')}
                                    >
                                        Add to canvas
                                        <ArrowRight />
                                    </button>
                                    <button className={s.secondary} onClick={() => exportFile('angles')}>
                                        Plan four camera angles
                                    </button>
                                    <p>
                                        Use this design as the reference for wide, medium, close-up and
                                        low-angle views. Review prices in Scenes.
                                    </p>
                                    <h3>Split a storyboard</h3>
                                    <p>
                                        Extract one image per tile in reading order. You can write one
                                        direction per tile above.
                                    </p>
                                    <div className={s.row}>
                                        {([2, 3] as const).map((n) => (
                                            <button
                                                className={s.secondary}
                                                key={n}
                                                onClick={() => sheet(n)}
                                            >
                                                {n} × {n} grid
                                            </button>
                                        ))}
                                    </div>
                                </section>
                            )}
                        </div>
                    </aside>
                </div>
            </div>
            {editing && onRetouch && (
                <RetouchEditor
                    doc={doc}
                    name={name}
                    onClose={() => retouch(false)}
                    onRetouch={onRetouch}
                />
            )}
            {(busy || discard) && (
                <div className={s.cover}>
                    {busy ? (
                        <strong role="status">{busy}</strong>
                    ) : (
                        <section role="alertdialog" aria-label="Discard changes">
                            <h3>Close this design?</h3>
                            <p>
                                Unsaved edits will be discarded. Save a .ffdesign file to keep editable
                                layers and photos.
                            </p>
                            <div className={s.row}>
                                <button className={s.secondary} onClick={() => confirmClose(false)}>
                                    Keep editing
                                </button>
                                <button onClick={onClose}>Discard changes</button>
                            </div>
                        </section>
                    )}
                </div>
            )}
        </dialog>,
        document.body,
    );
}
