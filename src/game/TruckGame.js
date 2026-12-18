import * as THREE from 'three';
import { createEnvironment, trackCenterX, trackHeight } from './environment.js';
import { buildVehicle } from './vehicleModel.js';
import { createVehicleState, getSpeedKmh, setTransmission, shiftTransmission, stepTrailerYaw, stepVehicle } from './physics.js';
import { TrafficSystem } from './traffic.js';
import { TruckAudio } from './audio.js';

const QUALITY = {
  LOW: { maxDpr: 1, shadowMap: 0, shadow: false },
  MEDIUM: { maxDpr: 1.2, shadowMap: 1024, shadow: true },
  HIGH: { maxDpr: 1.55, shadowMap: 2048, shadow: true },
  ULTRA: { maxDpr: 1.8, shadowMap: 3072, shadow: true },
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const damp = (current, target, rate, delta) => current + (target - current) * (1 - Math.exp(-rate * delta));

export class TruckGame {
  constructor(container, { onTelemetry = () => {}, onEvent = () => {} } = {}) {
    if (!container) throw new Error('FAIZAN TRUCK needs a canvas container.');
    this.container = container;
    this.onTelemetry = onTelemetry;
    this.onEvent = onEvent;
    this.state = createVehicleState();
    this.controls = {
      throttle: 0,
      brake: 0,
      steer: 0,
      gearMode: 'D',
      transmissionMode: 'AUTO',
      engineOn: true,
      wetGrip: 1,
    };
    this.audio = new TruckAudio();
    this.view = 0;
    this.views = ['FOLLOW', 'COCKPIT', 'BONNET', 'FRONT', 'LEFT', 'REVERSE', 'FREE'];
    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const lowMemory = Number(navigator.deviceMemory || 0) > 0 && Number(navigator.deviceMemory) <= 3;
    this.quality = lowMemory || coarsePointer ? 'LOW' : 'HIGH';
    this.timeHours = 10.5;
    this.timeOfDay = 'DAY';
    this.timeCycleEnabled = true;
    this.timeScale = 1;
    this.timeCycleAccumulator = 0;
    this.lastAutoLightDark = false;
    this.weather = 'CLEAR';
    this.lightsAutomatic = true;
    this.steeringSensitivity = 1;
    this.wiperPhase = 0;
    this.signalPhase = 0;
    this.mirrorAccumulator = 0;
    this.freeCameraYaw = -0.28;
    this.freeCameraPitch = 0.18;
    this.freeCameraDragging = false;
    this.freeCameraPointer = null;
    this.paused = false;
    this.disposed = false;
    this.lastFrame = 0;
    this.fixedAccumulator = 0;
    this.lastTelemetry = 0;
    this.wheelDistance = 0;
    this.chasePosition = new THREE.Vector3();
    this.chaseLook = new THREE.Vector3();
    this.cameraInitialized = false;
    this.tempForward = new THREE.Vector3();
    this.tempPosition = new THREE.Vector3();
    this.tempQuaternion = new THREE.Quaternion();
    this.cameraTarget = new THREE.Vector3();
    this.worldUp = new THREE.Vector3(0, 1, 0);
    this.hitchOffset = new THREE.Vector3();
    this.cameraLocalPosition = new THREE.Vector3();
    this.cameraLocalLook = new THREE.Vector3();
    this.displayAccumulator = 0;
    this.frameId = 0;
    if (import.meta.env.DEV) window.__FAIZAN_TRUCK_GAME__ = this;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].maxDpr));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = 'truck-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'FAIZAN TRUCK 3D free-drive game scene');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#a9c5d0');
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 2400);
    this.camera.up.set(0, 1, 0);
    this.camera.position.set(0, 5.4, -12.5);

    this.environment = createEnvironment(this.scene, this.renderer);
    this.environment.lighting.applyTime(this.timeHours);
    this.environment.setWeather(this.weather);
    this.createRainSystem();
    this.traffic = new TrafficSystem(this.scene, () => this.sendTelemetry(true));
    const mirrorWidth = this.quality === 'LOW' ? 128 : 192;
    const mirrorHeight = this.quality === 'LOW' ? 72 : 108;
    this.mirrorTargets = Array.from({ length: 3 }, () => {
      const target = new THREE.WebGLRenderTarget(mirrorWidth, mirrorHeight, { depthBuffer: true, stencilBuffer: false });
      target.texture.colorSpace = THREE.SRGBColorSpace;
      target.texture.minFilter = THREE.LinearFilter;
      target.texture.magFilter = THREE.LinearFilter;
      target.texture.generateMipmaps = false;
      target.texture.wrapS = THREE.RepeatWrapping;
      target.texture.repeat.x = -1;
      target.texture.offset.x = 1;
      return target;
    });
    this.mirrorCameras = this.mirrorTargets.map(() => new THREE.PerspectiveCamera(58, mirrorWidth / mirrorHeight, 0.1, 260));
    this.vehicle = buildVehicle(this.scene, { mirrorTargets: this.mirrorTargets });
    this.vehicle.root.position.set(this.state.x, this.state.y, this.state.z);
    this.vehicle.trailerRoot.position.set(this.state.x, this.state.y, -3.25);
    this.vehicle.root.updateMatrixWorld(true);
    this.vehicle.trailerRoot.updateMatrixWorld(true);
    this.setQuality(this.quality, false);
    this.setHeadlights(false);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize, { passive: true });
    this.onVisibility = () => {
      if (document.hidden) this.pauseForBackground();
      else this.resume();
    };
    document.addEventListener('visibilitychange', this.onVisibility);
    this.onAudioGesture = () => { if (!this.audio.unlocked) this.unlockAudio().catch(() => {}); };
    document.addEventListener('pointerdown', this.onAudioGesture, { passive: true });
    document.addEventListener('keydown', this.onAudioGesture);
    this.onContextLost = (event) => {
      event.preventDefault();
      this.onEvent({ type: 'warning', message: 'Graphics paused — restoring the 3D scene.' });
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost, false);
    this.onFreeCameraDown = (event) => {
      if (this.view !== this.views.indexOf('FREE') || event.button !== 0) return;
      this.freeCameraDragging = true;
      this.freeCameraPointer = event.pointerId;
      this.renderer.domElement.setPointerCapture?.(event.pointerId);
    };
    this.onFreeCameraMove = (event) => {
      if (!this.freeCameraDragging || event.pointerId !== this.freeCameraPointer) return;
      this.freeCameraYaw -= event.movementX * 0.0045;
      this.freeCameraPitch = clamp(this.freeCameraPitch + event.movementY * 0.0038, -0.08, 0.88);
    };
    this.onFreeCameraUp = (event) => {
      if (event.pointerId !== this.freeCameraPointer) return;
      this.freeCameraDragging = false;
      this.freeCameraPointer = null;
    };
    this.renderer.domElement.addEventListener('pointerdown', this.onFreeCameraDown);
    this.renderer.domElement.addEventListener('pointermove', this.onFreeCameraMove);
    this.renderer.domElement.addEventListener('pointerup', this.onFreeCameraUp);
    this.renderer.domElement.addEventListener('pointercancel', this.onFreeCameraUp);
    this.resize();
    this.sendTelemetry(true);
    this.frameId = requestAnimationFrame(this.frame);
  }

  createRainSystem() {
    const count = 460;
    this.rainOffsets = Array.from({ length: count }, () => ({
      x: (Math.random() - 0.5) * 52,
      y: 2 + Math.random() * 20,
      z: (Math.random() - 0.5) * 62,
      drift: (Math.random() - 0.5) * 0.8,
    }));
    this.rainPositions = new Float32Array(count * 6);
    this.rainGeometry = new THREE.BufferGeometry();
    this.rainGeometry.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMaterial = new THREE.LineBasicMaterial({ color: '#d5e6ed', transparent: true, opacity: 0.31, depthWrite: false });
    this.rainMesh = new THREE.LineSegments(this.rainGeometry, this.rainMaterial);
    this.rainMesh.name = 'Local rain streak field';
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.scene.add(this.rainMesh);
  }

  updateRain(delta) {
    if (!this.rainMesh?.visible) return;
    const state = this.state;
    for (let i = 0; i < this.rainOffsets.length; i += 1) {
      const drop = this.rainOffsets[i];
      drop.y -= 31 * delta;
      drop.x += drop.drift * delta - 2.2 * delta;
      if (drop.y < -1.2) {
        drop.y = 15 + Math.random() * 9;
        drop.x = (Math.random() - 0.5) * 52;
        drop.z = (Math.random() - 0.5) * 62;
      }
      const x = state.x + drop.x;
      const y = state.y + drop.y;
      const z = state.z + drop.z;
      const at = i * 6;
      this.rainPositions[at] = x;
      this.rainPositions[at + 1] = y;
      this.rainPositions[at + 2] = z;
      this.rainPositions[at + 3] = x - 0.09;
      this.rainPositions[at + 4] = y - 0.42;
      this.rainPositions[at + 5] = z + 0.03;
    }
    this.rainGeometry.attributes.position.needsUpdate = true;
  }

  frame = (now) => {
    if (this.disposed) return;
    this.frameId = requestAnimationFrame(this.frame);
    if (this.paused) return;
    const delta = this.lastFrame ? Math.min((now - this.lastFrame) / 1000, 0.15) : 0;
    this.lastFrame = now;
    this.fixedAccumulator = Math.min(this.fixedAccumulator + delta, 0.30);
    const fixed = 1 / 60;
    while (this.fixedAccumulator >= fixed) {
      const result = stepVehicle(this.state, this.controls, fixed, {
        centerX: trackCenterX,
        height: trackHeight,
      });
      stepTrailerYaw(this.state, fixed, 8.4);
      this.state.frontWheelAngle = result.frontWheelAngle;
      this.state.engineBrake = result.engineBrake;
      if (result.hitBarrier) this.onEvent({ type: 'collision', damage: this.state.damage });
      this.fixedAccumulator -= fixed;
    }
    this.updateScene(delta);
    this.renderMirrors(delta);
    this.renderer.render(this.scene, this.camera);
    if (now - this.lastTelemetry > 80) {
      this.sendTelemetry();
      this.lastTelemetry = now;
    }
  };

  advanceClock(delta) {
    if (!this.timeCycleEnabled || delta <= 0) return;
    this.timeCycleAccumulator += delta;
    if (this.timeCycleAccumulator < 0.25) return;
    const elapsed = this.timeCycleAccumulator;
    this.timeCycleAccumulator = 0;
    this.timeHours = (this.timeHours + elapsed * this.timeScale / 60) % 24;
    const lighting = this.environment.lighting.applyTime(this.timeHours);
    this.timeOfDay = lighting.label;
    const dark = this.timeHours < 6.15 || this.timeHours >= 19.35;
    if (this.lightsAutomatic && dark !== this.lastAutoLightDark) {
      this.lastAutoLightDark = dark;
      this.setHeadlights(dark, false, false);
    }
  }

  updateScene(delta) {
    this.advanceClock(delta);
    const state = this.state;
    const root = this.vehicle.root;
    root.position.set(state.x, state.y, state.z);
    root.rotation.y = state.yaw;
    this.vehicle.chassis.position.y = state.suspension;
    this.vehicle.chassis.rotation.set(state.bodyPitch, 0, state.bodyRoll);
    this.vehicle.steering.rotation.z = -state.steer * 0.72;
    this.vehicle.gearSelector.rotation.z = state.gearMode === 'R' ? -0.18 : state.gearMode === 'N' ? 0.02 : 0.1;

    const wheelTravel = state.speed * delta;
    this.wheelDistance += wheelTravel;
    const roll = this.wheelDistance / 0.535;
    for (const wheel of this.vehicle.wheels) {
      wheel.spin.rotation.x = roll;
      if (wheel.steering) wheel.pivot.rotation.y = state.frontWheelAngle ?? state.steer * 0.1;
    }
    for (const wheel of this.vehicle.trailerWheels) wheel.spin.rotation.x = roll;

    // Update the articulated rig once, after its animated parts have been placed.
    // The camera uses this world matrix below, so an earlier second traversal is unnecessary.
    root.updateMatrixWorld(true);
    this.hitchOffset.set(0, 0, -3.25).applyAxisAngle(this.worldUp, state.yaw);
    this.vehicle.trailerRoot.position.set(state.x + this.hitchOffset.x, state.y + state.suspension * 0.22, state.z + this.hitchOffset.z);
    this.vehicle.trailerRoot.rotation.y = state.trailerYaw;

    this.wiperPhase += delta * 4.2;
    const wiperSweep = state.wipersOn ? Math.sin(this.wiperPhase) * 0.52 : 0;
    this.vehicle.wipers.forEach((wiper, index) => { wiper.rotation.z = index === 0 ? wiperSweep : -wiperSweep; });
    this.updateSignalLights(delta);
    this.audio.update({
      engineOn: state.engineOn,
      rpm: state.rpm,
      throttle: this.controls.throttle,
      brake: this.controls.brake,
      speed: state.speed,
      gear: state.gear,
      gearMode: state.gearMode,
      cargoMassKg: state.cargoMassKg,
      indicatorMode: state.indicatorMode,
      weather: this.weather,
      view: this.views[this.view],
      trafficCount: this.traffic?.vehicles.length ?? 0,
    }, delta);

    // CanvasTexture uploads are expensive on mobile GPUs; the dash remains legible at 10 Hz.
    this.displayAccumulator += delta;
    if (this.displayAccumulator >= 0.1) {
      this.displayAccumulator %= 0.1;
      this.vehicle.display.draw({
        speedKmh: getSpeedKmh(state),
        rpm: state.rpm,
        fuel: state.fuel,
        gear: state.gear,
        gearMode: state.gearMode,
        transmissionMode: state.transmissionMode,
      });
    }
    this.updateRain(delta);
    this.traffic?.update(state.z, delta);
    this.updateCamera(delta);
  }

  updateSignalLights(delta) {
    this.signalPhase = (this.signalPhase + delta) % 0.84;
    const flash = this.signalPhase < 0.42;
    const mode = this.state.indicatorMode;
    const leftOn = flash && (mode === 'LEFT' || mode === 'HAZARD');
    const rightOn = flash && (mode === 'RIGHT' || mode === 'HAZARD');
    const setIntensity = (lamps, value) => {
      for (const lamp of lamps) lamp.material.emissiveIntensity = value;
    };
    setIntensity(this.vehicle.indicators.left, leftOn ? 2.6 : 0.025);
    setIntensity(this.vehicle.indicators.right, rightOn ? 2.6 : 0.025);
    const braking = this.controls.brake > 0.04 || (this.state.engineBrake ?? 0) > 0.68;
    setIntensity(this.vehicle.brakeLights, braking ? 2.4 : 0.035);
    setIntensity(this.vehicle.reverseLights, this.state.gearMode === 'R' ? 1.8 : 0.025);
  }

  updateMirrorCameras() {
    const root = this.vehicle.root;
    root.updateMatrixWorld(true);
    const placements = [
      { position: [-1.48, 2.62, 2.73], target: [-7.0, 2.55, -25] },
      { position: [1.48, 2.62, 2.73], target: [7.0, 2.55, -25] },
      { position: [0, 3.20, 2.38], target: [0, 2.75, -24] },
    ];
    for (const [index, placement] of placements.entries()) {
      const camera = this.mirrorCameras[index];
      this.cameraLocalPosition.set(...placement.position).applyMatrix4(root.matrixWorld);
      camera.position.copy(this.cameraLocalPosition);
      this.cameraLocalLook.set(...placement.target).applyMatrix4(root.matrixWorld);
      camera.lookAt(this.cameraLocalLook);
      camera.updateMatrixWorld(true);
    }
  }

  renderMirrors(delta) {
    if (!this.mirrorTargets?.length || this.disposed || this.views[this.view] !== 'COCKPIT') return;
    this.mirrorAccumulator += delta;
    if (this.mirrorAccumulator < 0.18) return;
    this.mirrorAccumulator %= 0.18;
    this.updateMirrorCameras();
    const renderer = this.renderer;
    const previousTarget = renderer.getRenderTarget();
    const previousViewport = renderer.getViewport(new THREE.Vector4());
    const shadowsEnabled = renderer.shadowMap.enabled;
    const visibility = this.vehicle.mirrorSurfaces.map((surface) => surface.visible);
    try {
      this.vehicle.mirrorSurfaces.forEach((surface) => { surface.visible = false; });
      renderer.shadowMap.enabled = false;
      for (const [index, target] of this.mirrorTargets.entries()) {
        renderer.setRenderTarget(target);
        renderer.clear(true, true, true);
        renderer.render(this.scene, this.mirrorCameras[index]);
      }
    } finally {
      renderer.setRenderTarget(previousTarget);
      renderer.setViewport(previousViewport);
      renderer.shadowMap.enabled = shadowsEnabled;
      this.vehicle.mirrorSurfaces.forEach((surface, index) => { surface.visible = visibility[index]; });
    }
  }

  updateCamera(delta) {
    const root = this.vehicle.root;
    root.updateMatrixWorld(true);
    const viewName = this.views[this.view];
    const suspension = this.state.suspension;
    if (viewName === 'COCKPIT') {
      const position = this.cameraLocalPosition.set(-0.61, 2.72 + suspension * 0.35, 1.56).applyMatrix4(root.matrixWorld);
      const look = this.cameraLocalLook.set(-0.48, 2.52, 13.5).applyMatrix4(root.matrixWorld);
      this.camera.position.copy(position);
      this.camera.lookAt(look);
      this.camera.fov = 66;
    } else if (viewName === 'BONNET') {
      const position = this.cameraLocalPosition.set(0, 2.77, 4.05).applyMatrix4(root.matrixWorld);
      const look = this.cameraLocalLook.set(0, 2.35, 24).applyMatrix4(root.matrixWorld);
      this.camera.position.copy(position);
      this.camera.lookAt(look);
      this.camera.fov = 72;
    } else if (viewName === 'FRONT') {
      const position = this.cameraLocalPosition.set(0, 4.55, 13.2).applyMatrix4(root.matrixWorld);
      const look = this.cameraLocalLook.set(0, 2.25, 0.2).applyMatrix4(root.matrixWorld);
      this.camera.position.copy(position);
      this.camera.lookAt(look);
      this.camera.fov = 58;
    } else if (viewName === 'LEFT') {
      const position = this.cameraLocalPosition.set(-14, 5.0, 0.2).applyMatrix4(root.matrixWorld);
      const look = this.cameraLocalLook.set(0, 2.2, -1.8).applyMatrix4(root.matrixWorld);
      this.camera.position.copy(position);
      this.camera.lookAt(look);
      this.camera.fov = 57;
    } else if (viewName === 'REVERSE') {
      const position = this.cameraLocalPosition.set(0, 5.4, -23.5).applyMatrix4(root.matrixWorld);
      const look = this.cameraLocalLook.set(0, 2.65, -43).applyMatrix4(root.matrixWorld);
      this.camera.position.copy(position);
      this.camera.lookAt(look);
      this.camera.fov = 65;
    } else if (viewName === 'FREE') {
      const distance = 21;
      const position = this.cameraLocalPosition.set(
        Math.sin(this.freeCameraYaw) * distance,
        3.4 + this.freeCameraPitch * 10,
        -Math.cos(this.freeCameraYaw) * distance,
      ).applyMatrix4(root.matrixWorld);
      const look = this.cameraLocalLook.set(0, 2.1, -1.2).applyMatrix4(root.matrixWorld);
      this.camera.position.copy(position);
      this.camera.lookAt(look);
      this.camera.fov = 60;
    } else {
      // The default chase angle is offset to expose the tractor cab and trailer together.
      const desired = this.tempPosition
        .set(-7.2, 6.0, -18.5)
        .applyAxisAngle(this.worldUp, this.state.yaw)
        .add(root.position);
      const desiredLook = this.cameraTarget.set(0, 2.0, 0.4).applyMatrix4(root.matrixWorld);
      if (!this.cameraInitialized) {
        this.chasePosition.copy(desired);
        this.chaseLook.copy(desiredLook);
        this.cameraInitialized = true;
      }
      this.chasePosition.lerp(desired, 1 - Math.exp(-delta * 2.7));
      this.chaseLook.lerp(desiredLook, 1 - Math.exp(-delta * 4.3));
      this.camera.position.copy(this.chasePosition);
      this.camera.lookAt(this.chaseLook);
      this.camera.fov = 58;
    }
    this.camera.updateProjectionMatrix();
  }

  resize() {
    if (!this.renderer || this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].maxDpr));
    this.renderer.setSize(width, height, false);
  }

  unlockAudio() {
    return this.audio.unlock(this.state);
  }

  playUiSound() {
    this.unlockAudio().then(() => this.audio.playUiClick()).catch(() => {});
  }

  setControl(name, pressed) {
    if (!(name in this.controls) || name === 'gearMode' || name === 'transmissionMode' || name === 'engineOn') return;
    if (pressed && (name === 'throttle' || name === 'brake' || name === 'steer')) this.unlockAudio().catch(() => {});
    const input = name === 'steer'
      ? clamp(Number(pressed), -1, 1) * this.steeringSensitivity
      : (pressed ? 1 : 0);
    this.controls[name] = name === 'steer' ? clamp(input, -1, 1) : input;
  }

  setGearMode(mode) {
    this.playUiSound();
    if (!['D', 'N', 'R'].includes(mode)) return;
    const speed = Math.abs(this.state.speed);
    if ((mode === 'D' || mode === 'R') && speed > 0.45) {
      this.onEvent({ type: 'warning', message: 'Brake to a stop before changing direction.' });
      return;
    }
    this.controls.gearMode = mode;
    this.state.gearMode = mode;
    if (mode === 'D') this.state.gear = this.state.transmissionMode === 'MANUAL' ? this.state.manualGear : 1;
    if (mode === 'N') this.state.gear = 0;
    if (mode === 'R') this.state.gear = -1;
    this.audio.update({ ...this.state, gearMode: mode, view: this.views[this.view] }, 0.016);
    this.sendTelemetry(true);
  }

  setTransmissionMode(mode) {
    if (!setTransmission(this.state, mode)) return false;
    this.controls.transmissionMode = this.state.transmissionMode;
    if (this.state.gearMode === 'D') this.state.gear = this.state.manualGear;
    this.playUiSound();
    this.sendTelemetry(true);
    return true;
  }

  shiftGear(amount) {
    const changed = shiftTransmission(this.state, amount);
    if (changed) {
      this.playUiSound();
      this.sendTelemetry(true);
    }
    return changed;
  }

  setCargoMass(massKg = 0) {
    this.state.cargoMassKg = clamp(Number(massKg) || 0, 0, 30000);
    this.sendTelemetry(true);
  }

  toggleEngine() {
    this.state.engineOn = !this.state.engineOn;
    this.controls.engineOn = this.state.engineOn;
    if (!this.state.engineOn) this.controls.throttle = 0;
    this.unlockAudio().catch(() => {});
    this.onEvent({ type: 'engine', value: this.state.engineOn });
    this.sendTelemetry(true);
  }

  setIndicatorMode(mode) {
    const normalized = String(mode).toUpperCase();
    if (!['LEFT', 'RIGHT', 'HAZARD', 'OFF'].includes(normalized)) return;
    this.state.indicatorMode = this.state.indicatorMode === normalized && normalized !== 'OFF' ? 'OFF' : normalized;
    this.unlockAudio().catch(() => {});
    this.onEvent({ type: 'indicators', value: this.state.indicatorMode });
    this.sendTelemetry(true);
  }

  setHorn(pressed) {
    if (pressed) this.unlockAudio().catch(() => {});
    this.audio.setHorn(pressed);
  }

  toggleWipers() {
    this.state.wipersOn = !this.state.wipersOn;
    this.playUiSound();
    this.sendTelemetry(true);
  }

  setSteeringSensitivity(value) {
    this.steeringSensitivity = clamp(Number(value) || 1, 0.35, 1.65);
    this.sendTelemetry(true);
  }

  setAudioMix(mix) {
    this.audio.setMix(mix);
    this.sendTelemetry(true);
  }

  cycleCamera() {
    this.view = (this.view + 1) % this.views.length;
    this.freeCameraDragging = false;
    this.playUiSound();
    this.onEvent({ type: 'camera', view: this.views[this.view] });
    this.sendTelemetry(true);
  }

  setCamera(index) {
    this.view = ((index % this.views.length) + this.views.length) % this.views.length;
    this.freeCameraDragging = false;
    this.playUiSound();
    this.onEvent({ type: 'camera', view: this.views[this.view] });
    this.sendTelemetry(true);
  }

  setTimeOfDay(hours) {
    this.timeHours = ((Number(hours) % 24) + 24) % 24;
    const lighting = this.environment.lighting.applyTime(this.timeHours);
    this.timeOfDay = lighting.label;
    const dark = this.timeHours < 6.15 || this.timeHours >= 19.35;
    this.lastAutoLightDark = dark;
    if (this.lightsAutomatic) this.setHeadlights(dark, false, false);
    this.onEvent({ type: 'time', value: this.formatTime(this.timeHours) });
    this.sendTelemetry(true);
  }

  formatTime(hours = this.timeHours) {
    const totalMinutes = Math.round((((hours % 24) + 24) % 24) * 60) % 1440;
    return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`;
  }

  setTimeCycleEnabled(enabled) {
    this.timeCycleEnabled = Boolean(enabled);
    this.sendTelemetry(true);
  }

  setTimeScale(multiplier) {
    this.timeScale = clamp(Number(multiplier) || 0, 0, 4);
    this.sendTelemetry(true);
  }

  cycleLighting() {
    const next = this.timeHours < 12 ? 18.4 : this.timeHours < 20 ? 0.5 : 10.5;
    this.setTimeOfDay(next);
  }

  toggleHeadlights() {
    this.lightsAutomatic = false;
    this.setHeadlights(!this.state.headlights, false);
  }

  toggleHighBeam() {
    this.lightsAutomatic = false;
    this.setHeadlights(true, !this.state.highBeam);
  }

  setHeadlights(enabled, highBeam = this.state.highBeam, notify = true) {
    this.state.headlights = Boolean(enabled);
    this.state.highBeam = this.state.headlights && Boolean(highBeam);
    for (const light of this.vehicle?.headlightTargets ?? []) {
      light.intensity = this.state.headlights
        ? (this.state.highBeam ? light.userData.highBeamIntensity : light.userData.lowBeamIntensity)
        : 0;
    }
    if (notify) this.onEvent({ type: 'lights', value: this.state.headlights ? (this.state.highBeam ? 'HIGH' : 'LOW') : 'OFF' });
  }

  setWeather(weather) {
    const next = String(weather).toUpperCase();
    if (!['CLEAR', 'CLOUDY', 'RAIN', 'FOG'].includes(next)) return false;
    this.weather = next;
    this.environment.setWeather(next);
    this.controls.wetGrip = next === 'RAIN' ? 0.68 : next === 'FOG' ? 0.94 : 1;
    this.rainMesh.visible = next === 'RAIN';
    this.onEvent({ type: 'weather', value: next });
    this.sendTelemetry(true);
    return true;
  }

  toggleWeather() {
    const modes = ['CLEAR', 'CLOUDY', 'RAIN', 'FOG'];
    this.setWeather(modes[(modes.indexOf(this.weather) + 1) % modes.length]);
  }

  setQuality(level, notify = true) {
    const key = String(level).toUpperCase();
    if (!QUALITY[key] || !this.renderer) return;
    this.quality = key;
    const profile = QUALITY[key];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxDpr));
    this.renderer.shadowMap.enabled = profile.shadow;
    const mirrorWidth = key === 'LOW' ? 128 : key === 'MEDIUM' ? 160 : key === 'HIGH' ? 192 : 256;
    for (const [index, target] of (this.mirrorTargets ?? []).entries()) {
      target.setSize(mirrorWidth, Math.round(mirrorWidth * 0.5625));
      if (this.mirrorCameras?.[index]) this.mirrorCameras[index].aspect = 16 / 9;
    }
    this.mirrorAccumulator = 1;
    const sun = this.environment?.lighting.sun;
    if (sun) {
      sun.castShadow = profile.shadow;
      if (profile.shadow) {
        if (sun.shadow.map) {
          sun.shadow.map.dispose();
          sun.shadow.map = null;
        }
        sun.shadow.mapSize.set(profile.shadowMap, profile.shadowMap);
        sun.shadow.needsUpdate = true;
      }
    }
    this.resize();
    if (notify) this.onEvent({ type: 'quality', value: key });
  }

  pauseForBackground() {
    this.paused = true;
    this.controls.throttle = 0;
    this.controls.brake = 0;
    this.controls.steer = 0;
    this.setHorn(false);
    this.audio.suspend();
  }

  resume() {
    this.paused = false;
    this.lastFrame = 0;
    this.unlockAudio().catch(() => {});
  }

  sendTelemetry(force = false) {
    if (!force && this.disposed) return;
    const state = this.state;
    this.onTelemetry({
      speedKmh: getSpeedKmh(state),
      rpm: Math.round(state.rpm),
      gear: state.gear,
      gearMode: state.gearMode,
      transmissionMode: state.transmissionMode,
      engineOn: state.engineOn,
      cargoMassKg: state.cargoMassKg,
      fuel: Math.round(state.fuel),
      fuelPercent: Math.round((state.fuel / 620) * 100),
      distanceKm: state.distance / 1000,
      damage: Math.round(state.damage),
      view: this.views[this.view],
      timeOfDay: this.environment.lighting.getTimeLabel(),
      timeHours: this.timeHours,
      timeDisplay: this.formatTime(this.timeHours),
      timeCycleEnabled: this.timeCycleEnabled,
      timeScale: this.timeScale,
      weather: this.weather,
      quality: this.quality,
      trafficCount: this.traffic?.vehicles.length ?? 0,
      trafficReady: this.traffic?.ready ?? false,
      headlights: state.headlights,
      highBeam: state.highBeam,
      wipersOn: state.wipersOn,
      indicatorMode: state.indicatorMode,
      steeringSensitivity: this.steeringSensitivity,
      offRoad: Math.abs(state.x - trackCenterX(state.z)) > 7.25,
      restStopKm: Math.max(0, (1000 - state.z) / 1000),
      restStopPassed: state.z >= 1000,
      restStopProgress: clamp((state.z / 1000) * 100, 0, 100),
      z: state.z,
      steering: state.steer,
    });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (import.meta.env.DEV && window.__FAIZAN_TRUCK_GAME__ === this) delete window.__FAIZAN_TRUCK_GAME__;
    cancelAnimationFrame(this.frameId);
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    document.removeEventListener('pointerdown', this.onAudioGesture);
    document.removeEventListener('keydown', this.onAudioGesture);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('pointerdown', this.onFreeCameraDown);
    this.renderer.domElement.removeEventListener('pointermove', this.onFreeCameraMove);
    this.renderer.domElement.removeEventListener('pointerup', this.onFreeCameraUp);
    this.renderer.domElement.removeEventListener('pointercancel', this.onFreeCameraUp);
    this.controls.throttle = 0;
    this.controls.brake = 0;
    this.controls.steer = 0;
    this.audio.setHorn(false);
    this.audio.dispose();
    this.traffic?.dispose();
    this.mirrorTargets?.forEach((target) => target.dispose());
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();
    this.scene.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      for (const material of (Array.isArray(object.material) ? object.material : [object.material])) {
        if (!material) continue;
        materials.add(material);
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      }
    });
    geometries.forEach((geometry) => geometry.dispose());
    textures.forEach((texture) => texture.dispose());
    materials.forEach((material) => material.dispose());
    this.environment.lighting.pmrem?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
