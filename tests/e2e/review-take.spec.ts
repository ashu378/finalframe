import { expect, test } from '@playwright/test';
import path from 'node:path';

test('replays a shot and captures its displayed frame at the original resolution', async ({ page }) => {
    await page.goto('/studio/review-take');
    const pathToFilm = path.resolve('public/performances/remasters/late-order/305e226d4594/films.mp4');
    await page.getByLabel('Select an MP4').setInputFiles(pathToFilm);
    const player = page.locator('video');
    await page.getByText('Inspect a shot').click();
    const halfSpeed = page.getByRole('button', { name: 'Half-speed playback' });
    await halfSpeed.click();
    await expect(halfSpeed).toHaveAttribute('aria-pressed', 'true');
    await player.evaluate(
        (video: HTMLVideoElement) =>
            new Promise<void>((done) => {
                video.addEventListener('seeked', () => done(), { once: true });
                video.currentTime = 8;
            }),
    );
    await page.getByRole('button', { name: 'Replay last 2 seconds' }).click();
    await expect
        .poll(() =>
            player.evaluate(
                (v: HTMLVideoElement) =>
                    !v.seeking && !v.paused && v.currentTime >= 6 && v.currentTime < 8,
            ),
        )
        .toBe(true);
    await page.getByRole('button', { name: 'Capture current frame' }).click();
    const frame = page.getByRole('link', {
        name: 'Download captured frame (PNG)',
    });
    await expect(frame).toHaveAttribute('download', /films-6\.\d{3}s\.png/);
    expect(
        await frame.evaluate(async (link: HTMLAnchorElement) => {
            const image = await createImageBitmap(await (await fetch(link.href)).blob());
            return [image.width, image.height];
        }),
    ).toEqual([960, 540]);
    await page
        .getByLabel('Select an MP4')
        .setInputFiles(path.resolve('public/performances/films/rain.mp4'));
    await page.getByText('Inspect a shot').click();
    await expect(halfSpeed).toHaveAttribute('aria-pressed', 'false');
    await expect(frame).toHaveCount(0);
});

test('opens a saved video, trims and exports an MP4 with captions without a generation request', async ({
    page,
}) => {
    const source = process.env.FF_LOCAL_TEST_FILM ?? path.resolve('public/performances/films/rain.mp4');
    const asset = 'a'.repeat(32);
    const requests: string[] = [];
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/download/asset/' + asset) {
            return route.fulfill({ path: source, contentType: 'video/mp4' });
        }
        if (url.pathname.startsWith('/api/') || route.request().method() === 'POST') {
            requests.push(url.pathname);
            return route.abort();
        }
        if (
            url.origin !==
            new URL(page.url() === 'about:blank' ? route.request().url() : page.url()).origin
        )
            return route.abort();
        return route.continue();
    });
    await page.goto('/studio/review-take?asset=' + asset);
    await expect(page.getByText('Local edit · 0 credits')).toBeVisible();
    const srt = process.env.FF_LOCAL_TEST_SRT;
    await page.getByLabel('Burn in captions').setInputFiles(
        srt || {
            name: 'test.srt',
            mimeType: 'text/plain',
            buffer: Buffer.from('1\n00:00:01,500 --> 00:00:03,500\nA local cut.\n'),
        },
    );
    if (!srt) {
        await page.getByLabel('Start (sec)').fill('1');
        await page.getByLabel('End (sec)').fill('4');
    }
    await expect(page.getByText(/captions in this cut/)).toBeVisible();
    await page.getByLabel('Fade picture in and out').check();
    await page.getByRole('button', { name: 'Export MP4 · 0 credits' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Your export is ready.' })).toBeVisible({
        timeout: 100000,
    });
    const output = page.getByLabel('Finished edit');
    await expect.poll(() => output.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(0);
    const duration = await output.evaluate((v: HTMLVideoElement) => v.duration);
    if (!srt) expect(Math.abs(duration - 3)).toBeLessThan(0.12);
    const downloadEvent = page.waitForEvent('download');
    await page.getByText('Save formatted video').click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toMatch(/-cut-(vertical|wide|square)\.mp4$/);
    if (process.env.FF_LOCAL_TEST_OUTPUT) await download.saveAs(process.env.FF_LOCAL_TEST_OUTPUT);
    expect(requests).toEqual([]);
    await page.getByRole('button', { name: 'Remove captions' }).click();
    await expect(output).toHaveCount(0);
});

test('auto edit checks and joins saved videos in the chosen order without a paid request', async ({
    page,
}) => {
    test.setTimeout(150000);
    const ids = ['b'.repeat(32), 'a'.repeat(32)];
    const calls: string[] = [];
    const blocked: string[] = [];
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (
            ids.some((id) => url.pathname === '/api/download/asset/' + id) &&
            route.request().method() === 'GET'
        ) {
            calls.push(url.pathname.split('/').at(-1)!);
            return route.fulfill({
                path: path.resolve('public/performances/films/rain.mp4'),
                contentType: 'video/mp4',
            });
        }
        if (url.pathname.startsWith('/api/') || route.request().method() === 'POST') {
            blocked.push(url.pathname);
            return route.abort();
        }
        if (page.url() !== 'about:blank' && url.origin !== new URL(page.url()).origin)
            return route.abort();
        return route.continue();
    });
    await page.goto('/studio/review-take?clips=' + ids.join(','));
    const editor = page.getByRole('region', { name: 'Automatic edit' });
    const load = editor.getByRole('button', { name: 'Check selected videos (2)' });
    await expect(load).toBeVisible();
    expect(calls).toEqual([]);
    await load.click();
    const list = editor.getByRole('listitem');
    await expect(list).toHaveCount(2, { timeout: 45000 });
    expect(calls).toEqual(ids);
    await editor.getByRole('button', { name: 'Move clip 2 earlier' }).click();
    await expect(list.first()).toContainText('Saved clip 2.mp4');
    await editor.getByLabel('Film title').fill('Test edit');
    await editor.getByLabel('Output size').selectOption('square');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
        true,
    );
    await editor.getByRole('button', { name: 'Create MP4 · 0 credits' }).click();
    const link = editor.getByRole('link', { name: 'Save automatic edit' });
    await expect(link).toHaveAttribute('download', 'Test edit - Auto edit.mp4', { timeout: 95000 });
    await expect(editor.getByText('Frame count and track timing verified.')).toBeVisible();
    const preview = editor.getByLabel('Automatic edit preview');
    await expect
        .poll(() =>
            preview.evaluate((el: HTMLVideoElement) => [
                el.videoWidth,
                el.videoHeight,
                Math.round(el.duration),
            ]),
        )
        .toEqual([960, 960, 60]);
    await editor.getByLabel('Film title').fill('Revised');
    await expect(link).toHaveCount(0);
    expect(blocked).toEqual([]);
});

test('auto edit rejects mismatched subtitles before encoding', async ({ page }) => {
    await page.goto('/studio/review-take');
    const editor = page.getByRole('region', { name: 'Automatic edit' });
    await editor.getByLabel('Choose clips for auto edit').setInputFiles([
        { name: 'My clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('unused') },
        { name: 'Other.srt', mimeType: 'text/plain', buffer: Buffer.from('unused') },
    ]);
    await expect(editor.getByRole('alert')).toContainText('same filename');
    await expect(editor.getByRole('button', { name: 'Create MP4 · 0 credits' })).toHaveCount(0);
});

test('runs four local performance checks on a trimmed clip, handles cancellation and clears stale evidence', async ({
    page,
    baseURL,
}) => {
    const origin = new URL(baseURL!).origin;
    const forbidden: string[] = [];
    const models = new Set<string>();
    let wasmDownloads = 0;
    const policy = await page.request.get('/performance-worker.js?v=2');
    expect(policy.headers()['content-security-policy']).toBe("connect-src 'self' blob:");
    await page.route('**/*', async (route) => {
        const request = route.request(),
            url = new URL(request.url());
        if (request.method() !== 'GET' || url.pathname.startsWith('/api/') || url.origin !== origin) {
            forbidden.push(request.method() + ' ' + url.pathname);
            return route.abort();
        }
        if (url.pathname.endsWith('.task')) models.add(url.pathname);
        if (url.pathname.endsWith('.wasm')) wasmDownloads++;
        return route.continue();
    });
    await page.goto('/studio/review-take');
    await page
        .getByLabel('Select an MP4')
        .setInputFiles(path.resolve('public/performances/films/rain.mp4'));
    await page.getByLabel('End (sec)').fill('3');
    const panel = page.getByRole('region', { name: 'Performance checks' });
    const scan = panel.getByRole('button', { name: 'Run all four checks · 0 credits' });
    await expect(scan).toBeVisible();
    expect(models.size).toBe(0);
    await scan.click();
    await panel.getByRole('button', { name: 'Cancel scan' }).click();
    await expect(scan).toBeVisible();
    await expect(panel.getByRole('alert')).toHaveCount(0);
    wasmDownloads = 0;
    await scan.click();
    await expect(panel.getByText(/Reviewed 48 frames/)).toBeVisible({ timeout: 60000 });
    for (const label of ['Lip timing', 'Expression & head', 'Hands & body', 'Character continuity'])
        await expect(panel.getByText(label, { exact: true })).toBeVisible();
    expect(models.size).toBe(3);
    expect(wasmDownloads).toBe(1);
    await panel.getByLabel('Follow one presenter across cuts').check();
    await expect(panel.getByText(/Reviewed/)).toHaveCount(0);
    expect(forbidden).toEqual([]);
});

test('Auto edit starts one local scan on selection when enabled', async ({ page }) => {
    await page.goto('/studio/review-take');
    const editor = page.getByRole('region', { name: 'Automatic edit' });
    await editor.getByLabel(/Automatically run performance checks/).check();
    await editor
        .getByLabel('Choose clips for auto edit')
        .setInputFiles(path.resolve('public/performances/films/rain.mp4'));
    const panel = editor.getByRole('region', { name: 'Performance checks' });
    await panel.getByRole('button', { name: 'Cancel scan' }).click({ timeout: 30000 });
    await expect(panel.getByRole('button', { name: /Run all four/ })).toBeVisible();
    await editor.getByLabel('Film title').fill('Updated');
    await expect(panel.getByRole('button', { name: 'Cancel scan' })).toHaveCount(0);
    await expect(panel.getByText(/Reviewed/)).toHaveCount(0);
});
