import Link from 'next/link';
import styles from '../performances.module.css';
import { TakePicker } from './take-picker';

export const metadata = { title: 'Review a video · Final Frame' };

export default function ReviewTakePage() {
    return (
        <main className={styles.gallery}>
            <nav>
                <Link href="/studio">← Studio</Link>
            </nav>
            <header>
                <h1>Review a video</h1>
                <p>
                    Play your MP4 with its original sound and export it for a
                    platform. Your file stays on this device.
                </p>
            </header>
            <TakePicker />
        </main>
    );
}
