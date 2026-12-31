'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import type { Id } from '../../../convex/_generated/dataModel';
import { usePresenterMedia } from './presenter-media';
import { api } from '../../../convex/_generated/api';
import { uploadAsset } from '@/lib/assets/actions';
import { createWorkspaceVoice, grantWorkspaceVoiceConsent } from '@/lib/production/workspace-actions';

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
const get = makeFunctionReference<'query', Record<string, never>, Profile | null>(
    'personalPresenters:get',
);
const useIn = makeFunctionReference<'mutation', { target: string; consent: true }, null>(
    'personalPresenters:useInProject',
);
const retire = makeFunctionReference<'mutation', { voice: Id<'voices'> }, null>(
    'personalPresenters:retire',
);
const home = makeFunctionReference<'mutation', Record<string, never>, string>('personalPresenters:home');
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
    const profile = useQuery(get);
    if (profile === undefined) return <p role="status">Loading your presenter…</p>;
    return (
        <PresenterEditor
            key={profile ? profile.portrait + ':' + profile.recording : 'new'}
            profile={profile}
            studioId={studioId}
            projects={projects}
        />
    );
}

function PresenterEditor({
    profile,
    studioId,
    projects,
}: {
    profile: Profile | null;
    studioId?: string;
    projects: Array<{ id: string; name: string }>;
}) {
    const router = useRouter(),
        bindToProject = useMutation(useIn),
        [target, setTarget] = useState('');
    const start = useMutation(home),
        attach = useMutation(bind),
        revoke = useMutation(retire);
    const projectInfo = useQuery(
        api.projects.getByExternalId,
        profile ? { externalId: profile.project } : 'skip',
    );
    const attachSample = useMutation(api.voices.attachSample);
    const media = usePresenterMedia(profile);
    const { portrait, recording } = media;
    const [name, setName] = useState(profile?.name ?? '');
    const [clone, setClone] = useState(profile?.clone ?? false),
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
            !media.listened ||
            !media.ready ||
            !consent ||
            (profile && !media.changed)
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
                const result = await uploadAsset(studioId!, data, '/productions/' + project);
                if (!result.asset) throw new Error(result.error || 'Upload failed.');
                const id = result.asset.id as Id<'assets'>;
                uploads.current.set(file, id);
                return id;
            }
            const [image, audio] = await Promise.all([
                profile && !media.changePhoto ? profile.portrait : upload(portrait),
                profile && !media.changeAudio ? profile.recording : upload(recording),
            ]);
            if (profile) {
                if (projectInfo?.externalId !== project)
                    throw Error('Reopen your presenter before saving.');
                if (audio !== profile.recording) {
                    try {
                        await attachSample({
                            projectId: projectInfo._id,
                            voiceId: profile.voice,
                            assetId: audio,
                        });
                    } catch {
                        throw Error(
                            'Could not attach the recording. Check that your voice is editable and has fewer than three samples.',
                        );
                    }
                }
                await attach({ portrait: image, recording: audio, voice: profile.voice, name });
                return;
            }
            const fingerprint = JSON.stringify([project, audio, image, name, clone]);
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
            setError(e instanceof Error ? e.message : 'Presenter enrollment failed.');
        } finally {
            running.current = false;
            setPending(false);
        }
    }
    const saved = profile && media.ready && !media.changed;
    return (
        <section className="ff-card space-y-5 p-5 sm:p-7">
            {profile && <h2 className="text-xl font-semibold">{profile.name}</h2>}
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    void submit();
                }}
            >
                <fieldset
                    onChange={(event) => {
                        if (!(
                            event.target instanceof HTMLInputElement && event.target.type === 'checkbox'
                        ))
                            setConsent(false);
                    }}
                    disabled={pending}
                    className="min-w-0 space-y-5"
                >
                    {!profile && (
                        <label className="block font-semibold">
                            Presenter name
                            <input
                                className="mt-2 block w-full rounded-lg border border-border bg-background p-3"
                                required
                                value={name}
                                maxLength={100}
                                onChange={(e) => setName(e.target.value)}
                            />
                        </label>
                    )}
                    {media.fields}
                    {!profile && (
                        <label className="flex items-start gap-2">
                            <input
                                className="mt-1"
                                type="checkbox"
                                checked={clone}
                                onChange={(e) => {
                                    setClone(e.target.checked);
                                    setConsent(false);
                                }}
                            />
                            Allow my presenter to speak newly approved scripts
                        </label>
                    )}
                    {(!profile || media.changed) && (
                        <>
                            <label className="flex items-start gap-2 text-sm">
                                <input
                                    className="mt-1"
                                    type="checkbox"
                                    required
                                    checked={consent}
                                    onChange={(e) => setConsent(e.target.checked)}
                                />
                                {clone
                                    ? 'These are my face and voice. I authorize reference voice synthesis and lip sync in my presenter project, including processing by the configured external provider.'
                                    : 'These are my face and voice. I authorize use of my original recording and portrait in my presenter project.'}
                            </label>
                            <button
                                disabled={
                                    !studioId ||
                                    pending ||
                                    !consent ||
                                    !media.ready ||
                                    !media.listened ||
                                    Boolean(profile && !projectInfo)
                                }
                                className="ff-button-primary"
                            >
                                {pending
                                    ? 'Saving…'
                                    : profile
                                      ? 'Save presenter changes'
                                      : 'Save my presenter'}
                            </button>
                        </>
                    )}
                </fieldset>
            </form>
            {saved && (
                <div className="space-y-4 border-t border-border pt-5">
                    <h3 className="font-semibold">3. Plan a speaking video</h3>
                    <p className="text-sm text-muted-foreground">
                        {profile.clone
                            ? 'For new words, preview your generated voice in the speaking shot before choosing video.'
                            : 'Use your original speech in the speaking shot.'}{' '}
                        Review the portrait, performance direction and cost before generation.
                    </p>
                    <Link
                        className="ff-button-primary"
                        href={
                            '/dashboard/create?presenter=1&mode=' +
                            (profile.clone ? 'SCRIPT' : 'VOICE') +
                            '&format=' +
                            media.format +
                            '&project=' +
                            encodeURIComponent(profile.project)
                        }
                    >
                        Plan my video
                    </Link>
                    <details>
                        <summary className="cursor-pointer text-sm">Use in another project</summary>
                        <div className="mt-4 space-y-4">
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
                                            '/dashboard/create?presenter=1&mode=' +
                                                (profile.clone ? 'SCRIPT' : 'VOICE') +
                                                '&format=' +
                                                media.format +
                                                '&project=' +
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
                        </div>
                    </details>
                    <details>
                        <summary className="cursor-pointer text-sm">Experimental local preview</summary>
                        <p className="my-2 text-sm text-muted-foreground">
                            This only animates the head over a still photo. Use it for timing. It cannot
                            reproduce full body movement or clone your voice.
                        </p>
                        <Link className="ff-link" href="/performance-engine/studio.html?enrolled=1">
                            Try a free timing preview
                        </Link>
                    </details>
                </div>
            )}
            {profile && (
                <>
                    {' '}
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
                                setError('Could not revoke this presenter. Please try again.');
                            } finally {
                                setPending(false);
                            }
                        }}
                    >
                        Revoke future voice use
                    </button>
                </>
            )}
            {error && <p role="alert">{error}</p>}
        </section>
    );
}
