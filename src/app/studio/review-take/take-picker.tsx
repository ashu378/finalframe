'use client';

import { useEffect, useState } from 'react';
import styles from '../performances.module.css';
import { FormatExport } from '../format-export';

export function TakePicker() {
    const [take, setTake] = useState<{ file: File; url: string } | null>(null);
    const [playable, setPlayable] = useState(false);
    const [error, setError] = useState('');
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
                        setError('');
                        setTake({ file, url: URL.createObjectURL(file) });
                    }}
                />
            </label>
            {take && (
                <section className={styles.screen} aria-label="Selected video">
                    <video
                        key={take.url}
                        controls
                        playsInline
                        preload="metadata"
                        src={take.url}
                        onLoadedMetadata={(event) => {
                            if (event.currentTarget.videoWidth > 0)
                                setPlayable(true);
                            else setError('Choose an MP4 with a video track.');
                        }}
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
