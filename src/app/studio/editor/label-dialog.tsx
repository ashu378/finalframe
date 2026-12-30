import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Box, ShieldCheck, X } from 'lucide-react';
import type { Asset, Project } from '@/lib/timeline/model';
import { updateShot, type Shot } from '@/lib/timeline/story';
import s from './scenes.module.css';

export function LabelDialog({
    p,
    scene,
    automatic,
    wrap,
    change,
    close,
}: {
    p: Project;
    scene: Shot;
    automatic: boolean;
    wrap: (a: Asset) => Asset;
    change: (p: Project) => boolean;
    close: () => void;
}) {
    const modal = useRef<HTMLDialogElement>(null);
    const upload = useRef<HTMLInputElement>(null);
    const task = useRef<AbortController | null>(null);
    const [model, choose] = useState(scene.labelModel);
    const [status, report] = useState('');
    const [error, fail] = useState('');
    const take = scene.video[0];
    function dismiss() {
        task.current?.abort();
        close();
    }
    function apply(next: Project) {
        if (change(next)) close();
        else fail('Make room in your project and try again.');
    }
    function link(labelModel?: File) {
        apply(updateShot(p, scene.id, (q) => ({ ...q, labelModel })));
    }
    async function run() {
        if (!model || task.current) return;
        const controller = new AbortController();
        task.current = controller;
        const { signal } = controller;
        report('Checking model…');
        fail('');
        try {
            const { protectScene, productModel } = await import('./model3d/protect');
            signal.throwIfAborted();
            if (!take || take.protectedFrom) {
                await productModel(model);
                signal.throwIfAborted();
                link(model);
            } else {
                const next = await protectScene(p, scene.id, model, wrap, signal, report);
                signal.throwIfAborted();
                apply(next);
            }
        } catch (e) {
            if (!signal.aborted)
                fail(
                    (e instanceof Error ? e.message : 'Unable to protect this label.') +
                        (take ? ' Your original is unchanged.' : ''),
                );
        } finally {
            if (!signal.aborted) {
                report('');
                task.current = null;
            }
        }
    }
    const start = useEffectEvent(() => {
        if (automatic) void run();
    });
    useEffect(() => {
        const el = modal.current!;
        el.showModal();
        start();
        return () => {
            task.current?.abort();
            task.current = null;
            el.close();
        };
    }, []);
    return (
        <dialog ref={modal} className={s.modal} aria-label="Protect label" onCancel={dismiss}>
            <header>
                <h2>Protect label</h2>
                <button aria-label="Close label settings" onClick={dismiss}>
                    <X />
                </button>
            </header>
            <p>
                Use the .ff3d project that matches the first frame. Final Frame tracks the product
                and draws it in front of splashes and other effects.
            </p>
            <div className={s.runBox}>
                <button
                    disabled={!!status}
                    className={s.modelFile}
                    onClick={() => upload.current?.click()}
                >
                    <Box />
                    <span>{model?.name || 'Choose a 3D project'}</span>
                    {model && <small>Change</small>}
                </button>
                <input
                    ref={upload}
                    hidden
                    type="file"
                    aria-label="Product model"
                    accept=".ff3d"
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                            choose(file);
                            fail('');
                        }
                        e.target.value = '';
                    }}
                />
                {scene.labelModel && !status && (
                    <button
                        onClick={async () =>
                            (await import('./model3d/output')).download(scene.labelModel!)
                        }
                    >
                        Download linked 3D project
                    </button>
                )}
                <p>One labelled product · Gentle movement · Up to 16 seconds</p>
            </div>
            <p>
                Runs on this device for free. Keeps the original take and sound. New clips in this
                scene use the linked model automatically.
            </p>
            {error && (
                <p role="alert" className={s.warning}>
                    {error}
                </p>
            )}
            <footer>
                {status ? (
                    <>
                        <span role="status">{status}</span>
                        <button onClick={dismiss}>Cancel</button>
                    </>
                ) : (
                    <>
                        {scene.labelModel && <button onClick={() => link()}>Unlink model</button>}
                        <button
                            className={s.cta}
                            disabled={
                                !model || (!!take?.protectedFrom && model === scene.labelModel)
                            }
                            onClick={() => void run()}
                        >
                            <ShieldCheck />
                            {!take || take.protectedFrom ? 'Link model' : 'Protect take'}
                        </button>
                    </>
                )}
            </footer>
        </dialog>
    );
}
