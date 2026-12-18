import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildVehicle } from '../src/game/vehicleModel.js';

function makeCanvas() {
  const gradient = { addColorStop() {} };
  const context = new Proxy({
    createLinearGradient: () => gradient,
    measureText: () => ({ width: 80 }),
  }, {
    get(target, key) {
      if (key in target) return target[key];
      return () => {};
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  return { width: 0, height: 0, getContext: () => context };
}

test('original tractor-trailer assembly contains a separate articulated 3D rig', () => {
  globalThis.document ??= { createElement: (tag) => (tag === 'canvas' ? makeCanvas() : {}) };
  const scene = new THREE.Scene();
  const vehicle = buildVehicle(scene);
  assert.equal(vehicle.root.name, 'FAIZAN 6x2 Euro tractor');
  assert.equal(vehicle.trailerRoot.name, '13.6 metre European curtainsider trailer');
  assert.equal(vehicle.wheels.length, 6, 'tractor has front and dual rear wheel positions');
  assert.equal(vehicle.trailerWheels.length, 6, 'three trailer axles have paired wheel positions');
  assert.equal(vehicle.headlightTargets.length, 2);
  assert.ok(vehicle.chassis.userData.staticSourceMeshCount > 150, 'cab, frame, cockpit, mirrors, and hardware preserve detailed source geometry');
  assert.ok(vehicle.trailerRoot.userData.staticSourceMeshCount > 200, 'curtainsider stays, chassis, lamps, and hardware remain modeled');
  assert.ok(vehicle.chassis.userData.staticBatchCount < 40 && vehicle.trailerRoot.userData.staticBatchCount < 24, 'static detail is merged into mobile-friendly draw batches');
  assert.ok(vehicle.chassis.children.length < 80, 'static batching reduces the per-frame scene graph');
  assert.ok(scene.children.length > 1);
});

test('truck assembly geometry has finite bounds and provides a lit cockpit display', () => {
  globalThis.document ??= { createElement: (tag) => (tag === 'canvas' ? makeCanvas() : {}) };
  const scene = new THREE.Scene();
  const vehicle = buildVehicle(scene);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(vehicle.root);
  assert.ok(Number.isFinite(box.min.x) && Number.isFinite(box.max.z));
  assert.ok(box.getSize(new THREE.Vector3()).y > 3.5, 'cab should have full-height 3D geometry');
  assert.ok(vehicle.display.texture.isTexture);
  assert.equal(typeof vehicle.display.draw, 'function');
});
