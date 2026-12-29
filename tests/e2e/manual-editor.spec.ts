import { test, expect, type Page, type Locator } from '@playwright/test';
import path from 'node:path';

const dir = path.resolve('public/performances/remasters/late-order/305e226d4594');
const button = (p: Page, name: string | RegExp) =>
    p.getByRole('button', { name, exact: typeof name === 'string' });
async function drag(p: Page, target: Locator, x: number, y: number) {
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    const at = [box.x + box.width / 2, box.y + box.height / 2];
    await p.mouse.move(at[0], at[1]);
    await p.mouse.down();
    await p.mouse.move(at[0] + x, at[1] + y, { steps: 7 });
    await p.mouse.up();
}
async function picture(p: Page) {
    await expect
        .poll(
            () =>
                p.getByLabel('Timeline preview').evaluate((node: HTMLCanvasElement) => {
                    const data = node.getContext('2d')!.getImageData(0, 0, node.width, node.height).data;
                    for (let i = 0; i < data.length; i += 400) if (data[i] > 90) return true;
                    return false;
                }),
            { timeout: 20000 },
        )
        .toBeTruthy();
}
test.beforeEach(async ({ page, baseURL }) => {
    await page.route('**/*', (route) => {
        const req = route.request(),
            url = new URL(req.url());
        if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
        if (
            req.method() !== 'GET' ||
            url.origin !== new URL(baseURL!).origin ||
            url.pathname.startsWith('/api/')
        )
            return route.abort();
        return route.continue();
    });
    page.on('pageerror', (e) => {
        throw e;
    });
});
test('Canvas, time edits, scrubbing, history and local reopen', async ({ page: p }, info) => {
    const btn = (name: string | RegExp) => button(p, name);
    await p.goto('/studio/editor?demo=table-seven');
    await expect(btn('Play')).toBeEnabled({ timeout: 45000 });
    await picture(p);
    await btn('Canvas').click();
    await expect(p.getByLabel('Brief', { exact: true })).toHaveValue(/flat white/);
    if (info.project.name === 'desktop') {
        const node = p.locator('header').filter({ hasText: 'Table Seven.mp4' });
        const was = (await node.boundingBox())!.x;
        await drag(p, node, 25, 40);
        await expect.poll(async () => (await node.boundingBox())!.x).toBeGreaterThan(was + 10);
        await btn('Video plan').first().click();
        await btn('Save & review AI plan').click();
        await expect(btn('Save & open planner')).toBeVisible();
        await btn('Close dialog').click();
    }
    await btn('Timeline').first().click();
    await btn('Play').click();
    await p.waitForTimeout(550);
    await btn('Pause').click();
    await btn('Split').click();
    await expect(p.locator('[aria-label^="Select Video"]')).toHaveCount(2);
    await btn('Undo').click();
    await expect(p.locator('[aria-label^="Select Video"]')).toHaveCount(1);
    await btn('Captions').click();
    const lines = p.locator('[aria-label^="Cut line "]'),
        n = await lines.count();
    expect(n).toBeGreaterThan(2);
    await btn('Cut line 1').click();
    await expect(lines).toHaveCount(n - 1);
    await btn('Undo').click();
    await expect(lines).toHaveCount(n);
    await btn('Save project').click();
    await expect(p.getByText('Saved in this browser.')).toBeVisible();
    await btn('Project files').click();
    await btn('New edit').click();
    await expect(btn(/Try Table Seven/)).toBeVisible();
    await btn('Project files').click();
    await btn(/^Table Seven/).click();
    await expect(btn('Play')).toBeEnabled();
    await picture(p);
});
test('Trim, detach sound, composite, capture and download a real MP4', async ({ page: p }, info) => {
    const mobile = info.project.name === 'mobile';
    const btn = (name: string | RegExp) => button(p, name);
    await p.goto('/studio/editor');
    await expect(btn(/Try Table Seven/)).toBeVisible({ timeout: 35000 });
    const importFile = (file: string) =>
        p.getByLabel('Import files').setInputFiles(path.join(dir, file));
    await importFile('films.mp4');
    await expect(btn('Play')).toBeEnabled({ timeout: 30000 });
    await picture(p);
    if (mobile) await btn('Inspector').click();
    const length = p.getByLabel('Length (s)').filter({ visible: true });
    async function shorten(n: number) {
        await length.fill(String(n));
        await length.press('Enter');
        await expect(length).toHaveValue(String(n));
    }
    if (!mobile) {
        const first = Number(await length.inputValue());
        await drag(p, p.getByLabel('Trim right'), -100, 0);
        expect(Number(await length.inputValue())).toBeLessThan(first - 1);
        await btn('Undo').click();
    }
    await shorten(3);
    await btn('Detach audio').click();
    await expect(p.locator('[aria-label^="Select Voice"]')).toHaveCount(1);
    await importFile('posters.jpg');
    await btn('+ Overlay').nth(1).click();
    if (mobile) await btn('Inspector').click();
    await shorten(2);
    if (mobile) await btn('Media').click();
    await btn('Add title').click();
    const label = p.getByLabel('Text content').filter({ visible: true });
    await label.fill('Douala');
    await shorten(3);
    if (!mobile) {
        const handle = btn('Resize layer');
        await expect(handle).toBeVisible();
        const start = (await handle.boundingBox())!.x;
        await drag(p, handle, 24, 0);
        await expect.poll(async () => (await handle.boundingBox())!.x).toBeGreaterThan(start + 8);
    }
    await btn('Save frame to media').click();
    await expect(btn(/^Add Frame .*png/)).toBeVisible();
    await btn('Export').click();
    await btn('Create MP4').click();
    const download = p.getByRole('link', { name: 'Download MP4' });
    await expect(download).toBeVisible({ timeout: 60000 });
    const finished = p.getByLabel('Finished MP4');
    await expect.poll(() => finished.evaluate((v: HTMLVideoElement) => v.duration)).toBeCloseTo(3, 1);
    const [file] = await Promise.all([p.waitForEvent('download'), download.click()]);
    await file.saveAs(info.outputPath('manual.mp4'));
    expect(await file.failure()).toBeNull();
});
test('A connected photo enters the edit, a cut can close gaps, and sources can be recovered', async ({
    page: p,
}, info) => {
    const btn = (name: string | RegExp) => button(p, name);
    await p.goto('/studio/editor?view=canvas');
    await expect(p.getByLabel('Brief', { exact: true })).toBeVisible({ timeout: 30000 });
    await p.getByLabel('Brief', { exact: true }).fill('A quiet morning in a coffee shop');
    await p.getByLabel('Import files').setInputFiles(path.join(dir, 'posters.jpg'));
    if (info.project.name === 'desktop') {
        await btn('Connect from posters.jpg').click();
        await btn('Connect to Video edit').click();
        await expect(btn('In timeline')).toBeVisible();
    } else {
        await btn('Add to edit').click();
    }
    await btn('Timeline').first().click();
    await picture(p);
    await btn('Add posters.jpg').click();
    const clips = p.locator('[aria-label^="Select Video"]');
    await expect(clips).toHaveCount(2);
    await btn('Ripple delete').click();
    await expect(clips).toHaveCount(1);
    await btn('Undo').click();
    await btn('Lock Video').click();
    await expect(btn('Ripple delete')).toBeDisabled();
    await btn('Lock Video').click();
    p.once('dialog', (d) => void d.accept());
    await btn('Remove posters.jpg from project').click();
    await expect(clips).toHaveCount(0);
    await btn('Undo').click();
    await expect(clips).toHaveCount(2);
});
test('Quick edit opens an independent timeline and keeps its cut on return', async ({ page: p }) => {
    await p.goto('/studio/review-take');
    const edit = p.getByRole('region', { name: 'Automatic edit' });
    await edit
        .getByLabel('Choose clips for auto edit')
        .setInputFiles(path.resolve('public/performances/films/rain.mp4'));
    const enter = edit.getByRole('button', { name: /Open cut in timeline/ });
    await expect(enter).toBeEnabled({ timeout: 45000 });
    await enter.click();
    await expect(button(p, 'Play')).toBeEnabled({ timeout: 30000 });
    await picture(p);
    await button(p, 'Add title').click();
    p.once('dialog', (d) => void d.accept());
    await button(p, 'Back to quick edit').click();
    await expect(enter).toBeEnabled();
    await expect(edit.getByRole('button', { name: 'Select shot 1, rain.mp4' })).toBeVisible();
});
test('An image plan saves the connected files locally before opening the planner', async ({
    page: p,
}, info) => {
    test.skip(
        info.project.name !== 'desktop',
        'The mobile layout is covered by the edit and download checks.',
    );
    // Stop at the planner boundary. This test cannot submit a plan or send media.
    await p.route('**/dashboard/create?**', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<main>Planner boundary</main>' }),
    );
    await p.goto('/studio/editor?view=canvas');
    await p.getByLabel('Brief', { exact: true }).fill('Coffee in Douala');
    await p.getByLabel('Import files').setInputFiles(path.join(dir, 'posters.jpg'));
    await expect(button(p, 'Connect from posters.jpg')).toBeVisible();
    await button(p, 'Video plan').click();
    await p.getByLabel('Video plan', { exact: true }).fill('Slow push toward the counter');
    await button(p, 'Save & review AI plan').click();
    await button(p, 'Save & open planner').click();
    await p.waitForURL('**/dashboard/create?**');
    expect(new URL(p.url()).searchParams.get('mode')).toBe('IMAGES');
    expect(new URL(p.url()).searchParams.get('canvas')).toBe('1');
    const { project, node } = await p.evaluate(() => JSON.parse(sessionStorage.getItem('ff-plan')!));
    expect(node).toBeTruthy();
    expect(project).toBeTruthy();
    await p.goto('/studio/editor?view=canvas&local=' + project);
    await expect(p.getByLabel('Brief', { exact: true })).toHaveValue('Coffee in Douala');
    await expect(p.getByLabel('Video plan', { exact: true })).toHaveValue(
        'Slow push toward the counter',
    );
    await expect(button(p, 'Connect from posters.jpg')).toBeVisible();
});
