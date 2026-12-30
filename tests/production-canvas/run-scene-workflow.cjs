const { load } = require('../recipes/backend-fixture.cjs');
const assert = require('node:assert/strict');
const m = load('src/lib/timeline/model.ts');
const flow = load('src/lib/timeline/story.ts');
const shots = flow.breakdown(
    'Scene 1: [4s] Wide.\nKeep the chair on the left.\nScene 2: [5s] Close on the visitor.',
);
assert.equal(shots.length, 2);
assert.equal(shots[0].seconds, 4);
assert.match(shots[0].text, /chair/);
const productShot = 'A cobalt blue KOLA ginger soda can on a Douala café counter in soft morning light. Push slowly towards the yellow sun printed on its label.';
for (const cue of ['Scene 1: [5s] ', 'Plan 1: [5s] ', '[5s] ']) {
    const single = flow.breakdown(cue + productShot);
    assert.equal(single.length, 1);
    assert.equal(single[0].text, productShot);
    assert.equal(single[0].seconds, 5);
}
assert.equal(flow.breakdown('INT. HOTEL - AM\nEric walks.\nHold the doorway.').length, 1);
assert.equal(flow.breakdown('[6s] Slow push. Hold the logo.\n[4s] Cut to black.').length, 2);
assert.equal(flow.breakdown('Bonjour! Bienvenue à Douala.').length, 2);
assert.equal(flow.breakdown('INT. HOTEL - AM\nEric walks.\nEXT. RIVER - PM\nHe rests.').length, 2);
assert.throws(() => flow.breakdown('   '));
assert.throws(() => flow.breakdown('A. '.repeat(25)));
let p = { ...m.blank(), story: { ...flow.story(), shots } };
const source = (kind, id) => ({
    file: { size: 1, type: kind === 'video' ? 'video/mp4' : 'image/jpeg' },
    id,
    kind,
    duration: 10,
    audio: kind === 'video',
});
assert.throws(() => flow.assemble(p));
assert.throws(() => flow.requestFor(p, shots[0], 'video'));
for (let i = 0; i < 2; i++) {
    const shot = p.story.shots[i];
    p = flow.connectResult(
        p,
        shot.id,
        'image',
        source('image', 'photo' + i),
        flow.signature(p, shot, 'image'),
        'reference' + i,
    );
    const ready = p.story.shots[i];
    const request = flow.requestFor(p, ready, 'video');
    assert.equal(request.firstFrameAssetId, 'reference' + i);
    assert.equal(request.durationSeconds, ready.seconds);
    p = flow.connectResult(
        p,
        ready.id,
        'video',
        source('video', 'take' + i),
        flow.signature(p, ready, 'video'),
    );
}
assert.equal(flow.missing(p, 'video').length, 0);
const edit = flow.assemble(p);
assert.equal(m.duration(edit), 9);
assert.deepEqual(
    edit.items.map((c) => c.start),
    [0, 4],
);
assert.equal(m.duration(flow.assemble(edit, true)), 18);
assert.throws(() => flow.assemble({ ...edit, locked: ['Titles'] }));
const retake = flow.connectResult(p, shots[0].id, 'image', source('image', 'retake'));
assert.equal(flow.missing(retake, 'video').length, 1);
assert.throws(() => flow.assemble(retake));
const old = flow.updateShot(retake, shots[0].id, (s) => flow.pick(s, 'image', s.image[1]));
assert.equal(flow.missing(old, 'video').length, 0);
const changed = flow.updateShot(p, shots[0].id, (s) => ({ ...s, text: 'Try a different shot.' }));
assert.equal(flow.missing(changed, 'image').length, 1);
assert.equal(flow.missing(changed, 'video').length, 0);
assert.equal(flow.selectedLength(changed, changed.story.shots[0]), 0);
assert.equal(flow.selectedLength(changed, changed.story.shots[1]), 5);
console.log(
    'Scene workflow passed for script parsing, dependencies, retakes, source selection, protected assembly and exact timing.',
);

const concept = flow.coverage('A cocoa harvest in Cameroon', 4);
assert.equal(new Set(concept.map((v) => v.text)).size, 4);
assert.equal(new Set(concept.map((v) => v.camera)).size, 4);
const subtitle = { ...m.item('Captions', 3, undefined, 'Keep this line'), length: 2 };
const original = { ...edit, items: [...edit.items, subtitle] };
const imported = flow.fromTimeline(original);
const recut = flow.assemble({ ...original, story: imported });
assert.deepEqual(
    recut.items.filter((c) => c.lane === 'Captions').map((c) => [c.start, c.length]),
    [
        [3, 1],
        [4, 1],
    ],
);

const library = {
    ...m.blank(),
    media: [source('image', 'a'), source('image', 'b'), source('video', 'c'), source('audio', 'd')],
};
const mapped = flow.linkedStory(
    library,
    'Coffee at dawn.',
    library.media.map((a) => a.file),
);
assert.deepEqual(
    mapped.shots.map((s) => s.image[0].media),
    ['a', 'b'],
);
assert.equal(mapped.shots[0].video[0].media, 'c');
assert.equal(mapped.voice, 'd');
const shared = flow.linkedStory(library, 'Order\nReply', [library.media[0].file]);
assert.equal(shared.shots[1].image.length, 0);
assert.equal(shared.shots[1].reference.media, 'a');

const product = { ...source('image', 'product'), width: 1080, height: 1080 };
const model = new File(['local model'], 'studio.ff3d');
const start = flow.productScene(m.putMedia(m.blank(), [product], false), product, model);
const first = start.story.shots[0];
assert.equal(start.format, 'square');
const request = flow.requestFor(start, first, 'video');
assert.equal(request.referenceFile, product.file);
assert.equal(request.labelModel, undefined);
const sig = flow.signature(start, first, 'video');
const done = flow.connectResult(start, first.id, 'video', source('video', 'raw'), sig, 'paid');
const raw = done.story.shots[0].video[0];
const result = flow.protectedTake(done, first.id, raw, source('video', 'clean'), model);
const linked = result.story.shots[0];
assert.equal(linked.video[0].protectedFrom, raw.id);
assert.equal(linked.video[0].remote, undefined);
assert.equal(linked.video[1].remote, 'paid');
assert.equal(flow.assemble(result).items[0].asset, 'clean');
assert.equal(flow.missing(result, 'video').length, 0);
assert.equal(flow.outdated(result, linked, 'video'), false);
assert.throws(() => flow.protectedTake(result, first.id, raw, source('video', 'late'), model));
assert.throws(() => flow.protectedTake(done, first.id, raw, source('video', 'big'), {size:512*1024**2}));
const revert = flow.updateShot(result, first.id, q => flow.pick(q, 'video', raw));
assert.equal(flow.assemble(revert).items[0].asset, 'raw');
assert.equal(flow.missing(revert, 'video').length, 0);
