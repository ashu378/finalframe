import Link from 'next/link';
import styles from '../performances.module.css';
import { TakePicker } from './take-picker';

export const metadata = { title: 'Edit a video · Final Frame' };

export default async function ReviewTakePage({
    searchParams,
}: {
    searchParams: Promise<{ asset?: string | string[] }>;
}) {
    const { asset } = await searchParams;
    const id = typeof asset === 'string' ? asset : undefined;
    return (
        <main className={styles.gallery}>
            <nav>
                <Link href="/studio">← Studio</Link>
                <Link href="/dashboard/assets">Your media</Link>
            </nav>
            <header>
                <h1>Edit a video</h1>
                <p>
                    Trim a clip, add captions and export with the original sound. Edits stay on your
                    device and use zero AI credits.
                </p>
            </header>
            <TakePicker key={id} assetId={id} />
        </main>
    );
}
