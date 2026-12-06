import { redirect } from 'next/navigation';
import { PerformanceGallery } from './performance-gallery';
import legacyFilms from './published.json';
import performances from './performances.json';

export const metadata = {
    title: 'Speaking films · Final Frame',
    description:
        'Watch and download original short films with synchronized performances, or make one with your own portrait and voice.',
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
