const assert = require('node:assert/strict');
const { load } = require('../recipes/backend-fixture.cjs');
const { rate, analyse, alignment, categories, signal } = load(
    'src/lib/short-films/performance-signals.ts',
);
const n = rate * 3;
const wave = Array.from(
    { length: n },
    (_, i) =>
        0.09 + 0.04 * Math.sin(i * 0.49) + 0.03 * Math.cos(i * i * 0.35) + 0.02 * Math.sin(0.155 * i),
);
const voice = wave.map((v) => -55 + 215 * v);
const late = voice.map((v, i) => voice[i - 6] ?? -55);
const early = voice.map((v, i) => voice[i + 6] ?? -55);
assert.equal(alignment(wave, voice).offset, 0);
assert.equal(alignment(wave, late).offset, 6);
assert.equal(alignment(wave, early).offset, -6);
const phrase = voice.map((audio, i) => ({
    at: i / rate,
    audio,
    speaking: true,
    cut: i === 0,
    multiple: false,
    hands: [],
    wrists: [],
    face: {
        x: 120,
        y: 150,
        scale: 60,
        mouth: wave[i],
        yaw: 0,
        pitch: 0.4,
        frontal: true,
        shape: [0.4, 1.4, 1.4, 1.2, 0.5, 0.4],
        expression: [0.05 + 0.14 * Math.sin(i * 0.11)],
    },
}));
const result = (rows, category, solo = false) =>
    analyse(rows, solo).findings.filter((f) => f.type === categories[category]);
assert.deepEqual(analyse(phrase).findings, []);
const shifted = phrase.map((s, i) => ({ ...s, audio: late[i] }));
assert.match(result(shifted, 0)[0].note, /Sound may lag/);
assert.equal(
    result(
        shifted.map((s) => ({ ...s, speaking: false })),
        0,
    ).length,
    0,
);
assert.equal(
    result(
        shifted.map((s) => ({ ...s, audio: -72 })),
        0,
    ).length,
    0,
);
assert.equal(
    result(
        shifted.map((s) => ({ ...s, cut: true })),
        0,
    ).length,
    0,
);
assert.equal(analyse(shifted.map((s) => ({ ...s, face: undefined, multiple: true }))).speech, 0);
assert.equal(signal({ faces: [{}, {}] }, 100, 100).face, undefined);
console.log('PASS signed speech timing, muted, offscreen, short, multiple faces and cuts');
const changeFace = (fn) => phrase.map((s, i) => ({ ...s, face: { ...s.face, ...fn(i) } }));
assert.match(
    result(
        changeFace(() => ({ expression: [0.25] })),
        1,
    )[0].note,
    /barely/,
);
assert.match(
    result(
        changeFace((i) => ({ yaw: 0.14 * Math.sin(i * 0.58) })),
        1,
    )[0].note,
    /head/,
);
const morph = changeFace((i) => (i < rate ? {} : { shape: [0.5, 1.6, 1.65, 1.44, 0.7, 0.38] }));
assert.equal(result(morph, 3)[0].at, 1);
morph[rate].cut = true;
assert.equal(result(morph, 3).length, 0);
assert.equal(result(morph, 3, true).length, 1);
assert.equal(analyse(changeFace(() => ({ frontal: false }))).comparisons, 0);
console.log('PASS flat expressions, repeated head turns and within-shot versus solo continuity');
const jerk = phrase.map((s, i) => ({
    ...s,
    hands: [{ x: 0, y: 0, span: 20, fingers: [i === 5 ? 1.8 : 0.6] }],
}));
assert.match(result(jerk, 2)[0].note, /finger/);
jerk[5].cut = true;
assert.equal(result(jerk, 2).length, 0);
const snap = phrase.map((s, i) => ({ ...s, wrists: [{ x: i === 8 ? 80 : 0, y: 20, span: 100 }] }));
assert.match(result(snap, 2)[0].note, /Wrist/);
const shoulder = phrase.map((s, i) => ({ ...s, torso: { x: i === 8 ? 80 : 0, y: 20, span: 100 } }));
assert.match(result(shoulder, 2)[0].note, /shoulder/);
const occluded = phrase.map((s, i) => ({
    ...s,
    wrists: [{ x: i === 8 ? 80 : 0, y: 20, span: 100, side: i === 8 ? 15 : 16 }],
}));
assert.equal(result(occluded, 2).length, 0);
snap[8].wrists = [];
assert.equal(result(snap, 2).length, 0);
console.log('PASS one-frame wrist and finger pops, occlusion and cut guards');

const lightChange = changeFace((i) => ({
    contrast: [i < rate ? 0.1 : 0.95, -0.5, 0.12, -0.8].map((v) => (i < rate ? v : -v)),
}));
assert.equal(result(lightChange, 3, true).length, 0);
const appearance = lightChange.map((row, i) => ({
    ...row,
    cut: i % rate === 0,
    face: { ...row.face, shape: row.face.shape.map((n) => n + (i >= rate ? 0.05 : 0)) },
}));
assert.equal(result(appearance, 3, false).length, 0);
assert.equal(result(appearance, 3, true)[0].at, 1);
console.log('PASS changes in brightness alone do not trigger continuity warnings.');

const loop = changeFace((i) => ({
    x: 120 + 4 * Math.sin((i * Math.PI) / 7),
    y: 150 + 4 * Math.cos((i * Math.PI) / 7),
}));
assert.match(result(loop, 1)[0].note, /loop/);
assert.equal(
    result(
        changeFace((i) => ({ x: 120 + i, y: 150 + i })),
        1,
    ).length,
    0,
);
console.log('PASS repeating motion is separated from a steady camera move.');
