import Link from 'next/link';
import styles from '../performances.module.css';
import film from './launch.module.css';

export const metadata = {
    title: 'The Rim Study · Final Frame launch film',
    description:
        'Watch a fictional potter introduce Final Frame in a one-minute launch film.',
};

const cuts = [
    {
        id: 'the-rim-study',
        name: 'Launch film',
        format: '60 seconds · Widescreen',
        width: 1280,
        height: 720,
    },
    {
        id: 'the-rim-study-vertical',
        name: 'Social cut',
        format: '30 seconds · Vertical',
        width: 720,
        height: 1280,
    },
];

export default function LaunchFilmPage() {
    return (
        <main className={styles.gallery}>
            <nav>
                <Link href="/studio">Final Frame Studio</Link>
                <Link href="/studio/create-performance">
                    Create a presenter ↗
                </Link>
            </nav>
            <header>
                <h1>The Rim Study</h1>
                <p>
                    A potter introduces her work, then a narrator shows how to make the film in Final Frame.
                </p>
            </header>
            {cuts.map(({ id, name, format, width, height }) => (
                <section className={film.cut} key={id} aria-label={name}>
                    <video
                        controls
                        playsInline
                        preload="metadata"
                        width={width}
                        height={height}
                        className={width > height ? film.wide : film.vertical}
                        aria-label={name}
                        poster={'/performances/launch/' + id + '.jpg'}
                        src={'/performances/launch/' + id + '.mp4'}
                    >
                        <track
                            kind="captions"
                            srcLang="en"
                            label="English"
                            src={'/performances/launch/' + id + '.vtt'}
                        />
                    </video>
                    <div className={film.description}>
                        <div>
                            <h2>{name}</h2>
                            <p>{format} · Sound on</p>
                        </div>
                        <a
                            className={styles.download}
                            href={'/performances/launch/' + id + '.mp4'}
                            download
                        >
                            Download MP4
                        </a>
                    </div>
                </section>
            ))}
            <footer>
                <p>
                    The potter and her dialogue were generated together with LTX-2.3.
                    Kokoro voices the walkthrough. Pottery filmed by AP Vibes.{' '}
                    <a href="https://www.pexels.com/video/a-person-is-making-a-pottery-wheel-27927244/">
                        Footage credit
                    </a>
                </p>
            </footer>
        </main>
    );
}
