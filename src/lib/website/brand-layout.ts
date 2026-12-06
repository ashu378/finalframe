import { load } from 'cheerio/slim';
import sharp from 'sharp';
import { readWebsiteResource } from './public-page';
import type { WebsiteScene } from './types';

const clean = (value: string | undefined, limit: number) =>
    (value || '').replace(/\s+/g, ' ').trim().slice(0, limit);
const xml = (s: string) =>
    s.replace(
        /[<>&"']/g,
        (ch) =>
            ({
                '<': '&lt;',
                '>': '&gt;',
                '&': '&amp;',
                '"': '&quot;',
                "'": '&apos;',
            })[ch]!,
    );
function wrap(text: string, width: number, count: number) {
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/)) {
        if (line && (line + ' ' + word).length > width) {
            lines.push(line);
            line = '';
        }
        if (lines.length >= count) break;
        line += (line ? ' ' : '') + word;
    }
    if (line && lines.length < count) lines.push(line);
    return lines;
}

type Details = Pick<
    WebsiteScene,
    'brand' | 'headline' | 'description' | 'color' | 'callToAction'
>;
async function layout(details: Details, mobile: boolean, photo?: Buffer) {
    const width = mobile ? 420 : 1120,
        height = mobile ? 780 : 700,
        pad = mobile ? 32 : 58;
    const imageArea = mobile
        ? { left: 32, top: 345, width: 356, height: 340 }
        : { left: 605, top: 112, width: 465, height: 508 };
    const headings = wrap(details.headline, mobile ? 20 : 21, 3);
    const titleSize = mobile ? 32 : 42,
        start = mobile ? 114 : 220,
        step = titleSize + 7;
    const text = (
        x: number,
        y: number,
        size: number,
        word: string,
        weight = 400,
    ) =>
        `<text x="${x}" y="${y}" font-family="sans-serif" font-size="${size}" font-weight="${weight}" fill="#202326">${xml(word)}</text>`;
    const ctaY = start + step * headings.length + 38;
    const source = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#f6f4ef"/><rect width="100%" height="8" fill="${details.color}"/>${text(pad, 59, 22, details.brand.slice(0, 28), 700)}${headings.map((line, i) => text(pad, start + i * step, titleSize, line, 700)).join('')}<rect x="${pad}" y="${ctaY - 23}" width="${Math.min(290, details.callToAction.length * 10 + 31)}" height="36" rx="8" fill="#dde5dc"/>${text(pad + 13, ctaY + 1, 16, details.callToAction.slice(0, 27), 600)}<rect x="${imageArea.left}" y="${imageArea.top}" width="${imageArea.width}" height="${imageArea.height}" fill="${details.color}"/>${text(imageArea.left + 22, imageArea.top + imageArea.height / 2, 36, details.brand.slice(0, 17), 700)}</svg>`,
    );
    const base = sharp(source);
    if (photo)
        base.composite([
            {
                input: await sharp(photo)
                    .resize(imageArea.width, imageArea.height, { fit: 'cover' })
                    .jpeg()
                    .toBuffer(),
                left: imageArea.left,
                top: imageArea.top,
            },
        ]);
    return (await base.jpeg({ quality: 82 }).toBuffer()).toString('base64');
}

/** Native screenshots are preferred on a browser worker. Serverless imports build a labelled brand layout from the public source. */
export async function brandLayout(
    source: string,
    html: Buffer,
    signal: AbortSignal,
): Promise<WebsiteScene> {
    const $ = load(html.toString('utf8'));
    $('script,style,noscript,template').remove();
    const meta = (name: string) =>
        $('meta[property="' + name + '"],meta[name="' + name + '"]')
            .first()
            .attr('content');
    const hostname = new URL(source).hostname.replace(/^www\./, '');
    const headline = clean(
        $('h1').first().text() || meta('og:title') || $('title').first().text(),
        120,
    );
    if (!headline)
        throw new Error('No public title was available for this website.');
    const theme = meta('theme-color') || '';
    const details = {
        headline,
        brand: clean(
            meta('og:site_name') ||
                $('title')
                    .first()
                    .text()
                    .split(/ [|–—-] /)[0] ||
                hostname,
            80,
        ),
        description: clean(
            meta('description') ||
                meta('og:description') ||
                $('main p').first().text(),
            320,
        ),
        color: /^#[0-9a-f]{6}$/i.test(theme) ? theme : '#b1c5b7',
        callToAction: clean(
            $('a,button')
                .toArray()
                .map((el) => $(el).text().trim())
                .find(
                    (t) =>
                        t.length < 40 &&
                        /^(shop|start|explore|try|book|learn more|make a video)\b/i.test(
                            t,
                        ),
                ) || 'Explore ' + hostname,
            42,
        ),
    };
    let image: Buffer | undefined;
    const sources = [
        meta('og:image'),
        meta('twitter:image'),
        ...$('main img,article img')
            .slice(0, 3)
            .toArray()
            .map((el) => $(el).attr('src')),
    ];
    for (const path of [...new Set(sources.filter(Boolean))].slice(0, 3)) {
        try {
            signal.throwIfAborted();
            const resource = await readWebsiteResource(
                new URL(path!, source),
                signal,
                2_500_000,
            );
            if (
                resource.status !== 200 ||
                !/^image\/(jpeg|png|webp|avif)\b/i.test(resource.type)
            )
                continue;
            const raster = sharp(resource.body, {
                limitInputPixels: 24_000_000,
            });
            const metadata = await raster.metadata();
            if (
                !['jpeg', 'webp', 'png', 'heif'].includes(
                    metadata.format || '',
                ) ||
                (metadata.width || 0) < 200
            )
                continue;
            image = await raster
                .rotate()
                .resize({
                    width: 900,
                    height: 900,
                    fit: 'inside',
                    withoutEnlargement: true,
                })
                .jpeg({ quality: 81 })
                .toBuffer();
            break;
        } catch {
            signal.throwIfAborted();
        }
    }
    const [desktop, mobile] = await Promise.all([
        layout(details, false, image),
        layout(details, true, image),
    ]);
    return {
        ...details,
        source,
        font: 'sans-serif',
        desktop,
        mobile,
        captureMode: 'brand-layout',
        ...(image && { productImage: image.toString('base64') }),
    };
}
