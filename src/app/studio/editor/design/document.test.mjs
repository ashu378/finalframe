// Run with Node 24 using node --test document.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    empty,
    extend,
    frame,
    local,
    photo,
    reorder,
    resize,
    shape,
    sourcePoint,
    template,
} from './document.ts';
import { history, initial } from './history.ts';

test('cropped photo coordinates stay attached to a rotated, mirrored photo', () => {
    const l = {
        ...photo(empty({ w: 400, h: 200 }), { width: 400, height: 200 }, 'Film'),
        angle: 90,
        flipX: true,
        zoom: 2,
        focusX: 25,
    };
    assert.deepEqual(frame(l), { x: -100, y: -100, w: 800, h: 400, scale: 2 });
    const p = { x: l.x, y: l.y + 100 };
    assert.deepEqual(local(l, p), { x: 100, y: 100 });
    assert.deepEqual(sourcePoint(l, p), { x: 100, y: 100 });
});
test('rotated corner resize anchors opposite corner and preserves proportions', () => {
    const l = { ...shape(empty(), 'Ellipse'), angle: 90, x: 80, y: 80, w: 80, h: 40 };
    const next = resize(l, { x: -40, y: 80 }, { x: 1, y: 1 }, true);
    assert.equal(next.w, 160);
    assert.equal(next.h, 80);
    assert.ok(Math.abs(next.x - 60) < 1e-8);
    assert.equal(next.y, 120);
});
test('extending recenters without stretching, with optional uniform scaling', () => {
    const doc = template(0);
    const size = { w: 3840, h: 2700 };
    const extended = extend(doc, size);
    assert.equal(extended.layers[0].x, doc.layers[0].x + 960);
    assert.equal(extended.layers[0].w, doc.layers[0].w);
    const scaled = extend(doc, size, true);
    assert.equal(scaled.layers[0].w, doc.layers[0].w * 2);
    assert.equal(scaled.layers[0].h, doc.layers[0].h * 2);
});
test('a single drag consumes one history step, redo is invalidated on a new edit', () => {
    const doc = template(1);
    const moved = reorder(doc, 'unknown', 1);
    assert.equal(moved, doc);
    const front = reorder(doc, doc.layers[0].id, 2);
    assert.equal(front.layers[2], doc.layers[0]);
    const first = history(initial(doc), { type: 'edit', doc: front, key: 'move', time: 1 });
    const second = history(first, { type: 'edit', doc: empty(), key: 'move', time: 25 });
    assert.equal(second.undo.length, 1);
    const undone = history(second, { type: 'undo' });
    assert.equal(undone.current, doc);
    assert.equal(history(undone, { type: 'redo' }).current, second.current);
    assert.equal(history(undone, { type: 'edit', doc: front, time: 100 }).redo.length, 0);
    assert.equal(
        reorder({ ...doc, layers: doc.layers.map((l) => ({ ...l, locked: true })) }, doc.layers[0].id, 2)
            .layers[0].id,
        doc.layers[0].id,
    );
});
