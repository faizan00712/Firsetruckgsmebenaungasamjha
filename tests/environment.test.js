import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildRoadsideShrubs, calculateSolarState, createEnvironment } from '../src/game/environment.js';

test('continuous solar model crosses sunrise, noon, sunset and wraps a 24-hour clock', () => {
  const midnight = calculateSolarState(0);
  const sunrise = calculateSolarState(6.1);
  const noon = calculateSolarState(12);
  const sunset = calculateSolarState(18.4);
  const wrapped = calculateSolarState(-6);
  assert.equal(midnight.label, 'NIGHT');
  assert.ok(midnight.daylight < 0.01);
  assert.equal(sunrise.label, 'DUSK');
  assert.ok(sunrise.warmHorizon > 0.95);
  assert.equal(noon.label, 'DAY');
  assert.equal(noon.daylight, 1);
  assert.equal(sunset.label, 'DUSK');
  assert.ok(sunset.warmHorizon > 0.95);
  assert.equal(wrapped.hour, 18);
  assert.equal(calculateSolarState('invalid').hour, 12);
});

test('environment applies continuous solar lighting and weather changes to the live scene', () => {
  const previousDocument = globalThis.document;
  const makeCanvas = () => {
    const context = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) }, {
      get: (target, key) => key in target ? target[key] : () => {},
      set: (target, key, value) => { target[key] = value; return true; },
    });
    return { width: 1, height: 1, getContext: () => context };
  };
  globalThis.document = { createElement: () => makeCanvas() };
  try {
    const scene = new THREE.Scene();
    const environment = createEnvironment(scene, null);
    environment.lighting.applyTime(12);
    const noonIntensity = environment.lighting.sun.intensity;
    const noonFog = scene.fog.density;
    environment.lighting.applyTime(0);
    assert.ok(environment.lighting.sun.intensity < noonIntensity);
    assert.ok(scene.fog.density > noonFog);
    assert.equal(environment.lighting.getTimeLabel(), 'NIGHT');

    assert.equal(environment.setWeather('RAIN'), true);
    assert.equal(environment.weather, 'RAIN');
    assert.equal(environment.clouds.visible, true);
    assert.ok(environment.roadMaterial.roughness < 0.91);
    const rainyFog = scene.fog.density;
    assert.ok(rainyFog > noonFog);
    assert.equal(environment.setWeather('CLEAR'), true);
    assert.equal(environment.clouds.visible, false);
    assert.equal(environment.setWeather('INVALID'), false);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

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
