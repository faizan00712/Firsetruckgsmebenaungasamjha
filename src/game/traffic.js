import * as THREE from 'three';
import { trackCenterX, trackHeight } from './environment.js';

const TRAFFIC_LOOP_BEHIND = 240;
const TRAFFIC_LOOP_AHEAD = 1800;
const TRAFFIC_LOOP_SPAN = TRAFFIC_LOOP_BEHIND + TRAFFIC_LOOP_AHEAD;

export const TRAFFIC_SPAWNS = Object.freeze([
  { id: 'oncoming-sedan-1', model: 'sedan', lane: -6.25, speed: -21, z: 125 },
  { id: 'same-way-hatchback-1', model: 'hatchback', lane: 6.25, speed: 17, z: 235 },
  { id: 'oncoming-van-1', model: 'van', lane: -2.85, speed: -18, z: 405 },
  { id: 'same-way-semi-1', model: 'semi', lane: 6.25, speed: 14, z: 560 },
  { id: 'oncoming-suv-1', model: 'suv', lane: -6.25, speed: -24, z: 730 },
  { id: 'same-way-box-truck-1', model: 'truck', lane: 2.85, speed: 20, z: 920 },
  { id: 'oncoming-sedan-2', model: 'sedan', lane: -2.85, speed: -27, z: 1140 },
  { id: 'same-way-van-1', model: 'van', lane: 6.25, speed: 19, z: 1380 },
]);

export function advanceTraffic(vehicle, playerZ, delta) {
  const step = Math.max(0, Math.min(Number(delta) || 0, 0.15));
  vehicle.z += vehicle.speed * step;
  if (vehicle.z < playerZ - TRAFFIC_LOOP_BEHIND) vehicle.z += TRAFFIC_LOOP_SPAN;
  else if (vehicle.z > playerZ + TRAFFIC_LOOP_AHEAD) vehicle.z -= TRAFFIC_LOOP_SPAN;
  return vehicle;
}

function disposeUnattachedRoot(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  root?.traverse((object) => {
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
}

export class TrafficSystem {
  constructor(scene, onReady = () => {}) {
    this.scene = scene;
    this.onReady = onReady;
    this.disposed = false;
    this.ready = false;
    this.vehicles = [];
    const baseUrl = import.meta.env?.BASE_URL ?? '/';
    const assetUrl = `${baseUrl}models/faizan-ai-traffic.glb`;

    this.loadPromise = import('three/addons/loaders/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(assetUrl))
      .then((gltf) => {
        if (this.disposed) {
          disposeUnattachedRoot(gltf.scene);
          return;
        }
        const sourceModels = new Map();
        for (const modelName of new Set(TRAFFIC_SPAWNS.map((spawn) => spawn.model))) {
          const source = gltf.scene.getObjectByName(modelName);
          if (!source) throw new Error(`The licensed traffic asset is missing its ${modelName} model.`);
          source.traverse((object) => {
            if (object.isMesh) {
              object.castShadow = true;
              object.receiveShadow = true;
            }
          });
          sourceModels.set(modelName, source);
        }

        for (const spawn of TRAFFIC_SPAWNS) {
          const root = new THREE.Group();
          root.name = `AI traffic ${spawn.id}`;
          root.userData.trafficVehicle = true;
          const model = sourceModels.get(spawn.model).clone(true);
          model.name = `Licensed ${spawn.model} ${spawn.id}`;
          root.add(model);
          this.scene.add(root);
          this.vehicles.push({ ...spawn, root });
        }
        this.ready = true;
        this.onReady(this.vehicles.length);
      })
      .catch((error) => {
        if (!this.disposed) console.warn('FAIZAN TRUCK traffic model could not be loaded.', error);
      });
  }

  update(playerZ, delta) {
    if (!this.ready || this.disposed) return;
    for (const vehicle of this.vehicles) {
      advanceTraffic(vehicle, playerZ, delta);
      const z = vehicle.z;
      const ahead = trackCenterX(z + 1) - trackCenterX(z - 1);
      vehicle.root.position.set(trackCenterX(z) + vehicle.lane, trackHeight(z), z);
      vehicle.root.rotation.y = Math.atan2(ahead, 2) + (vehicle.speed < 0 ? Math.PI : 0);
    }
  }

  dispose() {
    this.disposed = true;
    // Leave attached clones in the scene: TruckGame's scene teardown releases their
    // shared geometry, materials, and textures exactly once per resource traversal.
    this.vehicles.length = 0;
  }
}
