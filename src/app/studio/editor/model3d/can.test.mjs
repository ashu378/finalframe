import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Group, Mesh, Raycaster, Vector3 } from 'three';
import { buildCan, canRadius } from './can.ts';

const can = new Group();
buildCan((geometry, material, height = 0) => {
    const part = new Mesh(geometry, material);
    part.position.y = height;
    can.add(part);
    return part;
});
can.updateMatrixWorld(true);

function heightAt(side, x, z) {
    const ray = new Raycaster(new Vector3(x, side * 2, z), new Vector3(0, -side, 0));
    const hit = ray.intersectObject(can)[0];
    assert.ok(hit, 'Expected to hit the outer can surface');
    return hit.point.y;
}

test('The can stays on its existing plinth and has a narrower, recessed foot', () => {
    const bounds = new Box3().setFromObject(can);
    assert.ok(Math.abs(bounds.min.y + 1.31) < 0.001);
    assert.ok(Math.abs(bounds.max.x - canRadius) < 0.001);
    const foot = heightAt(-1, 0.536, 0);
    assert.ok(Math.abs(foot - bounds.min.y) < 0.001);
    assert.ok(heightAt(-1, 0.02, 0) > foot + 0.2);
    assert.ok(heightAt(-1, 0.68, 0) > foot + 0.1);
    assert.ok(Math.abs(heightAt(-1, 0, 0.21) - heightAt(-1, 0, -0.21)) < 0.001);
});

test('Only the lid has a raised pull tab, a finger hole and a rolled seam', () => {
    const tab = heightAt(1, 0.128, -0.22);
    const opening = heightAt(1, 0, -0.22);
    const rim = heightAt(1, 0.605, 0);
    assert.ok(rim > tab);
    assert.ok(tab > opening + 0.035);
    assert.ok(rim > heightAt(1, 0.53, 0) + 0.09);
    assert.ok(tab > heightAt(1, 0.128, 0.22) + 0.02);
});
