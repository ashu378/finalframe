import { type Asset, type Project, uid, check } from './model';
import { ALL_FORMATS, AudioBufferSink, BlobSource, CanvasSink, Input } from 'mediabunny';

export function input(file: File) {
    return new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
}
export async function inspect(file: File, fit: 'contain' | 'cover' = 'cover'): Promise<Asset> {
    if (!file.size || file.size > 512 * 1024 ** 2) throw Error('Choose a file up to 512 MB.');
    const base = { file, id: uid(), url: '', origin: 0, peaks: [] as number[], thumbs: [] as string[] };
    if (/^image\/(jpeg|png|webp)$/.test(file.type)) {
        const bitmap = await createImageBitmap(file);
        const { width, height } = bitmap;
        bitmap.close();
        if (width * height > 36000000) throw Error('Choose an image up to 36 megapixels.');
        return { ...base, width, height, duration: 4, kind: 'image', audio: false };
    }
    const stream = input(file);
    try {
        const v = await stream.getPrimaryVideoTrack(),
            a = await stream.getPrimaryAudioTrack();
        if (!v && !a) throw Error('Choose an MP4, a JPG, PNG, WebP or audio file.');
        const first = await (v || a)!.getFirstTimestamp();
        const duration = (await (v || a)!.computeDuration()) - first;
        if (!Number.isFinite(duration) || duration < 0.04 || duration > 300.001)
            throw Error('Choose clips lasting up to five minutes.');
        if (v) {
            if (!(await v.canDecode())) throw Error('Use H.264 MP4 video in a browser with WebCodecs.');
            const sink = new CanvasSink(v, { width: 432, height: 240, fit });
            for (const t of [0.04, 0.26, 0.51, 0.76, 0.94]) {
                const frame = await sink.getCanvas(first + t * duration);
                if (frame) {
                    const temp = document.createElement('canvas');
                    temp.width = 432;
                    temp.height = 240;
                    temp.getContext('2d')!.drawImage(frame.canvas, 0, 0);
                    base.thumbs.push(temp.toDataURL('image/jpeg', 0.77));
                }
            }
        }
        if (a) {
            if (!(await a.canDecode()))
                throw Error('Use AAC, WAV or MP3 audio supported on this device.');
            const peaks = new Array(720).fill(0);
            for await (const { buffer, timestamp } of new AudioBufferSink(a).buffers(
                first,
                first + duration,
            )) {
                const data = buffer.getChannelData(0);
                for (let i = 0; i < data.length; i += 8) {
                    const j = Math.floor(
                        ((timestamp - first + i / buffer.sampleRate) * peaks.length) / duration,
                    );
                    if (j >= 0 && j < peaks.length) peaks[j] = Math.max(peaks[j], Math.abs(data[i]));
                }
            }
            base.peaks = peaks;
        }
        return {
            ...base,
            width: v?.displayWidth || 0,
            height: v?.displayHeight || 0,
            duration,
            origin: first,
            kind: v ? 'video' : 'audio',
            audio: !!a,
        };
    } finally {
        stream.dispose();
    }
}

// Save only when requested. Blob URLs are scoped to this page, so rebuild them on open.
type Saved = { id: string; name: string; when: number; data: Project };
async function storage<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('final-frame-editor', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('edits', { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    try {
        return await new Promise<T>((resolve, reject) => {
            const tx = db.transaction('edits', mode);
            const req = action(tx.objectStore('edits'));
            tx.oncomplete = () => resolve(req.result);
            tx.onabort = () => reject(tx.error);
            tx.onerror = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}
export async function storeProject(data: Project) {
    await storage('readwrite', (st) =>
        st.put({
            id: data.id,
            name: data.name,
            when: Date.now(),
            data: { ...data, media: data.media.map((m) => ({ ...m, url: '' })) },
        }),
    );
}
export async function listProjects() {
    const projects: Saved[] = await storage('readonly', (st) => st.getAll());
    return projects.sort((a, b) => b.when - a.when).map(({ id, name, when }) => ({ id, name, when }));
}
export async function loadProject(id: string) {
    const saved: Saved = await storage('readonly', (st) => st.get(id));
    if (!saved) throw Error('This edit is no longer saved on this browser.');
    return check(saved.data);
}
export async function forgetProject(id: string) {
    await storage('readwrite', (st) => st.delete(id));
}
