// Render deterministic, per-frame product and motion cutaways with Chromium.
const fs = require('node:fs'),
    http = require('node:http'),
    path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright-core');
const [dest, ...shots] = process.argv.slice(2);
const types = {
    '.html': 'text/html',
    '.js': 'application/javascript',
    '.glb': 'model/gltf-binary',
};
const library = path.resolve(path.dirname(require.resolve('three')), '..');
const threeShots = new Set([
    'turntable',
    'one-hand',
    'clay-foot',
    'offcut',
    'taste-test',
    'colour-pass',
    'night-shift',
    'small-print',
    'prototype',
]);
async function main() {
    fs.mkdirSync(dest, { recursive: true });
    const server = http.createServer((req, res) => {
        const route = new URL(req.url, 'http://localhost').pathname;
        const base = route.startsWith('/three/') ? library : __dirname;
        const file = path.resolve(
            base,
            '.' + (base === library ? route.slice(6) : route),
        );
        if (!file.startsWith(base + path.sep) || !fs.existsSync(file)) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, {
            'content-type':
                types[path.extname(file)] || 'application/octet-stream',
        });
        fs.createReadStream(file).pipe(res);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_PATH,
        headless: true,
        args: ['--use-angle=metal', '--ignore-gpu-blocklist'],
    });
    try {
        for (const shot of shots) {
            const output = path.join(dest, shot + '.mp4');
            if (fs.existsSync(output)) continue;
            const page = await browser.newPage({
                viewport: { width: 640, height: 640 },
            });
            page.on('pageerror', (err) => console.error(shot, err));
            await page.goto(
                'http://127.0.0.1:' +
                    server.address().port +
                    '/' +
                    (threeShots.has(shot) ? 'products' : 'graphics') +
                    '.html?shot=' +
                    encodeURIComponent(shot),
            );
            await page.waitForFunction(
                () => typeof window.drawFrame === 'function',
            );
            const proc = spawn(
                process.env.FFMPEG || 'ffmpeg',
                [
                    '-v',
                    'error',
                    '-y',
                    '-f',
                    'image2pipe',
                    '-framerate',
                    '25',
                    '-i',
                    '-',
                    '-c:v',
                    'libx264',
                    '-threads',
                    '2',
                    '-pix_fmt',
                    'yuv420p',
                    '-crf',
                    '16',
                    output + '.tmp.mp4',
                ],
                { stdio: ['pipe', 'inherit', 'inherit'] },
            );
            const closed = new Promise((resolve, reject) => {
                proc.on('close', (c) =>
                    c ? reject(Error('Encoder failed ' + c)) : resolve(),
                );
                proc.on('error', reject);
            });
            for (let frame = 0; frame < 175; frame++) {
                const data = await page.evaluate(
                    ([n, total]) => window.drawFrame(n, total),
                    [frame, 175],
                );
                if (!proc.stdin.write(Buffer.from(data, 'base64')))
                    await new Promise((resolve) =>
                        proc.stdin.once('drain', resolve),
                    );
            }
            proc.stdin.end();
            await closed;
            fs.renameSync(output + '.tmp.mp4', output);
            await page.close();
            console.log('Rendered', shot);
        }
    } finally {
        await browser.close();
        server.close();
    }
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
