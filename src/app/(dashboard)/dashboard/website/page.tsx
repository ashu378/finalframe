import { notFound } from 'next/navigation';
import { requireAuth } from '@/lib/guards';
import { getStudioContext, getProjectById } from '@/lib/project/actions';
import { getProjectAssets } from '@/lib/assets/actions';
import { FILM_FOLDER } from '@/lib/website/draft';
import { WebsiteFilmEditor } from '@/components/website/website-film-editor';

export const metadata = { title: 'Website to video' };
export default async function WebsitePage({
    searchParams,
}: {
    searchParams: Promise<{ project?: string }>;
}) {
    await requireAuth();
    const { project } = await searchParams;
    const [studio, saved, assets] = await Promise.all([
        getStudioContext(),
        project ? getProjectById(project) : null,
        project ? getProjectAssets(project, FILM_FOLDER) : [],
    ]);
    if (project && !saved?.project) notFound();
    const versions = assets
        .filter((a) => a.mime_type === 'application/json')
        .map((a) => ({ id: a.id, label: a.created_at, url: a.url }));
    return (
        <main className="mx-auto max-w-5xl space-y-6 py-6">
            <h1 className="ff-display text-4xl font-semibold">
                Website to video
            </h1>
            <WebsiteFilmEditor
                project={project}
                studio={studio.studioId}
                versions={versions}
            />
        </main>
    );
}
