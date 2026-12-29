const assert = require('node:assert/strict');
const { load } = require('../recipes/backend-fixture.cjs');
const m = load('src/lib/timeline/model.ts');
const file = { id: 'coffee', file: { size: 20 }, kind: 'video', audio: true, duration: 60 };
const original = m.putMedia(m.blank(), [file], true);
const source = original.items[0];
assert.equal(
    original.links.some((e) => e.from === file.id && e.to === 'cut'),
    true,
);
assert.throws(() => m.attach(original, 'out', 'cut'));
assert.throws(() => m.attach(original, 'cut', file.id));
assert.equal(m.visible({ ...original, hidden: ['Video'] }, 2).length, 0);
assert.equal(m.visible(original, 60).length, 0);
const move = {
    ...source,
    length: 30,
    rate: 2,
    fadeIn: 0.5,
    fadeOut: 0.5,
    endPose: { x: 80, y: 20, rotation: 30, scale: 130 },
};
const [left, right] = m.split(move, 15);
assert.equal(left.length, 15);
assert.equal(right.offset, 30);
assert.equal(m.sourceTime(right, 16), 32);
assert.equal(right.x, 65);
assert.equal(left.endPose.x, right.x);
assert.equal(left.fadeOut, 0);
assert.equal(right.fadeIn, 0);
assert.throws(() => m.split(move, 30));
assert.equal(m.adjust(move, 'right', 10, file).length, 30);
assert.equal(m.adjust(move, 'left', 10, file).offset, 20);
assert.equal(m.adjust(move, 'move', 600, file).start, 270);
assert.equal(m.volumeAt(move, 0.1), 0.2);
assert.equal(m.volumeAt(move, 29.75), 0.5);
const withVoice = {
    ...original,
    items: [source, { ...source, id: 'other', lane: 'Voice' }, m.item('Titles', 10, undefined, 'Tea')],
};
const edited = m.check(m.cutRange(withVoice, 9, 16));
assert.equal(m.duration(edited), 53);
assert.equal(edited.items.length, 4);
assert.deepEqual(
    edited.items.map((c) => c.offset),
    [0, 16, 0, 16],
);
assert.throws(() => m.cutRange({ ...withVoice, locked: ['Voice'] }, 2, 5));
assert.throws(() => m.check({ ...original, items: [{ ...source, offset: 1 }] }));
assert.throws(() => m.check({ ...original, items: [{ ...source, start: 280 }] }));
assert.throws(() =>
    m.putMedia({ ...original, locked: ['Audio'] }, [{ ...file, id: 'extra', kind: 'audio' }], true),
);
assert.equal(m.vacant(original.cards, { ...original.cards[0] }).y, original.cards[0].y + 248);
console.log(
    'Manual editor checks passed for graph connections, trimming, source timing, visibility, motion, locks, fades, linked cuts and duration limits.',
);
