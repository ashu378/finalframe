'use client';

import { PHOTO_ACCEPT, isHeicPhoto } from '@/lib/photo-input';
import { useCallback, useEffect, useState } from 'react';
import {
    checkPortrait,
    preparePortrait,
    decodeVoice,
    suggestedEnd,
    voiceClip,
} from '../../../public/performance-engine/presenter-check.mjs';

type Source = File | string | undefined;
async function readFile(source: File | string) {
    if (typeof source !== 'string') return source;
    const response = await fetch(source, { cache: 'no-store' });
    if (!response.ok) throw Error('Could not load this file. Retry or select it again.');
    const blob = await response.blob();
    return new File([blob], 'Saved media', { type: blob.type });
}

function useCheck<T>(source: Source, inspect: (file: File) => Promise<T>) {
    const [attempt, setAttempt] = useState(0);
    const [state, setState] = useState<{
        source: Source;
        inspect: typeof inspect;
        value?: T;
        error?: string;
    }>();
    useEffect(() => {
        let active = true;
        setState(undefined);
        if (source)
            void readFile(source)
                .then(inspect)
                .then((value) => {
                    if (active) setState({ source, inspect, value });
                })
                .catch((error) => {
                    if (active)
                        setState({
                            source,
                            inspect,
                            error:
                                error instanceof Error
                                    ? error.message
                                    : 'Check failed. Choose another file.',
                        });
                });
        return () => {
            active = false;
        };
    }, [source, inspect, attempt]);
    return state && state.source === source && state.inspect === inspect
        ? { ...state, retry: () => setAttempt((n) => n + 1) }
        : undefined;
}

export function usePortraitReview(source: Source) {
    const state = useCheck(source, checkPortrait);
    return { dimensions: state?.value, ready: Boolean(state?.value), error: state?.error, checking: Boolean(source && !state) };
}

function usePreview(file?: File) {
    const [url, setUrl] = useState('');
    useEffect(() => {
        const next = file ? URL.createObjectURL(file) : '';
        setUrl(next);
        return () => {
            if (next) URL.revokeObjectURL(next);
        };
    }, [file]);
    return url;
}

async function inspectVoice(file: File) {
    const buffer = await decodeVoice(file);
    return {
        buffer,
        suggested: suggestedEnd(buffer),
        convert:
            buffer.duration > 30 ||
            !['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3'].includes(file.type),
    };
}

export function usePresenterMedia(profile?: { portraitUrl?: string; recordingUrl?: string } | null) {
    const [photo, setPhoto] = useState<File>(),
        [take, setTake] = useState<File>();
    const photoSource = photo || profile?.portraitUrl;
    const [format, setFormat] = useState('');
    const inspectPhoto = useCallback((file: File) => preparePortrait(file, format), [format]);
    const image = useCheck(photoSource, inspectPhoto);
    const [slow, setSlow] = useState(false);
    const checking = Boolean(photoSource && !image);
    useEffect(() => {
        setSlow(false);
        if (!checking) return;
        const timer = setTimeout(() => setSlow(true), 8000);
        return () => clearTimeout(timer);
    }, [checking, photoSource, format]);
    const sound = useCheck(take || profile?.recordingUrl, inspectVoice);
    const buffer = sound?.value?.buffer;
    const duration = buffer?.duration ?? 0;
    const [range, setRange] = useState<{ buffer: AudioBuffer; start: number; end: number }>();
    const start = buffer && range?.buffer === buffer ? range.start : 0;
    const end = buffer && range?.buffer === buffer ? range.end : (sound?.value?.suggested ?? 0);
    const [clip, setClip] = useState<{
        buffer: AudioBuffer;
        start: number;
        end: number;
        file?: File;
        error?: string;
    }>();
    useEffect(() => {
        if (!buffer) return;
        const timer = setTimeout(() => {
            try {
                setClip({ buffer, start, end, file: voiceClip(buffer, start, end) });
            } catch (e) {
                setClip({
                    buffer,
                    start,
                    end,
                    error: e instanceof Error ? e.message : 'Select a clear recording.',
                });
            }
        }, 160);
        return () => clearTimeout(timer);
    }, [buffer, start, end]);
    const current =
        clip && clip.buffer === buffer && clip.start === start && clip.end === end ? clip : undefined;
    const [heard, setHeard] = useState<File>();
    const playing = current?.file;
    const listened = Boolean(playing && heard === playing);
    const voiceUrl = usePreview(playing),
        photoUrl = usePreview(image?.value?.file ?? (photo && !isHeicPhoto(photo) ? photo : undefined));
    const changePhoto = Boolean(photo || image?.value?.adjusted);
    const changeAudio = Boolean(take || sound?.value?.convert || start !== 0 || end !== duration);
    const changed = changePhoto || changeAudio;
    const ready = Boolean(image?.value && playing);
    const fields = (
        <div className="space-y-5">
            <div className="flex flex-col gap-4 sm:flex-row">
                {(photoUrl || (!photo && profile?.portraitUrl)) && (
                    <img
                        className="h-40 w-32 rounded-xl bg-black/30 object-contain"
                        src={photoUrl || profile?.portraitUrl}
                        alt="Selected presenter portrait"
                    />
                )}
                <div className="min-w-0 flex-1 space-y-2">
                    <label className="block font-semibold">
                        1. {profile ? 'Change photo' : 'Choose a photo'}
                        <input
                            className="mt-2 block w-full text-sm"
                            type="file"
                            accept={PHOTO_ACCEPT}
                            onChange={(e) => setPhoto(e.target.files?.[0])}
                        />
                    </label>
                    <p className="text-sm text-muted-foreground">
                        One person, chest up. Face the lens with your mouth relaxed and both eyes
                        visible. You can use HEIC, HEIF, JPEG, PNG or WebP up to 16 MB. iPhone photos in
                        HEIC or HEIF are converted to JPEG on this device.
                    </p>
                    <label className="block text-sm">
                        Video shape
                        <select
                            className="ml-2 rounded-lg border border-border bg-background p-2"
                            value={format}
                            onChange={(e) => setFormat(e.target.value)}
                        >
                            <option value="">Automatic</option>
                            <option value="VERTICAL">Vertical · 9:16</option>
                            <option value="LANDSCAPE">Landscape · 16:9</option>
                            <option value="SQUARE">Square · 1:1</option>
                        </select>
                    </label>
                    <p role="status" className={image?.error ? 'text-sm text-amber-400' : 'text-sm'}>
                        {image?.error ||
                            (image?.value
                                ? 'One face detected. Check the ' +
                                  image.value.format.toLowerCase() +
                                  ' framing and eye contact.'
                                : photoSource
                                  ? slow
                                      ? 'The face checker can take a few minutes to load the first time. Keep this page open. It retries once if interrupted.'
                                      : 'Checking your photo on this device…'
                                  : '')}
                    </p>
                    {(image?.error?.startsWith('Photo check unavailable') ||
                        image?.error?.startsWith('Could not load')) && (
                        <button
                            type="button"
                            className="text-sm font-medium underline"
                            onClick={image.retry}
                        >
                            Retry photo check
                        </button>
                    )}
                </div>
            </div>
            <div className="space-y-3 border-t border-border pt-5">
                <label className="block font-semibold">
                    2. {profile ? 'Review your voice' : 'Choose a voice recording'}
                    <input
                        className="mt-2 block w-full text-sm"
                        type="file"
                        accept="audio/*"
                        onChange={(e) => setTake(e.target.files?.[0])}
                    />
                </label>
                <p className="text-sm text-muted-foreground">
                    Use clear speech without music or other voices. Choose up to 30 seconds from a file
                    under 15 MiB.
                </p>
                {profile?.recordingUrl && (
                    <details>
                        <summary className="cursor-pointer text-sm">
                            Listen to the saved recording
                        </summary>
                        <audio
                            className="mt-2 w-full"
                            controls
                            preload="none"
                            aria-label="Play your original voice recording"
                            src={profile.recordingUrl}
                        />
                    </details>
                )}
                {buffer && (
                    <div className="space-y-3">
                        <div className="flex flex-wrap items-end gap-3 text-sm">
                            {(['start', 'end'] as const).map((key) => (
                                <label key={key}>
                                    {key === 'start' ? 'Start' : 'End'} (sec)
                                    <input
                                        className="mt-1 block w-24 rounded-lg border border-border bg-background p-2"
                                        type="number"
                                        step="any"
                                        min={0}
                                        max={duration}
                                        value={key === 'start' ? start : end}
                                        onChange={(e) =>
                                            setRange({
                                                buffer,
                                                start,
                                                end,
                                                [key]: Number(e.target.value),
                                            })
                                        }
                                    />
                                </label>
                            ))}
                            <span className="pb-2">
                                {Math.max(0, end - start).toFixed(1)} of {duration.toFixed(1)} seconds
                            </span>
                        </div>
                        {duration > 30 && (
                            <p className="text-sm">
                                We suggested a quiet cut. Adjust the end if it cuts off a word.
                            </p>
                        )}
                        {playing && voiceUrl && (
                            <audio
                                key={voiceUrl}
                                className="w-full"
                                controls
                                preload="metadata"
                                aria-label="Preview selected speech"
                                src={voiceUrl}
                                onEnded={() => setHeard(playing)}
                            />
                        )}
                        {playing && (
                            <p className="text-sm text-muted-foreground">
                                {listened
                                    ? 'Preview finished. Confirm the words and sound before saving.'
                                    : 'Play the selected audio through to the end before saving.'}
                            </p>
                        )}
                    </div>
                )}
                {(sound?.error || current?.error) && (
                    <p role="alert" className="text-sm text-amber-400">
                        {sound?.error || current?.error}
                    </p>
                )}
                {!sound && (take || profile?.recordingUrl) && (
                    <p role="status">Reading your recording…</p>
                )}
                {profile && changed && (
                    <p className="text-sm text-muted-foreground">
                        Saving updates your presenter for future work. Existing files stay in your
                        project.
                    </p>
                )}
            </div>
        </div>
    );
    return {
        fields,
        ready,
        listened,
        changed,
        changePhoto,
        changeAudio,
        portrait: image?.value?.file,
        format: image?.value?.format,
        recording: playing,
    };
}
