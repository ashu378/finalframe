import type { CanvasKind } from './types';

const imageTypes = new Map([
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/webp', 'webp'],
]);
const videoTypes = new Map([
    ['video/mp4', 'mp4'],
    ['video/webm', 'webm'],
    ['video/quicktime', 'mov'],
]);

function isStorageUrl(url: string) {
    try {
        const target = new URL(url);
        const origin = new URL(process.env.NEXT_PUBLIC_CONVEX_URL!).origin;
        return (
            target.protocol === 'https:' &&
            target.origin === origin &&
            !target.username &&
            !target.password &&
            !target.hash &&
            /^\/api\/storage\/[a-zA-Z0-9_-]+$/.test(target.pathname)
        );
    } catch {
        return false;
    }
}

/** Download only a resolved Studio output. Never forward application cookies
 * to storage or send a user-entered URL to the browser's network stack. */
export async function downloadCanvasResult(url: string, kind: CanvasKind, title: string): Promise<File> {
    const video = kind === 'video';
    if (video ? !/^\/api\/download\/asset\/[a-z0-9]{20,40}$/.test(url) : !isStorageUrl(url)) {
        throw new Error('Refresh the saved result to get a new download link.');
    }
    const response = await fetch(url, {
        credentials: video ? 'same-origin' : 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
    });
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
    const extension = (video ? videoTypes : imageTypes).get(type);
    if (response.status !== 200 || !extension) {
        throw new Error(
            'The saved result could not be downloaded. Check your sign-in and retry the download.',
        );
    }
    const bytes = await response.blob();
    if (!bytes.size)
        throw new Error('The download was empty. Retry the download from your saved result.');
    const name =
        title
            .replace(/[^\p{L}\p{N}_ -]/gu, ' ')
            .trim()
            .slice(0, 90) || 'Scene';
    return new File([bytes], `${name}.${extension}`, { type });
}
