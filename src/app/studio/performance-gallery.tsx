'use client';
import Link from 'next/link';
import { useState } from 'react';
import styles from './performances.module.css';
import remasters from '../../../scripts/performances/remasters/catalog.json';
import { FormatExport } from './format-export';

type Film = {
    id: string;
    title: string;
    category: string;
    script: string;
    credit?: { text: string; source: string; license?: string };
};

type Remaster = {
    seconds: number;
    revision: string;
    category: string;
    transcript: string;
    credits: Array<{ text: string; source?: string }>;
};
const revised = remasters as Record<string, Remaster>;
function asset(id: string, kind: 'films' | 'posters' | 'captions' | 'thumbnails') {
    const extension = kind === 'films' ? 'mp4' : kind === 'captions' ? 'vtt' : 'jpg';
    const cut = revised[id];
    return cut
        ? `/performances/remasters/${id}/${cut.revision}/${kind}.${extension}`
        : `/performances/${kind}/${id}.${extension}`;
}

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
    const cut = revised[active.id];
    const matches = films.filter((film) =>
        (film.title + ' ' + (revised[film.id]?.category ?? film.category))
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
                <h1>Film gallery</h1>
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
                    poster={asset(active.id, 'posters')}
                    src={asset(active.id, 'films')}
                    aria-label={active.title}
                >
                    <track
                        kind="captions"
                        srcLang="en"
                        label="English"
                        src={asset(active.id, 'captions')}
                    />
                </video>
                <div className={styles.notes}>
                    <p>{cut?.category ?? active.category} · {cut?.seconds ?? 20} seconds</p>
                    <h2>{active.title}</h2>
                    <a
                        download
                        href={asset(active.id, 'films')}
                        className={styles.download}
                    >
                        Download film ↓
                    </a>
                    <FormatExport
                        key={active.id + '-format'}
                        slug={active.id}
                        sourceUrl={asset(active.id, 'films')}
                    />
                    <details key={active.id}>
                        <summary>Read the dialogue</summary>
                        <p>{cut?.transcript ?? active.script}</p>
                    </details>
                    {cut && cut.credits.length > 0 && (
                        <details key={active.id + '-remaster-credits'}>
                            <summary>Production credits</summary>
                            {cut.credits.map((credit) => (
                                <p key={credit.text}>{credit.source ? <a href={credit.source}>{credit.text}</a> : credit.text}</p>
                            ))}
                        </details>
                    )}
                    {!cut && active.credit && (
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
                                    asset(film.id, 'thumbnails')
                                }
                                alt=""
                                loading="lazy"
                                width="180"
                                height="135"
                            />
                            <span>
                                <strong>{film.title}</strong>
                                <small>{revised[film.id]?.category ?? film.category}</small>
                            </span>
                        </button>
                    ))}
                </div>
                {matches.length === 0 && <p>No films match this search.</p>}
            </section>
            <footer>
                {films.length === 30 && (
                    <a href="https://github.com/ashu378/finalframe/releases/download/speaking-films-v1/Final-Frame-30-speaking-films.zip">
                        Download the original 30-film collection
                    </a>
                )}
                <Link href="/studio/launch">Watch the Final Frame launch film</Link>
                <Link href="/studio/review-take">Review your own video</Link>
                <Link href="/studio/photo-editor">
                    Open the photo and graphics editor
                </Link>
                <Link href="/dashboard">My workspace ↗</Link>
            </footer>
        </main>
    );
}
