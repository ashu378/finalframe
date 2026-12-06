'use client';
import { useRef, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import { uploadLibraryFile } from '@/lib/assets/upload-library-file';
import { createProject } from '@/lib/project/actions';
import {
    analyzeUpload,
    exportRecut,
    openRecut,
    planRecut,
} from '@/lib/footage/actions';
import Link from 'next/link';
type Item = { id: string; label: string };
export function RecutEditor({
    studio,
    project,
    history,
}: {
    studio?: string;
    project?: string;
    history: Item[];
}) {
    const [currentProject, setCurrentProject] = useState(project);
    const [file, setFile] = useState<File>(),
        [request, setRequest] = useState(''),
        [busy, setBusy] = useState(''),
        [error, setError] = useState('');
    const [version, setVersion] =
            useState<Awaited<ReturnType<typeof analyzeUpload>>>(),
        [versions, setVersions] = useState(history),
        [output, setOutput] = useState('');
    const running = useRef(false),
        id = useRef(project),
        uploads = useRef(new Map<File, string>());
    const begin = useMutation(api.assetStorage.beginLibraryUpload),
        finish = useMutation(api.assetStorage.finishLibraryUpload);
    async function run(label: string, op: () => Promise<void>) {
        if (running.current) return;
        running.current = true;
        setBusy(label);
        setError('');
        try {
            await op();
        } catch (e) {
            setError(
                e instanceof Error ? e.message : 'The edit could not finish.',
            );
        } finally {
            running.current = false;
            setBusy('');
        }
    }
    function revision(next: NonNullable<typeof version>) {
        setVersion(next);
        setOutput('');
        setVersions((list) => [
            { id: next.id, label: new Date().toISOString() },
            ...list.filter((v) => v.id !== next.id),
        ]);
    }
    return (
        <section className="ff-card space-y-5 p-6">
            <label className="block">
                Source footage · up to five minutes and 64 MB
                <input
                    className="block"
                    type="file"
                    accept="video/*"
                    disabled={!!busy}
                    onChange={(e) => setFile(e.target.files?.[0])}
                />
            </label>
            <button
                className="ff-button-secondary"
                disabled={!studio || !file || !!busy}
                onClick={() =>
                    void run('Analyzing uploaded footage', async () => {
                        if (!file || !studio) return;
                        if (file.size > 64 * 1024 * 1024)
                            throw new Error('Choose a file under 64 MB.');
                        if (!id.current) {
                            const result = await createProject({
                                name: file.name.slice(0, 145) + ' edit',
                                contentType: 'ugc',
                                videoType: 'FOOTAGE_RECUT',
                                description: 'AI edit of uploaded footage',
                            });
                            if (!result.projectId)
                                throw new Error(result.error);
                            id.current = result.projectId;
                            setCurrentProject(result.projectId);
                        }
                        let asset = uploads.current.get(file);
                        if (!asset) {
                            asset = await uploadLibraryFile(
                                file,
                                {
                                    studioExternalId: studio,
                                    projectExternalId: id.current,
                                },
                                begin,
                                finish,
                            );
                            uploads.current.set(file, asset);
                        }
                        revision(await analyzeUpload(id.current, asset));
                        const location = new URL(window.location.href);
                        location.searchParams.set('project', id.current);
                        window.history.replaceState(null, '', location);
                    })
                }
            >
                Analyze source
            </button>
            {versions.length > 0 && (
                <label className="block">
                    Reopen or undo to a saved version
                    <select
                        className="block w-full p-2"
                        value={version?.id || ''}
                        disabled={!!busy}
                        onChange={(e) => {
                            const selected = e.target.value;
                            void run('Opening version', async () => {
                                if (id.current) {
                                    setVersion({
                                        id: selected,
                                        version: await openRecut(
                                            id.current,
                                            selected,
                                        ),
                                    });
                                    setOutput('');
                                }
                            });
                        }}
                    >
                        <option value="">Choose a version</option>
                        {versions.map((v) => (
                            <option key={v.id} value={v.id}>
                                {new Date(v.label).toLocaleString()}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {version && (
                <>
                    <p>
                        {version.version.index.duration.toFixed(1)} seconds ·{' '}
                        {version.version.index.speech.length} timed speech
                        segments · {version.version.index.changes.length} visual
                        cuts.
                    </p>
                    <label className="block">
                        Describe your edit
                        <textarea
                            className="mt-2 block min-h-24 w-full rounded border p-3"
                            placeholder="Keep my introduction, remove the pause, and make a vertical short with captions."
                            maxLength={2400}
                            value={request}
                            onChange={(e) => setRequest(e.target.value)}
                        />
                    </label>
                    <button
                        className="ff-button-primary"
                        disabled={!!busy || !request.trim()}
                        onClick={() =>
                            void run('Preparing AI edit', async () => {
                                revision(
                                    await planRecut(
                                        id.current!,
                                        version.id,
                                        request,
                                    ),
                                );
                            })
                        }
                    >
                        Plan this edit
                    </button>
                    {version.version.edit && (
                        <>
                            <ol className="list-decimal space-y-1 pl-6">
                                {version.version.edit.cuts.map((c, i) => (
                                    <li key={i}>
                                        Audio {c.start.toFixed(2)}–
                                        {c.end.toFixed(2)} s · picture starts at{' '}
                                        {c.visualStart.toFixed(2)} s
                                    </li>
                                ))}
                            </ol>
                            <button
                                className="ff-button-secondary"
                                disabled={!!busy}
                                onClick={() =>
                                    void run(
                                        'Rendering approved edit',
                                        async () =>
                                            setOutput(
                                                (
                                                    await exportRecut(
                                                        id.current!,
                                                        version.id,
                                                    )
                                                ).url,
                                            ),
                                    )
                                }
                            >
                                Approve and render
                            </button>
                        </>
                    )}
                </>
            )}
            {output && (
                <>
                    <video controls src={output} className="max-h-[60vh]" />
                    <a
                        href={output}
                        download="edited-video.mp4"
                        className="ff-link"
                    >
                        Download edited video
                    </a>
                </>
            )}
            {currentProject && version && (
                <Link
                    className="ff-link block"
                    href={
                        '/dashboard/create?intent=IMPROVE_FOOTAGE&project=' +
                        encodeURIComponent(currentProject) +
                        '&sourceVideo=' +
                        encodeURIComponent(version.version.source)
                    }
                >
                    Open the production editor
                </Link>
            )}
            <p role="status">{busy}</p>
            {error && <p role="alert">{error}</p>}
        </section>
    );
}
