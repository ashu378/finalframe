// FF_STUDIO_URL=http://127.0.0.1:3467 node --test src/app/studio/editor/web/web.browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const base = process.env.FF_STUDIO_URL;
async function pageFor(t, width = 1360) {
    const browser = await chromium.launch({ channel: process.env.FF_BROWSER || 'chrome' });
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport: { width, height: 840 } });
    const p = await context.newPage();
    const errors = [];
    p.on('pageerror', (error) => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, []));
    p.setDefaultTimeout(7000);
    await p.goto(new URL('/studio/editor?view=web', base).href);
    const d = p.getByRole('dialog', { name: 'Web studio' }),
        f = d.frameLocator('iframe');
    const field = (name) => d.getByLabel(name, { exact: true });
    const btn = (name) => d.getByRole('button', { name, exact: true });
    const click = (name) => btn(name).click();
    const download = async (name) => {
        const [item] = await Promise.all([p.waitForEvent('download'), click(name)]);
        const chunks = [];
        for await (const chunk of await item.createReadStream()) chunks.push(chunk);
        return Buffer.concat(chunks);
    };
    await f.locator('h1').waitFor();
    await d.getByText('Saved locally').waitFor({ state: 'attached' });
    return { p, d, f, field, btn, click, download };
}
test(
    'prompt, inline editing, styles, photos, reordering, reopen, offline HTML, Scenes',
    { skip: !base },
    async (t) => {
        const { p, d, f, btn, field, click, download } = await pageFor(t);
        await field('Website prompt').fill('A dance portfolio for “Réa” in Lagos with FAQ');
        await click('Build page');
        await f.getByText('Réa', { exact: true }).first().waitFor();
        await f.locator('h1').dblclick();
        await p.keyboard.type('From stage to screen');
        await p.keyboard.press('Enter');
        await p.waitForFunction(() =>
            document.querySelector('textarea[aria-label="Website prompt"]'),
        );
        assert.equal(await field('Headline').inputValue(), 'From stage to screen');
        await click('Style');
        await field('Title font').selectOption('Typewriter');
        await click('Align center');
        await f.locator('section.center').first().waitFor();
        await click('Photos');
        const sample = await sharp({
            create: { width: 480, height: 260, channels: 3, background: '#fbb849' },
        })
            .png()
            .toBuffer();
        await field('Choose photo files').setInputFiles({
            name: 'Test upload.png',
            mimeType: 'image/png',
            buffer: sample,
        });
        await btn('Use Test upload.png').waitFor();
        await f.locator('img[alt="Test upload"]').first().waitFor();
        await click('Content');
        const hostile = 'Film <script>window.compromised=true</script> & sound';
        await field('Headline').fill(hostile);
        await f.getByText(hostile).waitFor();
        await btn('Select section 2 Story').dragTo(btn('Select section 3 Gallery'));
        await btn('Select section 2 Gallery').waitFor();
        await click('Undo');
        await btn('Select section 2 Story').waitFor();
        await click('Redo');
        await btn('Select section 2 Gallery').waitFor();
        await click('Add section');
        await click('Add FAQ');
        await btn('Select section 4 FAQ').waitFor();
        await click('Delete section');
        await d.getByText('Saved locally').waitFor({ state: 'attached' });
        await p.reload();
        await f.getByText(hostile).waitFor();
        const save = await download('Save website project');
        await click('Surf school');
        await f.getByText('Breakline', { exact: true }).waitFor();
        await field('Open project file').setInputFiles({
            name: 'Show.ffweb',
            mimeType: 'application/json',
            buffer: save,
        });
        await f.getByText(hostile).waitFor();
        await click('Preview website');
        await click('Mobile preview');
        await f.locator('h1').waitFor();
        assert.equal(await f.locator('body').evaluate((el) => el.clientWidth), 390);
        await click('Edit page');
        const html = (await download('Download HTML')).toString();
        assert.ok(html.startsWith('<!doctype html>'));
        assert.doesNotMatch(html, /<script|\ssrc="(?!data:image)|data-field=/i);
        const clean = await p.context().newPage();
        await clean.route('**/*', (r) => r.abort());
        await clean.setContent(html);
        assert.equal(await clean.locator('h1').textContent(), hostile);
        assert.ok(
            await clean
                .locator('img')
                .evaluateAll((rows) => rows.length >= 2 && rows.every((el) => el.naturalWidth > 0)),
        );
        await clean.locator('summary').first().click();
        assert.equal(await clean.locator('details[open]').count(), 1);
        await clean.close();
        await click('Use in Scenes');
        await d.waitFor({ state: 'hidden' });
        assert.ok(
            (await p.getByLabel('Scene 1 direction', { exact: true }).inputValue()).includes(
                'Film',
            ),
        );
    },
);
test(
    'phone layout keeps controls reachable and reopens the page after editing',
    { skip: !base },
    async (t) => {
        const { d, f, field, click } = await pageFor(t, 375);
        await click('Build');
        await click('Software');
        await f.getByText('Fold', { exact: true }).waitFor();
        await click('Edit');
        await field('Headline').fill('A clear calendar');
        await click('Back to page');
        await f.getByText('A clear calendar').waitFor();
        assert.equal(await d.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
        assert.equal(
            await f.locator('body').evaluate((el) => el.scrollWidth <= el.clientWidth),
            true,
        );
        await click('Preview website');
        await click('Edit page');
        await click('Back to editor');
        await d.waitFor({ state: 'hidden' });
    },
);
