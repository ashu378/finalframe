import { PerformanceGallery } from './performance-gallery';
import performances from './performances.json';
import pendingReview from '../../../scripts/performances/remasters/review-queue.json';
import revised from '../../../scripts/performances/remasters/catalog.json';

export const metadata = {
    title: 'Film gallery · Final Frame',
    description:
        'Watch short films, performances and production tutorials with sound, or animate a portrait with your own voice.',
};

export default async function Page({
    searchParams,
}: {
    searchParams: Promise<{ film?: string }>;
}) {
    const { film } = await searchParams;
    const publicFilms = performances.filter((item) =>
        !pendingReview.includes(item.id) || Object.prototype.hasOwnProperty.call(revised, item.id),
    );
    return <PerformanceGallery films={publicFilms} initialId={film} />;
}
