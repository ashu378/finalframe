import Link from 'next/link';
import { FormatExport } from '../format-export';
import styles from '../performances.module.css';

export const metadata = { title: 'Coffee tasting · Final Frame' };

export default function CoffeeTastingPage() {
    return (
        <main className={styles.gallery}>
            <nav>
                <Link href="/studio">← Studio</Link>
                <Link href="/studio/review-take">Review your own video</Link>
            </nav>
            <header>
                <h1>Coffee tasting</h1>
                <p>AI-generated scene · 20 seconds · Sound on</p>
            </header>
            <section className={styles.screen} aria-label="Coffee tasting">
                <video
                    controls
                    playsInline
                    preload="metadata"
                    poster="/performances/posters/coffee-tasting.jpg"
                    src="/performances/films/coffee-tasting.mp4"
                    aria-label="A barista tastes an espresso"
                >
                    <track
                        kind="captions"
                        srcLang="en"
                        label="English"
                        src="/performances/captions/coffee-tasting.vtt"
                    />
                </video>
                <div className={styles.notes}>
                    <a
                        download="Final-Frame-Coffee-Tasting.mp4"
                        className={styles.download}
                        href="/performances/exports/coffee-tasting-wide.mp4"
                    >
                        Download MP4 with sound
                    </a>
                    <p>Widescreen · 1280 × 720</p>
                    <FormatExport slug="coffee-tasting" />
                </div>
            </section>
        </main>
    );
}
