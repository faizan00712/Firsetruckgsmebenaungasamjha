export const VEHICLE_LIMITS = Object.freeze({
  forwardSpeed: 25, // m/s, 90 km/h heavy-goods speed limit
  reverseSpeed: 5.6, // m/s, 20 km/h reverse limiter
  wheelBase: 4.35,
  steeringAtCrawl: 0.52,
});

const GEAR_UP_KMH = [0, 10, 17, 24, 32, 40, 48, 56, 64, 72, 80, 87];
const GEAR_DOWN_KMH = [0, 6.8, 13.2, 20.1, 27.5, 35.2, 43.1, 51.2, 59.4, 67.7, 75.8, 83.2];
const GEAR_RATIOS = [3.7, 2.7, 2.05, 1.63, 1.34, 1.14, 0.99, 0.87, 0.77, 0.69, 0.62, 0.56];
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const sign = (n) => (n < 0 ? -1 : 1);
const damp = (current, target, rate, delta) => current + (target - current) * (1 - Math.exp(-rate * delta));

export function createVehicleState() {
  return {
    x: 2.9,
    z: 0,
    y: 0,
    yaw: 0,
    speed: 0,
    steer: 0,
    gearMode: 'D',
    transmissionMode: 'AUTO',
    gear: 1,
    manualGear: 1,
    engineOn: true,
    rpm: 720,
    fuel: 620,
    cargoMassKg: 0,
    distance: 0,
    damage: 0,
    suspension: 0,
    suspensionVelocity: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    trailerYaw: 0,
    headlights: false,
    highBeam: false,
    wipersOn: false,
    indicatorMode: 'OFF',
    collisionFlash: 0,
  };
}

export function normalizedAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

export function setTransmission(state, mode) {
  const next = String(mode).toUpperCase();
  if (next !== 'AUTO' && next !== 'MANUAL') return false;
  if (state.transmissionMode === next) return true;
  if (next === 'MANUAL') state.manualGear = clamp(Math.round(state.gear > 0 ? state.gear : 1), 1, 12);
  state.transmissionMode = next;
  return true;
}

export function shiftTransmission(state, amount) {
  if (state.transmissionMode !== 'MANUAL' || state.gearMode !== 'D') return false;
  const delta = Math.sign(Number(amount) || 0);
  if (!delta) return false;
  state.manualGear = clamp(state.manualGear + delta, 1, 12);
  state.gear = state.manualGear;
  return true;
}

/**
 * Fixed-step articulated HGV dynamics in metres, seconds and radians.
 * This is a deterministic, load-sensitive game vehicle model—not a substitute for a
 * validated multi-body tyre/engine solver. Steering affects the path, not just the mesh.
 */
export function stepVehicle(state, controls, dt, route = {}) {
  const step = clamp(dt, 0, 1 / 20);
  const throttle = clamp(controls.throttle ?? 0, 0, 1);
  const brake = clamp(controls.brake ?? 0, 0, 1);
  const wetGrip = clamp(controls.wetGrip ?? 1, 0.48, 1);
  const roadCenterX = route.centerX ?? (() => 0);
  const roadHeight = route.height ?? (() => 0);

  state.gearMode = controls.gearMode ?? state.gearMode;
  state.transmissionMode = controls.transmissionMode ?? state.transmissionMode ?? 'AUTO';
  state.engineOn = controls.engineOn ?? state.engineOn ?? true;
  state.cargoMassKg = clamp(Number(state.cargoMassKg) || 0, 0, 30000);
  const speedAbs = Math.abs(state.speed);
  const speedKmh = speedAbs * 3.6;

  if (state.gearMode === 'D') {
    if (state.transmissionMode === 'AUTO') {
      if (state.gear < 12 && speedKmh > GEAR_UP_KMH[state.gear] + 1.8) state.gear += 1;
      if (state.gear > 1 && speedKmh < GEAR_DOWN_KMH[state.gear - 1] - 1.6) state.gear -= 1;
      state.manualGear = state.gear;
    } else {
      state.gear = clamp(Math.round(state.manualGear || state.gear || 1), 1, 12);
      state.manualGear = state.gear;
    }
  } else if (state.gearMode === 'R') {
    state.gear = -1;
  } else {
    state.gear = 0;
  }

  // Direction changes are interlocked until the articulated rig is nearly stationary.
  if (state.gearMode === 'D' && state.speed < -0.4) state.gearMode = 'N';
  if (state.gearMode === 'R' && state.speed > 0.4) state.gearMode = 'N';
  const velocitySign = state.speed < -0.03 ? -1 : 1;
  const selectedDirection = state.gearMode === 'R' ? -1 : state.gearMode === 'D' ? 1 : 0;
  const directionIsAligned = Math.abs(state.speed) < 0.35 || velocitySign === selectedDirection;
  const loadFactor = 1 / (1 + state.cargoMassKg / 38000);
  const engineRunning = state.engineOn && state.fuel > 0;
  let engineAcceleration = 0;

  if (engineRunning && throttle > 0 && selectedDirection !== 0 && directionIsAligned) {
    const gearRatio = state.gearMode === 'R' ? 2.9 : (GEAR_RATIOS[state.gear - 1] ?? 0.56);
    const speedLimit = state.gearMode === 'R' ? VEHICLE_LIMITS.reverseSpeed : VEHICLE_LIMITS.forwardSpeed;
    const speedFade = clamp(1 - speedAbs / speedLimit, 0.045, 1);
    // A broad low-speed diesel torque band, multiplied by the selected gearbox ratio.
    const torqueBand = clamp(1.02 - Math.pow((state.rpm - 1450) / 1450, 2) * 0.36, 0.54, 1.02);
    const drivetrain = 1.00 + Math.min(gearRatio, 3.7) * 0.40;
    engineAcceleration = selectedDirection * throttle * drivetrain * torqueBand * speedFade * loadFactor * wetGrip;
  }

  const rolling = speedAbs > 0.01
    ? sign(state.speed) * (0.055 + speedAbs * 0.021) * (1 + state.cargoMassKg / 90000)
    : 0;
  const aerodynamic = state.speed * Math.abs(state.speed) * 0.00128;
  const loadedBrakeScale = 1 / (1 + state.cargoMassKg / 42000);
  const serviceBrake = brake * wetGrip * 5.55 * loadedBrakeScale * (speedAbs > 0.02 ? sign(state.speed) : 0);
  const engineBrake = engineRunning && throttle < 0.025 && speedAbs > 2 && state.gearMode === 'D'
    ? sign(state.speed) * Math.min(0.52, 0.11 + speedAbs * 0.014) * (state.gear <= 5 ? 1.25 : 0.82)
    : 0;
  let acceleration = engineAcceleration - rolling - aerodynamic - serviceBrake - engineBrake;

  if (!directionIsAligned && throttle > 0) acceleration -= sign(state.speed) * 0.48;
  if (!engineRunning && speedAbs > 0) acceleration -= sign(state.speed) * 0.015;
  state.speed += acceleration * step;
  if (Math.abs(state.speed) < 0.045 && (brake > 0.1 || throttle < 0.04)) state.speed = 0;
  state.speed = clamp(state.speed, -VEHICLE_LIMITS.reverseSpeed, VEHICLE_LIMITS.forwardSpeed);

  const steeringInput = clamp(controls.steer ?? 0, -1, 1);
  state.steer = damp(state.steer, steeringInput, 4.6, step);
  const maxWheelAngle = VEHICLE_LIMITS.steeringAtCrawl / (1 + speedAbs * 0.15);
  const frontWheelAngle = state.steer * maxWheelAngle;
  state.yaw = normalizedAngle(state.yaw + (state.speed / VEHICLE_LIMITS.wheelBase) * Math.tan(frontWheelAngle) * step);

  const previousX = state.x;
  state.x += Math.sin(state.yaw) * state.speed * step;
  state.z += Math.cos(state.yaw) * state.speed * step;
  state.distance += speedAbs * step;

  const lateral = state.x - roadCenterX(state.z);
  let hitBarrier = false;
  // Concrete median and outer guardrail bound the player's eastbound carriageway.
  if (lateral < 1.90) {
    state.x = roadCenterX(state.z) + 1.90;
    hitBarrier = lateral < 1.82;
  } else if (lateral > 8.15) {
    state.x = roadCenterX(state.z) + 8.15;
    hitBarrier = lateral > 8.27;
  }

  const offRoad = lateral > 7.25 || lateral < 2.08;
  if (offRoad) {
    const shoulderDepth = Math.abs(lateral - clamp(lateral, 1.65, 7.25));
    state.speed *= Math.max(0, 1 - step * (0.52 + shoulderDepth * 0.11));
  }
  if (hitBarrier) {
    state.speed *= 0.70;
    state.damage = clamp(state.damage + 0.6 + Math.abs(previousX - state.x) * 0.14 + speedAbs * 0.012, 0, 100);
    state.collisionFlash = 0.45;
  }

  // Damped cab motion: road input plus pitch under braking/acceleration and roll in turns.
  const roadPulse = Math.sin(state.z * 2.1) * 0.008 + Math.sin(state.z * 0.47) * 0.015;
  const targetSuspension = roadPulse - brake * 0.045 + Math.abs(state.steer) * speedAbs * 0.0007;
  state.suspensionVelocity += (targetSuspension - state.suspension) * 19 * step;
  state.suspensionVelocity *= Math.exp(-step * 5.8);
  state.suspension += state.suspensionVelocity * step;
  const lateralAcceleration = (state.speed * state.speed / VEHICLE_LIMITS.wheelBase) * Math.tan(frontWheelAngle);
  state.bodyRoll = damp(state.bodyRoll, clamp(-lateralAcceleration * 0.012, -0.055, 0.055), 4.2, step);
  state.bodyPitch = damp(state.bodyPitch, clamp(brake * 0.024 - throttle * 0.008, -0.018, 0.035), 3.8, step);
  state.y = roadHeight(state.z);
  state.collisionFlash = Math.max(0, state.collisionFlash - step);

  if (!engineRunning) {
    state.rpm = damp(state.rpm, 0, 2.8, step);
    if (state.rpm < 0.05) state.rpm = 0;
  } else if (state.gearMode === 'R') {
    state.rpm = clamp(700 + speedAbs * 165 + throttle * 390, 650, 2050);
  } else if (state.gearMode === 'N') {
    state.rpm = damp(state.rpm, throttle > 0 ? 930 + throttle * 1040 : 690, 2.8, step);
  } else {
    const ratio = GEAR_RATIOS[state.gear - 1] ?? 0.56;
    const targetRpm = clamp(690 + speedKmh * ratio * 19.5 + throttle * 345, 650, 2200);
    state.rpm = damp(state.rpm, targetRpm, throttle > 0 ? 3.4 : 1.8, step);
  }

  const litresPerSecond = engineRunning
    ? (0.00054 + throttle * 0.0042 + (speedAbs > 20 ? 0.0028 : 0)) * (1 + state.cargoMassKg / 50000)
    : 0;
  state.fuel = Math.max(0, state.fuel - litresPerSecond * step);

  return { lateral, offRoad, hitBarrier, frontWheelAngle, engineBrake, acceleration };
}

export function stepTrailerYaw(state, dt, wheelBase = 8.4) {
  const step = clamp(dt, 0, 1 / 20);
  const articulation = normalizedAngle(state.yaw - state.trailerYaw);
  const loadedLag = 1 + clamp((state.cargoMassKg || 0) / 25000, 0, 0.65);
  const targetRate = (state.speed / (wheelBase * loadedLag)) * Math.sin(articulation);
  state.trailerYaw = normalizedAngle(state.trailerYaw + targetRate * step);
  return articulation;
}

export function getSpeedKmh(state) {
  return Math.round(Math.abs(state.speed) * 3.6);
}
