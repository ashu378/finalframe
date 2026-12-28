import Link from 'next/link';
import styles from '../performances.module.css';
import { AutoEdit } from './auto-edit';
import { TakePicker } from './take-picker';

export const metadata = { title: 'Edit a video · Final Frame' };

export default async function ReviewTakePage({
    searchParams,
}: {
    searchParams: Promise<{ asset?: string | string[]; clips?: string }>;
}) {
    const { asset, clips } = await searchParams;
    const id = typeof asset === 'string' ? asset : undefined;
    const saved =
        typeof clips === 'string' && /^[a-z0-9]{20,40}(,[a-z0-9]{20,40}){0,31}$/.test(clips)
            ? clips
            : '';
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
            {!id && <AutoEdit key={saved} saved={saved} />}
            {!id && <h2 className="text-xl font-semibold">Edit one clip</h2>}
            <TakePicker key={id} assetId={id} />
        </main>
    );
}
