const assert = require('node:assert/strict');
const { load } = require('../recipes/backend-fixture.cjs');
const { readSubtitles, cutCaptions, captionAt, fadeOpacity } = load(
    'src/lib/short-films/local-edit.ts',
);
const srt =
    '\uFEFF1\r\n00:00:00,500 --> 00:00:02,000\r\nStart\r\nhere.\r\n\r\n2\r\n00:00:02,000 --> 00:00:05,000\r\n<i>And finish.</i>\r\n';
const original = readSubtitles(srt);
const cut = cutCaptions(original, 1, 4);
assert.deepEqual(cut, [
    { start: 0, end: 1, text: 'Start here.' },
    { start: 1, end: 3, text: 'And finish.' },
]);
assert.equal(original[0].start, 0.5);
assert.equal(captionAt(cut, 0), 'Start here.');
assert.equal(captionAt(cut, 1), 'And finish.');
assert.equal(captionAt(cut, 3), '');
assert.deepEqual(cutCaptions(original, 5, 6), []);
assert.equal(fadeOpacity(0, 60), 1);
assert.equal(fadeOpacity(0.5, 60), 0);
assert.equal(fadeOpacity(60, 60), 1);
for (const invalid of [
    '',
    srt.replace('00:00:02,000 -->', '00:00:01,100 -->'),
    srt.replace(',500', ',50'),
    srt.replace('05,000', '01,000'),
]) {
    assert.throws(() => readSubtitles(invalid));
}
console.log('PASS caption parsing, invalid ranges, cut boundaries and fades');
