import type { FilmCopy } from './launch-film';
import type { WebsiteScene } from './types';
export interface WebsiteDraft {
    version: 1;
    scenes: WebsiteScene[];
    copy: FilmCopy;
}
export const FILM_FOLDER = '/website-films';
export function parseWebsiteDraft(value: unknown): WebsiteDraft {
    if (!value || typeof value !== 'object')
        throw new Error('Invalid film project.');
    const { version, scenes, copy } = value as WebsiteDraft;
    if (
        version !== 1 ||
        !Array.isArray(scenes) ||
        !scenes.length ||
        scenes.length > 2 ||
        !copy ||
        [copy.opening, copy.feature, copy.ending].some(
            (v) => typeof v !== 'string' || v.length > 400,
        )
    )
        throw new Error('Invalid film storyboard.');
    for (const s of scenes) {
        if (
            !s ||
            [s.logo, s.productImage, s.supportingImage].some(
                (v) =>
                    v !== undefined &&
                    (typeof v !== 'string' ||
                        v.length > 650_000 ||
                        !/^[\w+/=]+$/.test(v)),
            ) ||
            (s.turntable !== undefined &&
                (typeof s.turntable !== 'string' ||
                    s.turntable.length > 3_000_000 ||
                    !/^[\w+/=]+$/.test(s.turntable))) ||
            [
                s.brand,
                s.headline,
                s.description,
                s.callToAction,
                s.color,
                s.font,
            ].some((v) => typeof v !== 'string' || v.length > 500) ||
            new URL(s.source).protocol !== 'https:' ||
            [s.desktop, s.mobile].some(
                (v) =>
                    typeof v !== 'string' ||
                    !v.length ||
                    v.length > 1_600_000 ||
                    !/^[\w+/=]+$/.test(v),
            )
        )
            throw new Error('Invalid captured website.');
    }
    return { version, scenes, copy };
}
