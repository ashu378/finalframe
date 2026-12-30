// node --test retouch.browser.test.mjs
// Also set FF_STUDIO_URL to include the editor / Scenes integration check.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import sharp from 'sharp';

async function browserPage(t) {
    const b = await chromium.launch({ channel: process.env.FF_BROWSER || 'chrome' });
    t.after(() => b.close());
    return b.newPage({ viewport: { width: 1280, height: 800 } });
}

// A browser canvas is essential for compositing tests. Serve only the four
// local modules to this isolated page. No dev server, provider or token needed.
async function isolated(t) {
    const page = await browserPage(t);
    const modules = new Map();
    for (const name of ['retouch', 'retouch-selection', 'render', 'document']) {
        const code = await readFile(new URL('./' + name + '.ts', import.meta.url), 'utf8');
        modules.set(
            '/' + name,
            ts.transpileModule(code, {
                compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
            }).outputText,
        );
    }
    await page.route('**/*', (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
        if (!modules.has(path)) return route.abort();
        return route.fulfill({ contentType: 'text/javascript', body: modules.get(path) });
    });
    await page.goto('https://studio.test/');
    return page;
}

test('Area edits and expansion preserve every protected RGBA pixel across a square model round trip', async (t) => {
    const p = await isolated(t);
    const checks = await p.evaluate(async () => {
        const { surface, imageFile } = await import('./render');
        const { prepareRetouch, compositeRetouch, initialDirection } = await import('./retouch');
        const { noMargins } = await import('./retouch-selection');
        const source = surface(103, 57);
        const rgba = source.createImageData(103, 57);
        for (let i = 0; i < rgba.data.length; i += 4) {
            rgba.data[i] = (i * 37) % 211;
            rgba.data[i + 1] = (i * 17) % 253;
            rgba.data[i + 2] = 27;
            rgba.data[i + 3] = i % 5 === 0 ? 150 : i % 7 === 0 ? 0 : 255;
        }
        source.putImageData(rgba, 0, 0);
        const read = async (file) => {
            const b = await createImageBitmap(file);
            const c = surface(b.width, b.height);
            c.drawImage(b, 0, 0);
            b.close();
            return c.getImageData(0, 0, c.canvas.width, c.canvas.height);
        };
        const initial = source.getImageData(0, 0, 103, 57).data;
        const edited = surface(256, 256);
        edited.fillStyle = '#04c266';
        edited.fillRect(0, 0, 256, 256);
        const result = await imageFile(edited.canvas, 'Proposal');
        const marks = [
            {
                kind: 'Brush',
                diameter: 15,
                path: [
                    { x: 5, y: 5 },
                    { x: 80, y: 25 },
                ],
            },
            {
                kind: 'Rectangle',
                path: [
                    { x: 10, y: 20 },
                    { x: 55, y: 40 },
                ],
            },
            {
                kind: 'Lasso',
                path: [
                    { x: 75, y: 47 },
                    { x: 95, y: 8 },
                    { x: 99, y: 45 },
                ],
            },
            { kind: 'Brush', subtract: true, diameter: 7, path: [{ x: 17, y: 28 }] },
        ];
        const stats = [];
        for (const mode of ['Inpaint', 'Remove object', 'Replace background', 'Expand canvas']) {
            const margins =
                mode === 'Expand canvas' ? { left: 12, right: 24, top: 17, bottom: 3 } : noMargins;
            const options = {
                mode,
                selection: { marks, invert: mode === 'Replace background' },
                margins,
                direction: initialDirection,
                description: 'a'.repeat(420),
            };
            const plan = await prepareRetouch(source.canvas, options, 'Test');
            const { original, mask, reference, instruction } = plan;
            const merged = await compositeRetouch(plan, result);
            const a = await read(original),
                m = await read(mask),
                b = await read(merged),
                guide = await read(reference);
            let selected = 0,
                kept = 0,
                wrongSource = 0,
                changed = 0,
                missed = 0;
            for (let y = 0; y < b.height; y++)
                for (let x = 0; x < b.width; x++) {
                    const i = (y * b.width + x) * 4;
                    const sx = x - margins.left,
                        sy = y - margins.top;
                    const inside = sx >= 0 && sx < 103 && sy >= 0 && sy < 57;
                    if (inside) {
                        for (let k = 0; k < 4; k++)
                            if (a.data[i + k] !== initial[(sy * 103 + sx) * 4 + k]) wrongSource++;
                    }
                    if (!m.data[i + 3]) {
                        kept++;
                        for (let k = 0; k < 4; k++) if (a.data[i + k] !== b.data[i + k]) changed++;
                    } else if (m.data[i + 3] === 255) {
                        selected++;
                        if (
                            b.data[i] !== 4 ||
                            b.data[i + 1] !== 194 ||
                            b.data[i + 2] !== 102 ||
                            b.data[i + 3] !== 255
                        )
                            missed++;
                    }
                }
            const hole = m.data[(28 * b.width + 17) * 4 + 3];
            const covered = m.data[(28 * b.width + 31) * 4 + 3];
            stats.push({
                mode,
                kept,
                selected,
                wrongSource,
                changed,
                missed,
                hole,
                covered,
                width: b.width,
                height: b.height,
                type: merged.type,
                square: guide.width === guide.height,
                bytes: reference.size,
                characters: instruction.length,
            });
        }
        return stats;
    });
    for (const c of checks) {
        assert.equal(c.wrongSource, 0, c.mode + ' original');
        assert.equal(c.changed, 0, c.mode + ' protected');
        assert.equal(c.missed, 0, c.mode + ' selected');
        assert.ok(
            c.selected > 0 && c.kept > 0 && c.square && c.bytes <= 4_000_000 && c.characters <= 900,
        );
        assert.equal(c.type, 'image/png');
        if (c.mode === 'Expand canvas') {
            assert.deepEqual([c.width, c.height, c.kept], [139, 77, 103 * 57]);
        } else {
            assert.deepEqual([c.width, c.height], [103, 57]);
            assert.deepEqual([c.hole, c.covered], c.mode === 'Replace background' ? [255, 0] : [0, 255]);
        }
    }
});

test('Full-frame edits unpad portraits and bound a high-entropy guide under the upload limit', async (t) => {
    const p = await isolated(t);
    const report = await p.evaluate(async () => {
        const { surface, imageFile } = await import('./render');
        const { prepareRetouch, compositeRetouch, initialDirection } = await import('./retouch');
        const { noMargins } = await import('./retouch-selection');
        const original = surface(80, 160);
        const settings = {
            mode: 'Change angle',
            selection: { marks: [], invert: false },
            margins: noMargins,
            direction: { ...initialDirection, angle: -75 },
            description: 'a'.repeat(420),
        };
        const plan = await prepareRetouch(original.canvas, settings, 'Portrait');
        const mock = surface(160, 160);
        mock.fillStyle = 'red';
        mock.fillRect(0, 0, 160, 160);
        mock.fillStyle = 'blue';
        mock.fillRect(40, 0, 80, 160);
        const result = await compositeRetouch(plan, await imageFile(mock.canvas, 'Proposal'));
        const image = await createImageBitmap(result);
        const proof = surface(image.width, image.height);
        proof.drawImage(image, 0, 0);
        const rgb = proof.getImageData(0, 0, image.width, image.height).data;
        const noisy = surface(1536, 1536);
        const data = noisy.createImageData(1536, 1536);
        let n = 12345;
        for (let i = 0; i < data.data.length; i++) {
            n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
            data.data[i] = i % 4 === 3 ? 255 : n >>> 24;
        }
        noisy.putImageData(data, 0, 0);
        const large = await prepareRetouch(noisy.canvas, { ...settings, mode: 'Relight' }, 'Noisy');
        return {
            w: image.width,
            h: image.height,
            blue: rgb.every((v, i) => v === [0, 0, 255, 255][i % 4]),
            masked: !!plan.mask,
            description: plan.instruction,
            guideBytes: large.reference.size,
            format: large.reference.type,
        };
    });
    assert.equal(report.masked, false);
    assert.deepEqual([report.w, report.h, report.blue], [80, 160, true]);
    assert.match(report.description, /75 degrees to camera left/);
    assert.ok(report.description.length <= 900);
    assert.ok(report.guideBytes <= 4_000_000);
    assert.equal(report.format, 'image/jpeg');
});

const base = process.env.FF_STUDIO_URL;
test(
    'AI edit tools prepare a reference in Scenes with no production calls',
    { skip: !base },
    async (t) => {
        const p = await browserPage(t);
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.route('**/*', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
        p.setDefaultTimeout(9000);
        await p.goto(new URL('/studio/editor?view=design', base).href);
        await p.getByRole('button', { name: 'AI edit', exact: true }).click();
        const edit = p.getByRole('dialog', { name: 'AI edit', exact: true });
        const button = (name) => edit.getByRole('button', { name, exact: true });
        const label = (name) => edit.getByLabel(name, { exact: true });
        const box = await label('Retouch source').boundingBox();
        const drag = async (x, y, dx, dy) => {
            await p.mouse.move(box.x + box.width * x, box.y + box.height * y);
            await p.mouse.down();
            await p.mouse.move(box.x + box.width * (x + dx), box.y + box.height * (y + dy), {
                steps: 5,
            });
            await p.mouse.up();
        };
        const alpha = () =>
            label('Edit selection').evaluate(
                (c) =>
                    c
                        .getContext('2d')
                        .getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[3],
            );
        const submit = button('Add to Scenes');
        assert.ok(await submit.isDisabled());
        await drag(0.3, 0.5, 0.4, 0);
        await p.waitForFunction(() => {
            const c = document.querySelector('canvas[aria-label="Edit selection"]');
            return (
                c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1)
                    .data[3] === 255
            );
        });
        await button('Undo selection').click();
        await p.waitForFunction(() => {
            const c = document.querySelector('canvas[aria-label="Edit selection"]');
            return (
                c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1)
                    .data[3] === 0
            );
        });
        await button('Redo selection').click();
        const blue = await sharp({
            create: { width: 200, height: 200, channels: 4, background: '#0000ff' },
        })
            .png()
            .toBuffer();
        await label('Reference image').setInputFiles({
            name: 'Tile.png',
            mimeType: 'image/png',
            buffer: blue,
        });
        await button('Remove reference').waitFor();
        await edit.getByText('Position reference').click();
        await label('Reference zoom').press('End');
        assert.equal(await label('Reference zoom').inputValue(), '500');
        await button('Reset position').click();
        assert.equal(await label('Reference zoom').inputValue(), '100');
        assert.ok(await submit.isEnabled());
        assert.equal(await alpha(), 255);
        await button('Remove object').click();
        assert.ok(await submit.isDisabled());
        await button('Rectangle').click();
        await drag(0.25, 0.25, 0.5, 0.5);
        assert.ok(await submit.isEnabled());
        await button('Replace background').click();
        await button('Wand').click();
        await label('Color tolerance').press('Home');
        await p.mouse.click(box.x + box.width * 0.02, box.y + box.height * 0.02);
        await label('Retouch instructions').fill('A mountain range');
        assert.ok(await submit.isEnabled());
        await button('Change angle').click();
        await button('Reverse').click();
        assert.equal(await label('Orbit').inputValue(), '180');
        await button('Relight').click();
        await button('Light from below').click();
        assert.equal(await button('Light from below').getAttribute('aria-pressed'), 'true');
        await button('Expand canvas').click();
        await button('1:1').click();
        assert.equal(await label('Top').inputValue(), '420');
        await p.setViewportSize({ width: 390, height: 844 });
        await label('Edit mode').selectOption('Inpaint');
        await button('Remove reference').waitFor();
        await submit.click();
        await p.getByText('Price edit', { exact: true }).first().waitFor();
        assert.ok(await p.getByText('Retouch guide', { exact: true }).first().isVisible());
        assert.deepEqual(errors, []);
    },
);

test('Positioned reference pixels appear only inside the mask and invalid selections are rejected', async (t) => {
    const p = await isolated(t);
    const result = await p.evaluate(async () => {
        const { surface, imageFile } = await import('./render');
        const { prepareRetouch, compositeRetouch, initialDirection } = await import('./retouch');
        const { noMargins } = await import('./retouch-selection');
        const source = surface(100, 100),
            photo = surface(100, 100);
        source.fillStyle = '#008800';
        source.fillRect(0, 0, 100, 100);
        photo.fillStyle = '#ff0000';
        photo.fillRect(0, 0, 50, 100);
        photo.fillStyle = '#0000ff';
        photo.fillRect(50, 0, 50, 100);
        const ingredient = await createImageBitmap(photo.canvas);
        const mark = {
            kind: 'Rectangle',
            path: [
                { x: 20, y: 20 },
                { x: 60, y: 60 },
            ],
        };
        const options = {
            mode: 'Inpaint',
            selection: { marks: [mark], invert: false },
            margins: noMargins,
            direction: initialDirection,
            description: '',
            ingredient,
            placement: { zoom: 2, focusX: 100, focusY: 50 },
        };
        const plan = await prepareRetouch(source.canvas, options, 'Insert');
        async function color(file, pos) {
            const image = await createImageBitmap(file);
            const c = surface(image.width, image.height);
            c.drawImage(image, 0, 0);
            image.close();
            return [...c.getImageData(c.canvas.width * pos, c.canvas.height * pos, 1, 1).data];
        }
        let mismatch = false,
            empty = false;
        const wrong = await imageFile(surface(10, 20).canvas, 'Wrong');
        try {
            await compositeRetouch({ ...plan, mask: wrong }, plan.reference);
        } catch (e) {
            mismatch = e.message.includes('different canvas size');
        }
        try {
            await prepareRetouch(
                source.canvas,
                { ...options, selection: { marks: [mark, { ...mark, subtract: true }], invert: false } },
                'Empty',
            );
        } catch (e) {
            empty = e.message.includes('selection is empty');
        }
        return {
            center: await color(plan.reference, 0.4),
            protected: await color(plan.reference, 0.9),
            original: await color(plan.original, 0.4),
            inserted: await color(plan.mask, 0.4),
            untouched: await color(plan.mask, 0.9),
            mismatch,
            empty,
        };
    });
    assert.ok(result.center[2] > result.center[0] && result.center[2] > result.center[1]);
    assert.deepEqual(result.protected, [0, 136, 0, 255]);
    assert.deepEqual(result.original, result.protected);
    assert.deepEqual(result.inserted, [255, 255, 255, 255]);
    assert.deepEqual(result.untouched, [0, 0, 0, 0]);
    assert.ok(result.mismatch && result.empty);
});
