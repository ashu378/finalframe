import { getCurrentUser } from '@/lib/guards';
import { captureWebsite } from '@/lib/website/capture';

import { addSupportingImage } from '@/lib/website/supporting-image';

export const runtime = 'nodejs';
export const maxDuration = 150;
const active = new Set<string>();

export async function POST(req: Request) {
    const user = await getCurrentUser();
    if (!user)
        return Response.json(
            { error: 'Sign in to import your website.' },
            { status: 401 },
        );
    if (active.has(user.id) || active.size >= 3)
        return Response.json(
            { error: 'A capture is already running. Try again shortly.' },
            { status: 429 },
        );
    active.add(user.id);
    try {
        const { url } = await req.json();
        if (typeof url !== 'string' || url.length > 2048)
            return Response.json(
                { error: 'Enter a website address.' },
                { status: 400 },
            );
        const scenes = await captureWebsite(url);
        await addSupportingImage(scenes[0], req.signal);
        return Response.json(
            { scenes },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch {
        return Response.json(
            {
                error: 'Could not capture that public website. Check its address or upload product screenshots in Create.',
            },
            { status: 422 },
        );
    } finally {
        active.delete(user.id);
    }
}
