import sharp from 'sharp';
import { readWebsiteResource } from '@/lib/website/public-page';

export const runtime = 'nodejs';
const library = 'https://api.openverse.org/v1/images/';
type Entry = {
    id: string;
    title: string;
    creator: string;
    foreign_landing_url: string;
    license: string;
    mature: boolean;
    category: string;
    url: string;
    thumbnail: string;
};
function eligible(row: Entry) {
    return (
        row.license === 'cc0' &&
        row.mature === false &&
        row.category === 'photograph' &&
        /^https:\/\//.test(row.foreign_landing_url)
    );
}
async function catalog(url: URL) {
    const response = await fetch(url, {
        headers: {
            'user-agent':
                'Final Frame photo search (+https://www.usefinalframe.xyz)',
        },
        signal: AbortSignal.timeout(10000),
        next: { revalidate: 1800 },
    });
    if (!response.ok) throw new Error('Photo catalog unavailable');
    return response.json();
}
export async function GET(request: Request) {
    const params = new URL(request.url).searchParams,
        id = params.get('id'),
        q = params.get('q')?.trim();
    try {
        if (id) {
            if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))
                return new Response(null, { status: 400 });
            const row: Entry = await catalog(new URL(id + '/', library));
            if (row.id !== id || !eligible(row))
                return new Response(null, { status: 404 });
            const signal = AbortSignal.timeout(15000);
            for (const remote of [row.url, row.thumbnail]) {
                try {
                    const photo = await readWebsiteResource(
                        new URL(remote),
                        signal,
                        5_000_000,
                    );
                    if (
                        photo.status !== 200 ||
                        !/^image\/(jpeg|png|webp)\b/i.test(photo.type)
                    )
                        continue;
                    const raster = sharp(photo.body, {
                            limitInputPixels: 32_000_000,
                        }),
                        meta = await raster.metadata();
                    if (!['jpeg', 'png', 'webp'].includes(meta.format || ''))
                        continue;
                    const result = await raster
                        .rotate()
                        .resize({
                            width: 1400,
                            height: 1400,
                            fit: 'inside',
                            withoutEnlargement: true,
                        })
                        .webp({ quality: 86 })
                        .toBuffer();
                    return new Response(new Uint8Array(result), {
                        headers: {
                            'Content-Type': 'image/webp',
                            'Cache-Control':
                                'public, s-maxage=86400, max-age=3600',
                            'X-Content-Type-Options': 'nosniff',
                        },
                    });
                } catch {
                    signal.throwIfAborted();
                }
            }
            return new Response(null, { status: 422 });
        }
        if (!q || q.length < 2 || q.length > 80)
            return Response.json(
                { error: 'Enter a subject between 2 and 80 characters.' },
                { status: 400 },
            );
        const url = new URL(library);
        url.search = new URLSearchParams({
            q,
            license: 'cc0',
            category: 'photograph',
            mature: 'false',
            page_size: '6',
        }).toString();
        const result = await catalog(url);
        const photos = (result.results as Entry[])
            .filter(eligible)
            .map((r) => ({
                id: r.id,
                title: r.title,
                creator: r.creator || 'Uncredited',
                source: r.foreign_landing_url,
                thumbnail: library + r.id + '/thumb/',
            }));
        return Response.json(
            { photos },
            {
                headers: {
                    'Cache-Control': 'public, s-maxage=1800, max-age=300',
                },
            },
        );
    } catch {
        return Response.json(
            {
                error: 'The photo library could not load. Try again or use your own image.',
            },
            { status: 503 },
        );
    }
}
