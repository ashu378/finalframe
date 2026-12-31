import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    compatiblePhoto,
    compatibleFiles,
    isHeicPhoto,
} from '../../public/performance-engine/photo-input.mjs';
import { preparePortrait } from '../../public/performance-engine/presenter-check.mjs';

test('recognizes iPhone extensions and HEIF types with missing filename or MIME', async () => {
    assert.ok(isHeicPhoto(new File([], 'IMG_014.HEIC')));
    assert.ok(isHeicPhoto(new File([], 'a.HeIf')));
    assert.ok(isHeicPhoto(new Blob([], { type: 'image/heif' })));
    assert.ok(isHeicPhoto(new Blob([], { type: 'image/heic' })));
    const files = ['photo.jpg', 'logo.png', 'clip.mov', 'voice.m4a', 'still.heic.png'].map(
        (name) => new File(['original'], name),
    );
    const result = await compatibleFiles(files);
    files.forEach((file, i) => assert.equal(result[i], file));
    await assert.rejects(compatiblePhoto(new File([], 'empty.heic')), /non-empty/);
    await assert.rejects(preparePortrait({ size: 16000001, name: 'huge.heic' }), /16 MB/);
});

test('converts once before framing and never bypasses the two-face check', async () => {
    const source = new File(['input'], 'Portrait.HEIC');
    let conversions = 0;
    let draws = 0;
    const previous = new Map();
    function mock(key, value) {
        previous.set(key, globalThis[key]);
        globalThis[key] = value;
    }
    mock('createImageBitmap', async (file) => {
        if (file === source) conversions++;
        return { width: 720, height: 1280, close() {} };
    });
    mock('document', {
        createElement: () => ({
            getContext: () => ({
                fillRect() {},
                drawImage() {
                    draws++;
                },
            }),
            toBlob: (done, type) => done(new Blob(['converted'], { type })),
        }),
    });
    mock(
        'Worker',
        class {
            postMessage() {
                this.onmessage({ data: { faces: [{}, {}] } });
            }
            terminate() {}
        },
    );
    try {
        const [a, b] = await Promise.all([compatiblePhoto(source), compatiblePhoto(source)]);
        assert.equal(a, b);
        assert.equal(a.name, 'Portrait.jpg');
        assert.equal(a.type, 'image/jpeg');
        assert.equal(await source.text(), 'input');
        assert.equal(await a.text(), 'converted');
        await assert.rejects(preparePortrait(source), /More than one/);
        assert.equal(conversions, 1);
        assert.equal(draws, 1);
    } finally {
        for (const [key, value] of previous) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    }
});
