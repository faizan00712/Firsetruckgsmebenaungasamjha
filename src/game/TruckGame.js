import * as THREE from 'three';
import { createEnvironment, trackCenterX, trackHeight } from './environment.js';
import { buildVehicle } from './vehicleModel.js';
import { createVehicleState, getSpeedKmh, stepTrailerYaw, stepVehicle } from './physics.js';
import { TrafficSystem } from './traffic.js';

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
    this.controls = { throttle: 0, brake: 0, steer: 0, gearMode: 'D', wetGrip: 1 };
    this.view = 0;
    this.views = ['FOLLOW', 'COCKPIT', 'BONNET'];
    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const lowMemory = Number(navigator.deviceMemory || 0) > 0 && Number(navigator.deviceMemory) <= 3;
    this.quality = lowMemory || coarsePointer ? 'LOW' : 'HIGH';
    this.timeOfDay = 0;
    this.weather = 'CLEAR';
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
    this.environment.lighting.applyLighting(this.timeOfDay);
    this.createRainSystem();
    this.traffic = new TrafficSystem(this.scene, () => this.sendTelemetry(true));
    this.vehicle = buildVehicle(this.scene);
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
    this.onContextLost = (event) => {
      event.preventDefault();
      this.onEvent({ type: 'warning', message: 'Graphics paused — restoring the 3D scene.' });
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost, false);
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
      if (result.hitBarrier) this.onEvent({ type: 'collision', damage: this.state.damage });
      this.fixedAccumulator -= fixed;
    }
    this.updateScene(delta);
    this.renderer.render(this.scene, this.camera);
    if (now - this.lastTelemetry > 80) {
      this.sendTelemetry();
      this.lastTelemetry = now;
    }
  };

  updateScene(delta) {
    const state = this.state;
    const root = this.vehicle.root;
    root.position.set(state.x, state.y, state.z);
    root.rotation.y = state.yaw;
    this.vehicle.chassis.position.y = state.suspension;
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

    // CanvasTexture uploads are expensive on mobile GPUs; the dash remains legible at 10 Hz.
    this.displayAccumulator += delta;
    if (this.displayAccumulator >= 0.1) {
      this.displayAccumulator %= 0.1;
      this.vehicle.display.draw({
        speedKmh: getSpeedKmh(state),
        rpm: state.rpm,
        gear: state.gear,
        gearMode: state.gearMode,
      });
    }
    this.updateRain(delta);
    this.traffic?.update(state.z, delta);
    this.updateCamera(delta);
  }

  updateCamera(delta) {
    const root = this.vehicle.root;
    const suspension = this.state.suspension;
    if (this.view === 1) {
      const position = this.cameraLocalPosition.set(-0.61, 2.72 + suspension * 0.35, 1.56).applyMatrix4(root.matrixWorld);
      const look = this.cameraLocalLook.set(-0.48, 2.52, 13.5).applyMatrix4(root.matrixWorld);
      this.camera.position.copy(position);
      this.camera.lookAt(look);
      this.camera.fov = 66;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.view === 2) {
      const position = this.cameraLocalPosition.set(0, 2.77, 4.05).applyMatrix4(root.matrixWorld);
      const look = this.cameraLocalLook.set(0, 2.35, 24).applyMatrix4(root.matrixWorld);
      this.camera.position.copy(position);
      this.camera.lookAt(look);
      this.camera.fov = 72;
      this.camera.updateProjectionMatrix();
      return;
    }

    const desired = this.tempPosition
      .set(this.state.x, this.state.y, this.state.z)
      .add(this.tempForward.set(0, 6.6, -25.0).applyAxisAngle(this.worldUp, this.state.yaw));
    const desiredLook = this.cameraTarget
      .set(this.state.x, this.state.y + 2.0, this.state.z)
      .addScaledVector(this.tempForward.set(Math.sin(this.state.yaw), 0, Math.cos(this.state.yaw)), -3.6);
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

  setControl(name, pressed) {
    if (!(name in this.controls)) return;
    if (name === 'gearMode') return;
    this.controls[name] = name === 'steer' ? clamp(Number(pressed), -1, 1) : (pressed ? 1 : 0);
  }

  setGearMode(mode) {
    if (!['D', 'N', 'R'].includes(mode)) return;
    const speed = Math.abs(this.state.speed);
    if ((mode === 'D' || mode === 'R') && speed > 0.45) {
      this.onEvent({ type: 'warning', message: 'Brake to a stop before changing direction.' });
      return;
    }
    this.controls.gearMode = mode;
    this.state.gearMode = mode;
    if (mode === 'D') this.state.gear = 1;
    if (mode === 'N') this.state.gear = 0;
    if (mode === 'R') this.state.gear = -1;
    this.sendTelemetry(true);
  }

  cycleCamera() {
    this.view = (this.view + 1) % this.views.length;
    this.onEvent({ type: 'camera', view: this.views[this.view] });
    this.sendTelemetry(true);
  }

  setCamera(index) {
    this.view = ((index % this.views.length) + this.views.length) % this.views.length;
    this.onEvent({ type: 'camera', view: this.views[this.view] });
    this.sendTelemetry(true);
  }

  cycleLighting() {
    this.timeOfDay = (this.timeOfDay + 1) % this.environment.lighting.presets.length;
    this.environment.lighting.applyLighting(this.timeOfDay);
    if (this.weather === 'RAIN') this.scene.fog.density *= 1.75;
    if (this.timeOfDay === 2) this.setHeadlights(true);
    else if (this.timeOfDay === 0) this.setHeadlights(false);
    this.onEvent({ type: 'time', value: this.environment.lighting.presets[this.timeOfDay].name });
    this.sendTelemetry(true);
  }

  toggleHeadlights() {
    this.setHeadlights(!this.state.headlights);
  }

  setHeadlights(enabled) {
    this.state.headlights = Boolean(enabled);
    for (const light of this.vehicle?.headlightTargets ?? []) {
      light.intensity = this.state.headlights ? 82 : 0;
    }
    this.onEvent({ type: 'lights', value: this.state.headlights });
  }

  toggleWeather() {
    this.weather = this.weather === 'CLEAR' ? 'RAIN' : 'CLEAR';
    const raining = this.weather === 'RAIN';
    this.environment.setWetness(raining ? 0.82 : 0);
    this.controls.wetGrip = raining ? 0.72 : 1;
    this.rainMesh.visible = raining;
    const preset = this.environment.lighting.presets[this.timeOfDay];
    this.scene.fog.density = preset.density * (raining ? 1.75 : 1);
    this.onEvent({ type: 'weather', value: this.weather });
    this.sendTelemetry(true);
  }

  setQuality(level, notify = true) {
    const key = String(level).toUpperCase();
    if (!QUALITY[key] || !this.renderer) return;
    this.quality = key;
    const profile = QUALITY[key];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxDpr));
    this.renderer.shadowMap.enabled = profile.shadow;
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
  }

  resume() {
    this.paused = false;
    this.lastFrame = 0;
  }

  sendTelemetry(force = false) {
    if (!force && this.disposed) return;
    const state = this.state;
    this.onTelemetry({
      speedKmh: getSpeedKmh(state),
      rpm: Math.round(state.rpm),
      gear: state.gear,
      gearMode: state.gearMode,
      fuel: Math.round(state.fuel),
      fuelPercent: Math.round((state.fuel / 620) * 100),
      distanceKm: state.distance / 1000,
      damage: Math.round(state.damage),
      view: this.views[this.view],
      timeOfDay: this.environment.lighting.presets[this.timeOfDay].name,
      weather: this.weather,
      quality: this.quality,
      trafficCount: this.traffic?.vehicles.length ?? 0,
      trafficReady: this.traffic?.ready ?? false,
      headlights: state.headlights,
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
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.controls.throttle = 0;
    this.controls.brake = 0;
    this.controls.steer = 0;
    this.traffic?.dispose();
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
