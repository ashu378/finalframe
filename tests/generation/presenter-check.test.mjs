import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    portraitIssue,
    checkPortrait,
    voiceClip,
    portraitFrame,
    suggestedEnd,
} from '../../public/performance-engine/presenter-check.mjs';

const front = {
    1: [250, 250],
    33: [170, 200],
    263: [330, 200],
    168: [250, 190],
    61: [200, 280],
    291: [300, 280],
    13: [250, 280],
    14: [250, 284],
};
const issue = (...faces) => portraitIssue(faces, 500, 640);
test('one clear face is required, including when the first is valid', () => {
    assert.match(issue(), /No clear face/);
    assert.match(issue(front, front), /More than one/);
    assert.equal(issue(front), '');
    assert.equal(issue({ ...front, 1: [275, 250] }), '');
    assert.match(issue({ ...front, 1: [310, 250] }), /straight on/);
    assert.match(issue({ ...front, 263: [330, 245] }), /straight on/);
    assert.match(issue({ ...front, 14: [250, 318] }), /relaxed/);
    assert.match(issue({ ...front, 10: [250, -5] }), /outside/);
    assert.match(portraitIssue([front], 1100, 1400), /small/);
});
function recording(value) {
    const data = new Float32Array(48 * 32000).fill(value);
    return { length: data.length, numberOfChannels: 1, sampleRate: 32000, getChannelData: () => data };
}
test('a 48 second recording becomes exactly the reviewed range, preserving the source', async () => {
    const input = recording(0.25);
    input.getChannelData()[32000 * 5] = -0.5;
    assert.throws(() => voiceClip(input, 0, 48), /1 and 30/);
    for (const bad of [
        [-1, 2],
        [0, 0.9],
        [2, 1],
        [47, 50],
        [2, NaN],
    ])
        assert.throws(() => voiceClip(input, ...bad));
    const clip = voiceClip(input, 5, 27.48);
    assert.equal(clip.type, 'audio/wav');
    const view = new DataView(await clip.arrayBuffer());
    assert.equal(view.getUint32(24, true), 32000);
    assert.equal(view.getUint32(40, true), 22.48 * 32000 * 2);
    assert.equal(view.getInt16(44, true), -16383);
    assert.equal(input.getChannelData()[32000 * 5], -0.5);
    assert.ok(voiceClip(input, 18, 48).size < 2000000);
});
test('silence, corrupt samples and overloaded recordings fail before upload', () => {
    for (const value of [0, NaN, 0.0002, 1, -1])
        assert.throws(() => voiceClip(recording(value), 0, 4), /quiet|overloaded/);
});

test('camera framing fits the model and never extends outside the image', () => {
    for (const [format, ratio] of [
        ['VERTICAL', 9 / 16],
        ['LANDSCAPE', 16 / 9],
        ['SQUARE', 1],
    ]) {
        const frame = portraitFrame({ width: 2304, height: 3456, centerX: 0.9, centerY: 0.15 }, format);
        assert.equal(frame.w / frame.h, ratio);
        assert.ok(
            frame.w <= 1920 &&
                frame.h <= 1920 &&
                frame.x >= 0 &&
                frame.x + frame.sourceW <= 2304 &&
                frame.y >= 0 &&
                frame.y + frame.sourceH <= 3456,
        );
    }
});
test('a long voice memo has a quiet suggested end, a short one stays whole', () => {
    const audio = recording(0.2);
    audio.getChannelData(0).fill(0, 22 * 32000, 22.5 * 32000);
    const end = suggestedEnd({ ...audio, duration: 48 });
    assert.ok(end > 22 && end < 22.5);
    assert.equal(suggestedEnd({ ...audio, duration: 12.5 }), 12.5);
});

test('a stalled checker retries once, respects the face result and releases its workers', async () => {
    const original = { Worker: globalThis.Worker, createImageBitmap: globalThis.createImageBitmap };
    let tries = 0,
        stopped = 0;
    globalThis.createImageBitmap = async () => ({ width: 500, height: 640, close() {} });
    globalThis.Worker = class {
        postMessage() {
            if (++tries === 2) this.onmessage({ data: { faces: [front, front] } });
            else this.onerror();
        }
        terminate() {
            stopped++;
        }
    };
    try {
        await assert.rejects(checkPortrait({ size: 1000 }), /More than one/);
        assert.equal(tries, 2);
        assert.equal(stopped, 2);
        await assert.rejects(checkPortrait({ size: 1000 }), /Photo check unavailable/);
        assert.equal(tries, 4);
        assert.equal(stopped, 4);
    } finally {
        for (const [key, value] of Object.entries(original)) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    }
});
