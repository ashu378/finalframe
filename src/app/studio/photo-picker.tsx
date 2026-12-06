'use client';
import { useEffect, useRef, useState } from 'react';
import styles from './studio.module.css';

export type StockPhoto = {
    id: string;
    title: string;
    creator: string;
    source: string;
    thumbnail: string;
};
export function PhotoPicker({
    onSelect,
    selected,
}: {
    onSelect: (scene: number, photo: StockPhoto | null) => void;
    selected: Record<number, StockPhoto>;
}) {
    const [term, setTerm] = useState(''),
        [scene, setScene] = useState(0),
        [results, setResults] = useState<StockPhoto[]>([]),
        [message, setMessage] = useState('');
    const current = useRef<AbortController | null>(null);
    useEffect(() => () => current.current?.abort(), []);
    async function search() {
        current.current?.abort();
        const req = new AbortController();
        current.current = req;
        setMessage('Searching…');
        setResults([]);
        try {
            const response = await fetch(
                '/api/studio-photos?q=' + encodeURIComponent(term),
                { signal: req.signal },
            );
            const data = await response.json();
            if (!response.ok) throw Error(data.error || 'Search failed.');
            setResults(data.photos);
            setMessage(
                data.photos.length
                    ? 'Choose a photo for the selected scene.'
                    : 'Try a more specific subject.',
            );
        } catch (e) {
            if (!req.signal.aborted)
                setMessage(e instanceof Error ? e.message : 'Search failed.');
        }
    }
    return (
        <details>
            <summary>Find a real photograph</summary>
            <p>
                Search Openverse for CC0 photographs. Check the original source
                before using a photo in a campaign.
            </p>
            <label>
                Scene
                <select
                    value={scene}
                    onChange={(e) => setScene(Number(e.target.value))}
                >
                    {[0, 1, 2].map((i) => (
                        <option key={i} value={i}>
                            Scene {i + 1}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                Photo subject
                <input
                    value={term}
                    maxLength={80}
                    placeholder="e.g. ceramic coffee cup"
                    onChange={(e) => setTerm(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            void search();
                        }
                    }}
                />
            </label>
            <button
                type="button"
                className={styles.photoAction}
                disabled={term.trim().length < 2}
                onClick={search}
            >
                Search photos
            </button>
            <p aria-live="polite">{message}</p>
            <div className={styles.photoGrid}>
                {results.map((r) => (
                    <div key={r.id}>
                        <button
                            type="button"
                            onClick={() => onSelect(scene, r)}
                        >
                            <img
                                src={r.thumbnail}
                                referrerPolicy="no-referrer"
                                alt={r.title}
                            />
                            <span>Use this photo</span>
                        </button>
                        <a href={r.source} target="_blank" rel="noreferrer">
                            {r.creator} · Source ↗
                        </a>
                    </div>
                ))}
            </div>
            {selected[scene] && (
                <p>
                    Scene {scene + 1} uses {selected[scene].title}.{' '}
                    <button type="button" onClick={() => onSelect(scene, null)}>
                        Restore original shot
                    </button>
                </p>
            )}
        </details>
    );
}
