import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    blankSelection,
    colorRegion,
    editSelection,
    expansion,
    sizeLimit,
    viewport,
} from './retouch-selection.ts';

test('Wand matches contiguous pixels within tolerance and stops at color or alpha boundaries', () => {
    const image = { width: 6, height: 3, data: new Uint8ClampedArray(6 * 3 * 4) };
    const values = [15, 15, 20, 15, 255, 15, 15, 80, 15, 15, 255, 15, 15, 15, 15, 15, 255, 15];
    values.forEach((v, i) => image.data.set([v, v, v, i === 12 ? 0 : 255], i * 4));
    const indices = (spans) => {
        const out = [];
        for (let i = 0; i < spans.length; i += 3)
            for (let n = 0; n < spans[i + 2]; n++) out.push(spans[i + 1] * image.width + spans[i] + n);
        return out.sort((a, b) => a - b);
    };
    assert.deepEqual(indices(colorRegion(image, { x: 0, y: 0 }, 0)), [0, 1, 6]);
    assert.deepEqual(indices(colorRegion(image, { x: 0, y: 0 }, 3)), [0, 1, 2, 3, 6, 8, 9, 13, 14, 15]);
    assert.deepEqual(indices(colorRegion(image, { x: 5, y: 0 }, 3)), [5, 11, 17]);
    assert.deepEqual(indices(colorRegion(image, { x: -1, y: 0 }, 3)), []);
});
test('Mask clear, inversion, undo and redo preserve the correct path order', () => {
    const mark = { kind: 'Brush', path: [{ x: 5, y: 10 }], diameter: 3, subtract: false };
    const drawn = editSelection(blankSelection(), { type: 'add', mark });
    const inverted = editSelection(drawn, { type: 'invert' });
    const cleared = editSelection(inverted, { type: 'clear' });
    assert.deepEqual(cleared.current, { marks: [], invert: true });
    const undone = editSelection(cleared, { type: 'undo' });
    assert.deepEqual(undone.current, inverted.current);
    assert.deepEqual(editSelection(undone, { type: 'redo' }).current, cleared.current);
    assert.equal(editSelection(undone, { type: 'invert' }).redo.length, 0);
});
test('Odd dimensions distribute expansion without losing a source pixel', () => {
    const doc = { w: 901, h: 1600 };
    assert.deepEqual(viewport(doc, expansion(doc, 1)), { x: 349, y: 0, w: 1600, h: 1600 });
    const large = { w: 4096, h: 4096 };
    assert.equal(sizeLimit(viewport(large, expansion(large))), false);
});
