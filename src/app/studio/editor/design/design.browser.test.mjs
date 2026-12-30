// FF_STUDIO_URL=http://127.0.0.1:3467 node --test design.browser.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const base = process.env.FF_STUDIO_URL;
test('Design, mask, export and reopen in project media', { skip: !base }, async (t) => {
    const browser = await chromium.launch({ channel: process.env.FF_BROWSER || 'chrome' });
    t.after(() => browser.close());
    const p = await browser.newPage({ viewport: { width: 1320, height: 800 } });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(new URL('/studio/editor?view=design', base).href);
    const studio = p.getByRole('dialog', { name: 'Design studio' });
    const button = (name) => studio.getByRole('button', { name, exact: true });
    const field = (name) => studio.getByLabel(name, { exact: true });
    const canvas = field('Design preview');
    const download = async () => {
        const [file] = await Promise.all([
            p.waitForEvent('download'),
            button('Download design').click(),
        ]);
        return sharp(await file.path());
    };
    const drag = async (x, y, dx, dy) => {
        await p.mouse.move(x, y);
        await p.mouse.down();
        await p.mouse.move(x + dx, y + dy, { steps: 5 });
        await p.mouse.up();
    };
    await studio.waitFor();
    await button('Text').click();
    await field('Text content').fill('Hello studio');
    await button('Duplicate layer').click();
    await button('Send backward').click();
    await button('Bring forward').click();
    await button('Delete layer').click();
    await button('Lock Hello studio').click();
    assert.ok(await button('Delete layer').isDisabled());
    await button('Unlock Hello studio').click();
    await button('Hide Hello studio').click();
    await button('Show Hello studio').click();
    await button('Shape').click();
    await button('Add Star').click();
    const before = Number(await field('Layer width').inputValue());
    const handle = await button('Resize right bottom').boundingBox();
    await drag(handle.x + handle.width / 2, handle.y + handle.height / 2, 30, 30);
    assert.ok(Number(await field('Layer width').inputValue()) > before);
    await button('Undo').click();
    assert.equal(+(await field('Layer width').inputValue()), before);
    await button('Redo').click();
    assert.ok(+(await field('Layer width').inputValue()) > before);
    const box = await canvas.boundingBox();
    await drag(box.x + box.width / 2, box.y + box.height / 2, 50, 50);
    assert.ok(+(await field('Center X').inputValue()) > 960);
    await button('Canvas').click();
    await button('Blank').click();
    await field('Transparent PNG').check();
    const sample = await sharp({
        create: { width: 480, height: 270, channels: 4, background: '#ff0000' },
    })
        .png()
        .toBuffer();
    await studio
        .locator('input[type=file][multiple]')
        .setInputFiles({ name: 'Red.png', mimeType: 'image/png', buffer: sample });
    await button('Erase').click();
    const midX = box.x + box.width / 2,
        midY = box.y + box.height / 2;
    await p.mouse.click(midX, midY);
    const png = await download();
    const meta = await png.metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ['png', 1920, 1080]);
    const pixel = async (image) => [
        ...(await image.extract({ left: 960, top: 540, width: 1, height: 1 }).raw().toBuffer()),
    ];
    assert.deepEqual(await pixel(png), [0, 0, 0, 0]);
    await button('Lift erased pixels').click();
    assert.deepEqual(await pixel(await download()), [255, 0, 0, 255]);
    await button('Undo').click();
    assert.deepEqual(await pixel(await download()), [0, 0, 0, 0]);
    await button('Text').click();
    await field('Text content').fill('Editable after reload');
    await button('Hide Editable after reload').click();
    await button('Brief').click();
    await field('Edit brief').fill('Move the sun to the left.');
    const [design] = await Promise.all([p.waitForEvent('download'), button('Save design').click()]);
    assert.match(design.suggestedFilename(), /\.ffdesign$/);
    await p.reload();
    await field('Layered design file').setInputFiles({
        name: 'Broken.ffdesign',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('Oops'),
    });
    await button('Dismiss error').click();
    await field('Layered design file').setInputFiles(await design.path());
    await button('Show Editable after reload').click();
    assert.equal(await field('Text content').inputValue(), 'Editable after reload');
    await button('Hide Editable after reload').click();
    await button('Brief').click();
    assert.equal(await field('Edit brief').inputValue(), 'Move the sun to the left.');
    await button('Red.png').click();
    assert.deepEqual(await pixel(await download()), [0, 0, 0, 0]);
    await button('Restore').click();
    await p.mouse.click(midX, midY);
    assert.deepEqual(await pixel(await download()), [255, 0, 0, 255]);
    await button('Crop').click();
    await field('Crop zoom').press('End');
    await drag(midX, midY, 20, 20);
    await field('Saturation').press('Home');
    await field('Download format').selectOption('jpg');
    const jpg = await download();
    assert.equal((await jpg.metadata()).format, 'jpeg');
    const [r, g, b] = await pixel(jpg);
    assert.ok(r === g && g === b && r > 0 && r < 255);
    await button('Use image').click();
    await studio.waitFor({ state: 'hidden' });
    await p.getByRole('button', { name: 'Edit image', exact: true }).first().click();
    await button('Fit photo').waitFor();
    await p.setViewportSize({ width: 390, height: 844 });
    await button('Add and manage layers').click();
    await button('Text').click();
    await field('Text content').fill('Mobile title');
    assert.ok(await canvas.isVisible());
    assert.equal(await studio.evaluate((d) => d.scrollWidth), 390);
    await button('Brief').click();
    await field('Edit brief').fill('Change the sky.');
    await button('Add to canvas').click();
    await studio.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
});

test(
    'Contact sheets become real scene frames and angle plans keep separate camera directions',
    { skip: !base },
    async (t) => {
        const browser = await chromium.launch({ channel: process.env.FF_BROWSER || 'chrome' });
        t.after(() => browser.close());
        const p = await browser.newPage({ viewport: { width: 1320, height: 800 } });
        p.setDefaultTimeout(12000);
        await p.route('**/*', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
        const button = (name) => p.getByRole('button', { name, exact: true });
        const enter = async () => {
            await p.goto(new URL('/studio/editor?view=design', base).href);
            await p
                .getByRole('dialog', { name: 'Design studio' })
                .getByRole('button', { name: 'Brief' })
                .click();
        };
        await enter();
        await p.getByLabel('Edit brief').fill('One\nTwo\nThree\nFour');
        await button('2 × 2 grid').click();
        await p.getByLabel('Scene 4 direction').waitFor();
        assert.equal(await p.getByLabel('Scene 4 direction').inputValue(), 'Four');
        const thumbs = await p
            .getByRole('button', { name: 'View image' })
            .evaluateAll((bs) => bs.map((b) => b.style.backgroundImage));
        assert.equal(new Set(thumbs).size, 4);
        await enter();
        await button('Plan four camera angles').click();
        await p.getByLabel('Scene 4 direction').waitFor();
        const views = await p
            .locator('input[aria-label^="Camera "]')
            .evaluateAll((bs) => bs.map((b) => b.value));
        assert.equal(new Set(views).size, 4);
        assert.equal(await button('Reference · change').count(), 4);
    },
);
