import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { blank, item, pose, split } from '../../src/lib/timeline/model';
import { setTransition, transitionMix } from '../../src/lib/timeline/transitions';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, name: string) =>
    page.getByLabel(name, { exact: true }).filter({ visible: true });

async function twoStills(page: Page) {
    await page.goto('/studio/editor');
    const files = await Promise.all(
        ['red', 'blue'].map(async (color) => ({
            name: color + '.png',
            mimeType: 'image/png',
            buffer: await sharp({ create: { width: 160, height: 90, channels: 3, background: color } })
                .png()
                .toBuffer(),
        })),
    );
    await page.getByLabel('Import files').setInputFiles(files);
    await button(page, 'Select Video · blue.png').press('Enter');
    if (await button(page, 'Inspector').isVisible()) await button(page, 'Inspector').click();
    await expect(field(page, 'Start (s)')).toHaveValue('4');
}

test.beforeEach(async ({ page, baseURL }) => {
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
        if (
            url.origin !== new URL(baseURL!).origin ||
            url.pathname.startsWith('/api/') ||
            route.request().method() !== 'GET'
        )
            return route.abort();
        return route.continue();
    });
    page.on('pageerror', (e) => {
        throw e;
    });
});

test('two-shot transitions composite both layers and respect masks in the preview and MP4', async ({
    page,
}) => {
    test.setTimeout(90000);
    await twoStills(page);
    const transition = field(page, 'Transition in');
    await transition.selectOption('crossfade');
    const read = () =>
        page.getByLabel('Timeline preview').evaluate((canvas: HTMLCanvasElement) => {
            const ctx = canvas.getContext('2d')!;
            return [0.25, 0.75].map((x) => [
                ...ctx.getImageData(canvas.width * x, canvas.height / 2, 1, 1).data,
            ]);
        });
    await expect(field(page, 'Start (s)')).toHaveValue('3.5');
    await expect.poll(async () => (await read())[0][0]).toBeGreaterThan(90);
    await expect.poll(async () => (await read())[0][2]).toBeGreaterThan(90);
    await transition.selectOption('wipe');
    await expect.poll(read).toEqual([
        [0, 0, 255, 255],
        [255, 0, 0, 255],
    ]);
    await field(page, 'Mask shape').selectOption('ellipse');
    await field(page, 'Invert mask').check();
    await expect.poll(read).toEqual([
        [16, 17, 21, 255],
        [255, 0, 0, 255],
    ]);
    await button(page, 'Export').click();
    await button(page, 'Create MP4').click();
    const player = page.getByLabel('Finished MP4');
    await expect(player).toBeVisible({ timeout: 60000 });
    const result = await player.evaluate(async (v: HTMLVideoElement) => {
        await new Promise<void>((done) => {
            v.onseeked = () => done();
            v.currentTime = 3.75;
        });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(v, 0, 0, 300, 150);
        return {
            duration: v.duration,
            masked: ctx.getImageData(75, 75, 1, 1).data[2],
            outgoing: ctx.getImageData(225, 75, 1, 1).data[0],
        };
    });
    expect(result.duration).toBeCloseTo(7.5, 1);
    expect(result.masked).toBeLessThan(40);
    expect(result.outgoing).toBeGreaterThan(225);
});

test('shuttle, range cuts, track locks and editable keyframes', async ({ page }) => {
    await twoStills(page);
    const btn = (name: string) => button(page, name);
    await btn('Add keyframe').click();
    await page.keyboard.press('Shift+ArrowRight');
    await field(page, 'X %').fill('86');
    await field(page, 'X %').press('Enter');
    await expect(field(page, 'Key time (s)')).toHaveValue('1');
    await field(page, 'Keyframe easing').selectOption('smooth');
    await btn('Previous keyframe').click();
    await expect(field(page, 'X %')).toHaveValue('50');
    await btn('Next keyframe').click();
    await expect(field(page, 'X %')).toHaveValue('86');
    await page.keyboard.press('i');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('o');
    await page.keyboard.press('Shift+l');
    await expect(btn('Loop playback')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('j');
    await expect(btn('Shuttle backward')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('l');
    await page.keyboard.press('l');
    await expect(btn('Stop shuttle')).toHaveText('2×');
    await page.keyboard.press('k');
    await expect(btn('Play')).toBeVisible();
    await btn('Lock Voice').click();
    await expect(btn('Cut marked range')).toBeDisabled();
    await btn('Lock Voice').click();
    await btn('Cut marked range').click();
    await expect(page.locator('[aria-label^="Select Video"]')).toHaveCount(3);
    await btn('Undo').click();
    await expect(page.locator('[aria-label^="Select Video"]')).toHaveCount(2);
});

test('splits preserve a partial easing curve and transition ramps follow both audio sources', () => {
    const title = item('Titles', 2);
    title.keyframes = [0, 1.8, 3.5].map((at, index) => ({
        ...pose(title, 0),
        at,
        x: 25 * index,
        opacity: index / 2,
        ease: 'smooth',
    }));
    const [a, b] = split(title, 2.8);
    for (let i = 0; i < 120; i++) {
        const clip = i < 24 ? a : b;
        const original = pose(title, i / 120);
        const sampled = pose(clip, (i / 30 + title.start - clip.start) / clip.length);
        expect(sampled.x).toBeCloseTo(original.x, 6);
        expect(sampled.opacity).toBeCloseTo(original.opacity, 6);
    }
    const project = { ...blank(), items: [0, 4, 8].map((at) => item('Video', at)) };
    const mixed = setTransition(project, project.items[1], 'crossfade', 0.5);
    expect(mixed.items.map((clip) => clip.start)).toEqual([0, 3.5, 7.5]);
    const level = transitionMix(mixed);
    expect(level(mixed.items[0], 3.875)).toBeCloseTo(0.25);
    expect(level(mixed.items[1], 0.375)).toBeCloseTo(0.75);
    expect(setTransition(mixed, mixed.items[1]).items.map((clip) => clip.start)).toEqual([0, 4, 8]);
});
