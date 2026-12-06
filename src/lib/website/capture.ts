import { chromium, type Page } from 'playwright-core';
import { readWebsiteResource, websiteUrl } from './public-page';
import type { WebsiteScene } from './types';

async function pageDetails(page: Page) {
    return page.evaluate(() => {
        // Streaming SSR sends resolved sections as inert markup when page scripts are off.
        for (const fragment of document.querySelectorAll<HTMLElement>(
            'div[hidden][id^="S:"]',
        )) {
            const start = document.getElementById('B:' + fragment.id.slice(2));
            if (!start?.parentNode) continue;
            let end = start.nextSibling;
            while (
                end &&
                !(end.nodeType === Node.COMMENT_NODE && end.nodeValue === '/$')
            )
                end = end.nextSibling;
            if (!end) continue;
            const range = document.createRange();
            range.setStartBefore(start);
            range.setEndBefore(end);
            range.deleteContents();
            end.parentNode?.insertBefore(fragment, end);
            fragment.hidden = false;
            fragment.style.display = 'contents';
        }
        const clean = (v: string | null | undefined, n: number) =>
            (v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
        const meta = (name: string) =>
            document.querySelector<HTMLMetaElement>(
                `meta[property="${name}"],meta[name="${name}"]`,
            )?.content;
        const title = document.querySelector('h1');
        const actions = Array.from(
            document.querySelectorAll<HTMLElement>(
                'main a, header a, main button, [role="main"] a',
            ),
        );
        const action = actions.find(
            (el) =>
                /get started|make a video|try |shop |buy |download|book |sign up|start |learn more/i.test(
                    el.innerText,
                ) && el.innerText.length < 50,
        );
        const bg = action && getComputedStyle(action).backgroundColor;
        const color =
            meta('theme-color') ||
            (bg && bg !== 'rgba(0, 0, 0, 0)'
                ? bg
                : getComputedStyle(title ?? document.body).color);
        const productLink = actions.find(
            (el) =>
                el instanceof HTMLAnchorElement &&
                el.origin === location.origin &&
                el.pathname !== location.pathname &&
                /product|features|how-it-works/i.test(el.pathname),
        ) as HTMLAnchorElement | undefined;
        return {
            brand: clean(
                meta('og:site_name') ||
                    document.title.split(/ [|–—-] /)[0] ||
                    location.hostname,
                90,
            ),
            headline: clean(
                (title as HTMLElement | null)?.innerText ||
                    meta('og:title') ||
                    document.title,
                150,
            ),
            description: clean(
                meta('description') ||
                    meta('og:description') ||
                    document.querySelector('main p, article p')?.textContent,
                350,
            ),
            callToAction: clean(action?.innerText || 'Learn more', 55),
            color: clean(color, 64),
            font: clean(
                getComputedStyle(title ?? document.body).fontFamily,
                160,
            ),
            productLink: productLink?.href,
        };
    });
}

async function elementImage(page: Page, selector: string) {
    const elements = page.locator(selector);
    const count = Math.min(8, await elements.count());
    for (let index = 0; index < count; index++) {
        const item = elements.nth(index);
        const box = await item.boundingBox();
        if (
            box &&
            box.width >= 24 &&
            box.height >= 12 &&
            box.width <= 1400 &&
            box.height <= 1100
        ) {
            const bytes = await item
                .screenshot({ type: 'png', timeout: 1500 })
                .catch(() => null);
            if (bytes && bytes.length <= 450_000)
                return bytes.toString('base64');
        }
    }
}

export async function captureWebsite(input: string): Promise<WebsiteScene[]> {
    const signal = AbortSignal.timeout(45_000);
    const first = await readWebsiteResource(websiteUrl(input), signal);
    if (first.status !== 200 || !/text\/html/i.test(first.type))
        throw new Error('This address did not return a public web page.');
    if (process.env.VERCEL === '1' && !process.env.WEBSITE_CHROME_PATH) {
        const { brandLayout } = await import('./brand-layout');
        return [await brandLayout(first.url, first.body, signal)];
    }
    const browser = await chromium.launch({
        executablePath: process.env.WEBSITE_CHROME_PATH || undefined,
        chromiumSandbox: process.platform === 'linux',
        timeout: 10000,
    });
    const close = () => {
        void browser.close().catch(() => undefined);
    };
    signal.addEventListener('abort', close, { once: true });
    try {
        const context = await browser.newContext({
            javaScriptEnabled: false,
            serviceWorkers: 'block',
            acceptDownloads: false,
            viewport: { width: 1280, height: 800 },
        });
        let remaining = 100;
        let total = first.body.length;
        const cache = new Map<
            string,
            Awaited<ReturnType<typeof readWebsiteResource>>
        >([[first.url, first]]);
        await context.route('**/*', async (route) => {
            try {
                const req = route.request();
                if (
                    req.method() !== 'GET' ||
                    !['document', 'stylesheet', 'font', 'image'].includes(
                        req.resourceType(),
                    ) ||
                    req.frame().parentFrame()
                )
                    throw new Error();
                const url = websiteUrl(req.url()).href;
                let resource = cache.get(url);
                if (!resource) {
                    if (--remaining < 0 || total > 14_000_000)
                        throw new Error();
                    resource = await readWebsiteResource(new URL(url), signal);
                    total += resource.body.length;
                    if (total > 16_000_000) throw new Error();
                    cache.set(url, resource);
                }
                // Never pass redirects, cookies, scripts or live connections through to Chrome.
                await route.fulfill({
                    status: resource.status === 200 ? 200 : 404,
                    contentType: resource.type,
                    body: resource.body,
                });
            } catch {
                await route.abort().catch(() => undefined);
            }
        });
        const page = await context.newPage();
        const scenes: WebsiteScene[] = [];
        let source: string | undefined = first.url;
        while (source && scenes.length < 2) {
            const pageUrl: string = source;
            await page.setViewportSize({ width: 1280, height: 800 });
            const response = await page.goto(pageUrl, {
                waitUntil: 'load',
                timeout: 18000,
            });
            if (!response?.ok()) break;
            const { productLink, ...details } = await pageDetails(page);
            if (
                !details.headline ||
                !(await page.locator('body').innerText()).trim()
            )
                break;
            const desktop = (
                await page.screenshot({ type: 'jpeg', quality: 78 })
            ).toString('base64');
            const logo = await elementImage(
                page,
                'header img[alt*="logo" i],header a:first-of-type svg, header a:first-of-type img, img[alt*="logo" i]',
            );
            const productImage = await elementImage(
                page,
                'main picture img, main img[width], article picture img',
            );
            await page.setViewportSize({ width: 390, height: 780 });
            await page.evaluate(() => window.scrollTo(0, 0));
            const mobile = (
                await page.screenshot({ type: 'jpeg', quality: 78 })
            ).toString('base64');
            scenes.push({
                ...details,
                source: pageUrl,
                desktop,
                mobile,
                logo,
                productImage,
            });
            source = productLink;
        }
        if (!scenes.length)
            throw new Error('The site did not expose readable public content.');
        return scenes;
    } finally {
        signal.removeEventListener('abort', close);
        await browser.close();
    }
}
