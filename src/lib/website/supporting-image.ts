import { execFile } from 'node:child_process';
import { join } from 'node:path';
import type { WebsiteScene } from './types';

let busy = false;

/** The optional local image worker receives only the public brand brief. */
export async function addSupportingImage(
    scene: WebsiteScene,
    signal: AbortSignal,
) {
    const python = process.env.FINALFRAME_WEBSITE_IMAGE_PYTHON;
    if (
        scene.productImage ||
        !python ||
        !process.env.FINALFRAME_WEBSITE_IMAGE_MODEL_DIR ||
        busy
    )
        return;
    busy = true;
    try {
        const jpeg = await new Promise<Buffer>((resolve, reject) => {
            const child = execFile(
                python,
                [join(process.cwd(), 'scripts/website/supporting-image.py')],
                {
                    signal,
                    timeout: 85000,
                    encoding: 'buffer',
                    maxBuffer: 500000,
                    env: {
                        ...process.env,
                        HF_HUB_OFFLINE: '1',
                        TRANSFORMERS_OFFLINE: '1',
                    },
                },
                (error, stdout) => (error ? reject(error) : resolve(stdout)),
            );
            child.stdin?.on('error', () => {});
            child.stdin?.end(
                JSON.stringify({
                    brand: scene.brand,
                    headline: scene.headline,
                    color: scene.color,
                }),
            );
        });
        if (jpeg.length > 2 && jpeg[0] === 255 && jpeg[1] === 216)
            scene.supportingImage = jpeg.toString('base64');
    } catch {
        if (signal.aborted) throw new Error('Capture cancelled.');
        console.warn('Website supporting image unavailable on this worker.');
    } finally {
        busy = false;
    }
}
