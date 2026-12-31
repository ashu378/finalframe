'use client';

import { compatibleFiles } from '@/lib/photo-input';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowDown,
    ArrowLeft,
    ArrowUp,
    Check,
    ChevronDown,
    Clapperboard,
    Copy,
    Download,
    Eye,
    FolderOpen,
    Globe2,
    GripVertical,
    Layers,
    Monitor,
    PanelLeft,
    Plus,
    Redo2,
    Save,
    SlidersHorizontal,
    Sparkles,
    Trash2,
    Undo2,
    X,
} from 'lucide-react';
import {
    examples,
    fromPrompt,
    kinds,
    move,
    section,
    type Page,
    type Block,
    type Kind,
} from './site';
import {
    download,
    draft,
    exportHtml,
    importImages,
    openFile,
    projectFile,
    sceneContent,
} from './files';
import { Viewport } from './viewport';
import { Inspector, type Tab } from './inspector';
import s from './web.module.css';

type Props = { onClose: () => void; onScenes: (script: string, images: File[]) => Promise<void> };
type History = { past: Page[]; page: Page; future: Page[]; group?: string; at?: number };
type Pane = 'Build' | 'Canvas' | 'Edit';

export function WebStudio({ onClose, onScenes }: Props) {
    const dialog = useRef<HTMLDialogElement>(null),
        picker = useRef<HTMLInputElement>(null);
    const [history, set] = useState<History>(() => ({
        past: [],
        page: fromPrompt(examples[0][1]),
        future: [],
    }));
    const { page, past, future } = history;
    const [selected, select] = useState(''),
        [jump, target] = useState({ id: '' });
    const [tab, switchTab] = useState<Tab>('Content'),
        [pane, show] = useState<Pane>('Canvas'),
        [preview, view] = useState(false);
    const [drag, dragging] = useState(''),
        [over, mark] = useState(''),
        [add, menu] = useState(false);
    const [ready, start] = useState(false),
        [saved, snapshot] = useState<Page>(),
        [storageError, storageFailed] = useState(false);
    const [busy, work] = useState(''),
        [error, fail] = useState('');
    const i = Math.max(
        0,
        page.sections.findIndex((b) => b.id === selected),
    );
    const block = page.sections[i];
    const last = useRef(page);
    const writing = useRef(Promise.resolve());
    function update(next: Page, group?: string) {
        if (next === page) return;
        const at = Date.now();
        last.current = next;
        set((h) => ({
            past:
                group && h.group === group && at - (h.at || 0) < 800
                    ? h.past
                    : [...h.past.slice(-39), h.page],
            page: next,
            future: [],
            group,
            at,
        }));
        fail('');
    }
    function seek(redo: boolean) {
        const next = redo ? future[0] : past.at(-1);
        if (!next) return;
        last.current = next;
        set(
            redo
                ? { past: [...past, page], page: next, future: future.slice(1) }
                : { past: past.slice(0, -1), page: next, future: [page, ...future] },
        );
        fail('');
    }
    function writeDraft(value: Page) {
        writing.current = writing.current.then(async () => {
            try {
                await draft(value);
                snapshot(value);
                storageFailed(false);
            } catch {
                storageFailed(true);
            }
        });
        return writing.current;
    }
    useEffect(() => {
        const d = dialog.current!;
        d.showModal();
        d.focus();
        let disposed = false;
        void draft()
            .then((data) => {
                if (data && !disposed) {
                    last.current = data;
                    set({ past: [], page: data, future: [] });
                    snapshot(data);
                }
            })
            .catch(() => {
                if (!disposed) storageFailed(true);
            })
            .finally(() => {
                if (!disposed) start(true);
            });
        return () => {
            disposed = true;
            d.close();
        };
    }, []);
    useEffect(() => {
        if (!ready || page === saved) return;
        const timer = setTimeout(() => void writeDraft(page), 400);
        const flush = () => void writeDraft(last.current);
        window.addEventListener('pagehide', flush);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('pagehide', flush);
        };
    }, [ready, page, saved]);
    async function run(label: string, fn: () => Promise<void>) {
        if (busy) return;
        work(label);
        fail('');
        try {
            await fn();
        } catch (e) {
            fail(e instanceof Error ? e.message : 'Something went wrong. Try again.');
        } finally {
            work('');
        }
    }
    async function close() {
        if (busy || !ready) return;
        if (page !== saved) {
            try {
                await writing.current;
                await draft(last.current);
            } catch {
                if (
                    !window.confirm(
                        'The browser could not save the draft. Close without saving your latest changes?',
                    )
                )
                    return;
            }
        }
        onClose();
    }
    function choose(id: string, scroll = false) {
        select(id);
        if (scroll) target({ id });
        menu(false);
        show('Edit');
    }
    function edit(id: string, patch: Partial<Block>, key?: string) {
        update(
            { ...page, sections: page.sections.map((b) => (b.id === id ? { ...b, ...patch } : b)) },
            key ? id + key : undefined,
        );
    }
    function replace(next: Page) {
        update(next);
        choose(next.sections[0].id, true);
        show('Canvas');
        switchTab('Content');
    }
    function build(prompt: string) {
        try {
            replace({ ...fromPrompt(prompt), assets: page.assets });
        } catch (e) {
            fail((e as Error).message);
        }
    }
    function insert(b: Block) {
        if (page.sections.length >= 24) {
            fail('Keep up to 24 sections on a page.');
            return;
        }
        const sections = page.sections.slice();
        sections.splice(i + 1, 0, b);
        update({ ...page, sections });
        choose(b.id, true);
        switchTab('Content');
    }
    function reorder(id: string, index: number) {
        update(move(page, id, index));
        select(id);
        target({ id });
    }
    function remove() {
        if (page.sections.length === 1) return;
        const sections = page.sections.filter((b) => b.id !== block.id);
        update({ ...page, sections });
        choose(sections[Math.min(i, sections.length - 1)].id, true);
    }
    function pickTool(t: Pane) {
        show(t);
        view(false);
        menu(false);
    }
    const controls = (
        <>
            <button
                title="Undo"
                aria-label="Undo"
                disabled={!past.length}
                onClick={() => seek(false)}
            >
                <Undo2 />
            </button>
            <button
                title="Redo"
                aria-label="Redo"
                disabled={!future.length}
                onClick={() => seek(true)}
            >
                <Redo2 />
            </button>
        </>
    );
    return createPortal(
        <dialog
            className={s.studio}
            ref={dialog}
            aria-label="Web studio"
            onCancel={(e) => {
                e.preventDefault();
                if (preview) view(false);
                else if (add) menu(false);
                else void close();
            }}
            onKeyDown={(e) => {
                if (!(e.metaKey || e.ctrlKey) || busy) return;
                if (e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    download(projectFile(page));
                }
                if (
                    e.key.toLowerCase() === 'z' &&
                    !(
                        e.target instanceof HTMLInputElement ||
                        e.target instanceof HTMLTextAreaElement
                    )
                ) {
                    e.preventDefault();
                    seek(e.shiftKey);
                }
            }}
        >
            <div className={s.shell} data-pane={pane} data-preview={preview}>
                <header className={s.header}>
                    <button aria-label="Back to editor" title="Back to editor" onClick={close}>
                        <ArrowLeft />
                    </button>
                    <strong>
                        <Globe2 /> <span>Web studio</span>
                    </strong>
                    <input
                        aria-label="Website name"
                        placeholder="Website name"
                        value={page.name}
                        maxLength={80}
                        onChange={(e) => update({ ...page, name: e.target.value }, 'name')}
                    />
                    <small>
                        {storageError ? (
                            'Save a file to keep edits'
                        ) : saved === page ? (
                            <>
                                <Check />
                                Saved locally
                            </>
                        ) : (
                            'Saving…'
                        )}
                    </small>
                    <i />
                    <div className={s.history}>{controls}</div>
                    <button
                        title="Open website project"
                        aria-label="Open website project"
                        onClick={() => picker.current?.click()}
                    >
                        <FolderOpen />
                        <span>Open</span>
                    </button>
                    <input
                        ref={picker}
                        type="file"
                        hidden
                        aria-label="Open project file"
                        accept=".ffweb"
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file)
                                void run('Opening…', async () => replace(await openFile(file)));
                        }}
                    />
                    <button
                        title="Save website project"
                        aria-label="Save website project"
                        onClick={() => download(projectFile(page))}
                    >
                        <Save />
                        <span>Save</span>
                    </button>
                    <button
                        title={preview ? 'Edit page' : 'Preview website'}
                        aria-label={preview ? 'Edit page' : 'Preview website'}
                        className={s.subtle}
                        onClick={() => {
                            show('Canvas');
                            view(!preview);
                        }}
                    >
                        {preview ? <SlidersHorizontal /> : <Eye />}
                        <span>{preview ? 'Edit page' : 'Preview'}</span>
                    </button>
                    <button
                        className={s.primary}
                        title="Download HTML"
                        aria-label="Download HTML"
                        onClick={() =>
                            run('Embedding photos…', async () => download(await exportHtml(page)))
                        }
                    >
                        <Download />
                        <span>Download HTML</span>
                    </button>
                </header>
                <div className={s.workspace}>
                    {!preview && (
                        <aside className={s.left}>
                            <div className={s.scroll}>
                                <div className={s.group}>
                                    <h3>
                                        <Sparkles />
                                        Page brief
                                    </h3>
                                    <textarea
                                        rows={5}
                                        aria-label="Website prompt"
                                        maxLength={1400}
                                        value={page.prompt}
                                        placeholder="A landing page for…"
                                        onChange={(e) =>
                                            update({ ...page, prompt: e.target.value }, 'prompt')
                                        }
                                        onKeyDown={(e) => {
                                            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter')
                                                build(page.prompt);
                                        }}
                                    />
                                    <button
                                        className={s.primary}
                                        disabled={!page.prompt.trim()}
                                        onClick={() => build(page.prompt)}
                                    >
                                        <Sparkles />
                                        Build page
                                    </button>
                                    <p>
                                        Local templates use your topic, name and colors. Rebuilds
                                        replace the page and can be undone.
                                    </p>
                                    <div className={s.wrap}>
                                        {examples.map(([label, prompt]) => (
                                            <button
                                                key={label}
                                                aria-pressed={page.prompt === prompt}
                                                onClick={() => build(prompt)}
                                            >
                                                {label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className={s.group}>
                                    <h3>
                                        <Layers />
                                        Sections <i />
                                        <small>{page.sections.length}</small>
                                    </h3>
                                    <div className={s.layers}>
                                        {page.sections.map((b, n) => (
                                            <button
                                                key={b.id}
                                                draggable
                                                aria-pressed={b.id === block.id}
                                                aria-label={
                                                    'Select section ' + (n + 1) + ' ' + b.kind
                                                }
                                                onClick={() => choose(b.id, true)}
                                                onDragStart={(e) => {
                                                    dragging(b.id);
                                                    e.dataTransfer.setData('text/plain', b.id);
                                                    e.dataTransfer.effectAllowed = 'move';
                                                }}
                                                onDragOver={(e) => {
                                                    if (drag) {
                                                        e.preventDefault();
                                                        mark(b.id);
                                                    }
                                                }}
                                                data-over={over === b.id}
                                                onDragEnd={() => {
                                                    dragging('');
                                                    mark('');
                                                }}
                                                onDrop={(e) => {
                                                    e.preventDefault();
                                                    if (drag) reorder(drag, n);
                                                    dragging('');
                                                    mark('');
                                                }}
                                            >
                                                <GripVertical />
                                                <small>{String(n + 1).padStart(2, '0')}</small>
                                                <span>
                                                    {b.kind === 'Hero' ? 'Hero' : b.label || b.kind}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                    <div className={s.line}>
                                        <button
                                            title="Move up"
                                            aria-label="Move section up"
                                            onClick={() => reorder(block.id, i - 1)}
                                            disabled={!i}
                                        >
                                            <ArrowUp />
                                        </button>
                                        <button
                                            title="Move down"
                                            aria-label="Move section down"
                                            onClick={() => reorder(block.id, i + 1)}
                                            disabled={i === page.sections.length - 1}
                                        >
                                            <ArrowDown />
                                        </button>
                                        <i />
                                        <button
                                            title="Duplicate section"
                                            aria-label="Duplicate section"
                                            onClick={() =>
                                                insert({ ...block, id: crypto.randomUUID() })
                                            }
                                        >
                                            <Copy />
                                        </button>
                                        <button
                                            title="Delete section"
                                            aria-label="Delete section"
                                            onClick={remove}
                                            disabled={page.sections.length === 1}
                                        >
                                            <Trash2 />
                                        </button>
                                    </div>
                                    <button
                                        className={s.subtle}
                                        aria-expanded={add}
                                        onClick={() => menu(!add)}
                                    >
                                        <Plus />
                                        Add section
                                        <i />
                                        <ChevronDown />
                                    </button>
                                    {add && (
                                        <div className={s.add}>
                                            {kinds.map((kind: Kind) => (
                                                <button
                                                    key={kind}
                                                    aria-label={'Add ' + kind}
                                                    onClick={() => insert(section(kind))}
                                                >
                                                    {kind}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className={s.send}>
                                <button
                                    className={s.subtle}
                                    onClick={() =>
                                        run('Preparing scenes…', async () => {
                                            const result = await sceneContent(page);
                                            await writeDraft(page);
                                            await onScenes(result.script, result.images);
                                        })
                                    }
                                >
                                    <Clapperboard />
                                    Use in Scenes
                                </button>
                            </div>
                        </aside>
                    )}
                    <Viewport
                        page={page}
                        selected={block.id}
                        preview={preview}
                        onPick={choose}
                        change={edit}
                        jump={jump}
                    />
                    {!preview && (
                        <Inspector
                            page={page}
                            block={block}
                            edit={(changes, key) => edit(block.id, changes, key)}
                            update={update}
                            tab={tab}
                            switchTab={switchTab}
                            done={() => show('Canvas')}
                            upload={(files) =>
                                run('Reading photos…', async () => {
                                    const assets = await importImages(await compatibleFiles(files), page);
                                    const a = assets[0];
                                    update({
                                        ...page,
                                        assets: [...assets, ...page.assets],
                                        sections: page.sections.map((b) =>
                                            b === block
                                                ? {
                                                      ...b,
                                                      image: a.id,
                                                      alt: a.name.replace(/\.[^.]+$/, ''),
                                                  }
                                                : b,
                                        ),
                                    });
                                })
                            }
                        />
                    )}
                </div>
                {!preview && (
                    <nav className={s.mobile}>
                        {(['Build', 'Canvas', 'Edit'] as const).map((t, n) => {
                            const Icon = [PanelLeft, Monitor, SlidersHorizontal][n];
                            return (
                                <button
                                    aria-pressed={pane === t}
                                    key={t}
                                    onClick={() => pickTool(t)}
                                >
                                    <Icon />
                                    {t}
                                </button>
                            );
                        })}
                        <i />
                        {controls}
                    </nav>
                )}
                {(busy || !ready) && (
                    <div className={s.busy} role="status">
                        {busy || 'Opening web studio…'}
                    </div>
                )}
                {(error || storageError) && (
                    <div className={s.error} role="alert">
                        {error ||
                            'Local storage unavailable. Save a project file to keep your changes.'}
                        <button
                            aria-label="Dismiss message"
                            onClick={() => {
                                fail('');
                                storageFailed(false);
                            }}
                        >
                            <X />
                        </button>
                    </div>
                )}
            </div>
        </dialog>,
        document.body,
    );
}
