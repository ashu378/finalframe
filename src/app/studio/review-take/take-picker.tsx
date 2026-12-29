'use client';

import { useEffect, useRef, useState } from 'react';
import styles from '../performances.module.css';
import edit from './local-cut.module.css';
import { LocalCut } from './local-cut';

export function TakePicker({ assetId }: { assetId?: string }) {
    const [loading, setLoading] = useState(Boolean(assetId));
    const [take, setTake] = useState<{ file: File; url: string } | null>(null);
    const [playable, setPlayable] = useState(false);
    const [error, setError] = useState('');
    const videoRef = useRef<HTMLVideoElement>(null);
    const [slow, setSlow] = useState(false);
    const [frame, setFrame] = useState<{
        url: string;
        filename: string;
    } | null>(null);
    useEffect(
        () => () => {
            if (frame) URL.revokeObjectURL(frame.url);
        },
        [frame],
    );

    useEffect(() => {
        if (!assetId) return;
        const controller = new AbortController();
        async function loadVideo(id: string) {
            try {
                if (!/^[a-z0-9]{20,40}$/.test(id)) throw Error();
                const response = await fetch('/api/download/asset/' + id, {
                    signal: controller.signal,
                    cache: 'no-store',
                    redirect: 'error',
                });
                if (
                    !response.ok ||
                    response.headers.get('content-type')?.split(';')[0] !== 'video/mp4'
                )
                    throw Error();
                const filename = response.headers
                    .get('content-disposition')
                    ?.match(/filename="([^"]+)"/i)?.[1];
                const blob = await response.blob();
                if (!blob.size) throw Error();
                if (controller.signal.aborted) return;
                const file = new File([blob], filename || 'Saved video.mp4', { type: 'video/mp4' });
                setTake({ file, url: URL.createObjectURL(file) });
            } catch {
                if (!controller.signal.aborted)
                    setError(
                        'Could not open this saved MP4. Check that you’re signed in, or choose a file from your device.',
                    );
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }
        void loadVideo(assetId);
        return () => controller.abort();
    }, [assetId]);

    async function captureFrame() {
        const video = videoRef.current;
        if (!video || !take || video.readyState < 2 || video.seeking) return;
        video.pause();
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const timestamp = video.currentTime.toFixed(3);
        try {
            const context = canvas.getContext('2d');
            if (!context) throw Error();
            context.drawImage(video, 0, 0);
            const blob = await new Promise<Blob | null>((resolve) =>
                canvas.toBlob(resolve, 'image/png'),
            );
            if (video !== videoRef.current) return;
            if (!blob) throw Error();
            setError('');
            setFrame({
                url: URL.createObjectURL(blob),
                filename: take.file.name.replace(/\.mp4$/i, '') + '-' + timestamp + 's.png',
            });
        } catch {
            if (video === videoRef.current)
                setError('Could not capture this frame. Pause on a visible frame and try again.');
        }
    }
    useEffect(
        () => () => {
            if (take) URL.revokeObjectURL(take.url);
        },
        [take],
    );

    return (
        <>
            <label className={edit.pick} data-loaded={!!take} aria-disabled={loading}>
                {take ? 'Choose a different MP4' : 'Select an MP4'}
                <input
                    aria-label="Select an MP4"
                    type="file"
                    accept=".mp4,video/mp4"
                    disabled={loading}
                    onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        if (!file) return;
                        const details=event.currentTarget.closest('details');
                        if(details) details.open=true;
                        event.currentTarget.value = '';
                        setPlayable(false);
                        setFrame(null);
                        setSlow(false);
                        setError('');
                        setTake({ file, url: URL.createObjectURL(file) });
                    }}
                />
            </label>
            {loading && <p role="status">Opening your saved video…</p>}
            {!take && error && <p role="alert">{error}</p>}
            {take && (
                <section className={`${styles.screen} ${edit.screen}`} aria-label="Selected video">
                    <video
                        ref={videoRef}
                        key={take.url}
                        controls
                        playsInline
                        preload="auto"
                        src={take.url}
                        onLoadedData={(event) => {
                            if (
                                event.currentTarget.videoWidth > 0 &&
                                Number.isFinite(event.currentTarget.duration) &&
                                event.currentTarget.duration > 0
                            )
                                setPlayable(true);
                            else setError('Choose an MP4 with a video track.');
                        }}
                        onRateChange={(event) => setSlow(event.currentTarget.playbackRate === 0.5)}
                        onError={() => {
                            setPlayable(false);
                            setError(
                                'This browser could not play this file. Choose a playable MP4.',
                            );
                        }}
                    />
                    <div className={`${styles.notes} ${edit.settings}`}>
                        <h2 className={styles.takeName}>{take.file.name}</h2>
                        {error && <p role="alert">{error}</p>}
                        {playable && <LocalCut key={take.url} file={take.file} video={videoRef} />}
                        {playable && (
                            <details>
                                <summary>Inspect a shot</summary>
                                <p>
                                    For dialogue, replay a phrase with sound. Watch the lips meet on
                                    “m” or “p,” then open on the vowel. At normal speed, listen for
                                    the word the speaker emphasizes and watch how their expression
                                    responds.
                                </p>
                                <button
                                    type="button"
                                    aria-pressed={slow}
                                    onClick={() => {
                                        const video = videoRef.current;
                                        if (video)
                                            video.playbackRate =
                                                video.playbackRate === 0.5 ? 1 : 0.5;
                                    }}
                                >
                                    Half-speed playback
                                </button>
                                <button
                                    type="button"
                                    onClick={async () => {
                                        const video = videoRef.current;
                                        if (!video) return;
                                        video.currentTime = Math.max(0, video.currentTime - 2);
                                        try {
                                            await video.play();
                                        } catch {
                                            if (video === videoRef.current)
                                                setError('Press play to replay this moment.');
                                        }
                                    }}
                                >
                                    Replay last 2 seconds
                                </button>
                                <button type="button" onClick={captureFrame}>
                                    Capture current frame
                                </button>
                                {frame && (
                                    <a href={frame.url} download={frame.filename}>
                                        Download captured frame (PNG)
                                    </a>
                                )}
                            </details>
                        )}
                    </div>
                </section>
            )}
        </>
    );
}
