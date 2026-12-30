import { CanvasSink } from 'mediabunny';
import { input, inspect } from './media';
import { type Asset, type Project, putMedia, uid } from './model';
import { type Story, assetFor, fromTimeline } from './story';

// Decode one still from each selected range, keeping the source video and range intact.
export async function extract(m: Asset, time: number, index: number) {
    const media = input(m.file);
    try {
        const track = await media.getPrimaryVideoTrack();
        if (!track) throw Error('The reference has no video track.');
        const sink = new CanvasSink(track, { width: Math.min(m.width, 1280) });
        const sample = await sink.getCanvas(m.origin + Math.min(m.duration - 0.01, time));
        if (!sample) throw Error('Cannot read the selected frame.');
        const canvas = document.createElement('canvas');
        canvas.width = sample.canvas.width;
        canvas.height = sample.canvas.height;
        canvas.getContext('2d')!.drawImage(sample.canvas, 0, 0);
        const blob = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(
                (value) => (value ? resolve(value) : reject(Error('Cannot save this frame.'))),
                'image/jpeg',
                0.94,
            ),
        );
        return await inspect(
            new File([blob], 'Scene ' + (index + 1) + ' · frame.jpg', { type: 'image/jpeg' }),
        );
    } finally {
        media.dispose();
    }
}
export async function withFrames(p: Project, wrap: (a: Asset) => Asset, st: Story = fromTimeline(p)) {
    const shots = st.shots.slice();
    const assets: Asset[] = [];
    for (const [i, s] of shots.entries()) {
        const take = s.video[0],
            m = assetFor(p, take);
        if (!m || m.kind !== 'video' || s.image.length) continue;
        const at = take.offset ?? 0;
        const image = wrap(await extract(m, at + Math.min(2, (take.length || s.seconds) / 3), i));
        assets.push(image);
        shots[i] = { ...s, image: [{ id: uid(), media: image.id }] };
    }
    return { ...putMedia(p, assets, false), story: { ...st, shots } };
}
