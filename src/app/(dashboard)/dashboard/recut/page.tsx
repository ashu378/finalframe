import { requireAuth } from '@/lib/guards';
import { getStudioContext } from '@/lib/project/actions';
import { getProjectAssets } from '@/lib/assets/actions';
import { RecutEditor } from '@/components/footage/recut-editor';
export const maxDuration = 300;
export default async function RecutPage({
    searchParams,
}: {
    searchParams: Promise<{ project?: string }>;
}) {
    await requireAuth();
    const { project } = await searchParams;
    const [studio, assets] = await Promise.all([
        getStudioContext(),
        project ? getProjectAssets(project, '/footage-recuts') : [],
    ]);
    return (
        <main className="mx-auto max-w-3xl space-y-5 py-6">
            <h1 className="ff-display text-4xl font-semibold">
                Edit my video with AI
            </h1>
            <RecutEditor
                studio={studio.studioId}
                project={project}
                history={assets
                    .filter((a) => a.mime_type === 'application/json')
                    .map((a) => ({ id: a.id, label: a.created_at }))}
            />
        </main>
    );
}
