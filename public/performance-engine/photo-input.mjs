export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';

export function isHeicPhoto(file) {
    return /^image\/hei[cf](-sequence)?$/i.test(file.type) || /\.hei[cf]$/i.test(file.name || '');
}

async function decodeHeic(file) {
    // Use the built-in decoder when available. Other browsers fetch the decoder from our own origin.
    if (typeof createImageBitmap === 'function') {
        const native = await createImageBitmap(file).catch(() => null);
        if (native) return native;
    }
    let worker, timer;
    try {
        worker = new Worker('/performance-engine/heic-worker.mjs', { type: 'module' });
        return await new Promise((resolve, reject) => {
            const unavailable = () =>
                reject(Error('Could not load the HEIC reader. Check your connection and retry.'));
            timer = setTimeout(unavailable, 120000);
            worker.onerror = worker.onmessageerror = unavailable;
            worker.onmessage = ({ data }) =>
                data
                    ? resolve(data)
                    : reject(
                          Error(
                              'Could not read this HEIC photo. Try another photo or export it as JPEG.',
                          ),
                      );
            worker.postMessage(file);
        });
    } finally {
        clearTimeout(timer);
        worker?.terminate();
    }
}

async function convert(file) {
    if (!file.size || file.size > 32 * 1024 * 1024)
        throw Error('Choose a non-empty HEIC photo under 32 MB.');
    const image = await decodeHeic(file);
    const canvas = document.createElement('canvas');
    try {
        const scale = Math.min(1, 4096 / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw Error('Could not prepare this photo. Try a smaller image.');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
        if (!jpeg?.size || jpeg.type !== 'image/jpeg')
            throw Error('Could not convert this photo to JPEG.');
        const base = (file.name || 'Photo').replace(/\.[^.]+$/, '') || 'Photo';
        return new File([jpeg], base + '.jpg', { type: 'image/jpeg' });
    } finally {
        image.close();
        canvas.width = canvas.height = 0;
    }
}

// Keep format changes and repeated React checks from decoding the same large image twice.
const converted = new WeakMap();
export async function compatiblePhoto(file) {
    if (!isHeicPhoto(file)) return file;
    if (!converted.has(file))
        converted.set(
            file,
            convert(file).catch((error) => {
                converted.delete(file);
                throw error;
            }),
        );
    return converted.get(file);
}

export async function compatibleFiles(files) {
    const result = [];
    for (const file of files) result.push(await compatiblePhoto(file));
    return result;
}
