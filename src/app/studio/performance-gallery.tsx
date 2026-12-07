'use client';
import Link from 'next/link';
import { useState } from 'react';
import styles from './performances.module.css';
import { FormatExport } from './format-export';

type Film = {
    id: string;
    title: string;
    category: string;
    script: string;
    credit?: { text: string; source: string; license?: string };
};

export function PerformanceGallery({
    films,
    initialId,
}: {
    films: Film[];
    initialId?: string;
}) {
    const [active, setActive] = useState(
        films.find((film) => film.id === initialId) ?? films[0],
    );
    const [query, setQuery] = useState('');
    const matches = films.filter((film) =>
        (film.title + ' ' + film.category)
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
    );
    function select(film: Film) {
        setActive(film);
        const address = new URL(window.location.href);
        address.searchParams.set('film', film.id);
        history.replaceState(history.state, '', address);
        document.getElementById('screen')?.scrollIntoView({ block: 'start' });
    }
    return (
        <main className={styles.gallery}>
            <nav>
                <Link href="/">Final Frame</Link>
                <Link href="/studio/create-performance">
                    Animate a portrait ↗
                </Link>
            </nav>
            <header>
                <h1>Animated portraits</h1>
                <p>
                    {films.length} {films.length === 1 ? 'film' : 'films'} ·
                    Fictional cast · Sound on
                </p>
            </header>
            <section
                id="screen"
                aria-label="Selected film"
                className={styles.screen}
            >
                <video
                    key={active.id}
                    controls
                    playsInline
                    preload="metadata"
                    poster={'/performances/posters/' + active.id + '.jpg'}
                    src={'/performances/films/' + active.id + '.mp4'}
                    aria-label={active.title}
                >
                    <track
                        kind="captions"
                        srcLang="en"
                        label="English"
                        src={'/performances/captions/' + active.id + '.vtt'}
                    />
                </video>
                <div className={styles.notes}>
                    <p>{active.category} · 20 seconds</p>
                    <h2>{active.title}</h2>
                    <a
                        download
                        href={'/performances/films/' + active.id + '.mp4'}
                        className={styles.download}
                    >
                        Download film ↓
                    </a>
                    <FormatExport
                        key={active.id + '-format'}
                        slug={active.id}
                    />
                    <details key={active.id}>
                        <summary>Read the dialogue</summary>
                        <p>{active.script}</p>
                    </details>
                    {active.credit && (
                        <details key={active.id + '-credits'}>
                            <summary>Footage credit</summary>
                            <p>
                                {active.credit.text}{' '}
                                <a href={active.credit.source}>
                                    Original footage
                                </a>
                                {active.credit.license && (
                                    <>
                                        {' '}
                                        ·{' '}
                                        <a href={active.credit.license}>
                                            License
                                        </a>
                                    </>
                                )}
                            </p>
                        </details>
                    )}
                </div>
            </section>
            <section aria-label="Film library">
                <div className={styles.controls}>
                    <h2>Film library</h2>
                    <input
                        type="search"
                        aria-label="Search titles or genres"
                        placeholder="Search titles or genres"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </div>
                <div className={styles.grid}>
                    {matches.map((film) => (
                        <button
                            type="button"
                            key={film.id}
                            aria-pressed={active.id === film.id}
                            data-film={film.id}
                            onClick={() => select(film)}
                        >
                            <img
                                src={
                                    '/performances/thumbnails/' + film.id + '.jpg'
                                }
                                alt=""
                                loading="lazy"
                                width="180"
                                height="135"
                            />
                            <span>
                                <strong>{film.title}</strong>
                                <small>{film.category}</small>
                            </span>
                        </button>
                    ))}
                </div>
                {matches.length === 0 && <p>No films match this search.</p>}
            </section>
            <footer>
                {films.length === 30 && (
                    <a href="https://github.com/ashu378/finalframe/releases/download/speaking-films-v1/Final-Frame-30-speaking-films.zip">
                        Download all 30 films
                    </a>
                )}
                <Link href="/studio/coffee-tasting">Watch the coffee tasting scene</Link>
                <Link href="/studio/review-take">Review your own video</Link>
                <Link href="/studio/photo-editor">
                    Open the photo and graphics editor
                </Link>
                <Link href="/dashboard">My workspace ↗</Link>
            </footer>
        </main>
    );
}
