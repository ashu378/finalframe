// All runtime assets are served by Final Frame. Never fetch executable code
// from a third-party host in a user's editing session.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const assets = path.join(root, 'public/vision-1.5.0');
const vision = path.join(root, 'node_modules/@mediapipe/tasks-vision');
const models = {
    face_landmarker: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
    hand_landmarker: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
    pose_landmarker_lite: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
};
async function model(name) {
    const file = path.join(assets, name + '.task');
    const correct = (bytes) => createHash('sha256').update(bytes).digest('hex') === models[name];
    const cached = await fs.readFile(file).catch(() => null);
    if (cached && correct(cached)) return;
    const folder = name.replace(/_lite$/, '');
    const address =
        'https://storage.googleapis.com/mediapipe-models/' +
        folder +
        '/' +
        name +
        '/float16/1/' +
        name +
        '.task';
    for (let i = 0; i < 3; i++) {
        try {
            const response = await fetch(address, {
                signal: AbortSignal.timeout(90000),
                redirect: 'error',
            });
            if (!response.ok) throw Error('Could not download ' + name);
            const bytes = Buffer.from(await response.arrayBuffer());
            if (!correct(bytes)) throw Error('Unexpected model data for ' + name);
            await fs.writeFile(file, bytes);
            return;
        } catch (err) {
            if (i === 2) throw err;
        }
    }
}
async function main() {
    if (JSON.parse(await fs.readFile(path.join(vision, 'package.json'), 'utf8')).version !== '1.5.0')
        throw Error('Review the vision runtime version before updating the published models.');
    await fs.mkdir(assets, { recursive: true });
    // This separate module is loaded only when the browser cannot decode an iPhone photo.
    const heic = path.join(root, 'node_modules/heic-to');
    const decoder = path.join(assets, 'heic-to-1.6.7');
    if (JSON.parse(await fs.readFile(path.join(heic, 'package.json'), 'utf8')).version !== '1.6.7')
        throw Error('Update the versioned HEIC worker import before publishing a new release.');
    await fs.mkdir(decoder, { recursive: true });
    await fs.copyFile(path.join(heic, 'dist/next/heic-to.js'), path.join(decoder, 'heic-to.js'));
    await fs.copyFile(path.join(heic, 'LICENSE'), path.join(decoder, 'LICENSE.txt'));
    for (const file of ['vision_bundle.js', 'LICENSE', 'NOTICE'])
        await fs.copyFile(path.join(vision, file), path.join(assets, file));
    for (const name of await fs.readdir(path.join(vision, 'wasm'))) {
        if (/^vision_wasm_.*\.(js|wasm)$/.test(name))
            await fs.copyFile(path.join(vision, 'wasm', name), path.join(assets, name));
    }
    await Promise.all(Object.keys(models).map(model));
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
