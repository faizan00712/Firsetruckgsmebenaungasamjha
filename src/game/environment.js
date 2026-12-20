import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeGrassTexture, makeRoadMaterials, makeRoadSignTexture } from './textures.js';

const ROAD_FROM = -360;
const ROAD_TO = 12000;
const ROAD_STEP = 4;
const TERRAIN_CHUNK_LENGTH = 1200;
const SERVICE_AREA_ZONES = [1000, 5200, 9600];
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const serviceClearingWeight = (z) => SERVICE_AREA_ZONES.reduce((weight, center) => Math.max(weight, 1 - smoothstep(135, 250, Math.abs(z - center))), 0);
const isServiceClearing = (z) => SERVICE_AREA_ZONES.some((center) => Math.abs(z - center) < 250);

export function calculateSolarState(hours) {
  const rawHour = Number(hours);
  const hour = Number.isFinite(rawHour) ? ((rawHour % 24) + 24) % 24 : 12;
  const elevation = Math.sin(((hour - 6) / 12) * Math.PI);
  const daylight = smoothstep(-0.16, 0.12, elevation);
  const warmHorizon = clamp(
    Math.max(0, 1 - Math.abs(hour - 6.1) / 2.5, 1 - Math.abs(hour - 18.4) / 2.6),
    0,
    1,
  );
  const label = hour >= 7 && hour < 17.5 ? 'DAY' : ((hour >= 5 && hour < 7) || (hour >= 17.5 && hour < 20.5) ? 'DUSK' : 'NIGHT');
  return { hour, elevation, daylight, warmHorizon, label };
}

export function trackCenterX(z) {
  return 14 * Math.sin(z / 720) + 5.5 * Math.sin(z / 2050);
}

export function trackHeight(z) {
  return 1.05 * Math.sin(z / 420) + 0.62 * Math.sin(z / 155) * Math.min(1, Math.max(0, z / 240));
}

function freezeStaticEnvironment(scene) {
  for (const root of scene.children) {
    if (root.isLight) continue;
    root.updateWorldMatrix(true, true);
    root.traverse((object) => {
      if (object.isLight) return;
      object.updateMatrix();
      object.matrixAutoUpdate = false;
      object.matrixWorldAutoUpdate = false;
      object.matrixWorldNeedsUpdate = false;
    });
  }
}

function setGeometryAttributes(geometry, positions, uvs, indices) {
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (uvs) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function setInstanceCount(mesh, count) {
  if (!Number.isSafeInteger(count) || count < 0 || count > mesh.instanceMatrix.count) {
    throw new RangeError(`${mesh.name || 'Instanced mesh'} requested ${count} instances, but its buffer holds ${mesh.instanceMatrix.count}.`);
  }
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
}

function buildRoadSurface(scene, lateralStart, lateralEnd, material, name) {
  const positions = [];
  const uvs = [];
  const indices = [];
  let row = 0;
  for (let z = ROAD_FROM; z <= ROAD_TO + ROAD_STEP; z += ROAD_STEP) {
    for (const lateral of [lateralStart, lateralEnd]) {
      positions.push(trackCenterX(z) + lateral, trackHeight(z) + 0.01, z);
      uvs.push(lateral * 0.12, z * 0.055);
    }
    if (row > 0) {
      const a = (row - 1) * 2;
      const b = row * 2;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
    row += 1;
  }
  const geometry = setGeometryAttributes(new THREE.BufferGeometry(), positions, uvs, indices);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function buildLaneLine(scene, lateral, width, material, dashed = false) {
  const positions = [];
  const uvs = [];
  const indices = [];
  if (dashed) {
    let vertex = 0;
    for (let start = ROAD_FROM; start < ROAD_TO; start += 15) {
      const end = Math.min(ROAD_TO, start + 7.2);
      const a = trackCenterX(start) + lateral;
      const b = trackCenterX(end) + lateral;
      const y0 = trackHeight(start) + 0.032;
      const y1 = trackHeight(end) + 0.032;
      positions.push(a - width / 2, y0, start, a + width / 2, y0, start, b - width / 2, y1, end, b + width / 2, y1, end);
      uvs.push(0, start / 4, 1, start / 4, 0, end / 4, 1, end / 4);
      indices.push(vertex, vertex + 2, vertex + 1, vertex + 1, vertex + 2, vertex + 3);
      vertex += 4;
    }
  } else {
    let row = 0;
    for (let z = ROAD_FROM; z <= ROAD_TO + ROAD_STEP; z += ROAD_STEP) {
      const center = trackCenterX(z);
      const y = trackHeight(z) + 0.032;
      positions.push(center + lateral - width / 2, y, z, center + lateral + width / 2, y, z);
      uvs.push(0, z / 4, 1, z / 4);
      if (row > 0) {
        const a = (row - 1) * 2;
        const b = row * 2;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
      row += 1;
    }
  }
  const geometry = setGeometryAttributes(new THREE.BufferGeometry(), positions, uvs, indices);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = dashed ? `Broken lane marking ${lateral}` : `Continuous shoulder marking ${lateral}`;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function terrainHeightAt(lateral, z) {
  const roadY = trackHeight(z);
  const distance = Math.abs(lateral);
  const blend = smoothstep(9.2, 46, distance);
  const roadsideDip = -0.55 * Math.exp(-Math.max(0, distance - 9.2) / 17);
  const rolling = 2.5 * Math.sin(lateral * 0.035 + z * 0.006) + 1.25 * Math.sin(lateral * 0.092 - z * 0.004);
  const ridgeEnvelope = Math.exp(-Math.pow((distance - 275) / 125, 2));
  const ridge = ridgeEnvelope * (24 + 44 * Math.pow(Math.abs(Math.sin(z * 0.0032 + distance * 0.018)), 1.6));
  const nearRoadBlend = smoothstep(14, 72, distance);
  const naturalHeight = roadY + roadsideDip + blend * rolling + nearRoadBlend * ridge;
  const servicePad = serviceClearingWeight(z) * smoothstep(8, 12, lateral) * (1 - smoothstep(68, 90, lateral));
  return naturalHeight + (roadY - naturalHeight) * servicePad;
}

function buildTerrain(scene, zStart, zEnd) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const columns = 101;
  const rows = Math.ceil((zEnd - zStart) / 10) + 1;
  const lateralStep = 9.0;
  const zStep = (zEnd - zStart) / (rows - 1);
  for (let r = 0; r < rows; r += 1) {
    const z = zStart + r * zStep;
    for (let c = 0; c < columns; c += 1) {
      const lateral = -450 + c * lateralStep;
      const y = terrainHeightAt(lateral, z);
      positions.push(trackCenterX(z) + lateral, y, z);
      uvs.push(lateral / 48, z / 50);
      if (r > 0 && c > 0) {
        const a = (r - 1) * columns + c - 1;
        const b = a + 1;
        const d = r * columns + c - 1;
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }
  }
  const geometry = setGeometryAttributes(new THREE.BufferGeometry(), positions, uvs, indices);
  const grass = new THREE.MeshStandardMaterial({ map: makeGrassTexture(), color: '#aec39a', roughness: 0.96, metalness: 0.0 });
  const mesh = new THREE.Mesh(geometry, grass);
  mesh.name = `Rolling roadside terrain ${Math.round(zStart)}–${Math.round(zEnd)} m`;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function buildBarrier(scene, lateral, width, height, material, zStart = ROAD_FROM, zEnd = ROAD_TO) {
  const positions = [];
  const indices = [];
  const profile = [
    [-width / 2, 0], [width / 2, 0], [width * 0.44, height * 0.44], [width * 0.25, height * 0.82],
    [-width * 0.25, height * 0.82], [-width * 0.44, height * 0.44],
  ];
  let row = 0;
  for (let z = zStart; z <= zEnd + 4; z += 4) {
    const cx = trackCenterX(z) + lateral;
    const y0 = trackHeight(z) + 0.015;
    for (const [x, y] of profile) positions.push(cx + x, y0 + y, z);
    if (row > 0) {
      const start = (row - 1) * profile.length;
      const next = row * profile.length;
      for (let i = 0; i < profile.length; i += 1) {
        const j = (i + 1) % profile.length;
        indices.push(start + i, next + i, start + j, start + j, next + i, next + j);
      }
    }
    row += 1;
  }
  const geometry = setGeometryAttributes(new THREE.BufferGeometry(), positions, null, indices);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = lateral === 0 ? 'Concrete central reservation barrier' : 'Roadside crash barrier';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function buildBarrierDetails(scene) {
  const postMaterial = new THREE.MeshStandardMaterial({ color: '#798589', metalness: 0.84, roughness: 0.34 });
  const railMaterial = new THREE.MeshStandardMaterial({ color: '#a4afb0', metalness: 0.86, roughness: 0.28 });
  for (const side of [-1, 1]) {
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.92, 0.12), postMaterial, 760);
    const rail = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.20, 4.5), railMaterial, 760);
    const dummy = new THREE.Object3D();
    let postIndex = 0;
    let railIndex = 0;
    for (let z = -340; z < ROAD_TO - 40; z += 18) {
      const x = trackCenterX(z) + side * 9.7;
      const y = trackHeight(z);
      dummy.position.set(x, y + 0.47, z);
      dummy.rotation.set(0, -Math.atan((trackCenterX(z + 2) - trackCenterX(z - 2)) / 4), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(postIndex++, dummy.matrix);
      dummy.position.set(x, y + 0.82, z + 7.5);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      rail.setMatrixAt(railIndex++, dummy.matrix);
    }
    setInstanceCount(posts, postIndex);
    setInstanceCount(rail, railIndex);
    posts.castShadow = true;
    rail.castShadow = true;
    scene.add(posts, rail);
  }

  const medianPost = new THREE.InstancedMesh(new THREE.BoxGeometry(0.20, 1.05, 0.25), postMaterial, 1100);
  const dummy = new THREE.Object3D();
  let index = 0;
  for (let z = -350; z < ROAD_TO - 30; z += 12) {
    dummy.position.set(trackCenterX(z), trackHeight(z) + 0.52, z);
    dummy.rotation.y = -Math.atan((trackCenterX(z + 2) - trackCenterX(z - 2)) / 4);
    dummy.updateMatrix();
    medianPost.setMatrixAt(index++, dummy.matrix);
  }
  setInstanceCount(medianPost, index);
  medianPost.castShadow = true;
  scene.add(medianPost);
}

function buildDashedMedianReflectors(scene) {
  const amber = new THREE.MeshStandardMaterial({ color: '#d5aa61', emissive: '#b8883c', emissiveIntensity: 0.08, roughness: 0.35 });
  const reflectors = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.08, 0.35), amber, 1100);
  const dummy = new THREE.Object3D();
  let count = 0;
  for (let z = -340; z < ROAD_TO - 30; z += 13) {
    dummy.position.set(trackCenterX(z) + 0.24, trackHeight(z) + 1.1, z);
    dummy.rotation.y = -Math.atan((trackCenterX(z + 2) - trackCenterX(z - 2)) / 4);
    dummy.updateMatrix();
    reflectors.setMatrixAt(count++, dummy.matrix);
  }
  setInstanceCount(reflectors, count);
  scene.add(reflectors);
}

export function buildRoadsideShrubs(random = Math.random) {
  const placements = [];
  for (let z = -250; z < ROAD_TO; z += 22) {
    if (isServiceClearing(z)) continue;
    for (const side of [-1, 1]) {
      const lateral = side * (11.5 + random() * 5.0);
      placements.push({
        position: [trackCenterX(z) + lateral, trackHeight(z) + 0.36, z + random() * 12],
        rotation: [random() * 0.3, random() * Math.PI, random() * 0.2],
        scale: [0.72 + random() * 0.55, 0.45 + random() * 0.35, 0.8 + random() * 0.6],
      });
    }
  }

  const shrubMaterial = new THREE.MeshStandardMaterial({ color: '#607b50', roughness: 0.95 });
  const shrubs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 9), shrubMaterial, placements.length);
  shrubs.name = 'Roadside verge shrubs';
  const dummy = new THREE.Object3D();
  for (const [index, shrub] of placements.entries()) {
    dummy.position.set(...shrub.position);
    dummy.rotation.set(...shrub.rotation);
    dummy.scale.set(...shrub.scale);
    dummy.updateMatrix();
    shrubs.setMatrixAt(index, dummy.matrix);
  }
  setInstanceCount(shrubs, placements.length);
  shrubs.castShadow = true;
  return shrubs;
}

function buildTrees(scene) {
  const random = (() => {
    let n = 104729;
    return () => ((n = (n * 48271) % 2147483647) - 1) / 2147483646;
  })();
  const treePositions = [];
  for (let z = -260; z < ROAD_TO; z += 1) {
    const forestDensity = 0.045 + 0.025 * (0.5 + 0.5 * Math.sin(z / 680));
    if (isServiceClearing(z) || random() > forestDensity) continue;
    for (const side of [-1, 1]) {
      if (random() > 0.82) continue;
      const lateral = side * (19 + random() * 96);
      const height = 6.6 + random() * 5.4;
      treePositions.push({ z: z + random() * 12, lateral, height, seed: random() });
    }
    z += 8 + random() * 22;
  }

  const trunkMaterial = new THREE.MeshStandardMaterial({ color: '#544435', roughness: 0.94 });
  const trunkGeo = new THREE.CylinderGeometry(0.19, 0.34, 1, 9, 1);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMaterial, treePositions.length);
  trunks.name = 'European forest trunks across the route';
  trunks.castShadow = true;
  const foliageColors = ['#466a49', '#52764c', '#628153', '#3c6045'];
  const foliageMeshes = foliageColors.map((color, index) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.92 });
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 11), material, treePositions.length * 4);
    mesh.name = `European forest canopy variant ${index + 1}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  });
  const dummy = new THREE.Object3D();
  let trunkIndex = 0;
  const canopyIndices = [0, 0, 0, 0];
  for (const tree of treePositions) {
    const x = trackCenterX(tree.z) + tree.lateral;
    const y = trackHeight(tree.z) - 0.2;
    const trunkHeight = tree.height * 0.55;
    dummy.position.set(x, y + trunkHeight / 2, tree.z);
    dummy.rotation.set(0, tree.seed * Math.PI * 2, 0);
    dummy.scale.set(1 + tree.seed * 0.3, trunkHeight, 1 + tree.seed * 0.3);
    dummy.updateMatrix();
    trunks.setMatrixAt(trunkIndex++, dummy.matrix);

    const crownHeight = y + trunkHeight + tree.height * 0.04;
    const canopyOffsets = [
      [0, crownHeight + tree.height * 0.16, 0, 1.50, 1.48, 1.45],
      [-0.66, crownHeight, 0.06, 1.32, 1.12, 1.30],
      [0.62, crownHeight + 0.12, -0.10, 1.28, 1.17, 1.31],
      [0.08, crownHeight + 0.02, 0.60, 1.29, 1.14, 1.24],
    ];
    canopyOffsets.forEach(([ox, oy, oz, sx, sy, sz], i) => {
      const mesh = foliageMeshes[(Math.floor(tree.seed * 13) + i) % foliageMeshes.length];
      const idx = canopyIndices[foliageMeshes.indexOf(mesh)]++;
      dummy.position.set(x + ox * (0.82 + tree.seed * 0.22), oy, tree.z + oz * (0.8 + tree.seed * 0.2));
      dummy.rotation.set(tree.seed * 0.4, tree.seed * Math.PI * 2 + i, tree.seed * 0.32);
      dummy.scale.set(sx * (0.72 + tree.seed * 0.22), sy * (0.75 + tree.seed * 0.24), sz * (0.76 + tree.seed * 0.2));
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    });
  }
  setInstanceCount(trunks, trunkIndex);
  foliageMeshes.forEach((mesh, i) => setInstanceCount(mesh, canopyIndices[i]));
  scene.add(trunks, ...foliageMeshes);

  // Low, rounded verge shrubs break up the tree line. Their mesh capacity is
  // derived from the placements so the shader never reads past instanceMatrix.
  scene.add(buildRoadsideShrubs(random));
}

function buildCloudLayer(scene) {
  const random = (() => {
    let value = 88771;
    return () => ((value = (value * 16807) % 2147483647) - 1) / 2147483646;
  })();
  const clusterCount = Math.ceil((ROAD_TO + 1400) / 430);
  const puffsPerCluster = 5;
  const clouds = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 12, 8),
    new THREE.MeshStandardMaterial({ color: '#e5e9e7', roughness: 1, transparent: true, opacity: 0.64, depthWrite: false }),
    clusterCount * puffsPerCluster,
  );
  clouds.name = 'Procedural layered European cloud deck';
  clouds.frustumCulled = false;
  clouds.visible = false;
  clouds.castShadow = false;
  clouds.receiveShadow = false;
  const dummy = new THREE.Object3D();
  let count = 0;
  for (let cluster = 0; cluster < clusterCount; cluster += 1) {
    const z = -600 + cluster * 430 + random() * 170;
    const baseX = trackCenterX(z) + (random() - 0.5) * 420;
    const baseY = 48 + random() * 24;
    for (let puff = 0; puff < puffsPerCluster; puff += 1) {
      dummy.position.set(baseX + (random() - 0.5) * 34, baseY + (random() - 0.5) * 5, z + (random() - 0.5) * 42);
      dummy.rotation.set(0, random() * Math.PI, (random() - 0.5) * 0.12);
      dummy.scale.set(11 + random() * 12, 2.6 + random() * 2.8, 6 + random() * 10);
      dummy.updateMatrix();
      clouds.setMatrixAt(count++, dummy.matrix);
    }
  }
  setInstanceCount(clouds, count);
  scene.add(clouds);
  return clouds;
}

export function buildAlpineBackdrop(scene) {
  const crossSection = [
    [450, 0], [485, 0.14], [520, 0.39], [565, 0.76], [620, 1],
    [675, 0.91], [735, 0.69], [800, 0.43], [875, 0.24], [960, 0.08], [1060, 0],
  ];
  const rows = Math.ceil((ROAD_TO - ROAD_FROM) / 72) + 1;
  const zStep = (ROAD_TO - ROAD_FROM) / (rows - 1);
  const forest = new THREE.Color('#536b51');
  const stone = new THREE.Color('#777b77');
  const snow = new THREE.Color('#d9dfdf');
  const ranges = [];

  for (const side of [-1, 1]) {
    const positions = [];
    const colors = [];
    const indices = [];
    const sideTint = side < 0 ? new THREE.Color('#596d58') : forest;
    const vertexColor = new THREE.Color();
    for (let row = 0; row < rows; row += 1) {
      const z = ROAD_FROM + row * zStep;
      const phase = side * 0.73;
      const broadPeak = Math.pow(Math.abs(Math.sin(z / 615 + phase)), 0.72);
      const sharpPeak = Math.pow(Math.abs(Math.sin(z / 215 + phase * 1.7)), 2.1);
      const ridgeHeight = 78 + broadPeak * 112 + sharpPeak * 38;
      for (const [lateralOffset, profile] of crossSection) {
        const lateral = side * lateralOffset;
        const relief = ridgeHeight * profile;
        positions.push(trackCenterX(z) + lateral, terrainHeightAt(lateral, z) + relief, z);
        const rockBlend = smoothstep(38, 132, relief);
        vertexColor.copy(sideTint).lerp(stone, rockBlend * 0.88);
        vertexColor.lerp(snow, smoothstep(154, 218, relief) * 0.9);
        colors.push(vertexColor.r, vertexColor.g, vertexColor.b);
      }
    }

    const columns = crossSection.length;
    for (let row = 0; row < rows - 1; row += 1) {
      for (let column = 0; column < columns - 1; column += 1) {
        const a = row * columns + column;
        const b = (row + 1) * columns + column;
        const c = a + 1;
        const d = b + 1;
        if (side > 0) indices.push(a, b, c, b, d, c);
        else indices.push(a, c, b, b, c, d);
      }
    }

    const geometry = setGeometryAttributes(new THREE.BufferGeometry(), positions, null, indices);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const range = new THREE.Mesh(geometry, material);
    range.name = side < 0 ? 'Original alpine mountain range — west' : 'Original alpine mountain range — east';
    range.castShadow = false;
    range.receiveShadow = false;
    scene.add(range);
    ranges.push(range);
  }
  return ranges;
}

function buildRoadSign(scene, z, lateral, title, subline, width = 6.2) {
  const group = new THREE.Group();
  group.name = 'European motorway direction sign';
  const x = trackCenterX(z);
  const y = trackHeight(z);
  const signMaterial = new THREE.MeshStandardMaterial({ map: makeRoadSignTexture(title, subline), metalness: 0.15, roughness: 0.45, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.15, 6.6, 14), new THREE.MeshStandardMaterial({ color: '#78888c', metalness: 0.82, roughness: 0.32 }));
    post.position.set(x + side * 10.4, y + 3.3, z);
    post.castShadow = true;
    group.add(post);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.24, 16), new THREE.MeshStandardMaterial({ color: '#69777a', metalness: 0.44, roughness: 0.73 }));
    foot.position.set(x + side * 10.4, y + 0.12, z);
    group.add(foot);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(21.5, 0.13, 0.15), new THREE.MeshStandardMaterial({ color: '#859295', metalness: 0.86, roughness: 0.34 }));
  beam.position.set(x, y + 6.48, z);
  group.add(beam);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, 1.65), signMaterial);
  panel.position.set(x + lateral, y + 5.32, z - 0.10);
  panel.rotation.y = Math.PI;
  panel.castShadow = true;
  group.add(panel);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, 1.78, 0.08), new THREE.MeshStandardMaterial({ color: '#c8d0cc', metalness: 0.68, roughness: 0.36, wireframe: true }));
  frame.position.set(x + lateral, y + 5.32, z - 0.13);
  group.add(frame);
  scene.add(group);
  return group;
}

function buildOverpass(scene, z) {
  const group = new THREE.Group();
  group.name = 'Road overpass';
  const center = trackCenterX(z);
  const ground = trackHeight(z);
  const concrete = new THREE.MeshStandardMaterial({ color: '#879294', metalness: 0.24, roughness: 0.86 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(34, 0.78, 5.4), concrete);
  deck.position.set(center, ground + 8.15, z);
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
  for (const side of [-1, 1]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.12, 7.62, 1.1), concrete);
    pier.position.set(center + side * 14.7, ground + 4.1, z);
    pier.castShadow = true;
    group.add(pier);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.42, 1.46), concrete);
    cap.position.set(center + side * 14.7, ground + 7.55, z);
    group.add(cap);
  }
  for (const side of [-1, 1]) {
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(34, 0.8, 0.18), new THREE.MeshStandardMaterial({ color: '#aab1ae', metalness: 0.46, roughness: 0.65 }));
    parapet.position.set(center, ground + 8.88, z + side * 2.51);
    group.add(parapet);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(34, 0.055, 0.07), new THREE.MeshStandardMaterial({ color: '#7d898b', metalness: 0.82, roughness: 0.3 }));
    rail.position.set(center, ground + 9.47, z + side * 2.51);
    group.add(rail);
  }
  // A darkened soffit and weather lines make the underside read as a concrete span.
  const soffit = new THREE.Mesh(new THREE.BoxGeometry(32.8, 0.055, 4.6), new THREE.MeshStandardMaterial({ color: '#60696b', roughness: 0.94 }));
  soffit.position.set(center, ground + 7.73, z);
  group.add(soffit);
  scene.add(group);
  return group;
}

function buildServiceArea(scene, z, variant = 0) {
  const stationTypes = [
    { name: 'RASTPLATZ', service: 'KAFFEE  ·  PARKEN', roof: '#45565a' },
    { name: 'FAIZAN TANK', service: 'DIESEL  ·  24/7', roof: '#245067' },
    { name: 'AUTOHOF', service: 'SERVICE  ·  PARKEN', roof: '#5a493b' },
  ];
  const station = stationTypes[variant % stationTypes.length];
  const group = new THREE.Group();
  group.name = `Original European roadside service stop — ${station.name}`;
  const x = trackCenterX(z) + 29;
  const y = trackHeight(z);
  const plaster = new THREE.MeshStandardMaterial({ color: '#c4c4b0', roughness: 0.83 });
  const roofMat = new THREE.MeshStandardMaterial({ color: station.roof, metalness: 0.27, roughness: 0.72 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: '#91acac', metalness: 0.18, roughness: 0.16, transmission: 0.08, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
  const forecourt = new THREE.Mesh(new THREE.BoxGeometry(44, 0.12, 38), new THREE.MeshStandardMaterial({ color: '#626b6a', roughness: 0.86 }));
  forecourt.position.set(x + 5, y + 0.04, z + 7);
  forecourt.receiveShadow = true;
  group.add(forecourt);
  const parkingLineMat = new THREE.MeshStandardMaterial({ color: '#d5d8cc', roughness: 0.62, emissive: '#141714', emissiveIntensity: 0.04 });
  for (let bay = 0; bay < 6; bay += 1) {
    const parkingLine = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.016, 10), parkingLineMat);
    parkingLine.position.set(x - 13 + bay * 4, y + 0.11, z + 19);
    group.add(parkingLine);
  }
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(17, 0.38, 11), roofMat);
  canopy.position.set(x + 13, y + 5.35, z + 7);
  canopy.castShadow = true;
  group.add(canopy);
  const canopyTrim = new THREE.Mesh(new THREE.BoxGeometry(17.15, 0.15, 11.15), new THREE.MeshStandardMaterial({ color: '#e1e4de', metalness: 0.25, roughness: 0.42 }));
  canopyTrim.position.set(x + 13, y + 5.1, z + 7);
  group.add(canopyTrim);
  for (const supportX of [x + 6, x + 20]) {
    for (const supportZ of [z + 3, z + 11]) {
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 5.1, 12), new THREE.MeshStandardMaterial({ color: '#d8ddd7', metalness: 0.36, roughness: 0.5 }));
      column.position.set(supportX, y + 2.55, supportZ);
      column.castShadow = true;
      group.add(column);
    }
  }
  const pumpMat = new THREE.MeshStandardMaterial({ color: '#e1e6df', metalness: 0.18, roughness: 0.48 });
  const pumpScreenMat = new THREE.MeshStandardMaterial({ color: '#11232b', emissive: '#193d48', emissiveIntensity: 0.45, roughness: 0.28 });
  for (const pumpX of [x + 9, x + 17]) {
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.48, 0.62), pumpMat);
    pump.position.set(pumpX, y + 0.86, z + 7);
    pump.castShadow = true;
    group.add(pump);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.27, 0.035), pumpScreenMat);
    screen.position.set(pumpX, y + 1.17, z + 7.33);
    group.add(screen);
    const hose = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 7, 14, Math.PI), new THREE.MeshStandardMaterial({ color: '#242b2b', roughness: 0.76 }));
    hose.position.set(pumpX + 0.46, y + 0.72, z + 7.28);
    hose.rotation.z = Math.PI / 2;
    group.add(hose);
  }
  const shell = new THREE.Mesh(new THREE.BoxGeometry(12.5, 4.2, 8.2), plaster);
  shell.position.set(x, y + 2.1, z);
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(8.0, 2.4, 4), roofMat);
  roof.position.set(x, y + 5.26, z);
  roof.rotation.y = Math.PI / 4;
  roof.scale.z = 0.78;
  roof.castShadow = true;
  group.add(roof);
  for (let i = 0; i < 4; i += 1) {
    const window = new THREE.Mesh(new THREE.PlaneGeometry(2.15, 1.52), glassMat);
    window.position.set(x - 4.3 + i * 2.85, y + 2.25, z + 4.12);
    group.add(window);
  }
  const signMat = new THREE.MeshStandardMaterial({ color: '#114936', emissive: '#09291f', emissiveIntensity: 0.11, roughness: 0.5 });
  const sign = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.78, 0.16), signMat);
  sign.position.set(x, y + 4.05, z + 4.22);
  group.add(sign);
  const letter = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.40), new THREE.MeshBasicMaterial({ map: makeRoadSignTexture(station.name, station.service), toneMapped: false, side: THREE.DoubleSide }));
  letter.position.set(x, y + 4.06, z + 4.32);
  group.add(letter);
  scene.add(group);
  return group;
}

function createSkyAndLighting(scene, renderer) {
  const sky = new Sky();
  sky.scale.setScalar(45000);
  sky.material.uniforms.turbidity.value = 7.5;
  sky.material.uniforms.rayleigh.value = 2.25;
  sky.material.uniforms.mieCoefficient.value = 0.004;
  sky.material.uniforms.mieDirectionalG.value = 0.82;
  scene.add(sky);

  const hemisphere = new THREE.HemisphereLight('#d8efff', '#566449', 1.18);
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight('#fff1d7', 3.15);
  sun.position.set(-60, 110, -35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -60;
  sun.shadow.camera.right = 60;
  sun.shadow.camera.top = 55;
  sun.shadow.camera.bottom = -55;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 260;
  sun.shadow.bias = -0.00016;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 3.5;
  sun.target.position.set(0, 0, 55);
  scene.add(sun, sun.target);

  const ambient = new THREE.AmbientLight('#ffffff', 0.12);
  scene.add(ambient);

  let pmrem = null;
  let environmentTexture = null;
  if (renderer) {
    pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    try {
      environmentTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = environmentTexture;
      scene.environmentIntensity = 0.58;
    } catch (error) {
      // PBR still renders from the direct sun and Sky shader on devices that cannot
      // allocate a PMREM target; this is a graceful reduced-quality fallback.
      console.warn('Environment prefilter unavailable; using direct sky lighting.', error);
    }
  }

  const presets = [
    { name: 'DAY', hour: 12 },
    { name: 'DUSK', hour: 18.4 },
    { name: 'NIGHT', hour: 0.5 },
  ];
  const weatherFogScale = { CLEAR: 1, CLOUDY: 1.65, RAIN: 2.2, FOG: 9.5 };
  const daySun = new THREE.Color('#fff0d9');
  const duskSun = new THREE.Color('#ff9d61');
  const nightSun = new THREE.Color('#9ab6df');
  const dayHemiSky = new THREE.Color('#74a7c8');
  const nightHemiSky = new THREE.Color('#9bb8dd');
  const dayGround = new THREE.Color('#e5e9df');
  const nightGround = new THREE.Color('#182231');
  const dayFog = new THREE.Color('#b8cbd0');
  const nightFog = new THREE.Color('#101b28');
  const duskFog = new THREE.Color('#cf9270');
  const fog = new THREE.FogExp2('#101b28', 0.001);
  let currentPreset = 0;
  let currentHours = 12;
  let currentWeather = 'CLEAR';
  let daylight = 1;
  let warmHorizon = 0;

  const getTimeLabel = (hours = currentHours) => calculateSolarState(hours).label;
  const applyTime = (hours) => {
    const solar = calculateSolarState(hours);
    currentHours = solar.hour;
    daylight = solar.daylight;
    warmHorizon = solar.warmHorizon;
    const solarElevation = solar.elevation;
    const azimuth = ((currentHours - 6) / 24) * Math.PI * 2;
    const horizontal = Math.sqrt(Math.max(0, 1 - solarElevation * solarElevation));
    const sunDirection = new THREE.Vector3(
      Math.cos(azimuth) * horizontal,
      clamp(solarElevation, -0.22, 1),
      Math.sin(azimuth) * horizontal,
    ).normalize();
    sun.position.copy(sunDirection).multiplyScalar(120);
    sun.color.copy(nightSun).lerp(daySun, daylight).lerp(duskSun, warmHorizon * 0.72);
    sun.intensity = 0.035 + daylight * 3.05 + warmHorizon * 0.32;
    hemisphere.intensity = 0.12 + daylight * 1.08;
    ambient.intensity = 0.025 + daylight * 0.095;
    hemisphere.color.copy(nightHemiSky).lerp(dayHemiSky, daylight);
    hemisphere.groundColor.copy(nightGround).lerp(dayGround, daylight);
    sky.material.uniforms.sunPosition.value.copy(sunDirection).multiplyScalar(1000);
    sky.material.uniforms.turbidity.value = 8 + (1 - daylight) * 8 + warmHorizon * 3;
    sky.material.uniforms.rayleigh.value = 0.35 + daylight * 1.9 + warmHorizon * 0.8;
    fog.color.copy(nightFog).lerp(dayFog, daylight).lerp(duskFog, warmHorizon * 0.5);
    fog.density = (0.00046 + (1 - daylight) * 0.00055) * weatherFogScale[currentWeather];
    scene.fog = fog;
    scene.environmentIntensity = 0.15 + daylight * 0.43;
    currentPreset = solar.label === 'DAY' ? 0 : solar.label === 'DUSK' ? 1 : 2;
    return solar;
  };
  const applyLighting = (presetIndex) => {
    const index = ((Math.trunc(presetIndex) % presets.length) + presets.length) % presets.length;
    return applyTime(presets[index].hour);
  };
  const setWeather = (weather) => {
    const next = String(weather).toUpperCase();
    if (!(next in weatherFogScale)) return false;
    currentWeather = next;
    applyTime(currentHours);
    return true;
  };
  applyTime(12);

  return {
    sky,
    sun,
    hemisphere,
    ambient,
    applyLighting,
    applyTime,
    setWeather,
    getTimeLabel,
    presets,
    get currentPreset() { return currentPreset; },
    get currentHours() { return currentHours; },
    get daylight() { return daylight; },
    pmrem,
    environmentTexture,
  };
}

export function createEnvironment(scene, renderer) {
  const lighting = createSkyAndLighting(scene, renderer);
  const asphalt = makeRoadMaterials();
  const roadMaterial = new THREE.MeshStandardMaterial({ map: asphalt.map, bumpMap: asphalt.bumpMap, bumpScale: 0.035, color: '#d6dcda', roughness: 0.91, metalness: 0.02 });
  const shoulderMaterial = new THREE.MeshStandardMaterial({ map: asphalt.map, bumpMap: asphalt.bumpMap, bumpScale: 0.045, color: '#b2b9b6', roughness: 0.95, metalness: 0.0 });
  const lineMaterial = new THREE.MeshStandardMaterial({ color: '#e6e9e3', roughness: 0.48, metalness: 0.05, emissive: '#202624', emissiveIntensity: 0.06 });
  const medianMaterial = new THREE.MeshStandardMaterial({ color: '#788182', metalness: 0.26, roughness: 0.84 });
  const road = buildRoadSurface(scene, -8.7, 8.7, roadMaterial, 'Textured divided European motorway');
  buildRoadSurface(scene, -9.45, -8.7, shoulderMaterial, 'Outer paved shoulder - westbound');
  buildRoadSurface(scene, 8.7, 9.45, shoulderMaterial, 'Outer paved shoulder - eastbound');
  buildLaneLine(scene, -8.00, 0.14, lineMaterial);
  buildLaneLine(scene, 8.00, 0.14, lineMaterial);
  buildLaneLine(scene, -1.08, 0.16, lineMaterial);
  buildLaneLine(scene, 1.08, 0.16, lineMaterial);
  buildLaneLine(scene, -4.67, 0.13, lineMaterial, true);
  buildLaneLine(scene, 4.67, 0.13, lineMaterial, true);
  buildBarrier(scene, 0, 0.78, 1.05, medianMaterial);
  buildBarrierDetails(scene);
  buildDashedMedianReflectors(scene);
  const terrain = [];
  for (let start = ROAD_FROM; start < ROAD_TO; start += TERRAIN_CHUNK_LENGTH) {
    terrain.push(buildTerrain(scene, start, Math.min(ROAD_TO, start + TERRAIN_CHUNK_LENGTH)));
  }
  const alpineRanges = buildAlpineBackdrop(scene);
  buildTrees(scene);
  const cloudLayer = buildCloudLayer(scene);
  buildRoadSign(scene, 115, 3.7, 'A 71', 'NÜRNBERG  ·  3 km', 5.4);
  buildRoadSign(scene, 772, 3.7, 'E 45', 'NORTH  ·  18 km', 5.4);
  buildOverpass(scene, 445);
  const serviceAreas = SERVICE_AREA_ZONES.map((z, index) => buildServiceArea(scene, z, index));

  freezeStaticEnvironment(scene);

  roadMaterial.userData.baseRoughness = roadMaterial.roughness;
  roadMaterial.userData.baseBumpScale = roadMaterial.bumpScale;
  const setWetness = (amount = 0) => {
    const wetness = clamp(amount, 0, 1);
    roadMaterial.roughness = 0.91 - wetness * 0.56;
    roadMaterial.metalness = wetness * 0.18;
    roadMaterial.bumpScale = 0.035 * (1 - wetness * 0.5);
    shoulderMaterial.roughness = 0.95 - wetness * 0.48;
    shoulderMaterial.metalness = wetness * 0.12;
    return wetness;
  };
  let currentWeather = 'CLEAR';
  const setWeather = (weather) => {
    const next = String(weather).toUpperCase();
    if (!['CLEAR', 'CLOUDY', 'RAIN', 'FOG'].includes(next)) return false;
    currentWeather = next;
    lighting.setWeather(next);
    cloudLayer.visible = next !== 'CLEAR';
    setWetness(next === 'RAIN' ? 0.86 : next === 'CLOUDY' ? 0.08 : 0);
    return true;
  };

  return {
    road,
    terrain,
    roadMaterial,
    mountains: alpineRanges,
    serviceAreas,
    clouds: cloudLayer,
    lighting,
    setWetness,
    setWeather,
    get weather() { return currentWeather; },
    centerX: trackCenterX,
    height: trackHeight,
    range: { start: ROAD_FROM, end: ROAD_TO },
  };
}
