import test from 'node:test';
import assert from 'node:assert/strict';
import { createVehicleState, setTransmission, shiftTransmission, stepTrailerYaw, stepVehicle, VEHICLE_LIMITS } from '../src/game/physics.js';

const route = { centerX: () => 0, height: () => 0 };
const run = (state, controls, seconds, dt = 1 / 60) => {
  for (let elapsed = 0; elapsed < seconds; elapsed += dt) stepVehicle(state, controls, dt, route);
};

test('diesel tractor accelerates through its automatic ratios and records distance/fuel use', () => {
  const state = createVehicleState();
  const startingFuel = state.fuel;
  run(state, { throttle: 1, brake: 0, steer: 0, gearMode: 'D' }, 18);
  assert.ok(state.speed > 12.5, `expected useful road speed, got ${state.speed.toFixed(2)} m/s`);
  assert.ok(state.gear > 1, `automatic gearbox should have upshifted, got ${state.gear}`);
  assert.ok(state.distance > 100, 'trip counter should use travelled metres');
  assert.ok(state.fuel < startingFuel, 'fuel should be consumed while driving');
});

test('service brake brings a moving truck toward a stop', () => {
  const state = createVehicleState();
  state.speed = 18;
  run(state, { throttle: 0, brake: 1, steer: 0, gearMode: 'D' }, 4);
  assert.ok(state.speed < 1, `truck should stop, got ${state.speed.toFixed(2)} m/s`);
  assert.ok(state.speed >= 0, 'forward braking should not create reverse motion');
});

test('reverse has signed movement and is capped below forward speed', () => {
  const state = createVehicleState();
  run(state, { throttle: 1, brake: 0, steer: 0, gearMode: 'R' }, 16);
  assert.ok(state.speed < 0, 'reverse gear should move backwards');
  assert.ok(state.z < 0, 'backing up should decrease world-forward distance');
  assert.ok(Math.abs(state.speed) <= 8.5, 'reverse speed limiter should apply');
});

test('steering produces a heading change and lateral movement', () => {
  const state = createVehicleState();
  state.speed = 12;
  run(state, { throttle: 0, brake: 0, steer: 0.7, gearMode: 'D' }, 2);
  assert.ok(state.yaw > 0.08, `expected steering yaw, got ${state.yaw}`);
  assert.ok(state.x > 2.9, 'positive steering should move right of the initial heading');
});

test('median barrier prevents the rig from crossing into oncoming lanes', () => {
  const state = createVehicleState();
  state.x = 1.5;
  state.yaw = -0.8;
  state.speed = 16;
  run(state, { throttle: 0, brake: 0, steer: -1, gearMode: 'D' }, 1.6);
  assert.ok(state.x >= 1.89, `truck crossed the median: x=${state.x}`);
  assert.ok(state.damage > 0, 'barrier contact should register damage');
});

test('articulated trailer yaw follows the tractor without instant-locking to it', () => {
  const state = createVehicleState();
  state.speed = 12;
  state.yaw = 0.35;
  state.trailerYaw = 0;
  for (let i = 0; i < 120; i += 1) stepTrailerYaw(state, 1 / 60, 8.4);
  assert.ok(state.trailerYaw > 0.1, 'trailer should begin tracking the tractor turn');
  assert.ok(state.trailerYaw < state.yaw, 'trailer articulation should lag during a turn');
});

test('manual gearbox keeps the selected ratio until the driver shifts', () => {
  const state = createVehicleState();
  assert.equal(setTransmission(state, 'MANUAL'), true);
  state.speed = 17;
  state.manualGear = 4;
  run(state, { throttle: 0.65, brake: 0, steer: 0, gearMode: 'D', transmissionMode: 'MANUAL' }, 3);
  assert.equal(state.gear, 4);
  assert.equal(shiftTransmission(state, 1), true);
  assert.equal(state.gear, 5);
  assert.equal(shiftTransmission(state, -1), true);
  assert.equal(state.gear, 4);
  for (let i = 0; i < 20; i += 1) shiftTransmission(state, -1);
  assert.equal(state.gear, 1, 'gearbox must clamp at first gear');
});

test('freight mass reduces acceleration and increases stopping distance', () => {
  const empty = createVehicleState();
  const loaded = createVehicleState();
  loaded.cargoMassKg = 12500;
  run(empty, { throttle: 1, brake: 0, steer: 0, gearMode: 'D' }, 9);
  run(loaded, { throttle: 1, brake: 0, steer: 0, gearMode: 'D' }, 9);
  assert.ok(loaded.speed < empty.speed, `loaded ${loaded.speed.toFixed(2)} should be slower than empty ${empty.speed.toFixed(2)}`);
  empty.speed = 18;
  loaded.speed = 18;
  run(empty, { throttle: 0, brake: 1, steer: 0, gearMode: 'D' }, 3);
  run(loaded, { throttle: 0, brake: 1, steer: 0, gearMode: 'D' }, 3);
  assert.ok(loaded.speed > empty.speed, 'the loaded rig should need more road to stop');
});

test('ignition cuts drive torque, and the HGV limiter uses European road speed', () => {
  const state = createVehicleState();
  state.engineOn = false;
  run(state, { throttle: 1, brake: 0, steer: 0, gearMode: 'D', engineOn: false }, 6);
  assert.equal(state.speed, 0);
  assert.equal(state.rpm, 0);
  assert.equal(VEHICLE_LIMITS.forwardSpeed * 3.6, 90);
  assert.equal(VEHICLE_LIMITS.reverseSpeed * 3.6, 20.16);
});
