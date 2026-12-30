import { checkPage, linkAllowed, photos, sceneScript, type Asset, type Page } from './site';
import { markup } from './markup';

export function download(file: File) {
    const href = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = href;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
}
function fileName(page: Page, extension: string) {
    const name =
        page.name
            .trim()
            .replace(/[^\p{L}\p{N}_ -]+/gu, '-')
            .slice(0, 80) || 'Website';
    return name + '.' + extension;
}
export function projectFile(p: Page) {
    return new File([JSON.stringify(checkPage(p))], fileName(p, 'ffweb'), {
        type: 'application/json',
    });
}
export async function openFile(file: File) {
    if (file.size > 48 * 1024 * 1024) throw Error('Choose a website project smaller than 48 MB.');
    try {
        return checkPage(JSON.parse(await file.text()));
    } catch {
        throw Error('Select a valid .ffweb project saved in Web studio.');
    }
}
export function dataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(Error('Could not read an image.'));
        r.readAsDataURL(blob);
    });
}

export async function importImages(files: File[], p: Page): Promise<Asset[]> {
    if (files.length + p.assets.length > 32) throw Error('Keep up to 32 photos in a project.');
    const result: Asset[] = [];
    let size = p.assets.reduce((n, a) => n + a.src.length, 0);
    for (const file of files) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 4000000)
            throw Error('Use a JPEG, PNG or WebP image under 4 MB.');
        const bitmap = await createImageBitmap(file).catch(() => null);
        if (!bitmap) throw Error('Could not decode the photo. Try another image.');
        bitmap.close();
        const src = await dataUrl(file);
        size += src.length;
        if (size > 40 * 1024 * 1024)
            throw Error(
                'The embedded image library is full. Remove unused uploads before adding photos.',
            );
        result.push({ id: 'asset-' + crypto.randomUUID(), src, name: file.name.slice(0, 180) });
    }
    return result;
}
async function picture(page: Page, id: string): Promise<File> {
    const stock = photos.find((a) => a.id === id);
    const local = page.assets.find((a) => a.id === id);
    const image = stock || local;
    if (!image) throw Error('Choose a photo before continuing.');
    const res = await fetch(image.src, { redirect: 'error', credentials: 'omit' });
    if (!res.ok) throw Error('Could not load ' + image.name + '. Try again or change the photo.');
    const bytes = await res.blob();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(bytes.type) || !bytes.size)
        throw Error('Choose an available photo.');
    return new File([bytes], stock ? image.name + '.webp' : image.name, { type: bytes.type });
}
export async function exportHtml(page: Page) {
    checkPage(page);
    if (page.sections.some((b) => b.button && b.link && !linkAllowed(b.link)))
        throw Error('Check your button links. Use a web address, email, phone or section.');
    const embeds = new Map<string, string>();
    for (const id of new Set(page.sections.map((b) => b.image))) {
        if (photos.some((a) => a.id === id)) embeds.set(id, await dataUrl(await picture(page, id)));
    }
    return new File([markup(page, 'export', embeds)], fileName(page, 'html'), {
        type: 'text/html',
    });
}
export async function sceneContent(page: Page) {
    checkPage(page);
    const images: File[] = [];
    // The timeline consumes a contiguous list starting with scene one.
    for (const b of page.sections) {
        if (!b.image) break;
        images.push(await picture(page, b.image));
    }
    return { script: sceneScript(page), images };
}

function database(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('finalframe-web-studio', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('draft');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
    });
}
export async function draft(save?: Page): Promise<Page | undefined> {
    const db = await database();
    try {
        return await new Promise<Page | undefined>((resolve, reject) => {
            const tx = db.transaction('draft', save ? 'readwrite' : 'readonly');
            const store = tx.objectStore('draft');
            const req = save ? store.put(save, 'current') : store.get('current');
            tx.onabort = () => reject(tx.error);
            tx.oncomplete = () => {
                try {
                    resolve(!save && req.result ? checkPage(req.result) : undefined);
                } catch (error) {
                    reject(error);
                }
            };
        });
    } finally {
        db.close();
    }
}
