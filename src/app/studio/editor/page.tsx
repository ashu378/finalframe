import { Editor } from './editor';
export const metadata = { title: 'Video editor · Final Frame' };
export default async function Page({
    searchParams,
}: {
    searchParams: Promise<{ view?: string; demo?: string; clips?: string; local?: string }>;
}) {
    const { view, demo, clips, local } = await searchParams;
    return (
        <Editor
            scenes={view === 'scenes'}
            design={view === 'design'}
            workspace={view === '3d' || view === 'web' ? view : undefined}
            map={view === 'map'}
            board={view === 'canvas' || view === 'map'}
            demo={demo === 'table-seven'}
            saved={
                typeof clips === 'string' && /^[a-z0-9]{20,40}(,[a-z0-9]{20,40}){0,31}$/.test(clips)
                    ? clips
                    : ''
            }
            local={typeof local === 'string' && /^[0-9a-f-]{36}$/.test(local) ? local : ''}
        />
    );
}
