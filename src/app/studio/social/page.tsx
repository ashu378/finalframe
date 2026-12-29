import Link from 'next/link';
import { SocialDesk } from './social-desk';
import s from './social.module.css';

export const metadata = { title: 'Social studio · Final Frame' };
export default function SocialPage() {
    return (
        <main className={s.page}>
            <nav>
                <Link href="/dashboard">← Final Frame</Link>
                <Link href="/studio/review-take">Edit video ↗</Link>
            </nav>
            <header>
                <h1>Social studio</h1>
                <p>Plan a post here. Connect a channel when you’re ready to schedule it.</p>
            </header>
            <SocialDesk />
        </main>
    );
}
