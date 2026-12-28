const assert = require('node:assert/strict');
const { load } = require('../recipes/backend-fixture.cjs');
const { holdsFrame, inspectCut, readFrame, steps } = load('src/lib/short-films/cut-analysis.ts');
const { planAssembly, copyPcm } = load('src/lib/short-films/assembly.ts');
const black = { black: true, still: false, shift: 0 };
const normal = { ...black, black: false };
const frames = [...Array(8).fill(black), ...Array(16).fill(normal), ...Array(8).fill(black)];
const peaks = new Float32Array(32).fill(0.02, 8, 24);
const original = { frames, peaks, duration: 4 };
assert.deepEqual(inspectCut(original, true), { start: 0.75, end: 3.25, findings: [] });
assert.equal(inspectCut(original, false).start, 0);
const voice = peaks.slice();
voice[0] = 0.3;
voice[31] = 0.4;
assert.equal(inspectCut({ ...original, peaks: voice }, true).start, 0);
assert.equal(inspectCut({ ...original, peaks: voice }, true).end, 4);
const dark = inspectCut(
    { ...original, frames: Array(32).fill(black), peaks: new Float32Array(32) },
    true,
);
assert.equal(dark.start, 0);
assert.equal(dark.end, 4);
assert.match(dark.findings[0].note, /blank/);
assert.match(dark.findings[1].note, /silent/);
const warnings = inspectCut(
    {
        ...original,
        overloadedAt: 2,
        audioStart: 0.2,
        audioEnd: 3.5,
        captions: [{ start: 0, end: 0.75 }],
    },
    false,
).findings;
for (const pattern of [/clipping/, /before the picture/, /after the picture/, /under this caption/])
    assert(warnings.some((f) => pattern.test(f.note)));
const held = inspectCut(
    { frames: [normal, ...Array(2 * steps).fill({ ...normal, still: true })], duration: 2.125 },
    false,
);
assert.equal(held.findings[0].at, 0);
assert.match(held.findings[0].note, /frozen/);
const shake = inspectCut(
    { frames: [1, -1, 1, -1, 1, 1, 1].map((shift) => ({ ...normal, shift })), duration: 1 },
    false,
);
assert.equal(shake.findings.length, 1);
assert.match(shake.findings[0].note, /side-to-side/);
const pixels = new Uint8ClampedArray(48 * 27 * 4).fill(110);
const { gray } = readFrame(pixels, null);
assert(readFrame(pixels, gray).reading.still);
assert(holdsFrame(gray, gray));
const moved = gray.slice();
moved[0] += 9;
assert(!holdsFrame(moved, gray));
console.log(
    'PASS only quiet black edges trim. Frozen, slow, repeated motion, missing sound and caption gaps are distinguished.',
);

const clip = {
    file: { name: 'One.mp4' },
    scan: { duration: 4, rate: 23.976, hasAudio: true, start: 0.75, end: 3.25 },
    captions: [{ start: 0.5, end: 1, text: 'One' }],
};
const join = planAssembly([clip, clip], true);
assert.equal(join.fps, 24);
assert.equal(join.frames, 120);
assert.equal(join.parts[1].first, 60);
assert.deepEqual(join.parts[0].captions, [{ start: 0, end: 0.25, text: 'One' }]);
assert.equal(planAssembly([clip], false).frames, 96);
const odd = { ...clip, scan: { ...clip.scan, duration: 1.02 } };
assert.equal(planAssembly(Array(31).fill(odd), false).frames, Math.round(31 * 1.02 * 24));
assert.throws(() => planAssembly([], false));
assert.throws(() => planAssembly([odd], true));
const audio = new Float32Array(6);
copyPcm(audio, new Float32Array([1, 2, 3]), 48000, -1 / 48000);
copyPcm(audio, new Float32Array([5, 6, 7]), 48000, 4 / 48000);
assert.deepEqual([...audio], [2, 3, 0, 0, 5, 6]);
copyPcm(audio, new Float32Array([2, 4, 6]), 24000, 0);
assert.deepEqual([...audio], [2, 3, 4, 5, 6, 6]);
console.log(
    'PASS cumulative frame clock, trimmed captions, offsets, sound gaps, resampling and end guards.',
);
