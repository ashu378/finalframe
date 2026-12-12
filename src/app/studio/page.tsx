import { PerformanceGallery } from './performance-gallery';
import performances from './performances.json';
import { showcaseItems } from '@/content/marketing';

export const metadata = {
    title: 'Film gallery · Final Frame',
    description:
        'Watch Table Seven with dialogue, English captions and production credits.',
};

export default async function Page({
    searchParams,
}: {
    searchParams: Promise<{ film?: string }>;
}) {
    const { film } = await searchParams;
    const publicFilms = performances.filter(item => showcaseItems.some(f => f.id === item.id));
    // Preserve shared review URLs without promoting drafts to the gallery.
    const draft = film && !publicFilms.some(f => f.id === film)
        ? performances.find(f => f.id === film) : undefined;
    return <PerformanceGallery films={draft ? [draft] : publicFilms} initialId={film} draft={!!draft} />;
}
