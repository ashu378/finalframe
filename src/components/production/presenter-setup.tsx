'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import type { Id } from '../../../convex/_generated/dataModel';
import { renderRecordedPortrait } from '@/lib/production/presenter-film';
import { uploadAsset } from '@/lib/assets/actions';
import {
    createWorkspaceVoice,
    grantWorkspaceVoiceConsent,
} from '@/lib/production/workspace-actions';

type Profile = {
    project: string;
    name: string;
    portrait: Id<'assets'>;
    recording: Id<'assets'>;
    voice: Id<'voices'>;
    clone: boolean;
    portraitUrl?: string;
    recordingUrl?: string;
};
const get = makeFunctionReference<
    'query',
    Record<string, never>,
    Profile | null
>('personalPresenters:get');
const useIn = makeFunctionReference<
    'mutation',
    { target: string; consent: true },
    null
>('personalPresenters:useInProject');
const retire = makeFunctionReference<'mutation', { voice: Id<'voices'> }, null>(
    'personalPresenters:retire',
);
const home = makeFunctionReference<'mutation', Record<string, never>, string>(
    'personalPresenters:home',
);
const bind = makeFunctionReference<
    'mutation',
    Pick<Profile, 'name' | 'portrait' | 'recording' | 'voice'>,
    null
>('personalPresenters:bind');
export function PresenterSetup({
    studioId,
    projects,
}: {
    studioId?: string;
    projects: Array<{ id: string; name: string }>;
}) {
    const [portraitFilm, setPortraitFilm] = useState('');
    const router = useRouter(),
        bindToProject = useMutation(useIn),
        [target, setTarget] = useState('');
    const profile = useQuery(get),
        start = useMutation(home),
        attach = useMutation(bind),
        revoke = useMutation(retire);
    const [name, setName] = useState(''),
        [portrait, setPortrait] = useState<File>(),
        [recording, setRecording] = useState<File>();
    const [clone, setClone] = useState(false),
        [consent, setConsent] = useState(false),
        [pending, setPending] = useState(false),
        [error, setError] = useState('');
    const running = useRef(false),
        uploads = useRef(new Map<File, Id<'assets'>>()),
        request = useRef({ fingerprint: '', id: '' });
    async function submit() {
        if (
            running.current ||
            !studioId ||
            !portrait ||
            !recording ||
            !name.trim() ||
            !consent
        )
            return;
        running.current = true;
        setPending(true);
        setError('');
        try {
            if (recording.size > 15 * 1024 * 1024)
                throw new Error('Choose a voice recording under 15 MiB.');
            const project = await start({});
            async function upload(file: File) {
                const prior = uploads.current.get(file);
                if (prior) return prior;
                const data = new FormData();
                data.set('projectId', project);
                data.set('file', file);
                const result = await uploadAsset(
                    studioId!,
                    data,
                    '/productions/' + project,
                );
                if (!result.asset)
                    throw new Error(result.error || 'Upload failed.');
                const id = result.asset.id as Id<'assets'>;
                uploads.current.set(file, id);
                return id;
            }
            const [image, audio] = await Promise.all([
                upload(portrait),
                upload(recording),
            ]);
            const fingerprint = JSON.stringify([
                project,
                audio,
                image,
                name,
                clone,
            ]);
            if (fingerprint !== request.current.fingerprint)
                request.current = { fingerprint, id: crypto.randomUUID() };
            const requestId = request.current.id;
            const voice = await createWorkspaceVoice({
                projectExternalId: project,
                kind: clone ? 'CLONED' : 'RECORDED',
                name,
                sampleAssetId: audio,
                requestId,
            });
            if (!voice.success) throw new Error(voice.error);
            if (clone) {
                const permission = await grantWorkspaceVoiceConsent({
                    projectExternalId: project,
                    voiceId: voice.voiceId,
                    subjectType: 'SELF',
                    subjectDisplayName: name,
                    lipsyncAllowed: true,
                    consentConfirmed: consent,
                    disclosureAccepted: consent,
                    requestId,
                });
                if (!permission.success) throw new Error(permission.error);
            }
            await attach({
                portrait: image,
                recording: audio,
                voice: voice.voiceId as Id<'voices'>,
                name,
            });
        } catch (e) {
            setError(
                e instanceof Error ? e.message : 'Presenter enrollment failed.',
            );
        } finally {
            running.current = false;
            setPending(false);
        }
    }
    if (profile === undefined)
        return <p role="status">Loading your presenter…</p>;
    if (profile)
        return (
            <section className="ff-card space-y-4 p-6">
                <h2 className="text-xl font-semibold">{profile.name}</h2>
                <Link className="ff-button-primary" href="/performance-engine/studio.html?enrolled=1">Animate my face with my recording</Link>
                <p>
                    {profile.clone
                        ? 'New scripts and original recordings'
                        : 'Original recordings'}{' '}
                    · ready for production review.
                </p>
                {profile.portraitUrl && (
                    <img
                        src={profile.portraitUrl}
                        width={180}
                        height={180}
                        alt="Your enrolled portrait"
                        className="rounded-xl object-contain"
                    />
                )}
                {profile.recordingUrl && (
                    <audio
                        src={profile.recordingUrl}
                        controls
                        aria-label="Play your original voice recording"
                    />
                )}
                <button
                    type="button"
                    className="ff-button-secondary"
                    disabled={pending}
                    onClick={async () => {
                        setPending(true);
                        setError('');
                        try {
                            setPortraitFilm(
                                (await renderRecordedPortrait()).url,
                            );
                        } catch (e) {
                            setError(
                                e instanceof Error
                                    ? e.message
                                    : 'Could not export your portrait video.',
                            );
                        } finally {
                            setPending(false);
                        }
                    }}
                >
                    Export a still portrait with narration
                </button>
                {portraitFilm && (
                    <div>
                        <video
                            className="max-h-80"
                            controls
                            src={portraitFilm}
                        />
                        <a
                            className="ff-link"
                            href={portraitFilm}
                            download="narrated-portrait.mp4"
                        >
                            Download narrated portrait
                        </a>
                    </div>
                )}
                <Link
                    className="ff-button-primary"
                    href={
                        '/dashboard/create?presenter=1&mode=AD&project=' +
                        encodeURIComponent(profile.project)
                    }
                >
                    Make a video with my presenter
                </Link>
                <label className="block">
                    Use in another project you own
                    <select
                        value={target}
                        onChange={(e) => setTarget(e.target.value)}
                        className="block w-full border p-2"
                    >
                        <option value="">Choose project</option>
                        {projects
                            .filter((p) => p.id !== profile.project)
                            .map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                </option>
                            ))}
                    </select>
                </label>
                <button
                    className="ff-button-secondary"
                    disabled={!target || pending}
                    onClick={async () => {
                        setPending(true);
                        try {
                            await bindToProject({ target, consent: true });
                            router.push(
                                '/dashboard/create?presenter=1&mode=AD&project=' +
                                    encodeURIComponent(target),
                            );
                        } catch {
                            setError(
                                'Could not grant access. Choose an active project that you own.',
                            );
                        } finally {
                            setPending(false);
                        }
                    }}
                >
                    Authorize this presenter and voice for the selected project
                </button>
                <button
                    className="ff-link block"
                    disabled={pending}
                    onClick={async () => {
                        setPending(true);
                        try {
                            await revoke({ voice: profile.voice });
                            request.current = { fingerprint: '', id: '' };
                            setConsent(false);
                        } catch {
                            setError(
                                'Could not revoke this presenter. Please try again.',
                            );
                        } finally {
                            setPending(false);
                        }
                    }}
                >
                    Revoke future voice use
                </button>
                {error && <p role="alert">{error}</p>}
            </section>
        );
    return (
        <form
            className="ff-card space-y-5 p-6"
            onSubmit={(e) => {
                e.preventDefault();
                void submit();
            }}
        >
            <label className="block">
                Presenter name
                <input
                    className="block w-full rounded border p-2"
                    required
                    value={name}
                    maxLength={100}
                    onChange={(e) => setName(e.target.value)}
                />
            </label>
            <label className="block">
                A clear, front-facing photo of you
                <input
                    className="block"
                    required
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => setPortrait(e.target.files?.[0])}
                />
            </label>
            <label className="block">
                A clean recording of your voice, up to 15 MiB
                <input
                    className="block"
                    required
                    type="file"
                    accept="audio/*"
                    onChange={(e) => setRecording(e.target.files?.[0])}
                />
            </label>
            <label className="block">
                <input
                    type="checkbox"
                    checked={clone}
                    onChange={(e) => {
                        setClone(e.target.checked);
                        setConsent(false);
                    }}
                />{' '}
                Allow my presenter to speak newly approved scripts
            </label>
            <label className="block">
                <input
                    type="checkbox"
                    required
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                />{' '}
                {clone
                    ? 'These are my face and voice. I authorize reference voice synthesis and lip sync in my presenter project, including processing by the configured external provider.'
                    : 'These are my face and voice. I authorize use of my original recording and portrait in my presenter project.'}
            </label>
            <button
                disabled={!studioId || pending || !consent}
                className="ff-button-primary"
            >
                {pending ? 'Saving…' : 'Save my presenter'}
            </button>
            {error && <p role="alert">{error}</p>}
        </form>
    );
}
