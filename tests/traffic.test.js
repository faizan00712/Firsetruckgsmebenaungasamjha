import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { advanceTraffic, TRAFFIC_SPAWNS } from '../src/game/traffic.js';

test('bundled traffic GLB is valid, contains six road vehicles, and includes CC BY attribution', () => {
  const model = readFileSync(new URL('../public/models/faizan-ai-traffic.glb', import.meta.url));
  assert.equal(model.toString('ascii', 0, 4), 'glTF');
  assert.equal(model.readUInt32LE(4), 2);
  assert.equal(model.readUInt32LE(8), model.length);
  const jsonLength = model.readUInt32LE(12);
  const gltf = JSON.parse(model.toString('utf8', 20, 20 + jsonLength));
  const scene = gltf.scenes[gltf.scene ?? 0];
  const modelNames = scene.nodes.map((nodeIndex) => gltf.nodes[nodeIndex].name).sort();
  assert.deepEqual(modelNames, ['hatchback', 'sedan', 'semi', 'suv', 'truck', 'van']);
  assert.equal(gltf.meshes.length, 6);
  assert.ok(gltf.meshes.every((mesh) => mesh.primitives.every((primitive) => primitive.attributes.POSITION !== undefined)));
  const credits = readFileSync(new URL('../public/models/FAIZAN_AI_TRAFFIC_CREDITS.txt', import.meta.url), 'utf8');
  assert.match(credits, /Daniel Zhabotinsky/);
  assert.match(credits, /Chenzoss/);
  assert.match(credits, /CC BY 4\.0/);
});

test('mixed AI traffic spawns in both directions and across the two lanes', () => {
  assert.equal(TRAFFIC_SPAWNS.length, 8);
  assert.deepEqual([...new Set(TRAFFIC_SPAWNS.map((vehicle) => vehicle.model))].sort(), ['hatchback', 'sedan', 'semi', 'suv', 'truck', 'van']);
  assert.ok(TRAFFIC_SPAWNS.some((vehicle) => vehicle.speed < 0 && vehicle.lane < 0));
  assert.ok(TRAFFIC_SPAWNS.some((vehicle) => vehicle.speed > 0 && vehicle.lane > 0));
  assert.ok(TRAFFIC_SPAWNS.some((vehicle) => vehicle.lane === -2.85) && TRAFFIC_SPAWNS.some((vehicle) => vehicle.lane === 2.85));
  assert.ok(TRAFFIC_SPAWNS.every((vehicle) => Math.abs(vehicle.lane) < 8.7));
  assert.ok(TRAFFIC_SPAWNS.every((vehicle) => vehicle.z > -240 && vehicle.z <= 1800), 'all vehicles must begin inside the active traffic window');
});

test('AI traffic advances along its direction and wraps outside the active route window', () => {
  const opposing = { z: 125, speed: -21 };
  advanceTraffic(opposing, 0, 0.5);
  assert.equal(opposing.z, 121.85, 'frame delta is capped to 0.15 seconds');

  const passed = { z: -241, speed: -10 };
  advanceTraffic(passed, 0, 0.15);
  assert.ok(passed.z > 0 && passed.z <= 1800, `opposing vehicle re-enters ahead: z=${passed.z}`);

  const farAhead = { z: 1801, speed: 10 };
  advanceTraffic(farAhead, 0, 0.15);
  assert.ok(farAhead.z >= -240 && farAhead.z < 0, `far traffic wraps behind: z=${farAhead.z}`);
});
