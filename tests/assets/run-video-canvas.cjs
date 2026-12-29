const assert = require('node:assert/strict');
const { load } = require('../recipes/backend-fixture.cjs');
const { fresh, revise, divide, removeLine, rearrange, duration } = load(
    'src/lib/short-films/cut-board.ts',
);
const { planAssembly } = load('src/lib/short-films/assembly.ts');
const { sceneBreaks } = load('src/lib/short-films/cut-analysis.ts');
const { decodeCut, encodeCut } = load('src/lib/short-films/cut-file.ts');
const clip = {
    file: { name: 'Test.mp4', size: 768 },
    scan: { start: 0.5, end: 7.75, duration: 8, hasAudio: true, rate: 30 },
    captions: [
        { start: 3, end: 4, text: 'No coffee.' },
        { start: 5, end: 6, text: 'Next line.' },
    ],
};
const base = { clips: [clip], trim: true, title: 'Video', format: 'wide' };
const pair = divide({ ...clip, heading: 'Scene', transition: 'fade' }, true, [3]);
assert.equal(pair[1].heading, '');
assert.deepEqual(
    pair.map((c) => c.cut),
    [
        { start: 0.5, end: 3 },
        { start: 3, end: 7.75 },
    ],
);
assert.equal(pair[1].transition, 'cut');
assert.equal(duration({ ...base, clips: pair }), 7.25);
assert.throws(() => divide(clip, true, [3, 2]));
assert.throws(() => divide(clip, true, [0.51]));
const removed = removeLine(clip, true, { start: 3, end: 4 });
const result = planAssembly(removed, true);
assert.equal(result.parts[0].captions.length, 0);
assert.equal(result.parts[1].captions[0].start, 1);
assert.equal(result.hasAudio, true);
assert.equal(
    planAssembly(
        removed.map((c) => ({ ...c, muted: true })),
        true,
    ).hasAudio,
    false,
);
const history = revise(fresh(base), { ...base, clips: removed });
assert.equal(revise(history, 'undo').now, base);
assert.equal(revise(revise(history, 'undo'), 'redo').now, history.now);
assert.equal(revise(revise(history, 'undo'), { ...base, title: 'Again' }).future.length, 0);
assert.equal(rearrange(pair, 0, 1)[0], pair[1]);
assert.throws(() => revise(history, { ...base, clips: Array(49).fill(clip) }));
const saved = encodeCut({ ...base, clips: pair });
assert(!saved.includes('Next line.'));
assert.equal(decodeCut(saved, [clip]).clips[1].cut.start, 3);
assert.throws(() => decodeCut(saved, []));
assert.throws(() => decodeCut(saved, [clip, clip]));
assert.throws(() => decodeCut(saved.replace('"wide"', '"__proto__"'), [clip]));
assert.throws(() => decodeCut(saved.replace('7.75', '9000'), [clip]));
const d = Array(48).fill(1);
d[10] = 32;
d[25] = 40;
d[32] = 41;
d[33] = 48;
assert.deepEqual(sceneBreaks(d, 6, clip.captions), [1.25]);
console.log(
    'PASS immutability, trim boundaries, shot detection, captions, audio, timeline edits, undo, portable cuts, malformed input and limits.',
);
