export const VEHICLE_LIMITS = Object.freeze({
  forwardSpeed: 29.2, // m/s, 105 km/h
  reverseSpeed: 8.5, // m/s, 31 km/h
  wheelBase: 4.35,
  steeringAtCrawl: 0.56,
});

const GEAR_UP_KMH = [0, 12, 21, 30, 39, 48, 57, 66, 75, 84, 93, 101];
const GEAR_RATIOS = [3.7, 2.7, 2.05, 1.63, 1.34, 1.14, 0.99, 0.87, 0.77, 0.69, 0.62, 0.56];
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const sign = (n) => (n < 0 ? -1 : 1);

export function createVehicleState() {
  return {
    x: 2.9,
    z: 0,
    y: 0,
    yaw: 0,
    speed: 0,
    steer: 0,
    gearMode: 'D',
    gear: 1,
    rpm: 720,
    fuel: 620,
    distance: 0,
    damage: 0,
    suspension: 0,
    suspensionVelocity: 0,
    trailerYaw: 0,
    headlights: false,
    collisionFlash: 0,
  };
}

export function normalizedAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

/**
 * Fixed-step, arcade-sim truck dynamics. Units are metres, seconds and radians.
 * A light slip/roll model is used so the demo feels weighty without a physics engine.
 */
export function stepVehicle(state, controls, dt, route = {}) {
  const step = clamp(dt, 0, 1 / 20);
  const throttle = clamp(controls.throttle ?? 0, 0, 1);
  const brake = clamp(controls.brake ?? 0, 0, 1);
  const wetGrip = clamp(controls.wetGrip ?? 1, 0.52, 1);
  const roadCenterX = route.centerX ?? (() => 0);
  const roadHeight = route.height ?? (() => 0);

  state.gearMode = controls.gearMode ?? state.gearMode;
  const speedAbs = Math.abs(state.speed);
  const speedKmh = speedAbs * 3.6;

  if (state.gearMode === 'D') {
    if (state.gear < 12 && speedKmh > GEAR_UP_KMH[state.gear] + 1.4) state.gear += 1;
    if (state.gear > 1 && speedKmh < GEAR_UP_KMH[state.gear - 1] - 2.8) state.gear -= 1;
  } else if (state.gearMode === 'R') {
    state.gear = -1;
  } else {
    state.gear = 0;
  }

  // The gearbox refuses a direction change until the rig is almost stopped.
  let mode = state.gearMode;
  if (mode === 'D' && state.speed < -0.4) mode = 'N';
  if (mode === 'R' && state.speed > 0.4) mode = 'N';
  if (mode !== state.gearMode) state.gearMode = mode;

  const velocitySign = state.speed < -0.03 ? -1 : 1;
  const selectedDirection = state.gearMode === 'R' ? -1 : state.gearMode === 'D' ? 1 : 0;
  const directionIsAligned = Math.abs(state.speed) < 0.35 || velocitySign === selectedDirection;
  let engineAcceleration = 0;

  if (throttle > 0 && selectedDirection !== 0 && directionIsAligned && state.fuel > 0) {
    const ratio = state.gearMode === 'R' ? 2.9 : GEAR_RATIOS[state.gear - 1] ?? 0.56;
    const speedFade = clamp(1 - speedAbs / (state.gearMode === 'R' ? VEHICLE_LIMITS.reverseSpeed : VEHICLE_LIMITS.forwardSpeed), 0.08, 1);
    const torquePulse = 0.84 + 0.16 * Math.sin((state.rpm / 900) * Math.PI);
    // A laden articulated rig should feel deliberate, not like a sports car.
    engineAcceleration = selectedDirection * throttle * (1.62 + Math.min(ratio, 2.5) * 0.22) * speedFade * torquePulse * wetGrip;
  }

  const rolling = speedAbs > 0.01 ? sign(state.speed) * (0.045 + speedAbs * 0.019) : 0;
  const aerodynamic = state.speed * Math.abs(state.speed) * 0.00115;
  const serviceBrake = brake * wetGrip * 5.2 * (speedAbs > 0.02 ? sign(state.speed) : 0);
  let acceleration = engineAcceleration - rolling - aerodynamic - serviceBrake;

  if (!directionIsAligned && throttle > 0) acceleration -= sign(state.speed) * 0.35;
  state.speed += acceleration * step;
  if (Math.abs(state.speed) < 0.045 && (brake > 0.1 || throttle < 0.04)) state.speed = 0;
  state.speed = clamp(state.speed, -VEHICLE_LIMITS.reverseSpeed, VEHICLE_LIMITS.forwardSpeed);

  const steeringInput = clamp(controls.steer ?? 0, -1, 1);
  const steerResponse = 1 - Math.exp(-step * 4.8);
  state.steer += (steeringInput - state.steer) * steerResponse;
  const maxWheelAngle = VEHICLE_LIMITS.steeringAtCrawl / (1 + speedAbs * 0.19);
  const frontWheelAngle = state.steer * maxWheelAngle;
  state.yaw = normalizedAngle(state.yaw + (state.speed / VEHICLE_LIMITS.wheelBase) * Math.tan(frontWheelAngle) * step);

  const previousX = state.x;
  state.x += Math.sin(state.yaw) * state.speed * step;
  state.z += Math.cos(state.yaw) * state.speed * step;
  state.distance += speedAbs * step;

  const lateral = state.x - roadCenterX(state.z);
  let hitBarrier = false;
  // This demo starts on the eastbound carriageway; the concrete median and outer rail are solid.
  if (lateral < 1.90) {
    state.x = roadCenterX(state.z) + 1.90;
    hitBarrier = lateral < 1.82;
  } else if (lateral > 8.15) {
    state.x = roadCenterX(state.z) + 8.15;
    hitBarrier = lateral > 8.27;
  }

  const offRoad = lateral > 7.25 || lateral < 2.08;
  if (offRoad) {
    state.speed *= Math.max(0, 1 - step * (0.45 + (Math.abs(lateral - clamp(lateral, 1.65, 7.25)) * 0.08)));
  }
  if (hitBarrier) {
    state.speed *= 0.72;
    state.damage = clamp(state.damage + 0.6 + Math.abs(previousX - state.x) * 0.12, 0, 100);
    state.collisionFlash = 0.45;
  }

  // Light, damped cab suspension. Broken pavement and hard braking add a small pulse.
  const roadPulse = Math.sin(state.z * 2.1) * 0.008 + Math.sin(state.z * 0.47) * 0.015;
  const targetSuspension = roadPulse - brake * 0.045 + Math.abs(state.steer) * speedAbs * 0.0007;
  state.suspensionVelocity += (targetSuspension - state.suspension) * 19 * step;
  state.suspensionVelocity *= Math.exp(-step * 5.8);
  state.suspension += state.suspensionVelocity * step;
  state.y = roadHeight(state.z);
  state.collisionFlash = Math.max(0, state.collisionFlash - step);

  // Automatic diesel ratios: idle 650 rpm; a broad, low-rev torque band; 2,100 rpm shifts.
  if (state.gearMode === 'R') {
    state.rpm = clamp(700 + speedAbs * 195 + throttle * 420, 650, 2150);
  } else if (state.gearMode === 'N') {
    state.rpm += ((throttle > 0 ? 950 + throttle * 900 : 680) - state.rpm) * (1 - Math.exp(-step * 2.6));
  } else {
    const gearProgress = clamp((speedKmh - GEAR_UP_KMH[state.gear - 1]) / Math.max(8, (GEAR_UP_KMH[state.gear] ?? 112) - GEAR_UP_KMH[state.gear - 1]), 0, 1);
    const targetRpm = 690 + gearProgress * 1_250 + throttle * 320;
    state.rpm += (targetRpm - state.rpm) * (1 - Math.exp(-step * (throttle > 0 ? 3.7 : 1.7)));
    state.rpm = clamp(state.rpm, 650, 2_250);
  }

  const litresPerSecond = (0.00065 + throttle * 0.0046 + (speedAbs > 20 ? 0.0034 : 0)) * (state.gearMode === 'R' ? 0.72 : 1);
  state.fuel = Math.max(0, state.fuel - litresPerSecond * step);

  return { lateral, offRoad, hitBarrier, frontWheelAngle };
}

export function stepTrailerYaw(state, dt, wheelBase = 8.4) {
  const step = clamp(dt, 0, 1 / 20);
  const articulation = normalizedAngle(state.yaw - state.trailerYaw);
  const targetRate = (state.speed / wheelBase) * Math.sin(articulation);
  state.trailerYaw = normalizedAngle(state.trailerYaw + targetRate * step);
  return articulation;
}

export function getSpeedKmh(state) {
  return Math.round(Math.abs(state.speed) * 3.6);
}
