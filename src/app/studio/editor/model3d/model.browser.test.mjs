// FF_STUDIO_URL=http://127.0.0.1:3467 node --test src/app/studio/editor/model3d/model.browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const base = process.env.FF_STUDIO_URL;
async function setup(t, mobile = false) {
    const browser = await chromium.launch({ channel: process.env.FF_BROWSER || 'chrome' });
    t.after(() => browser.close());
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1350, height: 830 };
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(16000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
        if (
            route.request().method() !== 'GET' ||
            url.origin !== new URL(base).origin ||
            url.pathname.startsWith('/api/')
        )
            return route.abort();
        return route.continue();
    });
    await page.goto(new URL('/studio/editor?view=3d', base).href);
    const studio = page.getByRole('dialog', { name: '3D studio' });
    const btn = (name) => studio.getByRole('button', { name, exact: true });
    const field = (name) => studio.getByLabel(name, { exact: true });
    await studio.waitFor();
    await page.waitForFunction(() => document.querySelector('[aria-label="Download render"]:enabled'));
    const download = async (name = 'Download render') => {
        const [file] = await Promise.all([
            page.waitForEvent('download', { timeout: 90000 }),
            btn(name).click(),
        ]);
        assert.equal(await file.failure(), null);
        return file;
    };
    return { page, studio, btn, field, download, errors };
}

test(
    '3D object edits, turntable, uploaded artwork, scene file, PNG and editor handoff',
    { skip: !base },
    async (t) => {
        const { page, studio, btn, field, download, errors } = await setup(t);
        const canvas = field('3D scene');
        const drag = async (dx, dy) => {
            const box = await canvas.boundingBox();
            const x = box.x + box.width / 2,
                y = box.y + box.height / 2;
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + dx, y + dy, { steps: 5 });
            await page.mouse.up();
        };
        await btn('Camera').click();
        const before = Number(await field('Orbit').inputValue());
        await drag(86, 32);
        assert.notEqual(Number(await field('Orbit').inputValue()), before);
        await btn('Undo').click();
        assert.equal(Number(await field('Orbit').inputValue()), before);
        await btn('Add Bottle').click();
        await btn('Duplicate object').click();
        await btn('Hide Bottle 2').click();
        await btn('Show Bottle 2').click();
        await btn('Delete object').click();
        await btn('Select Bottle').click();
        await btn('Delete object').click();
        await btn('Select Can').click();
        await btn('Move tool').click();
        await drag(33, 0);
        assert.ok(Number(await field('X').inputValue()) > 0);
        await btn('Undo').click();
        await btn('Light').click();
        await btn('Sunset').click();
        assert.equal(await field('Background').inputValue(), '#ffb382');
        await btn('Object').click();
        await btn('Matte').click();
        assert.equal(await field('Roughness').inputValue(), '0.84');
        await field('Label text').fill('CITRUS');
        await btn('Float').click();
        await btn('Next key').click();
        assert.equal(await field('Motion playhead').inputValue(), '60');
        await field('Key easing').selectOption('Linear');
        await field('Motion playhead').press('ArrowRight');
        await btn('Add key').click();
        await btn('Delete key').click();
        await field('Motion playhead').press('Home');
        const artwork = await sharp({
            create: { width: 512, height: 512, channels: 4, background: '#ff0000' },
        })
            .png()
            .toBuffer();
        await field('Label artwork').setInputFiles({
            name: 'art.png',
            mimeType: 'image/png',
            buffer: artwork,
        });
        await btn('Remove artwork').waitFor();
        await field('Project name').fill('Citrus motion');
        const scene = await download('Save project');
        assert.equal(scene.suggestedFilename(), 'Citrus motion.ff3d');
        const saved = JSON.parse(await readFile(await scene.path(), 'utf8'));
        assert.equal(saved.scene.parts[0].keys.length, 3);
        assert.match(saved.scene.parts[0].artwork, /^data:image\/png;base64,/);
        await page.reload();
        await field('3D project file').setInputFiles(await scene.path());
        await btn('Remove artwork').waitFor();
        assert.equal(await field('Project name').inputValue(), 'Citrus motion');
        await field('Export format').selectOption('png');
        const image = await download();
        const png = sharp(await image.path());
        const { width, height } = await png.metadata();
        assert.deepEqual([width, height], [1080, 1080]);
        const [r, g, b] = await png
            .extract({ left: 540, top: 540, width: 1, height: 1 })
            .raw()
            .toBuffer();
        assert.ok(r > 145 && r > g * 2 && r > b * 2, 'Label artwork rendered on the product');
        await field('Export format').selectOption('alpha');
        const alpha = await download();
        const corner = await sharp(await alpha.path())
            .extract({ left: 0, top: 0, width: 1, height: 1 })
            .raw()
            .toBuffer();
        assert.equal(corner[3], 0, 'Transparent PNG excludes the backdrop');
        await btn('Use image').click();
        await studio.waitFor({ state: 'hidden' });
        await page.getByRole('button', { name: 'Select Video · Citrus motion.png' }).waitFor();
        assert.deepEqual(errors, []);
    },
);
test(
    'mobile controls and rendered H.264 animation survive timeline import',
    { skip: !base },
    async (t) => {
        const { page, studio, btn, field, download, errors } = await setup(t, true);
        assert.equal(await studio.evaluate((el) => el.scrollWidth), 390);
        await btn('Objects').click();
        await btn('Add Carton').click();
        await btn('Objects').click();
        await btn('Delete object').click();
        await btn('Objects').click();
        await btn('Select Can').click();
        await field('Clip length').selectOption('1');
        await btn('Play motion').click();
        await page.waitForFunction(
            () => Number(document.querySelector('[aria-label="Motion playhead"]').value) > 0,
        );
        await btn('Pause motion').click();
        const file = await download();
        assert.match(file.suggestedFilename(), /\.mp4$/);
        const bytes = await readFile(await file.path());
        const stats = await page.evaluate(async (source) => {
            const video = document.createElement('video');
            video.src = URL.createObjectURL(
                new Blob([Uint8Array.from(atob(source), (c) => c.charCodeAt(0))], {
                    type: 'video/mp4',
                }),
            );
            await new Promise((ok, no) => {
                video.onloadeddata = ok;
                video.onerror = no;
            });
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 160;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, 160, 160);
            const first = canvas.toDataURL();
            await new Promise((ok) => {
                video.onseeked = ok;
                video.currentTime = 0.5;
            });
            ctx.drawImage(video, 0, 0, 160, 160);
            URL.revokeObjectURL(video.src);
            return [video.videoWidth, video.videoHeight, video.duration, canvas.toDataURL() !== first];
        }, bytes.toString('base64'));
        assert.deepEqual(stats, [720, 720, 1, true]);
        await btn('Use video').click();
        await studio.waitFor({ state: 'hidden', timeout: 90000 });
        await page.getByRole('button', { name: 'Select Video · Luma studio.mp4' }).waitFor();
        assert.deepEqual(errors, []);
    },
);

// Build one real indexed GLB from a torus without external fixtures.
async function modelFile(uri) {
    const { TorusGeometry } = await import('three');
    const model = new TorusGeometry(1, 0.34, 16, 56);
    const positions = model.getAttribute('position').array;
    const indices = model.getIndex().array;
    const bin = Buffer.concat([Buffer.from(positions.buffer), Buffer.from(indices.buffer)]);
    const json = JSON.stringify({
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0, scale: [0.9, 1, 1] }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
        materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.96, 0.03, 0.1, 1] } }],
        buffers: [{ byteLength: bin.length, uri }],
        bufferViews: [
            { buffer: 0, byteLength: positions.byteLength },
            { buffer: 0, byteLength: indices.byteLength, byteOffset: positions.byteLength },
        ],
        accessors: [
            {
                bufferView: 0,
                componentType: 5126,
                type: 'VEC3',
                count: positions.length / 3,
                min: [-1.34, -1.34, -0.34],
                max: [1.34, 1.34, 0.34],
            },
            { bufferView: 1, componentType: 5123, type: 'SCALAR', count: indices.length },
        ],
    });
    const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
    const header = Buffer.alloc(20);
    [0x46546c67, 2, 28 + text.length + bin.length, text.length, 0x4e4f534a].forEach((n, i) =>
        header.writeUInt32LE(n, 4 * i),
    );
    const tail = Buffer.alloc(8);
    tail.writeUInt32LE(bin.length, 0);
    tail.writeUInt32LE(0x004e4942, 4);
    return {
        name: 'Ruby.glb',
        mimeType: 'model/gltf-binary',
        buffer: Buffer.concat([header, text, tail, bin]),
    };
}

test(
    'GLB import rejects remote buffers and keeps local mesh geometry through save and reopen',
    { skip: !base },
    async (t) => {
        const { page, studio, btn, field, download, errors } = await setup(t);
        const remote = [];
        page.on('request', (request) => {
            if (request.url().includes('example.invalid')) remote.push(request.url());
        });
        await field('GLB model').setInputFiles(await modelFile('https://example.invalid/geometry.bin'));
        await studio.getByRole('alert').waitFor();
        assert.match(await studio.getByRole('alert').innerText(), /Embed/);
        await btn('Dismiss error').click();
        assert.deepEqual(remote, []);
        await field('GLB model').setInputFiles(await modelFile());
        await btn('Select Ruby').waitFor();
        await btn('Camera').click();
        await btn('Front').click();
        await btn('Object').click();
        await btn('Spin').click();
        const scene = await download('Save project');
        await page.reload();
        await field('3D project file').setInputFiles(await scene.path());
        await btn('Select Ruby').waitFor();
        await field('Export format').selectOption('png');
        const file = await download();
        const pixels = await sharp(await file.path())
            .removeAlpha()
            .raw()
            .toBuffer();
        const pixel = (x, y) => [...pixels.slice((y * 1080 + x) * 3, (y * 1080 + x) * 3 + 3)];
        const [r, g] = pixel(716, 540);
        assert.ok(r > g * 1.5, 'GLB geometry uses the imported red finish');
        const [innerR, innerG] = pixel(540, 540);
        assert.ok(Math.abs(innerR - innerG) < 35, 'the hole of the torus remains open');
        assert.deepEqual(errors, []);
    },
);
