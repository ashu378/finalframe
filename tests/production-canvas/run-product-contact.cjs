const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Matrix4 } = require('three');
const { load } = require('../recipes/backend-fixture.cjs');
const { preserveForeground, condensation, shouldChill } = load(
    'src/app/studio/editor/model3d/contact.ts',
);
const drink = { kind: 'Can', label: 'Sparkling Yuzu' };
const pixels = (rgb, width = 192, height = 192) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) data.set(rgb, i);
    return { data, width, height };
};
test('Only appropriate cold drink surfaces get beads automatically', () => {
    assert.equal(shouldChill(drink, 'auto', 'Warm lighting'), true);
    assert.equal(shouldChill(drink, 'original', ''), false);
    assert.equal(shouldChill(drink, 'auto', 'No condensation'), false);
    assert.equal(shouldChill({ kind: 'Bottle', label: 'Shampoo' }, 'auto', ''), false);
    assert.equal(shouldChill({ kind: 'Carton' }, 'chilled', ''), false);
});
test('Foreground light and dark objects occlude the model. Only bright contact wets it.', () => {
    const proof = pixels([5, 40, 168, 255]);
    const shot = pixels([220, 227, 224, 255]);
    shot.data.fill(0, shot.data.length / 2);
    const before = shot.data.slice();
    const at = preserveForeground(shot, proof);
    assert.equal(at(34, 31), 1);
    assert.equal(at(34, 31, true), 1);
    assert.equal(at(34, 151), 1);
    assert.equal(at(34, 151, true), 0);
    const wet = condensation(drink);
    const view = new Matrix4().makeScale(1, 0.7, 1);
    wet(shot, view, 0, at);
    wet(shot, view, 1, at);
    assert.deepEqual(shot.data, before);
    const dry = pixels([5, 40, 168, 255]);
    const damp = pixels([5, 40, 168, 255]);
    condensation(drink)(dry, view, 2, () => 0);
    wet(damp, view, 2, () => 0);
    assert.notDeepEqual(dry.data, proof.data);
    assert.notDeepEqual(damp.data, dry.data);
});
test('Uncovered print is strengthened without bleeding onto the background', () => {
    const proof = pixels([10, 40, 160, 255], 33, 17);
    proof.data[3] = 0;
    const shot = pixels([25, 43, 163, 255], 33, 17);
    preserveForeground(shot, proof);
    assert.equal(shot.data[0], 25);
    assert.ok(shot.data[4] > 10 && shot.data[4] < 25);
});
