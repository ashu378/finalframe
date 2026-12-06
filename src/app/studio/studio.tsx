'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
    films,
    formats,
    type Film,
    type FilmFormat,
} from '@/lib/short-films/catalog';
import styles from './studio.module.css';
import published from './published.json';
import { PhotoPicker, type StockPhoto } from './photo-picker';

export function FilmStudio() {
    const [film, setFilm] = useState(films[0]),
        [title, setTitle] = useState(film.title),
        [format, setFormat] = useState<FilmFormat>(film.format);
    const [photos, setPhotos] = useState<Record<number, StockPhoto>>({});
    const [captions, setCaptions] = useState<string[]>([]);
    const [music, setMusic] = useState(false),
        [voice, setVoice] = useState<File | null>(null),
        [portrait, setPortrait] = useState<File | null>(null);
    const [status, setStatus] = useState(''),
        [percent, setPercent] = useState<number | null>(null),
        [result, setResult] = useState<File | null>(null),
        [url, setUrl] = useState('');
    const controller = useRef<AbortController | null>(null),
        [canShare, setCanShare] = useState(false);
    const available = (published as string[]).includes(film.id),
        finished = available ? '/studio/films/' + film.id + '.mp4' : '';
    useEffect(() => {
        const initial = films.find(
            (f) => f.id === new URLSearchParams(location.search).get('film'),
        );
        if (initial) {
            setFilm(initial);
            setTitle(initial.title);
            setFormat(initial.format);
        }
        return () => controller.current?.abort();
    }, []);
    useEffect(() => {
        if (!result) {
            setUrl('');
            setCanShare(false);
            return;
        }
        const objectUrl = URL.createObjectURL(result);
        setUrl(objectUrl);
        setCanShare(!!navigator.canShare?.({ files: [result] }));
        return () => URL.revokeObjectURL(objectUrl);
    }, [result]);
    function select(f: Film) {
        const address = new URL(location.href);
        address.searchParams.set('film', f.id);
        history.replaceState(null, '', address);
        setCaptions([]);
        setPhotos({});
        setFilm(f);
        setTitle(f.title);
        setFormat(f.format);
        setStatus('');
        setResult(null);
        setPortrait(null);
        setVoice(null);
        setMusic(false);
    }
    function fileInput(file: File | undefined, kind: 'image' | 'audio') {
        if (file && file.size > 24 * 1024 * 1024) {
            setStatus('Choose a file under 24 MB.');
            return;
        }
        if (kind === 'image') setPortrait(file || null);
        else setVoice(file || null);
        setResult(null);
        setStatus('');
    }
    async function render() {
        if (controller.current) return;
        const active = new AbortController();
        controller.current = active;
        setPercent(0);
        setStatus('Preparing picture and sound…');
        setResult(null);
        try {
            const { exportShort } = await import('@/lib/short-films/export');
            const directed = {
                ...film,
                shots: film.shots.map((shot, i) => [
                    captions[i]?.trim() || shot[0],
                    shot[1],
                    photos[i]
                        ? '/api/studio-photos?id=' + photos[i].id
                        : shot[2],
                ]),
            };
            const file = await exportShort(
                directed,
                title.trim() || film.title,
                format,
                music,
                portrait,
                voice,
                active.signal,
                (value) => {
                    setPercent(value);
                    setStatus('Rendering your film…');
                },
            );
            setResult(file);
            setStatus('Your MP4 is ready.');
        } catch (e) {
            setStatus(
                active.signal.aborted
                    ? 'Export cancelled.'
                    : e instanceof Error
                      ? e.message
                      : 'The export could not finish.',
            );
        } finally {
            controller.current = null;
            setPercent(null);
        }
    }
    return (
        <main id="main-content" className={styles.main}>
            <nav>
                <Link href="/">Final Frame</Link>
                <Link href="/studio/create-performance">Create a speaking character ↗</Link>
            </nav>
            <header>
                <h1>Photo and graphics editor</h1>
                <p>Edit photographs, titles and sound. For a speaking character, open the speaking studio.</p>
            </header>
            <div className={styles.workbench}>
                <section className={styles.stage} aria-label="Film preview">
                    {url || finished ? (
                        <video
                            key={url || finished}
                            controls
                            playsInline
                            preload="metadata"
                            poster={film.poster}
                            src={url || finished}
                        />
                    ) : (
                        <img src={film.poster} alt={film.title + ' artwork'} />
                    )}
                    <div>
                        <span>{film.category}</span>
                        <span>{film.seconds} sec · MP4</span>
                    </div>
                </section>
                <section className={styles.editor} aria-label="Film settings">
                    <fieldset disabled={percent !== null} key={film.id}>
                        <label>
                            Film title
                            <input
                                value={title}
                                maxLength={70}
                                onChange={(e) => {
                                    setTitle(e.target.value);
                                    setResult(null);
                                }}
                            />
                        </label>
                        <label>
                            Export format
                            <select
                                value={format}
                                onChange={(e) => {
                                    setFormat(e.target.value as FilmFormat);
                                    setResult(null);
                                }}
                            >
                                {Object.entries(formats).map(([key, f]) => (
                                    <option key={key} value={key}>
                                        {f.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {film.voice && (
                            <label>
                                Soundtrack
                                <select
                                    value={music ? 'music' : 'both'}
                                    onChange={(e) => {
                                        setMusic(e.target.value === 'music');
                                        setResult(null);
                                    }}
                                >
                                    <option value="both">
                                        Narration and music
                                    </option>
                                    <option value="music">Music only</option>
                                </select>
                            </label>
                        )}
                        <PhotoPicker
                            selected={photos}
                            onSelect={(scene, photo) => {
                                const next = { ...photos };
                                if (photo) next[scene] = photo;
                                else delete next[scene];
                                setPhotos(next);
                                setResult(null);
                            }}
                        />
                        <details>
                            <summary>Edit on-screen words</summary>
                            {film.shots.slice(1).map((shot, index) => (
                                <label key={index}>
                                    Scene {index + 2}
                                    <input
                                        maxLength={70}
                                        value={captions[index + 1] ?? shot[0]}
                                        onChange={(e) => {
                                            const next = captions.slice();
                                            next[index + 1] = e.target.value;
                                            setCaptions(next);
                                            setResult(null);
                                        }}
                                    />
                                </label>
                            ))}
                        </details>
                        <details>
                            <summary>Use my portrait or recorded voice</summary>
                            <p>
                                These files stay in this browser. A portrait
                                export pairs your still image with the
                                soundtrack. Your recorded take replaces the demo
                                narration.
                            </p>
                            <label>
                                Portrait
                                <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    onChange={(e) =>
                                        fileInput(e.target.files?.[0], 'image')
                                    }
                                />
                            </label>
                            <label>
                                Recorded script · up to {film.seconds}s
                                <input
                                    type="file"
                                    accept="audio/*"
                                    onChange={(e) =>
                                        fileInput(e.target.files?.[0], 'audio')
                                    }
                                />
                            </label>
                            <Link href="/dashboard/presenter">
                                Set up a reusable workspace presenter ↗
                            </Link>
                        </details>
                        <button
                            type="button"
                            onClick={render}
                            className={styles.primary}
                        >
                            Export MP4
                        </button>
                    </fieldset>
                    {percent !== null && (
                        <>
                            <progress value={percent} max={100} />
                            <button onClick={() => controller.current?.abort()}>
                                Cancel export
                            </button>
                        </>
                    )}
                    <p role="status" aria-live="polite">
                        {status}
                    </p>
                    {(url || finished) && (
                        <div className={styles.actions}>
                            <a
                                href={url || finished}
                                download={result?.name || film.id + '.mp4'}
                            >
                                {url ? 'Download your MP4' : 'Download example'}
                            </a>
                            {canShare && result && (
                                <button
                                    onClick={async () => {
                                        try {
                                            await navigator.share({
                                                files: [result],
                                                title,
                                            });
                                        } catch (e) {
                                            if (
                                                !(
                                                    e instanceof Error &&
                                                    e.name === 'AbortError'
                                                )
                                            )
                                                setStatus(
                                                    'Sharing is unavailable. Download the MP4 instead.',
                                                );
                                        }
                                    }}
                                >
                                    Share video
                                </button>
                            )}
                        </div>
                    )}
                </section>
            </div>
            {film.shots.every((shot) => shot[2].endsWith('.webp')) && (
                <section aria-label="Production stills">
                    <h2>Production stills</h2>
                    <div className={styles.stills}>
                        {film.shots.map(([label, , src]) => (
                            <a key={src} href={src} download>
                                <img src={src} alt={label} />
                                <span>{label} ↓</span>
                            </a>
                        ))}
                    </div>
                </section>
            )}
            <section aria-label="Film library">
                <h2>Choose a film</h2>
                <div className={styles.library}>
                    {films.map((f) => (
                        <button
                            key={f.id}
                            data-film={f.id}
                            aria-pressed={f.id === film.id}
                            disabled={percent !== null}
                            onClick={() => select(f)}
                        >
                            <img src={f.poster} alt="" loading="lazy" />
                            <strong>{f.title}</strong>
                            <span>
                                {f.category} · {f.seconds}s
                            </span>
                        </button>
                    ))}
                </div>
            </section>
        </main>
    );
}
