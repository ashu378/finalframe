const { load } = require('../recipes/backend-fixture.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { authorizeRun, reserveBatch } = load('src/lib/timeline/production/run.ts');
const { shot, story, connectResult, requestFor, needsFirst, signature, outdated } = load(
    'src/lib/timeline/story.ts',
);
const { blank } = load('src/lib/timeline/model.ts');
const p = {
    ...blank(),
    story: {
        ...story(),
        shots: [shot('An early arrival.'), shot('A late reply.')],
        projectId: 'project',
    },
};
const [first, second] = p.story.shots.map((s) => s.id);
const offer = { projectId: 'project', credits: 2, estimateId: 'one', expiresAt: 101, kind: 'image' };
const initial = authorizeRun(p, 5, false);
const take = (proposal, state = p, run = initial, id = first) =>
    reserveBatch(run, state, 'image', [id], [proposal], 100);
test('Rejects malformed prices, wrong projects, and expired quotes', () => {
    for (const credits of [0, -1, NaN, 1.7, Infinity, 6])
        assert.throws(() => take({ ...offer, credits }));
    for (const edit of [
        { expiresAt: 100 },
        { estimateId: '' },
        { projectId: 'other' },
        { kind: 'video' },
    ])
        assert.throws(() => take({ ...offer, ...edit }));
    assert.throws(() => take(offer, { ...p, format: 'vertical' }));
    assert.throws(() => take(offer, { ...p, story: { ...p.story, shots: [shot('Changed')] } }));
    assert.throws(() => authorizeRun(p, 0, false));
});
test('No repeated shot, repeated estimate, or overspend', () => {
    const paid = take(offer);
    assert.equal(paid.reserved, 2);
    assert.throws(() => take(offer, p, paid, second));
    assert.throws(() => take({ ...offer, estimateId: 'two' }, p, paid, first));
    assert.throws(() => take({ ...offer, estimateId: 'two', credits: 4 }, p, paid, second));
    assert.equal(take({ ...offer, estimateId: 'two', credits: 3 }, p, paid, second).reserved, 5);
});
test('First image conditions later shots. Changing the first image invalidates dependent outputs.', () => {
    let x = { ...p, story: { ...p.story, matchFirst: true } };
    const frame = (id) => ({ kind: 'image', id, file: { size: 1 } });
    assert.ok(needsFirst(x, x.story.shots[1]));
    assert.throws(() => requestFor(x, x.story.shots[1], 'image'));
    x = connectResult(x, first, 'image', frame('anchor'), undefined, 'remote-anchor');
    assert.equal(requestFor(x, x.story.shots[1], 'image').firstFrameAssetId, 'remote-anchor');
    const input = signature(x, x.story.shots[1], 'image');
    x = connectResult(x, second, 'image', frame('other'), input, 'remote-other');
    assert.equal(requestFor(x, x.story.shots[1], 'video').firstFrameAssetId, 'remote-other');
    x = connectResult(x, first, 'image', frame('new'));
    assert.ok(outdated(x, x.story.shots[1], 'image'));
    assert.throws(() => requestFor(x, x.story.shots[1], 'video'));
});
