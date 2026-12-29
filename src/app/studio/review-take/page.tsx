import Link from 'next/link';
import styles from '../performances.module.css';
import { AutoEdit } from './auto-edit';
import layout from './auto-edit.module.css';
import { TakePicker } from './take-picker';

export const metadata = { title: 'Edit a video · Final Frame' };

export default async function ReviewTakePage({
    searchParams,
}: {
    searchParams: Promise<{ asset?: string | string[]; clips?: string; demo?: string }>;
}) {
    const { asset, clips, demo } = await searchParams;
    const id = typeof asset === 'string' ? asset : undefined;
    const saved =
        typeof clips === 'string' && /^[a-z0-9]{20,40}(,[a-z0-9]{20,40}){0,31}$/.test(clips)
            ? clips
            : '';
    return (
        <main className={styles.gallery + ' ' + layout.hub}>
            <nav>
                <Link href="/studio">← Final Frame</Link>
                <div className="flex items-center gap-4 text-sm">
                    <Link href="/studio/editor" className={layout.tour}>
                        Manual editor
                    </Link>
                    <Link href="/studio/tour" className={layout.tour}>
                        Take a tour
                    </Link>
                    <Link href="/dashboard/assets">Your media</Link>
                </div>
            </nav>
            <header>
                <h1>Edit a video</h1>
                <p>
                    {id
                        ? 'Trim, caption and review your shot.'
                        : 'Arrange shots, check the performance and save an MP4 on this device.'}
                </p>
            </header>
            {!id && (
                <AutoEdit key={saved || demo} saved={saved} demo={!saved && demo === 'table-seven'} />
            )}
            {id ? (
                <TakePicker key={id} assetId={id} />
            ) : (
                <details className={layout.advanced}>
                    <summary>Inspect a single clip at half speed or capture a still</summary>
                    <TakePicker />
                </details>
            )}
        </main>
    );
}
