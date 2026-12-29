import { test, expect } from '@playwright/test';
import path from 'node:path';

test('tour is skippable, interactive and sized for this device', async ({ page }) => {
    await page.goto('/studio/tour');
    await expect(page.getByRole('heading', { name: 'What do you want to make?' })).toBeVisible();
    for (const label of ['Picture', 'Presenter', 'Video', 'Review', 'Social']) {
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Show ' + label })).toHaveAttribute(
            'aria-current',
            'step',
        );
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.getByRole('button', { name: 'TikTok' }).click();
    await expect(page.getByText('What would you serve?')).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Show Video' }).click();
    await page.getByRole('button', { name: 'Transcript', exact: true }).click();
    await page.getByRole('button', { name: /Cut “Decaf/ }).click();
    await expect(page.getByText(/Play without/)).toBeVisible();
    await page.getByRole('button', { name: 'Skip tour' }).click();
    await expect(page.getByRole('button', { name: /Try with Table Seven/ })).toBeVisible();
});

test('cut lines, save versions, re-open decisions, export the revised clip and prepare social copy locally', async ({
    page,
    baseURL,
}) => {
    test.setTimeout(120000);
    const blocked: string[] = [];
    await page.route('**/*', async (r) => {
        const u = new URL(r.request().url());
        if (
            u.origin !== new URL(baseURL!).origin ||
            u.pathname.startsWith('/api/') ||
            r.request().method() !== 'GET'
        ) {
            blocked.push(u.pathname);
            return r.abort();
        }
        return r.continue();
    });
    const button = (name: string | RegExp) =>
        page.getByRole('button', { name, exact: typeof name === 'string' });
    await page.goto('/studio/review-take');
    await button(/Try with Table Seven/).click();
    await expect(button('Play cut')).toBeVisible({ timeout: 45000 });
    await page.getByText(/Cut by transcript/).click();
    await button('Cut line 1').click();
    await expect(button(/Select shot 2/)).toBeVisible();
    await button('Undo edit').click();
    await expect(button(/Select shot 2/)).toHaveCount(0);
    await button('Redo edit').click();
    await button(/Select shot 2/).click();
    await button('Remove selected shot').click();
    await page.getByLabel('Motion title').fill('Table Seven');
    const position = page.getByLabel('Position in shot');
    await position.fill('2.2');
    await page.getByLabel('Entrance').selectOption('wipe');
    await expect(position).toHaveValue('2.2');
    await button('Split').click();
    await button(/Select shot 2/).click();
    await button('Mute').click();
    await button('Move selected shot earlier').click();
    await expect(button('Unmute')).toBeVisible();
    await button('Play cut').click();
    await expect(button(/Select shot 2/)).toHaveAttribute('aria-pressed', 'true', { timeout: 10000 });
    await expect(button('Play cut')).toBeVisible({ timeout: 10000 });
    await button('Make cover').click();
    await page.getByLabel('Cover size').selectOption('vertical');
    await page.getByLabel('Cover title').fill('Table Seven');
    await page.getByLabel('Horizontal position').fill('75');
    const png = page.waitForEvent('download');
    await button('Save cover PNG').click();
    expect((await png).suggestedFilename()).toContain('720x1280.png');
    await button('Close cover').click();
    await button('Keep version').click();
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Save cut', exact: true }).click();
    const saved = await (await download).path();
    await button(/^V1 ·/).click();
    await expect(button(/Select shot 2/)).toHaveCount(0);
    await button(/^V2 ·/).click();
    await expect(button(/Select shot 2/)).toBeVisible();
    await button('Duplicate').click();
    await page.getByLabel('Open saved cut').setInputFiles(saved);
    await expect(button(/Select shot 3/)).toHaveCount(0);
    await page.getByLabel('Film title').fill('Coffee day');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await button('Create MP4 · 0 credits').click();
    await expect(page.getByText('Frame count and track timing verified.')).toBeVisible({
        timeout: 60000,
    });
    const player = page.getByLabel('Automatic edit preview');
    await expect
        .poll(() => player.evaluate((el: HTMLVideoElement) => Math.round(el.duration * 10)))
        .toBe(52);
    await button('Prepare social posts').click();
    await expect(page.getByLabel('Instagram caption')).toHaveValue(/Coffee day/);
    await page.getByLabel('Instagram caption').fill('Instagram version');
    await button('YouTube').click();
    await expect(page.getByLabel('YouTube description')).toHaveValue(/Coffee day/);
    await button('Instagram').click();
    await expect(page.getByLabel('Instagram caption')).toHaveValue('Instagram version');
    expect(blocked).toEqual([]);
});

test('only explicit confirmations hand off a video and create a paused reply rule', async ({ page }) => {
    const actions: string[] = [];
    const id = 'a'.repeat(24);
    let date = '';
    await page.route('https://upload.invalid/demo', (r) => {
        actions.push(r.request().method());
        return r.fulfill({
            status: 200,
            headers: {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'PUT',
                'Access-Control-Allow-Headers': 'content-type',
            },
            body: '',
        });
    });
    await page.route('**/api/social', async (r) => {
        const { command } = r.request().postDataJSON();
        actions.push(command.action);
        if (command.draft) date = command.draft.date;
        const json =
            command.action === 'accounts'
                ? { accounts: [{ name: 'Demo', id, platform: 'instagram', profileId: 'b'.repeat(24) }] }
                : command.action === 'upload'
                  ? { uploadId: 'id', uploadUrl: 'https://upload.invalid/demo' }
                  : command.action === 'schedule'
                    ? { id, status: 'scheduled' }
                    : { id, status: 'paused' };
        return r.fulfill({ json });
    });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await page.goto('/studio/social');
    await page
        .getByLabel('Social video')
        .setInputFiles(path.resolve('public/performances/remasters/late-order/305e226d4594/films.mp4'));
    await page.getByLabel('Instagram caption').fill('What happens at the café?');
    await page.getByLabel('Time zone').selectOption('cm');
    await page.getByLabel('Publish time').fill('2099-04-04T14:30');
    await expect(page.getByRole('link', { name: 'Calendar reminder' })).toBeVisible();
    expect(actions).toEqual([]);
    await page.getByText('Connect channels', { exact: true }).click();
    await page.getByLabel('Zernio API key').fill('not-a-real-key');
    await button('Load channels').click();
    await button('Review schedule').click();
    await expect(page.getByText(/Douala \(UTC\+1\) · Channel audience/)).toBeVisible();
    expect(actions).toEqual(['accounts']);
    await button('Schedule post').click();
    await expect(page.getByText(/Post · scheduled/)).toBeVisible();
    expect(date).toBe('2099-04-04T13:30:00.000Z');
    await button('Replies').click();
    await page.getByLabel('Keyword', { exact: true }).fill('GUIDE');
    await page.getByLabel('Private message').fill('Your guide.');
    await button('Review rule').click();
    expect(actions.filter((x) => x !== 'OPTIONS')).toEqual(['accounts', 'upload', 'PUT', 'schedule']);
    await button('Save paused rule').click();
    await expect(page.getByText(/Rule · paused/)).toBeVisible();
    expect(actions.at(-1)).toBe('create');
    await button('Disconnect this tab').click();
    await expect(page.getByText('Connect channels', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
