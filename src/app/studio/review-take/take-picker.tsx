'use client';

import { useEffect, useRef, useState } from 'react';
import styles from '../performances.module.css';
import { FormatExport } from '../format-export';

export function TakePicker() {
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
                filename:
                    take.file.name.replace(/\.mp4$/i, '') +
                    '-' +
                    timestamp +
                    's.png',
            });
        } catch {
            if (video === videoRef.current)
                setError(
                    'Could not capture this frame. Pause on a visible frame and try again.',
                );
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
            <label className={styles.picker}>
                Select an MP4
                <input
                    type="file"
                    accept=".mp4,video/mp4"
                    onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        if (!file) return;
                        setPlayable(false);
                        setFrame(null);
                        setSlow(false);
                        setError('');
                        setTake({ file, url: URL.createObjectURL(file) });
                    }}
                />
            </label>
            {take && (
                <section className={styles.screen} aria-label="Selected video">
                    <video
                        ref={videoRef}
                        key={take.url}
                        controls
                        playsInline
                        preload="metadata"
                        src={take.url}
                        onLoadedData={(event) => {
                            if (event.currentTarget.videoWidth > 0)
                                setPlayable(true);
                            else setError('Choose an MP4 with a video track.');
                        }}
                        onRateChange={(event) =>
                            setSlow(event.currentTarget.playbackRate === 0.5)
                        }
                        onError={() => {
                            setPlayable(false);
                            setError(
                                'This browser could not play this file. Choose a playable MP4.',
                            );
                        }}
                    />
                    <div className={styles.notes}>
                        <h2 className={styles.takeName}>{take.file.name}</h2>
                        {error && <p role="alert">{error}</p>}
                        {playable && (
                            <details open>
                                <summary>Inspect a shot</summary>
                                <p>
                                    For dialogue, replay a phrase with sound.
                                    Watch the lips meet on “m” or “p,” then open
                                    on the vowel. At normal speed, listen for
                                    the word the speaker emphasizes and watch
                                    how their expression responds.
                                </p>
                                <button
                                    type="button"
                                    aria-pressed={slow}
                                    onClick={() => {
                                        const video = videoRef.current;
                                        if (video)
                                            video.playbackRate =
                                                video.playbackRate === 0.5
                                                    ? 1
                                                    : 0.5;
                                    }}
                                >
                                    Half-speed playback
                                </button>
                                <button
                                    type="button"
                                    onClick={async () => {
                                        const video = videoRef.current;
                                        if (!video) return;
                                        video.currentTime = Math.max(
                                            0,
                                            video.currentTime - 2,
                                        );
                                        try {
                                            await video.play();
                                        } catch {
                                            if (video === videoRef.current)
                                                setError(
                                                    'Press play to replay this moment.',
                                                );
                                        }
                                    }}
                                >
                                    Replay last 2 seconds
                                </button>
                                <button type="button" onClick={captureFrame}>
                                    Capture current frame
                                </button>
                                {frame && (
                                    <a
                                        href={frame.url}
                                        download={frame.filename}
                                    >
                                        Download captured frame (PNG)
                                    </a>
                                )}
                            </details>
                        )}
                        {playable && (
                            <FormatExport
                                key={take.url}
                                slug={
                                    take.file.name.replace(/\.mp4$/i, '') ||
                                    'take'
                                }
                                sourceFile={take.file}
                            />
                        )}
                    </div>
                </section>
            )}
        </>
    );
}
