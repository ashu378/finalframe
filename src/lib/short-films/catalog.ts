import data from './catalog.json';
export type FilmFormat = 'vertical' | 'wide' | 'square';
export const formats: Record<
    FilmFormat,
    { name: string; width: number; height: number }
> = {
    vertical: {
        name: 'TikTok, Reels & Shorts · 9:16',
        width: 720,
        height: 1280,
    },
    wide: { name: 'YouTube & web · 16:9', width: 1280, height: 720 },
    square: { name: 'Square feed · 1:1', width: 960, height: 960 },
};
export type Film = Omit<(typeof data)[number], 'format'> & {
    format: FilmFormat;
};
export const films = data as Film[];
