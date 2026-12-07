import { redirect } from 'next/navigation';
import { PerformanceGallery } from './performance-gallery';
import legacyFilms from './published.json';
import performances from './performances.json';

export const metadata = {
    title: 'Animated portraits · Final Frame',
    description:
        'Explore short films made with animated portraits, or animate a portrait with your own voice.',
};

export default async function Page({
    searchParams,
}: {
    searchParams: Promise<{ film?: string }>;
}) {
    const { film } = await searchParams;
    if (film && legacyFilms.includes(film))
        redirect('/studio/photo-editor?film=' + encodeURIComponent(film));
    return <PerformanceGallery films={performances} initialId={film} />;
}
