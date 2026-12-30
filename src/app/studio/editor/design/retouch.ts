import {
    bounds,
    drawSelection,
    noMargins,
    regions,
    sizeLimit,
    viewport,
    type Mode,
    type Selection,
    type Margins,
} from './retouch-selection';
import { imageFile, surface } from './render';
import { originalCrop, type Box } from './document';

export type RetouchPlan = {
    reference: File;
    instruction: string;
    original?: File;
    mask?: File;
    name: string;
};

// The generation endpoint returns a square. Both directions use the same
// centered viewport so a portrait can round-trip without any stretching.
export function guideRect({ w, h }: Box, side: number) {
    const scale = side / Math.max(w, h);
    return { x: (side - w * scale) / 2, y: (side - h * scale) / 2, w: w * scale, h: h * scale };
}

export async function compositeRetouch(plan: RetouchPlan, result: File): Promise<File> {
    if (!plan.original) {
        if (plan.mask) throw Error('Reconnect the original design to apply the selection.');
        return result;
    }
    const original = await createImageBitmap(plan.original);
    let edited: ImageBitmap | undefined, mask: ImageBitmap | undefined;
    try {
        const w = original.width,
            h = original.height;
        edited = await createImageBitmap(result);
        const source = surface(w, h);
        source.imageSmoothingQuality = 'high';
        const bounds = guideRect({ w, h }, Math.min(edited.width, edited.height));
        // Some providers already unpad the image before returning it.
        if (edited.width * h === edited.height * w) source.drawImage(edited, 0, 0, w, h);
        else
            source.drawImage(
                edited,
                (edited.width - bounds.w) / 2,
                (edited.height - bounds.h) / 2,
                bounds.w,
                bounds.h,
                0,
                0,
                w,
                h,
            );
        if (plan.mask) {
            mask = await createImageBitmap(plan.mask);
            if (mask.width !== w || mask.height !== h)
                throw Error('This selection belongs to a different canvas size.');
            // Only pass selected pixels through. The untouched source stays at
            // its native resolution, including any transparent background.
            source.globalCompositeOperation = 'destination-in';
            source.drawImage(mask, 0, 0);
            source.globalCompositeOperation = 'destination-over';
            source.drawImage(original, 0, 0);
        }
        return await imageFile(source.canvas, plan.name);
    } finally {
        original.close();
        edited?.close();
        mask?.close();
    }
}

export type Direction = {
    angle: number;
    elevation: number;
    lens: number;
    light: string;
    intensity: number;
    warmth: number;
    style: string;
};
export const initialDirection: Direction = {
    angle: 45,
    elevation: 0,
    lens: 50,
    light: 'upper left',
    intensity: 65,
    warmth: 4300,
    style: 'Analog film',
};
export type RetouchOptions = {
    mode: Mode;
    selection: Selection;
    margins: Margins;
    description: string;
    direction: Direction;
    ingredient?: ImageBitmap;
    placement?: typeof originalCrop;
};
const guidance = (mode: Mode, d: Direction, ingredient: boolean) => {
    switch (mode) {
        case 'Inpaint':
            return ingredient
                ? 'Integrate the rough photo insert inside the pink selection. Retain its identity and appearance. Adapt scale, perspective, edge detail, shadows and reflections to its surroundings.'
                : 'Replace the content within the pink selection. Match the perspective, illumination, texture and scale of adjacent detail.';
        case 'Remove object':
            return 'Remove the object inside the pink selection completely. Reconstruct what was behind it using nearby edges, patterns, texture and illumination. Remove associated shadows within the selection.';
        case 'Expand canvas':
            return 'Outpaint the pink margins to continue the scene naturally in every marked direction. Preserve the original framing, perspective lines, texture and lighting. Avoid mirrored or repeated objects.';
        case 'Replace background':
            return 'Replace the pink background around the protected foreground. Preserve silhouettes and match light direction, depth of field, perspective and contact shadows.';
        case 'Change angle':
            return (
                'Rephotograph the same subject and environment from a new camera position. Orbit ' +
                Math.abs(d.angle) +
                ' degrees to camera ' +
                (d.angle < 0 ? 'left' : 'right') +
                ', ' +
                Math.abs(d.elevation) +
                ' degrees ' +
                (d.elevation < 0 ? 'below' : 'above') +
                ' eye level with a ' +
                d.lens +
                ' mm lens. Preserve identity, clothing, action, materials and lighting. Reconstruct occluded detail consistently.'
            );
        case 'Relight':
            return (
                'Relight the scene with a key light from ' +
                d.light +
                ', at ' +
                d.intensity +
                '% intensity and ' +
                d.warmth +
                ' K color temperature. Preserve camera, composition, geometry, subjects and materials. Update cast shadows, reflections and highlights consistently.'
            );
        case 'Restyle':
            return (
                'Render this image in a ' +
                d.style +
                ' style. Preserve composition, camera, subjects, identifying features, objects, lettering and action.'
            );
    }
};
export function instruction(options: RetouchOptions, box: Box) {
    const { mode, direction, description } = options;
    const masked = regions(mode) || mode === 'Expand canvas';
    const lines = [
        guidance(mode, direction, !!options.ingredient),
        masked
            ? 'The pink tint is an edit mask. Remove all tint. Keep unmarked pixels exactly aligned and unchanged.'
            : '',
        box.w !== box.h
            ? 'Return one square frame. Keep the centered ' +
              box.w +
              ' by ' +
              box.h +
              ' picture area and dark outer bars in exactly the same positions.'
            : 'Return one square frame.',
        description.trim(),
    ];
    const text = lines.filter(Boolean).join(' ');
    if (text.length > 900)
        throw Error('Shorten your instructions by ' + (text.length - 900) + ' characters.');
    return text;
}

// Supply a marked photographic guide to reference-only models. The separate
// lossless files never need to be sent to the provider.
export const markColor = '#ff288e';
export function tintSelection(
    c: CanvasRenderingContext2D,
    ingredient?: ImageBitmap,
    rect?: Box & { x: number; y: number },
    placement = originalCrop,
) {
    c.save();
    c.globalCompositeOperation = 'source-in';
    if (ingredient && rect) {
        const scale = Math.max(rect.w / ingredient.width, rect.h / ingredient.height) * placement.zoom;
        const w = ingredient.width * scale,
            h = ingredient.height * scale;
        c.globalCompositeOperation = 'source-atop';
        c.drawImage(
            ingredient,
            rect.x + ((rect.w - w) * placement.focusX) / 100,
            rect.y + ((rect.h - h) * placement.focusY) / 100,
            w,
            h,
        );
        c.globalAlpha = 0.28;
    }
    c.fillStyle = markColor;
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    c.restore();
}
async function referenceFile(
    original: HTMLCanvasElement,
    overlay: HTMLCanvasElement | undefined,
    hasInsert: boolean,
    name: string,
) {
    const { width: w, height: h } = original;
    const side = Math.min(1536, Math.max(1024, w, h));
    const c = surface(side, side),
        rect = guideRect({ w, h }, side);
    c.fillStyle = '#16171a';
    c.fillRect(0, 0, side, side);
    c.imageSmoothingQuality = 'high';
    c.drawImage(original, rect.x, rect.y, rect.w, rect.h);
    if (overlay) {
        c.globalAlpha = hasInsert ? 1 : 0.62;
        c.drawImage(overlay, rect.x, rect.y, rect.w, rect.h);
    }
    const filename = name + ' guide';
    const png = await imageFile(c.canvas, filename);
    if (png.size <= 4_000_000) return png;
    for (const quality of [0.93, 0.8, 0.62]) {
        const jpg = await imageFile(c.canvas, filename, 'jpg', quality);
        if (jpg.size <= 4_000_000) return jpg;
    }
    throw Error('The reference exceeds 4 MB. Try a smaller design.');
}
export async function prepareRetouch(
    source: HTMLCanvasElement,
    options: RetouchOptions,
    title: string,
): Promise<RetouchPlan> {
    const { mode, selection } = options;
    const box = { w: source.width, h: source.height };
    const expanding = mode === 'Expand canvas',
        masked = regions(mode) || expanding;
    const margins = expanding ? options.margins : noMargins;
    const view = viewport(box, margins);
    if (sizeLimit(view))
        throw Error('Choose a smaller expansion. The limit is 24 megapixels and 6,144 pixels per side.');
    if (expanding && box.w === view.w && box.h === view.h) throw Error('Extend at least one edge.');
    const text = instruction(options, view);
    const name = (title.trim() || 'Design') + ' · ' + mode;
    let target = source;
    if (expanding) {
        target = surface(view.w, view.h).canvas;
        target.getContext('2d')!.drawImage(source, view.x, view.y);
    }
    let mask: File | undefined;
    const overlay = masked ? surface(view.w, view.h) : undefined;
    const ingredient = mode === 'Inpaint' ? options.ingredient : undefined;
    if (overlay) {
        if (!expanding && !selection.marks.length) throw Error('Draw a selection first.');
        drawSelection(overlay, box, margins, selection.marks, selection.invert);
        const rect = expanding ? view : bounds(overlay);
        if (!rect) throw Error('The selection is empty. Mark an area to edit.');
        mask = await imageFile(overlay.canvas, name + ' mask');
        tintSelection(overlay, ingredient, rect, options.placement);
    }
    const original = await imageFile(target, name + ' original');
    const reference = await referenceFile(target, overlay?.canvas, !!ingredient, name);
    return { original, reference, mask, name, instruction: text };
}
