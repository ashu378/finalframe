import type { Asset, Item, Project, Lane } from '@/lib/timeline/model';
export type Controls = {
    transport: import('./transport').Transport;
    p: Project;
    selected?: Item;
    t: number;
    playing: boolean;
    choose: (id: string) => void;
    seek: (time: number) => void;
    play: () => void;
    change: (project: Project, selection?: string) => boolean;
    ghost: (project: Project) => void;
    patch: (changes: Partial<Item>) => void;
    notice: (message: string) => void;
    remove: () => void;
    duplicate: () => void;
    split: () => void;
    insert: (media: Asset | undefined, lane: Lane, t?: number, text?: string) => void;
};
export const mediaType = 'application/x-finalframe-media';
// The initiating component remains mounted until pointerup. Keep one undo entry
// for a drag, even if the pointer passes outside the clip or the preview.
export function drag(
    e: React.PointerEvent<HTMLElement>,
    move: (dx: number, dy: number) => void,
    finish: (cancelled: boolean) => void,
) {
    const node = e.currentTarget;
    const { clientX: x, clientY: y, pointerId } = e;
    node.setPointerCapture(pointerId);
    const update = (ev: PointerEvent) => {
        if (ev.pointerId === pointerId) move(ev.clientX - x, ev.clientY - y);
    };
    const stop = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        node.removeEventListener('pointermove', update);
        node.removeEventListener('pointerup', stop);
        node.removeEventListener('lostpointercapture', stop);
        finish(ev.type !== 'pointerup');
    };
    node.addEventListener('pointermove', update);
    node.addEventListener('pointerup', stop);
    node.addEventListener('lostpointercapture', stop);
}
