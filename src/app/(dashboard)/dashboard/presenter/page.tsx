import { requireAuth } from '@/lib/guards';
import { getProjectsForUser, getStudioContext } from '@/lib/project/actions';
import { PresenterSetup } from '@/components/production/presenter-setup';

export const maxDuration = 300;

export default async function PresenterPage() {
    await requireAuth();
    const [{ studioId }, projects] = await Promise.all([
        getStudioContext(),
        getProjectsForUser(),
    ]);
    return (
        <main className="mx-auto max-w-2xl space-y-6 py-6">
            <h1 className="ff-display text-4xl font-semibold">My presenter</h1>
            <p className="text-muted-foreground">Check your photo and listen to your voice here. These checks run on your device and use no credits.</p>
            <PresenterSetup
                studioId={studioId}
                projects={(projects.projects || [])
                    .filter((p) => !p.archived_at && !p.deleted_at)
                    .map((p) => ({ id: p.id, name: p.name }))}
            />
        </main>
    );
}
