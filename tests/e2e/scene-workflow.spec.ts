import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
const btn = (p: Page, name: string | RegExp) =>
    p.getByRole('button', { name, exact: typeof name === 'string' });
const demo = path.resolve('public/performances/remasters/late-order/305e226d4594');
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
test('Offline provider fixture confirms each price, recovers pending jobs and uses exact first frames', async ({
    page: p,
    baseURL,
}) => {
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
    const sources: string[] = [];
    let pending = true;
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
        const [batch] = JSON.parse(req.postData()!);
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
            for (const v of batch) if (v.kind === 'video') sources.push(v.firstFrameAssetId);
            result = batch.map((v: { kind: string }, i: number) => ({
                ok: true,
                quote: {
                    kind: v.kind,
                    projectId: 'fixture',
                    estimateId: 'id' + i,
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
    pending = false;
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
