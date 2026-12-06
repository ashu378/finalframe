/** Signed-in browser regression. Uses a dedicated reviewer account and creates projects in its studio. */
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

async function review() {
    const {
        FINALFRAME_REVIEW_ORIGIN: origin,
        FINALFRAME_REVIEW_EMAIL: email,
        FINALFRAME_REVIEW_PASSWORD: password,
    } = process.env;
    if (!origin || !email || !password)
        throw new Error(
            'Supply the review app origin and dedicated reviewer credentials.',
        );
    const site = new URL(origin);
    if (
        site.protocol !== 'https:' &&
        !['localhost', '127.0.0.1'].includes(site.hostname)
    )
        throw new Error('Use HTTPS for remote sign-in.');
    const browser = await chromium.launch({
        executablePath: process.env.WEBSITE_CHROME_PATH || undefined,
        args: ['--autoplay-policy=no-user-gesture-required'],
    });
    try {
        const page = await browser.newPage();
        await page.goto(new URL('/login', site).href);
        await page.getByLabel('Email address').fill(email);
        await page.getByLabel('Password', { exact: true }).fill(password);
        await page.getByRole('button', { name: 'Log in', exact: true }).click();
        await page.waitForURL('**/dashboard');
        await page.goto(new URL('/dashboard/website', site).href);
        await page
            .getByLabel('Public website')
            .fill(
                process.env.FINALFRAME_REVIEW_WEBSITE ||
                    'https://www.usefinalframe.xyz',
            );
        await page
            .getByRole('button', { name: 'Create storyboard from website' })
            .click();
        await page.locator('canvas').waitFor({ timeout: 150000 });
        await page
            .getByRole('button', { name: 'Export MP4 with music' })
            .click();
        await page
            .getByRole('status')
            .filter({ hasText: 'Film and editable revision saved.' })
            .waitFor({ timeout: 95000 });
        assert.equal(
            await page.getByRole('link', { name: 'Download MP4' }).count(),
            1,
        );
        await page.reload();
        await page
            .getByLabel('Open a saved version')
            .selectOption({ index: 1 });
        await page.locator('canvas').waitFor();
        console.log(
            'PASS signed-in website import, export, project storage and reopen.',
        );
        if (process.env.FINALFRAME_REVIEW_FOOTAGE) {
            await page.goto(new URL('/dashboard/recut', site).href);
            await page
                .getByLabel(/Source footage/)
                .setInputFiles(process.env.FINALFRAME_REVIEW_FOOTAGE);
            await page.getByRole('button', { name: 'Analyze source' }).click();
            const editor = page.getByLabel('Describe your edit');
            await editor.waitFor({ timeout: 180000 });
            for (const request of [
                'Make a vertical short with the first complete line, the closing line and captions.',
                'Keep the audio and captions. Replace only the last picture with a cutaway starting at source second 0.3.',
            ]) {
                await editor.fill(request);
                await page
                    .getByRole('button', { name: 'Plan this edit' })
                    .click();
                await page
                    .getByRole('button', { name: 'Approve and render' })
                    .click({ timeout: 150000 });
                await page
                    .getByRole('link', { name: 'Download edited video' })
                    .waitFor({ timeout: 160000 });
            }
            await page.reload();
            await page.getByLabel(/Reopen or undo/).selectOption({ index: 1 });
            await editor.waitFor();
            console.log(
                'PASS signed-in source analysis, edit, revision, render and reopen.',
            );
        }
    } finally {
        await browser.close();
    }
}
review().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
