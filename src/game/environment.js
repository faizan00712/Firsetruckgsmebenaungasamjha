import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeGrassTexture, makeRoadMaterials, makeRoadSignTexture } from './textures.js';

const ROAD_FROM = -360;
const ROAD_TO = 12000;
const ROAD_STEP = 4;
const TERRAIN_CHUNK_LENGTH = 1200;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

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
    const roadY = trackHeight(z);
    for (let c = 0; c < columns; c += 1) {
      const lateral = -450 + c * lateralStep;
      const distance = Math.abs(lateral);
      const blend = smoothstep(9.2, 46, distance);
      const roadsideDip = -0.55 * Math.exp(-Math.max(0, distance - 9.2) / 17);
      const rolling = 2.5 * Math.sin(lateral * 0.035 + z * 0.006) + 1.25 * Math.sin(lateral * 0.092 - z * 0.004);
      const ridgeEnvelope = Math.exp(-Math.pow((distance - 275) / 125, 2));
      const ridge = ridgeEnvelope * (24 + 44 * Math.pow(Math.abs(Math.sin(z * 0.0032 + distance * 0.018)), 1.6));
      const nearRoadBlend = smoothstep(14, 72, distance);
      const y = roadY + roadsideDip + blend * rolling + nearRoadBlend * ridge;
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
  for (let z = -250; z < 2350; z += 22) {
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
  for (let z = -260; z < 2360; z += 1) {
    if (random() > 0.065) continue;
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
  trunks.castShadow = true;
  const foliageColors = ['#466a49', '#52764c', '#628153', '#3c6045'];
  const foliageMeshes = foliageColors.map((color) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.92 });
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 11), material, treePositions.length * 4);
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

function buildServiceArea(scene, z) {
  const group = new THREE.Group();
  group.name = 'European roadside rest stop';
  const x = trackCenterX(z) + 29;
  const y = trackHeight(z);
  const plaster = new THREE.MeshStandardMaterial({ color: '#c4c4b0', roughness: 0.83 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#45565a', metalness: 0.27, roughness: 0.72 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: '#91acac', metalness: 0.18, roughness: 0.16, transmission: 0.08, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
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
  const letter = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.40), new THREE.MeshBasicMaterial({ map: makeRoadSignTexture('RASTPLATZ', 'KAFFEE  ·  PARKEN'), toneMapped: false, side: THREE.DoubleSide }));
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
    { name: 'DAY', sun: new THREE.Vector3(-0.48, 0.80, -0.35), sunColor: '#fff1d7', hemi: 1.18, ambient: 0.12, fog: '#b8ccd0', density: 0.00078, sunIntensity: 3.15, skyTop: '#71a8cb', skyBottom: '#e9eee6' },
    { name: 'DUSK', sun: new THREE.Vector3(0.42, 0.28, -0.86), sunColor: '#ffb56f', hemi: 0.64, ambient: 0.08, fog: '#c48e70', density: 0.0011, sunIntensity: 1.45, skyTop: '#3b5872', skyBottom: '#e0a17a' },
    { name: 'NIGHT', sun: new THREE.Vector3(0.25, 0.12, -0.7), sunColor: '#a4bde5', hemi: 0.19, ambient: 0.025, fog: '#111c27', density: 0.00135, sunIntensity: 0.34, skyTop: '#08111c', skyBottom: '#273748' },
  ];
  let currentPreset = -1;
  const applyLighting = (presetIndex) => {
    const index = ((presetIndex % presets.length) + presets.length) % presets.length;
    if (index === currentPreset) return presets[index];
    currentPreset = index;
    const preset = presets[index];
    sun.position.copy(preset.sun).multiplyScalar(120);
    sun.color.set(preset.sunColor);
    sun.intensity = preset.sunIntensity;
    hemisphere.intensity = preset.hemi;
    ambient.intensity = preset.ambient;
    hemisphere.color.set(preset.skyTop);
    hemisphere.groundColor.set(preset.skyBottom);
    sky.material.uniforms.sunPosition.value.copy(preset.sun).multiplyScalar(1000);
    sky.material.uniforms.turbidity.value = index === 2 ? 18 : index === 1 ? 10 : 7.5;
    sky.material.uniforms.rayleigh.value = index === 2 ? 0.3 : index === 1 ? 2.8 : 2.25;
    scene.fog = new THREE.FogExp2(preset.fog, preset.density);
    if (index === 2) {
      scene.environmentIntensity = 0.18;
    } else if (index === 1) {
      scene.environmentIntensity = 0.46;
    } else {
      scene.environmentIntensity = 0.58;
    }
    return preset;
  };

  return { sky, sun, hemisphere, ambient, applyLighting, presets, get currentPreset() { return currentPreset; }, pmrem, environmentTexture };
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
  buildTrees(scene);
  buildRoadSign(scene, 115, 3.7, 'A 71', 'NÜRNBERG  ·  3 km', 5.4);
  buildRoadSign(scene, 772, 3.7, 'E 45', 'NORTH  ·  18 km', 5.4);
  buildOverpass(scene, 445);
  buildServiceArea(scene, 1000);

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

  return {
    road,
    terrain,
    roadMaterial,
    lighting,
    setWetness,
    centerX: trackCenterX,
    height: trackHeight,
    range: { start: ROAD_FROM, end: ROAD_TO },
  };
}
