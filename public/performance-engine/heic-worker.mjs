// Unmodified heic-to 1.6.7, LGPL-3.0, https://www.npmjs.com/package/heic-to/v/1.6.7
// License at /vision-1.5.0/heic-to-1.6.7/LICENSE.txt
import { heicTo } from '/vision-1.5.0/heic-to-1.6.7/heic-to.js';

self.onmessage = async ({ data }) => {
    try {
        const image = await heicTo({ blob: data, type: 'bitmap' });
        self.postMessage(image, [image]);
    } catch {
        self.postMessage(null);
    }
};
