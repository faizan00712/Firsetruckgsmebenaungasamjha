import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoadsideShrubs } from '../src/game/environment.js';

test('roadside shrub instance count matches its GPU buffer capacity', () => {
  const shrubs = buildRoadsideShrubs(() => 0.5);
  try {
    assert.equal(shrubs.count, 238, 'the route currently places 119 rows of two shrubs');
    assert.equal(shrubs.instanceMatrix.count, shrubs.count, 'every rendered instance must have a matrix slot');
    assert.equal(shrubs.instanceMatrix.array.length, shrubs.count * 16);
    assert.ok(Array.from(shrubs.instanceMatrix.array).every(Number.isFinite), 'instance transforms must be finite');

    shrubs.computeBoundingSphere();
    assert.ok(Number.isFinite(shrubs.boundingSphere.radius), 'instance bounds must not be poisoned by out-of-range matrices');
    assert.ok(shrubs.boundingSphere.radius < 3000, 'the shrub batch should stay within the roadside route');
  } finally {
    shrubs.geometry.dispose();
    shrubs.material.dispose();
  }
});
