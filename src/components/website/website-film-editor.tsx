'use client';
import { useEffect, useRef, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import { uploadLibraryFile } from '@/lib/assets/upload-library-file';
import { useRouter } from 'next/navigation';
import { prepareWebsiteProduction } from '@/lib/website/director-actions';
import { createProject } from '@/lib/project/actions';
import { uploadAsset } from '@/lib/assets/actions';
import {
    FILM_FOLDER,
    parseWebsiteDraft,
    type WebsiteDraft,
} from '@/lib/website/draft';
import {
    defaultFilmCopy,
    drawFilm,
    exportFilm,
    FILM_SECONDS,
    prepareFilm,
    type FilmCopy,
} from '@/lib/website/launch-film';

const field =
    'mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2';
type Version = { id: string; label: string; url: string };

export function WebsiteFilmEditor({
    project,
    studio,
    versions,
}: {
    project?: string;
    studio?: string;
    versions: Version[];
}) {
    const router = useRouter();
    const [url, setUrl] = useState(''),
        [draft, setDraft] = useState<WebsiteDraft>(),
        [frames, setFrames] =
            useState<Awaited<ReturnType<typeof prepareFilm>>>();
    const [busy, setBusy] = useState(''),
        [message, setMessage] = useState(''),
        [time, setTime] = useState(0);
    const [saved, setSaved] = useState(versions);
    const [movie, setMovie] = useState<Blob>(),
        [download, setDownload] = useState('');
    const canvas = useRef<HTMLCanvasElement>(null),
        active = useRef<AbortController | null>(null);
    const beginUpload = useMutation(api.assetStorage.beginLibraryUpload);
    const finishUpload = useMutation(api.assetStorage.finishLibraryUpload);
    const savedDraft = useRef<WebsiteDraft | undefined>(undefined);
    const newProject = useRef(project);

    useEffect(() => () => active.current?.abort(), []);
    useEffect(() => {
        if (!movie) {
            setDownload('');
            return;
        }
        const href = URL.createObjectURL(movie);
        setDownload(href);
        return () => URL.revokeObjectURL(href);
    }, [movie]);
    useEffect(() => {
        const ctx = canvas.current?.getContext('2d');
        if (ctx && draft && frames)
            drawFilm(ctx, time, draft.scenes[0], frames, draft.copy);
    }, [draft, frames, time]);

    async function work(
        label: string,
        operation: (signal: AbortSignal) => Promise<void>,
    ) {
        if (active.current) return;
        const task = new AbortController();
        active.current = task;
        setBusy(label);
        setMessage('');
        try {
            await operation(task.signal);
            if (newProject.current && !project) {
                const url = new URL(window.location.href);
                url.searchParams.set('project', newProject.current);
                window.history.replaceState(null, '', url);
            }
        } catch (e) {
            if (!task.signal.aborted)
                setMessage(
                    e instanceof Error ? e.message : 'Please try again.',
                );
        } finally {
            active.current = null;
            setBusy('');
        }
    }
    async function install(next: WebsiteDraft) {
        const prepared = await prepareFilm(next.scenes);
        setFrames(prepared);
        setDraft(next);
        setTime(0);
        setMovie(undefined);
    }
    async function openVersion(href: string, signal: AbortSignal) {
        const res = await fetch(href, { signal, credentials: 'omit' });
        if (!res.ok)
            throw new Error(
                'Refresh the project to renew access to its saved version.',
            );
        const next = parseWebsiteDraft(await res.json());
        await install(next);
        savedDraft.current = next;
    }
    async function capture(signal: AbortSignal) {
        const response = await fetch('/api/website-capture', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url }),
            signal,
        });
        const data = await response.json();
        if (!response.ok)
            throw new Error(data.error || 'Website capture failed.');
        await install(
            parseWebsiteDraft({
                version: 1,
                scenes: data.scenes,
                copy: defaultFilmCopy(data.scenes),
            }),
        );
    }
    async function storeFile(id: string, file: File, folder: string) {
        if (!studio) throw new Error('Your signed-in studio is unavailable.');
        const body = new FormData();
        body.set('file', file);
        body.set('projectId', id);
        const result = await uploadAsset(studio, body, folder);
        if (!result.success || !result.asset)
            throw new Error(
                result.error || 'Saving failed. Your draft is still open.',
            );
        return result.asset;
    }
    async function save() {
        if (!draft || !studio)
            throw new Error(
                'A captured website and a signed-in studio are required.',
            );
        let id = newProject.current;
        if (!id) {
            const result = await createProject({
                name: draft.scenes[0].brand + ' launch film',
                contentType: 'commercial',
                description: draft.copy.opening,
                videoType: 'WEBSITE_FILM',
            });
            if (!result.projectId)
                throw new Error(
                    result.error || 'Could not create the project.',
                );
            id = result.projectId;
            newProject.current = id;
        }
        if (draft !== savedDraft.current) {
            const asset = await storeFile(
                id,
                new File([JSON.stringify(draft)], 'website-film.json', {
                    type: 'application/json',
                }),
                FILM_FOLDER,
            );
            savedDraft.current = draft;
            setSaved((list) => [
                { id: asset.id, url: asset.url, label: asset.created_at },
                ...list,
            ]);
        }
        return id;
    }
    function revise(key: keyof FilmCopy, value: string) {
        setDraft(
            (current) =>
                current && {
                    ...current,
                    copy: { ...current.copy, [key]: value },
                },
        );
        setMovie(undefined);
    }
    return (
        <div className="space-y-6">
            <form
                className="ff-card space-y-4 p-5"
                onSubmit={(e) => {
                    e.preventDefault();
                    void work('Capturing website', capture);
                }}
            >
                <label className="block">
                    Public website
                    <input
                        required
                        type="url"
                        className={field}
                        value={url}
                        placeholder="https://your-website.com"
                        onChange={(e) => setUrl(e.target.value)}
                    />
                </label>
                <button disabled={!!busy} className="ff-button-primary">
                    Create storyboard from website
                </button>
            </form>
            <label className="block text-sm">
                Open a downloaded storyboard
                <input
                    type="file"
                    accept="application/json,.json"
                    className="mt-1 block"
                    disabled={!!busy}
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file)
                            void work('Opening storyboard', async () => {
                                if (file.size > 8_000_000)
                                    throw new Error(
                                        'The storyboard is too large.',
                                    );
                                await install(
                                    parseWebsiteDraft(
                                        JSON.parse(await file.text()),
                                    ),
                                );
                            });
                    }}
                />
            </label>
            {saved.length > 0 && (
                <label className="block">
                    Open a saved version
                    <select
                        className={field}
                        value=""
                        disabled={!!busy}
                        onChange={(e) => {
                            const v = saved.find(
                                (item) => item.id === e.target.value,
                            );
                            if (v)
                                void work('Opening version', (signal) =>
                                    openVersion(v.url, signal),
                                );
                        }}
                    >
                        <option value="">Choose a revision</option>
                        {saved.map((v) => (
                            <option key={v.id} value={v.id}>
                                {new Date(v.label).toLocaleString()}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {draft && frames && (
                <section className="ff-card space-y-5 p-5">
                    <h2 className="text-xl font-semibold">
                        {draft.scenes[0].brand} launch film
                    </h2>
                    <canvas
                        ref={canvas}
                        width={1280}
                        height={720}
                        aria-label="Launch film storyboard preview"
                        className="aspect-video w-full rounded-xl"
                    />
                    <label className="block">
                        Preview at {time.toFixed(1)} seconds
                        <input
                            className="block w-full"
                            type="range"
                            min="0"
                            max={FILM_SECONDS - 0.1}
                            step=".1"
                            value={time}
                            onChange={(e) => setTime(Number(e.target.value))}
                        />
                    </label>
                    <fieldset
                        className="grid gap-3 sm:grid-cols-3"
                        disabled={!!busy}
                    >
                        {(
                            [
                                ['opening', 'Opening'],
                                ['feature', 'Feature'],
                                ['ending', 'Call to action'],
                            ] as const
                        ).map(([key, label]) => (
                            <label key={key}>
                                {label}
                                <textarea
                                    className={field}
                                    maxLength={350}
                                    value={draft.copy[key]}
                                    onChange={(e) =>
                                        revise(key, e.target.value)
                                    }
                                />
                            </label>
                        ))}
                    </fieldset>
                    <label className="block text-sm">
                        Use my approved product model for the third shot
                        <input
                            className="mt-2 block"
                            type="file"
                            accept=".glb"
                            disabled={!!busy}
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file)
                                    void work(
                                        'Rendering product views',
                                        async () => {
                                            const { productTurntable } =
                                                await import(
                                                    '@/lib/website/product-turntable'
                                                );
                                            const turntable =
                                                await productTurntable(file);
                                            await install({
                                                ...draft,
                                                scenes: [
                                                    {
                                                        ...draft.scenes[0],
                                                        turntable,
                                                        modelName: file.name,
                                                    },
                                                    ...draft.scenes.slice(1),
                                                ],
                                            });
                                        },
                                    );
                            }}
                        />
                    </label>
                    {draft.scenes[0].supportingImage && (
                        <p className="text-sm">
                            Includes an AI-generated campaign background.
                        </p>
                    )}
                    {draft.scenes[0].modelName && (
                        <p className="text-sm">
                            Product geometry · {draft.scenes[0].modelName}
                        </p>
                    )}
                    {draft.scenes[0].captureMode === 'brand-layout' && <p className="text-sm">The device mockups use a new layout built from your website’s own text, colours and available imagery.</p>}
                    <p className="break-words text-sm">
                        Source pages ·{' '}
                        {draft.scenes.map((s) => s.source).join(' · ')}
                    </p>
                    <div className="flex flex-wrap gap-4">
                        <button
                            className="ff-button-secondary"
                            disabled={!!busy}
                            onClick={() => {
                                const href = URL.createObjectURL(
                                    new Blob([JSON.stringify(draft)], {
                                        type: 'application/json',
                                    }),
                                );
                                const a = document.createElement('a');
                                a.href = href;
                                a.download = 'website-storyboard.json';
                                a.click();
                                setTimeout(
                                    () => URL.revokeObjectURL(href),
                                    1000,
                                );
                            }}
                        >
                            Download storyboard
                        </button>
                        <button
                            className="ff-button-secondary"
                            disabled={!!busy}
                            onClick={() =>
                                void work('Saving revision', async () => {
                                    await save();
                                    setMessage('Revision saved.');
                                })
                            }
                        >
                            Save revision
                        </button>
                        <button
                            className="ff-button-primary"
                            disabled={!!busy}
                            onClick={() =>
                                void work(
                                    'Exporting 24 seconds with music. Keep this tab visible.',
                                    async (signal) => {
                                        if (!draft || !frames) return;
                                        const blob = await exportFilm(
                                            draft.scenes[0],
                                            frames,
                                            draft.copy,
                                            signal,
                                        );
                                        setMovie(blob);
                                        const id = await save();
                                        await uploadLibraryFile(
                                            new File(
                                                [blob],
                                                'launch-film.mp4',
                                                { type: 'video/mp4' },
                                            ),
                                            {
                                                studioExternalId: studio!,
                                                projectExternalId: id,
                                            },
                                            beginUpload,
                                            finishUpload,
                                        );
                                        setMessage(
                                            'Film and editable revision saved.',
                                        );
                                    },
                                )
                            }
                        >
                            Export MP4 with music
                        </button>
                    </div>
                    {download && (
                        <>
                            <video
                                className="w-full rounded-xl"
                                src={download}
                                controls
                            />
                            <a
                                className="ff-link"
                                href={download}
                                download="launch-film.mp4"
                            >
                                Download MP4
                            </a>
                        </>
                    )}
                    <button
                        className="ff-link block"
                        disabled={!!busy}
                        onClick={() =>
                            void work(
                                'Preparing captured assets for the AI director',
                                async () => {
                                    const id = await save();
                                    const source =
                                        await prepareWebsiteProduction(
                                            id,
                                            draft,
                                        );
                                    router.push(
                                        '/dashboard/create?mode=AD&project=' +
                                            encodeURIComponent(id) +
                                            '&website=' +
                                            encodeURIComponent(source),
                                    );
                                },
                            )
                        }
                    >
                        Use these assets with the AI director
                    </button>
                </section>
            )}
            <p role="status" aria-live="polite">
                {busy || message}
            </p>
        </div>
    );
}
