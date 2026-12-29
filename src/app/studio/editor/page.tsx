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
            board={view === 'canvas'}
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
