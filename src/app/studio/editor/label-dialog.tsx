import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Box, ShieldCheck, X } from 'lucide-react';
import type { Asset, Project } from '@/lib/timeline/model';
import { pick, updateShot, type Shot } from '@/lib/timeline/story';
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
    const [finish, setFinish] = useState<NonNullable<Shot['labelFinish']>>(
        scene.labelFinish ?? 'auto',
    );
    const [status, report] = useState('');
    const [error, fail] = useState('');
    const take = scene.video[0];
    const source = take?.protectedFrom
        ? scene.video.find((t) => t.id === take.protectedFrom)
        : take;
    function dismiss() {
        task.current?.abort();
        close();
    }
    function apply(next: Project) {
        if (change(next)) close();
        else fail('Make room in your project and try again.');
    }
    function link(labelModel?: File) {
        apply(
            updateShot(p, scene.id, (q) => ({
                ...q,
                labelModel,
                labelFinish: labelModel ? finish : undefined,
            })),
        );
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
            if (!source) {
                await productModel(model);
                signal.throwIfAborted();
                link(model);
            } else {
                // Reapply from the raw take, never from an older composite.
                const selected = updateShot(p, scene.id, (q) =>
                    pick({ ...q, labelFinish: finish }, 'video', source),
                );
                const next = await protectScene(selected, scene.id, model, wrap, signal, report);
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
                Match the first frame with its .ff3d project. Splashes can pass in front of the
                print. The original take stays available.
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
                <label className={s.surface}>
                    Surface
                    <select
                        aria-label="Surface"
                        disabled={!!status}
                        value={finish}
                        onChange={(e) => setFinish(e.target.value as typeof finish)}
                    >
                        <option value="auto">Automatic</option>
                        <option value="original">Keep original</option>
                        <option value="chilled">Chilled drink</option>
                    </select>
                </label>
                <p>
                    Chilled drinks get condensation on cans and bottles. Choose Keep original to
                    leave the existing finish.
                </p>
            </div>
            <p>
                One product, gentle movement, up to 16 seconds. Free on this device. Applies to new
                clips in this scene.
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
                        <button className={s.cta} disabled={!model} onClick={() => void run()}>
                            <ShieldCheck />
                            {!source
                                ? 'Link model'
                                : take.protectedFrom
                                  ? 'Update from original'
                                  : 'Protect take'}
                        </button>
                    </>
                )}
            </footer>
        </dialog>
    );
}
