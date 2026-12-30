import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import sharp from 'sharp';
const btn = (p: Page, name: string | RegExp) =>
    p.getByRole('button', { name, exact: typeof name === 'string' });
const demo = path.resolve('public/performances/remasters/late-order/305e226d4594');
test('One numbered shot keeps the camera move in the same quote', async ({ page }) => {
    const direction =
        'A cobalt blue KOLA ginger soda can on a Douala café counter in soft morning light. Push slowly towards the yellow sun printed on its label.';
    await page.goto('/studio/editor?view=scenes');
    await page.getByLabel('Scene script').fill('Scene 1: [5s] ' + direction);
    await btn(page, 'Build scenes').click();
    await expect(page.getByLabel('Scene 1 direction')).toHaveValue(direction);
    await expect(page.getByLabel('Scene 2 direction')).toHaveCount(0);
    await btn(page, 'Run workflow').click();
    const review = page.getByRole('dialog', { name: 'Review scene jobs' });
    await expect(review).toContainText(direction);
    await expect(review).not.toContainText('Scene 2');
    await expect(btn(page, 'Get prices')).toBeVisible();
});

test('One script, two real clips, ordered assembly and MP4', async ({ page: p, baseURL }, info) => {
    const writes: string[] = [];
    await p.route('**/*', (r) => {
        const url = new URL(r.request().url());
        if (
            r.request().method() !== 'GET' ||
            url.origin !== new URL(baseURL!).origin ||
            url.pathname.startsWith('/api/')
        ) {
            writes.push(url.pathname);
            return r.abort();
        }
        return r.continue();
    });
    await p.goto('/studio/editor?view=scenes', { timeout: 60000 });
    const button = (label: string | RegExp) => btn(p, label);
    await p
        .getByLabel('Scene script')
        .fill('Scene 1: [2s] A cafe in Douala.\nScene 2: [3s] A visitor enters.');
    await button('Build scenes').click();
    await expect(p.getByLabel('Scene 1 direction')).toHaveValue('A cafe in Douala.');
    await button('Run workflow').click();
    await expect(button('Get prices')).toBeVisible();
    await button('Close review').click();
    await button('Choose video 1').click();
    await p.getByLabel('Upload scene file').setInputFiles(path.join(demo, 'films.mp4'));
    await expect(button(/^Play take/)).toBeVisible({ timeout: 30000 });
    await button('Choose video 2').click();
    await button('Use films.mp4').click();
    await button('Move scene 2 up').click();
    await expect(p.getByLabel('Scene 1 direction')).toHaveValue('A visitor enters.');
    await p.getByLabel('Caption 1').fill('Welcome to Douala');
    await button('Canvas').click();
    await expect(button(/Clip 01/)).toBeAttached();
    await button('Edit scenes').click();
    await button('Assemble').click();
    await expect(p.locator('[aria-label^="Select Video"]')).toHaveCount(2);
    await expect(p.locator('[aria-label^="Select Captions"]')).toHaveCount(1);
    await button('Export').click();
    await button('Create MP4').click();
    await expect(p.getByRole('link', { name: 'Download MP4' })).toBeVisible({ timeout: 50000 });
    await expect
        .poll(() => p.getByLabel('Finished MP4').evaluate((x: HTMLVideoElement) => x.duration))
        .toBeCloseTo(5, 1);
    const [download] = await Promise.all([
        p.waitForEvent('download'),
        p.getByRole('link', { name: 'Download MP4' }).click(),
    ]);
    await download.saveAs(info.outputPath('cut.mp4'));
    expect(writes.filter((u) => u.startsWith('/api'))).toEqual([]);
});
async function simulatedJobs(p: Page, baseURL: string | undefined, hold: boolean) {
    test.skip(
        !baseURL?.startsWith('http://127.0.0.1:'),
        'Test only intercepts server actions on the local development server.',
    );
    const storage =
        process.env.NEXT_PUBLIC_CONVEX_URL ||
        fs
            .readFileSync('next.config.js', 'utf8')
            .match(/NEXT_PUBLIC_CONVEX_URL:[^']*'(https:[^']+)'/)![1];
    const calls: string[] = [];
    const guides: Buffer[] = [];
    const directions: string[] = [];
    const sources: string[] = [];
    let pending = hold;
    await p.route('**/*', async (r) => {
        const req = r.request(),
            u = new URL(req.url());
        if (u.origin === storage && u.pathname.startsWith('/api/storage/'))
            return r.fulfill({ contentType: 'image/jpeg', path: path.join(demo, 'posters.jpg') });
        if (u.origin !== new URL(baseURL!).origin) return r.abort();
        if (u.pathname.startsWith('/api/download/asset/'))
            return r.fulfill({ contentType: 'video/mp4', path: path.join(demo, 'films.mp4') });
        if (req.method() === 'GET' && !u.pathname.startsWith('/api/')) return r.continue();
        // Simulated React Server Action transport. Never forward a POST to any server.
        if (!req.headers()['next-action']) return r.abort();
        let body = req.postData()!;
        if (req.headers()['content-type']?.includes('multipart/form-data')) {
            const form = await new Response(new Uint8Array(req.postDataBuffer()!), {
                headers: { 'Content-Type': req.headers()['content-type'] },
            }).formData();
            body = String(form.get('0'));
            for (const value of form.values())
                if (typeof value !== 'string') guides.push(Buffer.from(await value.arrayBuffer()));
        }
        const [batch] = JSON.parse(body);
        const first = batch[0];
        let result;
        if (typeof first === 'string') {
            const kind = first.startsWith('image') ? 'image' : 'video';
            calls.push('poll ' + kind);
            result = batch.map((id: string, i: number) =>
                pending
                    ? { ok: true, status: 'pending', progress: 35 }
                    : {
                          ok: true,
                          status: 'completed',
                          progress: 100,
                          assetId: kind + i,
                          url:
                              kind === 'image'
                                  ? storage + '/api/storage/ref' + i
                                  : '/api/download/asset/' + 'a'.repeat(21) + i,
                      },
            );
        } else if (first.estimateId) {
            calls.push('confirm ' + first.kind);
            result = batch.map((v: { kind: string }, i: number) => ({
                ok: true,
                jobId: v.kind + 'Job' + i,
            }));
        } else {
            calls.push('quote ' + first.kind);
            directions.push(first.prompt);
            for (const v of batch) if (v.kind === 'video') sources.push(v.firstFrameAssetId);
            result = batch.map((v: { kind: string }, i: number) => ({
                ok: true,
                quote: {
                    kind: v.kind,
                    projectId: 'fixture',
                    estimateId: 'id-' + calls.length + '-' + i,
                    model: 'test provider',
                    maximumProviderCostUsd: 0.125,
                    credits: 1,
                    expiresAt: Date.now() + 30000,
                    hash: 'fixture',
                },
            }));
        }
        await r.fulfill({
            contentType: 'text/x-component',
            body: '0:{"a":"$@1","f":""}\n1:' + JSON.stringify(result) + '\n',
        });
    });
    return {
        calls,
        sources,
        guides,
        directions,
        finish: () => {
            pending = false;
        },
    };
}
test('Offline provider fixture confirms each price, recovers pending jobs and uses exact first frames', async ({
    page: p,
    baseURL,
}) => {
    const { calls, sources, finish } = await simulatedJobs(p, baseURL, true);
    const b = (name: string | RegExp) => btn(p, name);
    await p.goto('/studio/editor?view=scenes');
    await p.getByLabel('Scene script').fill('The customer arrives.\nThe coffee is ready.');
    await b('Build scenes').click();
    await b('Run workflow').click();
    expect(calls).toEqual([]);
    await b('Get prices').click();
    await expect(b('Generate for 2 credits')).toBeVisible();
    expect(calls).toEqual(['quote image']);
    await b('Generate for 2 credits').click();
    await expect(p.getByText('35%').first()).toBeVisible();
    await b('Back to scenes').click();
    await p.reload();
    await b('Project files').click();
    await b(/^Untitled edit/).click();
    await b(/Check jobs/).click();
    finish();
    await expect(b('Back to scenes')).toBeVisible();
    await expect(p.getByText('Ready', { exact: true }).first()).toBeVisible({ timeout: 18000 });
    await b('Back to scenes').click();
    await b('Run workflow').click();
    await b('Get prices').click();
    await expect(b('Generate for 2 credits')).toBeVisible();
    expect(sources).toEqual(['image0', 'image1']);
    await b('Generate for 2 credits').click();
    await expect(b('Continue workflow')).toBeVisible({ timeout: 30000 });
    await b('Continue workflow').click();
    await expect(p.locator('[aria-label^="Select Video"]')).toHaveCount(2);
    expect(calls.filter((v) => v.startsWith('confirm'))).toEqual(['confirm image', 'confirm video']);
});

for (const ceiling of [3, 4]) {
    test(
        'Automatic finish with ' + ceiling + ' credits and no real provider',
        async ({ page: p, baseURL }) => {
            const { calls, sources } = await simulatedJobs(p, baseURL, false);
            await p.goto('/studio/editor?view=scenes');
            await p.getByLabel('Scene script').fill('[2s] Sunrise.\n[2s] Coffee.');
            await btn(p, 'Build scenes').click();
            await btn(p, 'Run workflow').click();
            await p.getByLabel('Finish automatically').check();
            await p.getByLabel('Maximum total credits').fill('1');
            await btn(p, 'Get prices').click();
            await expect(btn(p, 'Approve up to 1 credit and run')).toBeDisabled();
            await p.getByLabel('Maximum total credits').fill(String(ceiling));
            expect(calls).toEqual(['quote image']);
            await btn(p, 'Approve up to ' + ceiling + ' credits and run').click();
            if (ceiling === 3) {
                await expect(p.getByRole('dialog').getByRole('alert')).toContainText(
                    'Credit limit reached',
                    { timeout: 30000 },
                );
                expect(calls).toEqual(['quote image', 'confirm image', 'poll image', 'quote video']);
                await btn(p, 'Back to scenes').click();
                await expect(btn(p, 'View image')).toHaveCount(2);
            } else {
                await expect(p.getByRole('link', { name: 'Download MP4' })).toBeVisible({
                    timeout: 65000,
                });
                await expect
                    .poll(() =>
                        p.getByLabel('Finished MP4').evaluate((x: HTMLVideoElement) => x.duration),
                    )
                    .toBeCloseTo(4, 1);
                expect(calls).toEqual([
                    'quote image',
                    'confirm image',
                    'poll image',
                    'quote video',
                    'confirm video',
                    'poll video',
                ]);
            }
            expect(sources).toEqual(['image0', 'image1']);
        },
    );
}

test('One prompt runs an ordered four-shot workflow across four batches', async ({
    page: p,
    baseURL,
}) => {
    const { calls } = await simulatedJobs(p, baseURL, false);
    await p.goto('/studio/editor?view=scenes');
    await p.getByLabel('Start from').selectOption('4');
    await p.getByLabel('Scene script').fill('A short ad about cocoa harvesting in Cameroon.');
    await btn(p, 'Produce from prompt').click();
    await p.getByLabel('Finish automatically').check();
    await p.getByLabel('Maximum total credits').fill('8');
    await btn(p, 'Get prices').click();
    await btn(p, 'Approve up to 8 credits and run').click();
    await expect(p.getByRole('link', { name: 'Download MP4' })).toBeVisible({ timeout: 85000 });
    expect(calls.filter((c) => c.startsWith('confirm'))).toEqual([
        'confirm image',
        'confirm image',
        'confirm video',
        'confirm video',
    ]);
    await expect
        .poll(() => p.getByLabel('Finished MP4').evaluate((x: HTMLVideoElement) => x.duration))
        .toBeCloseTo(20, 1);
});

test('The animated reference uses the masked composite after a reload', async ({ page: p, baseURL }) => {
    const fixture = await simulatedJobs(p, baseURL, true);
    await p.goto('/studio/editor?view=design');
    await btn(p, 'AI edit').click();
    const original = p.getByLabel('Retouch source', { exact: true });
    await original.waitFor();
    const bounds = await original.boundingBox();
    await p.mouse.click(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
    await p.getByLabel('Retouch instructions').fill('A polished steel cup.');
    await btn(p, 'Add to Scenes').click();
    await btn(p, 'Price image 1').click();
    await btn(p, 'Get prices').click();
    await btn(p, 'Generate for 1 credit').click();
    await expect(p.getByText('35%').first()).toBeVisible();
    await btn(p, 'Back to scenes').click();
    await expect(p).toHaveURL(/view=scenes&local=/);
    await p.reload();
    fixture.finish();
    await btn(p, /Check jobs/).click();
    await expect(p.getByText('Ready', { exact: true }).first()).toBeVisible({ timeout: 15000 });
    await btn(p, 'Back to scenes').click();
    await btn(p, 'Price video 1').click();
    await btn(p, 'Get prices').click();
    await expect(btn(p, 'Generate for 1 credit')).toBeVisible();
    expect(fixture.guides).toHaveLength(2);
    expect(fixture.sources).toEqual([undefined]);
    expect(fixture.directions[0]).toContain('polished steel cup');
    expect(fixture.directions[1]).not.toContain('polished steel cup');
    const square = await sharp(fixture.guides[0]).metadata();
    expect(square.width).toBe(square.height);
    const result = await sharp(fixture.guides[1]).metadata();
    expect([result.width, result.height]).toEqual([1920, 1080]);
    expect(fixture.calls.filter((c) => !c.startsWith('poll'))).toEqual([
        'quote image',
        'confirm image',
        'quote video',
    ]);
});

test('3D product handoff protects a returned video locally and keeps both takes after reload', async ({
    page: p,
    baseURL,
}) => {
    const { calls, guides } = await simulatedJobs(p, baseURL, false);
    const b = (name: string | RegExp) => btn(p, name);
    await p.goto('/studio/editor?view=3d');
    const studio = p.getByRole('dialog', { name: '3D studio' });
    await expect(b('Animate product')).toBeEnabled({ timeout: 30000 });
    const [download] = await Promise.all([
        p.waitForEvent('download'),
        studio.getByRole('button', { name: 'Save project' }).click(),
    ]);
    const model = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    const part = model.scene.parts[0];
    model.scene.name = 'Mock product';
    model.scene.duration = 1;
    part.keys = [
        { ...part.pose, at: 0, ease: 'Linear' },
        { ...part.pose, at: 1, roll: 5, x: 0.05, ease: 'Linear' },
    ];
    await studio.getByLabel('3D project file').setInputFiles({
        name: 'Test.ff3d',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(JSON.stringify(model)),
    });
    await expect(studio.getByLabel('Project name')).toHaveValue('Mock product');
    const [video] = await Promise.all([
        p.waitForEvent('download', { timeout: 45000 }),
        b('Download render').click(),
    ]);
    const clip = await video.path();
    await p.route('**/api/download/asset/*', route =>
        route.fulfill({ contentType: 'video/mp4', path: clip }),
    );
    await b('Animate product').click();
    await expect(b('Label linked')).toBeVisible();
    expect(calls).toEqual([]);
    await b('Price video 1').click();
    await b('Get prices').click();
    await b(/^Generate for 1 credit/).click();
    await expect(p.getByText('Ready', { exact: true }).first()).toBeVisible({ timeout: 40000 });
    expect(calls).toEqual(['quote video', 'confirm video', 'poll video']);
    expect(guides.length).toBeGreaterThan(0);
    for (const file of guides) expect((await sharp(file).metadata()).width).toBeGreaterThan(0);
    await b('Back to scenes').click();
    await expect(b('Use original')).toBeVisible();
    await p.reload();
    await b('Use original').click();
    await b('Use protected').click();
    await b('Protected').click();
    const surface = p.getByLabel('Surface', { exact: true });
    await surface.selectOption('original');
    await b('Update from original').click();
    await expect(p.getByText('3 takes', { exact: true })).toBeVisible({ timeout: 25000 });
    await b('Protected').click();
    await expect(surface).toHaveValue('original');
    await b('Close label settings').click();
    await b('Use original').click();
    await b('Use protected').click();
    await b('Assemble').click();
    await expect(p.locator('[aria-label^="Select Video"]')).toHaveAttribute('aria-label', /Protected/);
    expect(calls.length).toBe(3);
});

test('A mismatched video stays available without a second generation', async ({ page, baseURL }) => {
    const { calls } = await simulatedJobs(page, baseURL, false);
    const b = (name: string | RegExp) => btn(page, name);
    await page.goto('/studio/editor?view=3d');
    await b('Animate product').click();
    await b('Price video 1').click();
    await b('Get prices').click();
    await b('Generate for 1 credit').click();
    await expect(page.getByText(/Original saved\./)).toBeVisible({ timeout: 20000 });
    await b('Back to scenes').click();
    await page.reload();
    await expect(b(/^Play take/)).toBeVisible();
    await expect(b('Use original')).toHaveCount(0);
    await expect(b(/Check jobs/)).toHaveCount(0);
    expect(calls).toEqual(['quote video', 'confirm video', 'poll video']);
});
