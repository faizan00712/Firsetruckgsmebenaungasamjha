import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeDisplayTexture, makeLiveryTexture } from './textures.js';

const paint = new THREE.MeshStandardMaterial({ color: '#173b53', metalness: 0.72, roughness: 0.24, envMapIntensity: 1.15 });
const paintLight = new THREE.MeshStandardMaterial({ color: '#25546d', metalness: 0.63, roughness: 0.28 });
const paintDark = new THREE.MeshStandardMaterial({ color: '#102b3d', metalness: 0.68, roughness: 0.31 });
const black = new THREE.MeshStandardMaterial({ color: '#11191c', metalness: 0.12, roughness: 0.8 });
const rubber = new THREE.MeshStandardMaterial({ color: '#171a1b', metalness: 0.04, roughness: 0.92 });
const graphite = new THREE.MeshStandardMaterial({ color: '#293238', metalness: 0.74, roughness: 0.46 });
const chrome = new THREE.MeshStandardMaterial({ color: '#b2bfc1', metalness: 0.92, roughness: 0.21 });
const glass = new THREE.MeshPhysicalMaterial({ color: '#89aeb4', metalness: 0.16, roughness: 0.12, transmission: 0.18, transparent: true, opacity: 0.29, thickness: 0.04, ior: 1.42, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.25 });
const windowRubber = new THREE.MeshStandardMaterial({ color: '#10181b', metalness: 0.15, roughness: 0.5 });
const lampLens = new THREE.MeshPhysicalMaterial({ color: '#f7f4de', emissive: '#fff3d4', emissiveIntensity: 0.15, metalness: 0.08, roughness: 0.1, transmission: 0.24, transparent: true, opacity: 0.88 });
const amberLens = new THREE.MeshStandardMaterial({ color: '#ef9d33', emissive: '#e27d14', emissiveIntensity: 0.2, metalness: 0.2, roughness: 0.22 });
const tailLens = new THREE.MeshStandardMaterial({ color: '#b7352d', emissive: '#a12119', emissiveIntensity: 0.18, roughness: 0.24 });
const interior = new THREE.MeshStandardMaterial({ color: '#263238', metalness: 0.18, roughness: 0.76 });
const upholstery = new THREE.MeshStandardMaterial({ color: '#212d30', metalness: 0.04, roughness: 0.93 });
const warmMetal = new THREE.MeshStandardMaterial({ color: '#d39b46', metalness: 0.8, roughness: 0.27 });

function box(parent, size, position, material, radius = 0, name = '') {
  const geometry = radius > 0
    ? new RoundedBoxGeometry(size[0], size[1], size[2], 3, radius)
    : new THREE.BoxGeometry(size[0], size[1], size[2]);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function signalLamp(parent, size, position, color, emissive, name) {
  const material = new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: 0.04,
    metalness: 0.12,
    roughness: 0.2,
  });
  return box(parent, size, position, material, 0.035, name);
}

function sphere(parent, radius, position, scale, material, segments = 18) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, segments, Math.max(10, Math.round(segments * 0.7))), material);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function tube(parent, points, radius, material, tubularSegments = 20) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal', 0.35);
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, tubularSegments, radius, 8, false), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function rod(parent, start, end, radius, material, radialSegments = 10) {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const direction = new THREE.Vector3().subVectors(b, a);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.82, radius, direction.length(), radialSegments, 1), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function sidePanel(parent, side) {
  const shape = new THREE.Shape();
  const outline = [
    [-1.70, 1.12], [-1.70, 3.50], [-1.50, 3.70], [1.67, 3.70],
    [2.48, 3.58], [3.28, 2.72], [3.30, 1.28], [2.96, 1.10], [-1.35, 1.10],
  ];
  shape.moveTo(outline[0][0], outline[0][1]);
  outline.slice(1).forEach(([z, y]) => shape.lineTo(z, y));
  shape.closePath();
  const windowHole = new THREE.Path();
  windowHole.moveTo(0.72, 2.70);
  windowHole.lineTo(0.84, 3.42);
  windowHole.quadraticCurveTo(0.88, 3.50, 1.00, 3.50);
  windowHole.lineTo(1.91, 3.50);
  windowHole.quadraticCurveTo(2.02, 3.49, 2.06, 3.40);
  windowHole.lineTo(2.63, 2.70);
  windowHole.lineTo(0.72, 2.70);
  shape.holes.push(windowHole);
  const geometry = new THREE.ShapeGeometry(shape, 24);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    position.setXYZ(i, side * 1.215, position.getY(i), position.getX(i));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, paint);
  mesh.material = paint;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = side < 0 ? 'Driver-side cab skin' : 'Passenger-side cab skin';
  parent.add(mesh);

  const glassShape = new THREE.Shape();
  glassShape.moveTo(0.77, 2.75);
  glassShape.lineTo(0.88, 3.38);
  glassShape.quadraticCurveTo(0.92, 3.43, 1.01, 3.43);
  glassShape.lineTo(1.88, 3.43);
  glassShape.quadraticCurveTo(1.96, 3.42, 2.00, 3.35);
  glassShape.lineTo(2.51, 2.75);
  glassShape.closePath();
  const windowGeometry = new THREE.ShapeGeometry(glassShape, 20);
  const attr = windowGeometry.attributes.position;
  for (let i = 0; i < attr.count; i += 1) {
    attr.setXYZ(i, side * 1.222, attr.getY(i), attr.getX(i));
  }
  attr.needsUpdate = true;
  windowGeometry.computeVertexNormals();
  const windowMesh = new THREE.Mesh(windowGeometry, glass);
  windowMesh.material = glass;
  windowMesh.renderOrder = 2;
  parent.add(windowMesh);

  // A soft black gasket follows the side glass contour.
  tube(parent, [
    [side * 1.229, 2.73, 0.72], [side * 1.229, 3.39, 0.86],
    [side * 1.229, 3.48, 1.02], [side * 1.229, 3.48, 1.89],
    [side * 1.229, 3.38, 2.04], [side * 1.229, 2.73, 2.63],
    [side * 1.229, 2.73, 0.72],
  ], 0.025, windowRubber, 48);

  // Door seam, handle, and the pressed waist line are separate formed details.
  tube(parent, [[side * 1.225, 1.17, 0.54], [side * 1.225, 1.55, 0.46], [side * 1.225, 2.18, 0.46], [side * 1.225, 2.63, 0.42]], 0.012, paintDark, 16);
  tube(parent, [[side * 1.227, 1.78, -1.18], [side * 1.227, 1.76, 0.0], [side * 1.227, 1.70, 1.30], [side * 1.227, 1.64, 2.94]], 0.018, paintLight, 28);
  box(parent, [0.035, 0.045, 0.20], [side * 1.235, 2.19, 0.56], chrome, 0.018, 'Door handle');

  // A subtle blue maker plate, not a real-world badge or truck brand.
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.13), new THREE.MeshStandardMaterial({ color: '#e4b455', metalness: 0.55, roughness: 0.34, side: THREE.DoubleSide }));
  mark.position.set(side * 1.231, 1.52, 1.48);
  mark.rotation.y = side < 0 ? -Math.PI / 2 : Math.PI / 2;
  parent.add(mark);
}

const wheelGrooves = new THREE.MeshStandardMaterial({ color: '#090d0e', roughness: 0.97 });

function createWheelGeometrySet() {
  const profile = [
    new THREE.Vector2(0.30, -0.19), new THREE.Vector2(0.43, -0.175),
    new THREE.Vector2(0.505, -0.12), new THREE.Vector2(0.535, -0.05),
    new THREE.Vector2(0.535, 0.05), new THREE.Vector2(0.505, 0.12),
    new THREE.Vector2(0.43, 0.175), new THREE.Vector2(0.30, 0.19),
    new THREE.Vector2(0.28, 0.15), new THREE.Vector2(0.28, -0.15),
  ];
  return {
    tire: new THREE.LatheGeometry(profile, 48),
    groove: new THREE.TorusGeometry(0.495, 0.006, 5, 48),
    disc: new THREE.CylinderGeometry(0.337, 0.337, 0.048, 40),
    dish: new THREE.CylinderGeometry(0.255, 0.255, 0.052, 40),
    hub: new THREE.CylinderGeometry(0.105, 0.12, 0.11, 32),
    ring: new THREE.TorusGeometry(0.294, 0.013, 7, 40),
    bolt: new THREE.CylinderGeometry(0.021, 0.021, 0.04, 8),
  };
}

function addWheel(parent, position, geometries, { steering = false, dual = false } = {}) {
  const pivot = new THREE.Group();
  pivot.name = steering ? 'Steered front wheel pivot' : 'Driven wheel pivot';
  pivot.position.set(position[0], position[1], position[2]);
  parent.add(pivot);
  const spin = new THREE.Group();
  spin.name = 'Rotating wheel assembly';
  pivot.add(spin);
  const outward = position[0] < 0 ? -1 : 1;
  const tireOffsets = dual ? [outward * -0.13, outward * 0.13] : [0];
  const dummy = new THREE.Object3D();

  const tires = new THREE.InstancedMesh(geometries.tire, rubber, tireOffsets.length);
  tires.name = 'Tire carcasses';
  tireOffsets.forEach((offset, index) => {
    dummy.position.set(offset, 0, 0);
    dummy.rotation.set(0, 0, Math.PI / 2);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tires.setMatrixAt(index, dummy.matrix);
  });
  tires.instanceMatrix.needsUpdate = true;
  tires.castShadow = true;
  tires.receiveShadow = true;
  spin.add(tires);

  // A single instanced tread-groove mesh keeps the molded shoulder detail with one draw call.
  const groovePositions = tireOffsets.length * 4;
  const grooves = new THREE.InstancedMesh(geometries.groove, wheelGrooves, groovePositions);
  grooves.name = 'Molded tire grooves';
  let grooveIndex = 0;
  for (const offset of tireOffsets) {
    for (const grooveY of [-0.13, -0.075, 0.075, 0.13]) {
      dummy.position.set(offset, 0, grooveY);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      grooves.setMatrixAt(grooveIndex++, dummy.matrix);
    }
  }
  grooves.instanceMatrix.needsUpdate = true;
  grooves.castShadow = false;
  grooves.receiveShadow = true;
  spin.add(grooves);

  const makeRimInstances = (geometry, material, name, offsetForSide, rotationForSide) => {
    const rim = new THREE.InstancedMesh(geometry, material, 2);
    rim.name = name;
    for (const [index, side] of [-1, 1].entries()) {
      const faceX = side * (dual ? 0.29 : 0.195);
      dummy.position.set(offsetForSide(faceX, side), 0, 0);
      dummy.rotation.set(...rotationForSide);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      rim.setMatrixAt(index, dummy.matrix);
    }
    rim.instanceMatrix.needsUpdate = true;
    rim.castShadow = false;
    rim.receiveShadow = true;
    spin.add(rim);
  };
  makeRimInstances(geometries.disc, chrome, 'Polished wheel rim', (faceX) => faceX, [0, 0, Math.PI / 2]);
  makeRimInstances(geometries.dish, graphite, 'Recessed wheel dish', (faceX, side) => faceX + side * 0.03, [0, 0, Math.PI / 2]);
  makeRimInstances(geometries.hub, warmMetal, 'Wheel hub', (faceX, side) => faceX + side * 0.074, [0, 0, Math.PI / 2]);
  makeRimInstances(geometries.ring, chrome, 'Wheel rim bead', (faceX, side) => faceX + side * 0.027, [0, Math.PI / 2, 0]);

  const bolts = new THREE.InstancedMesh(geometries.bolt, chrome, 20);
  bolts.name = 'Wheel lug bolts';
  let boltIndex = 0;
  for (const side of [-1, 1]) {
    const faceX = side * (dual ? 0.29 : 0.195);
    for (let i = 0; i < 10; i += 1) {
      const angle = (i / 10) * Math.PI * 2;
      dummy.position.set(faceX + side * 0.045, Math.cos(angle) * 0.215, Math.sin(angle) * 0.215);
      dummy.rotation.set(0, 0, Math.PI / 2);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bolts.setMatrixAt(boltIndex++, dummy.matrix);
    }
  }
  bolts.instanceMatrix.needsUpdate = true;
  bolts.castShadow = false;
  bolts.receiveShadow = true;
  spin.add(bolts);
  return { pivot, spin, steering };
}

function mergeStaticMeshes(root, excludedRoots = []) {
  root.updateMatrixWorld(true);
  const excluded = new Set(excludedRoots);
  const rootInverse = root.matrixWorld.clone().invert();
  const relative = new THREE.Matrix4();
  const batches = new Map();
  const sourceMeshes = [];

  root.traverse((object) => {
    if (!object.isMesh || object.isInstancedMesh || object.isSkinnedMesh || object.morphTargetInfluences) return;
    for (let ancestor = object; ancestor && ancestor !== root; ancestor = ancestor.parent) {
      if (excluded.has(ancestor)) return;
    }
    if (!object.material || Array.isArray(object.material) || object.material.transparent || object.renderOrder !== 0) return;

    const geometry = object.geometry;
    const layout = Object.entries(geometry.attributes)
      .map(([name, attribute]) => `${name}:${attribute.itemSize}:${attribute.normalized}:${attribute.array.constructor.name}`)
      .sort()
      .join('|');
    const key = `${object.material.uuid}:${layout}:${geometry.index ? 'indexed' : 'unindexed'}:${Number(object.castShadow)}:${Number(object.receiveShadow)}`;
    if (!batches.has(key)) {
      batches.set(key, { material: object.material, castShadow: object.castShadow, receiveShadow: object.receiveShadow, geometries: [] });
    }
    const copy = geometry.clone();
    relative.multiplyMatrices(rootInverse, object.matrixWorld);
    copy.applyMatrix4(relative);
    batches.get(key).geometries.push(copy);
    sourceMeshes.push(object);
  });

  for (const object of sourceMeshes) {
    object.parent.remove(object);
    object.geometry.dispose();
  }

  let batchIndex = 0;
  for (const batch of batches.values()) {
    const geometry = mergeGeometries(batch.geometries, false);
    batch.geometries.forEach((part) => part.dispose());
    if (!geometry) continue;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, batch.material);
    mesh.name = `Static ${root.name} batch ${batchIndex + 1}`;
    mesh.castShadow = batch.castShadow;
    mesh.receiveShadow = batch.receiveShadow;
    root.add(mesh);
    batchIndex += 1;
  }

  root.userData.staticBatchCount = batchIndex;
  root.userData.staticSourceMeshCount = sourceMeshes.length;
  return batchIndex;
}

function addCabInterior(parent, display) {
  const floor = new THREE.Mesh(new RoundedBoxGeometry(2.24, 0.12, 3.48, 3, 0.07), black);
  floor.position.set(0, 1.22, 0.28);
  parent.add(floor);

  // Driver's seat and passenger seat: broad bolsters, headrest and adjustable bases.
  for (const x of [-0.62, 0.62]) {
    box(parent, [0.70, 0.18, 0.70], [x, 1.47, 0.28], upholstery, 0.09, 'Seat cushion');
    const back = box(parent, [0.70, 0.95, 0.22], [x, 1.98, -0.02], upholstery, 0.10, 'Seat back');
    back.rotation.x = -0.10;
    box(parent, [0.45, 0.30, 0.18], [x, 2.58, -0.10], upholstery, 0.07, 'Headrest');
    rod(parent, [x - 0.22, 1.28, 0.27], [x - 0.22, 1.45, 0.27], 0.035, chrome);
    rod(parent, [x + 0.22, 1.28, 0.27], [x + 0.22, 1.45, 0.27], 0.035, chrome);
  }

  // Sculpted wrap-around dashboard and instrument binnacle.
  const dash = box(parent, [2.30, 0.38, 0.56], [0, 2.02, 2.80], interior, 0.12, 'Dashboard');
  dash.rotation.x = -0.035;
  box(parent, [0.98, 0.26, 0.25], [-0.63, 2.28, 2.78], black, 0.08, 'Instrument binnacle');
  box(parent, [0.64, 0.34, 0.055], [0.59, 2.18, 2.91], paintDark, 0.045, 'Navigation screen bezel');
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.27), new THREE.MeshBasicMaterial({ map: display.texture, toneMapped: false }));
  screenMesh.position.set(0.59, 2.18, 2.948);
  screenMesh.rotation.y = Math.PI;
  screenMesh.renderOrder = 3;
  parent.add(screenMesh);

  // A real 3D wheel with spokes, column and a subtle stitched rim.
  const steeringPivot = new THREE.Group();
  steeringPivot.position.set(-0.62, 2.03, 2.45);
  parent.add(steeringPivot);
  const steeringRim = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.034, 12, 56), rubber);
  steeringPivot.add(steeringRim);
  for (let i = 0; i < 3; i += 1) {
    const angle = (Math.PI * 2 * i) / 3 - Math.PI / 2;
    const end = [Math.sin(angle) * 0.255, Math.cos(angle) * 0.255, 0];
    rod(steeringPivot, [0, 0, -0.005], end, 0.019, chrome, 8);
  }
  const center = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.07, 24), paintDark);
  center.rotation.x = Math.PI / 2;
  center.position.z = -0.025;
  steeringPivot.add(center);
  const centerMark = new THREE.Mesh(new THREE.CircleGeometry(0.05, 28), warmMetal);
  centerMark.position.z = -0.064;
  steeringPivot.add(centerMark);
  const steeringColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.068, 0.42, 16), graphite);
  steeringColumn.position.set(-0.62, 1.84, 2.65);
  steeringColumn.rotation.x = Math.PI / 2;
  parent.add(steeringColumn);

  // Air vents, switches and the transmission selector are individual components.
  for (const x of [-0.98, -0.30, 0.16, 1.00]) {
    box(parent, [0.28, 0.07, 0.018], [x, 2.25, 2.93], graphite, 0.02, 'Air vent');
    for (let i = 0; i < 3; i += 1) box(parent, [0.017, 0.045, 0.012], [x - 0.07 + i * 0.07, 2.25, 2.948], chrome, 0.004);
  }
  const selector = new THREE.Group();
  selector.position.set(0.79, 1.70, 2.55);
  parent.add(selector);
  rod(selector, [0, 0, 0], [0.05, 0.27, 0.0], 0.035, chrome);
  sphere(selector, 0.075, [0.05, 0.29, 0], [1, 1, 0.88], paintLight, 18);
  box(parent, [0.22, 0.08, 0.28], [0.79, 1.39, 2.55], black, 0.04, 'Gear selector base');

  // Door cards and grab handles, visible from the driver's camera.
  for (const side of [-1, 1]) {
    box(parent, [0.06, 0.58, 1.05], [side * 1.11, 1.86, 0.48], interior, 0.06, 'Door trim');
    tube(parent, [[side * 1.16, 2.08, 0.2], [side * 1.14, 2.28, 0.35], [side * 1.12, 2.30, 0.60]], 0.026, chrome, 18);
  }
  return { steeringPivot, selector, display };
}

function addCabShell(parent, display, mirrorTargets = []) {
  // Side skins are custom silhouette meshes with cut-out side glass, not box placeholders.
  sidePanel(parent, -1);
  sidePanel(parent, 1);

  // Curved roof, rear wall, cab-back glass and front window frame.
  box(parent, [2.35, 0.20, 3.86], [0, 3.66, 0.34], paint, 0.11, 'Cab roof');
  box(parent, [2.30, 2.34, 0.13], [0, 2.40, -1.64], paint, 0.08, 'Cab rear wall');
  box(parent, [1.56, 0.70, 0.045], [0, 2.87, -1.565], glass, 0.07, 'Sleeper window');

  // The swept windshield follows the sloped European cab-over front.
  const windshieldVertices = new Float32Array([
    -1.055, 2.73, 3.235,  1.055, 2.73, 3.235,
     1.000, 3.515, 2.49, -1.000, 3.515, 2.49,
  ]);
  const windshieldGeometry = new THREE.BufferGeometry();
  windshieldGeometry.setAttribute('position', new THREE.BufferAttribute(windshieldVertices, 3));
  windshieldGeometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  windshieldGeometry.setIndex([0, 1, 2, 0, 2, 3]);
  windshieldGeometry.computeVertexNormals();
  const windshield = new THREE.Mesh(windshieldGeometry, glass);
  windshield.material = glass;
  windshield.renderOrder = 2;
  windshield.name = 'Front laminated windshield';
  parent.add(windshield);

  tube(parent, [[-1.09, 2.70, 3.25], [-1.06, 3.12, 2.90], [-1.01, 3.53, 2.47]], 0.055, paintDark, 24);
  tube(parent, [[1.09, 2.70, 3.25], [1.06, 3.12, 2.90], [1.01, 3.53, 2.47]], 0.055, paintDark, 24);
  tube(parent, [[-1.04, 3.54, 2.45], [0, 3.56, 2.42], [1.04, 3.54, 2.45]], 0.045, paintLight, 24);
  tube(parent, [[-1.06, 2.71, 3.26], [0, 2.69, 3.27], [1.06, 2.71, 3.26]], 0.038, windowRubber, 18);
  tube(parent, [[0, 2.70, 3.27], [0, 3.10, 2.89], [0, 3.55, 2.43]], 0.018, paintLight, 20);

  // Functional pivoted wipers. Their blades move across the windshield when enabled.
  const wipers = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.name = side < 0 ? 'Left windshield wiper pivot' : 'Right windshield wiper pivot';
    pivot.position.set(side * 0.20, 2.73, 3.19);
    parent.add(pivot);
    tube(pivot, [[0, 0, 0], [side * 0.32, 0.03, -0.09], [side * 0.63, 0.08, -0.19]], 0.014, graphite, 12);
    tube(pivot, [[side * 0.63, 0.08, -0.19], [side * 0.76, 0.05, -0.28], [side * 0.88, 0.03, -0.29]], 0.012, black, 10);
    wipers.push(pivot);
  }

  // Front body panel below the windscreen and a deep European-style bumper.
  box(parent, [2.42, 1.56, 0.22], [0, 1.95, 3.245], paint, 0.13, 'Cab front fascia');
  box(parent, [2.52, 0.34, 0.34], [0, 0.91, 3.40], graphite, 0.10, 'Front bumper');
  box(parent, [2.30, 0.11, 0.19], [0, 0.73, 3.44], paintDark, 0.045, 'Bumper lower lip');

  // Central grille, precision slats and maker-free FAIZAN shield.
  box(parent, [1.12, 0.90, 0.10], [0, 1.97, 3.374], chrome, 0.11, 'Grille surround');
  box(parent, [0.98, 0.76, 0.045], [0, 1.97, 3.431], black, 0.08, 'Grille core');
  for (let i = 0; i < 8; i += 1) {
    box(parent, [0.88, 0.024, 0.018], [0, 1.67 + i * 0.086, 3.461], chrome, 0.008, 'Grille louvre');
  }
  box(parent, [0.27, 0.12, 0.028], [0, 2.00, 3.474], warmMetal, 0.045, 'FAIZAN grille badge');

  // Paired projector headlamp assemblies with separate running-light and amber chambers.
  const headlightTargets = [];
  const frontIndicators = { left: [], right: [] };
  const sideIndicators = { left: [], right: [] };
  for (const side of [-1, 1]) {
    const sideName = side < 0 ? 'left' : 'right';
    box(parent, [0.46, 0.57, 0.11], [side * 0.92, 2.02, 3.37], graphite, 0.09, 'Headlight housing');
    box(parent, [0.32, 0.40, 0.075], [side * 0.92, 2.03, 3.438], lampLens, 0.06, 'Projector lens');
    box(parent, [0.25, 0.045, 0.022], [side * 0.92, 2.18, 3.487], new THREE.MeshStandardMaterial({ color: '#f2ead6', emissive: '#fff3cf', emissiveIntensity: 0.5 }), 0.02, 'LED running strip');
    frontIndicators[sideName].push(signalLamp(parent, [0.25, 0.055, 0.028], [side * 0.92, 1.87, 3.485], '#8b5618', '#ff8a20', `${sideName} front indicator`));
    box(parent, [0.23, 0.12, 0.08], [side * 1.08, 1.24, 3.40], lampLens, 0.04, 'Fog lamp');
    const light = new THREE.SpotLight('#fff0cf', 0, 68, Math.PI / 8, 0.45, 1.45);
    light.position.set(side * 0.92, 2.05, 3.48);
    light.target.position.set(side * 0.92, 1.3, 26);
    light.castShadow = false;
    light.userData.lowBeamIntensity = 62;
    light.userData.highBeamIntensity = 116;
    parent.add(light, light.target);
    headlightTargets.push(light);
  }

  // Visor, roof markers and rear air deflectors.
  box(parent, [2.48, 0.15, 0.46], [0, 3.59, 2.35], paintDark, 0.07, 'Wind visor');
  for (const x of [-0.92, -0.48, 0, 0.48, 0.92]) {
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), amberLens);
    marker.position.set(x, 3.69, 2.49);
    parent.add(marker);
  }
  for (const side of [-1, 1]) {
    box(parent, [0.24, 0.22, 1.92], [side * 1.10, 3.52, -0.73], paintLight, 0.08, 'Roof side deflector');
  }

  // Extended arms and live rear-facing mirror render targets.
  const mirrorSurfaces = [];
  for (const side of [-1, 1]) {
    const mirrorIndex = side < 0 ? 0 : 1;
    rod(parent, [side * 1.19, 2.87, 2.34], [side * 1.43, 2.95, 2.54], 0.035, graphite);
    rod(parent, [side * 1.43, 2.95, 2.54], [side * 1.47, 2.68, 2.58], 0.029, chrome);
    box(parent, [0.22, 0.59, 0.22], [side * 1.48, 2.62, 2.60], paintDark, 0.09, 'Primary mirror housing');
    const renderTarget = mirrorTargets[mirrorIndex];
    const mirrorMaterial = renderTarget
      ? new THREE.MeshBasicMaterial({ map: renderTarget.texture, toneMapped: false, side: THREE.DoubleSide })
      : new THREE.MeshPhysicalMaterial({ color: '#9abdc1', metalness: 0.78, roughness: 0.12, side: THREE.DoubleSide });
    const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.43), mirrorMaterial);
    mirrorGlass.position.set(side * 1.48, 2.62, 2.723);
    mirrorGlass.renderOrder = 3;
    mirrorGlass.name = side < 0 ? 'Live driver-side rear-view mirror' : 'Live passenger-side rear-view mirror';
    parent.add(mirrorGlass);
    mirrorSurfaces.push(mirrorGlass);
    rod(parent, [side * 1.46, 2.44, 2.61], [side * 1.56, 2.30, 2.65], 0.022, chrome);
    sphere(parent, 0.095, [side * 1.56, 2.22, 2.65], [1.18, 0.76, 0.68], paintDark, 16);
    box(parent, [0.02, 0.025, 0.13], [side * 1.57, 2.22, 2.725], chrome, 0.008, 'Convex mirror rim');
  }
  if (mirrorTargets[2]) {
    const rearViewMirror = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.12),
      new THREE.MeshBasicMaterial({ map: mirrorTargets[2].texture, toneMapped: false, side: THREE.DoubleSide }),
    );
    rearViewMirror.position.set(0, 3.20, 2.38);
    rearViewMirror.renderOrder = 3;
    rearViewMirror.name = 'Cabin interior rear-view mirror display';
    parent.add(rearViewMirror);
    mirrorSurfaces.push(rearViewMirror);
  }

  // Side turn markers and a metal step tread with perforation highlights.
  for (const side of [-1, 1]) {
    const sideName = side < 0 ? 'left' : 'right';
    sideIndicators[sideName].push(signalLamp(parent, [0.10, 0.15, 0.31], [side * 1.24, 1.33, 2.95], '#8b5618', '#ff8a20', `${sideName} side indicator`));
    box(parent, [0.58, 0.13, 0.62], [side * 1.26, 1.00, 0.30], graphite, 0.04, 'Cab step');
    for (let i = 0; i < 6; i += 1) {
      box(parent, [0.025, 0.012, 0.45], [side * 1.26, 1.073, 0.06 + i * 0.09], chrome, 0.004, 'Step tread');
    }
  }

  const interiorParts = addCabInterior(parent, display);
  return {
    interiorParts,
    headlightTargets,
    frontIndicators,
    sideIndicators,
    mirrorSurfaces,
    wipers,
  };
}

function buildTractor(scene, wheelGeometries, mirrorTargets = []) {
  const root = new THREE.Group();
  root.name = 'FAIZAN 6x2 Euro tractor';
  const chassis = new THREE.Group();
  chassis.name = 'Suspended tractor chassis and cab';
  root.add(chassis);

  // Box-section ladder frame with cross-members and fifth-wheel coupling.
  for (const side of [-1, 1]) {
    box(chassis, [0.17, 0.32, 7.50], [side * 0.88, 0.82, -0.12], graphite, 0.045, 'Main ladder rail');
    for (let i = 0; i < 8; i += 1) {
      box(chassis, [1.84, 0.11, 0.11], [0, 0.80, -3.15 + i * 0.84], graphite, 0.025, 'Frame cross-member');
    }
  }
  box(chassis, [1.88, 0.18, 0.86], [0, 1.02, -2.83], graphite, 0.07, 'Fifth wheel plate');
  const fifthWheel = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.05, 8, 40), chrome);
  fifthWheel.rotation.x = Math.PI / 2;
  fifthWheel.position.set(0, 1.125, -2.86);
  chassis.add(fifthWheel);
  box(chassis, [0.15, 0.20, 0.45], [0, 1.14, -2.87], warmMetal, 0.045, 'Kingpin saddle');

  // Axle housings, driveshaft, tanks, exhaust and service hardware.
  for (const z of [-1.82, -2.72]) {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 2.25, 16), graphite);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 0.57, z);
    chassis.add(axle);
    for (const side of [-1, 1]) {
      rod(chassis, [side * 0.68, 0.60, z], [side * 1.04, 0.60, z], 0.075, black);
    }
  }
  for (const side of [-1, 1]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 1.55, 32), new THREE.MeshStandardMaterial({ color: '#909b9c', metalness: 0.81, roughness: 0.32 }));
    tank.rotation.z = Math.PI / 2;
    tank.position.set(side * 0.91, 0.98, -0.02);
    chassis.add(tank);
    for (const x of [side * 0.84, side * 0.98]) {
      box(chassis, [0.045, 0.53, 0.42], [x, 0.98, -0.02], chrome, 0.018, 'Tank clamp');
    }
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.13, 1.82, 20), graphite);
    exhaust.position.set(side * 1.02, 2.12, -1.20);
    chassis.add(exhaust);
    const stackCap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.11, 20), chrome);
    stackCap.position.set(side * 1.02, 3.05, -1.20);
    chassis.add(stackCap);
    box(chassis, [0.21, 0.88, 0.11], [side * 1.16, 1.54, -1.20], paintDark, 0.06, 'Exhaust heat shield');
  }
  const driveshaft = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.8, 12), chrome);
  driveshaft.rotation.x = Math.PI / 2;
  driveshaft.position.set(0, 0.62, -1.27);
  chassis.add(driveshaft);
  box(chassis, [0.76, 0.34, 0.80], [0, 0.89, 0.42], graphite, 0.12, 'Diesel engine block');
  for (let i = 0; i < 5; i += 1) {
    box(chassis, [0.82, 0.034, 0.10], [0, 1.08, 0.12 + i * 0.13], chrome, 0.01, 'Engine cooling fin');
  }

  const display = makeDisplayTexture();
  const cab = addCabShell(chassis, display, mirrorTargets);

  const wheels = [];
  for (const side of [-1, 1]) {
    wheels.push(addWheel(root, [side * 1.22, 0.535, 2.17], wheelGeometries, { steering: true }));
    wheels.push(addWheel(root, [side * 1.05, 0.535, -1.82], wheelGeometries, { dual: true }));
    wheels.push(addWheel(root, [side * 1.05, 0.535, -2.72], wheelGeometries, { dual: true }));

    // Formed fender arches over the two drive axles.
    for (const z of [-1.82, -2.72]) {
      const points = [];
      for (let i = 0; i <= 14; i += 1) {
        const angle = Math.PI * (0.08 + (0.84 * i) / 14);
        points.push([side * 1.23, 0.57 + Math.sin(angle) * 0.61, z + Math.cos(angle) * 0.62]);
      }
      tube(chassis, points, 0.055, paintDark, 36);
    }
    box(chassis, [0.05, 0.64, 0.65], [side * 1.33, 0.68, -3.45], black, 0.05, 'Drive axle mudflap');
  }

  const brakeLights = [];
  const reverseLights = [];
  const rearIndicators = { left: [], right: [] };
  for (const side of [-1, 1]) {
    const sideName = side < 0 ? 'left' : 'right';
    box(chassis, [0.12, 0.22, 0.08], [side * 0.90, 0.85, -3.93], tailLens, 0.035, 'Rear tractor marker');
    brakeLights.push(signalLamp(chassis, [0.12, 0.13, 0.06], [side * 0.90, 0.97, -3.985], '#5e1414', '#ff3529', 'Tractor brake lamp'));
    reverseLights.push(signalLamp(chassis, [0.12, 0.08, 0.06], [side * 0.90, 0.79, -3.985], '#493b25', '#fff0c4', 'Tractor reverse lamp'));
    rearIndicators[sideName].push(signalLamp(chassis, [0.12, 0.085, 0.06], [side * 0.90, 0.65, -3.985], '#69400f', '#ff982c', `${sideName} tractor rear indicator`));
  }
  const signalMeshes = [
    ...brakeLights,
    ...reverseLights,
    ...rearIndicators.left,
    ...rearIndicators.right,
    ...cab.frontIndicators.left,
    ...cab.frontIndicators.right,
    ...cab.sideIndicators.left,
    ...cab.sideIndicators.right,
  ];

  root.position.set(2.9, 0, 0);
  root.updateMatrixWorld(true);
  mergeStaticMeshes(chassis, [
    cab.interiorParts.steeringPivot,
    cab.interiorParts.selector,
    ...cab.mirrorSurfaces,
    ...cab.wipers,
    ...signalMeshes,
  ]);
  scene.add(root);
  return {
    root,
    chassis,
    wheels,
    steering: cab.interiorParts.steeringPivot,
    gearSelector: cab.interiorParts.selector,
    headlightTargets: cab.headlightTargets,
    mirrorSurfaces: cab.mirrorSurfaces,
    wipers: cab.wipers,
    brakeLights,
    reverseLights,
    indicators: {
      left: [...cab.frontIndicators.left, ...cab.sideIndicators.left, ...rearIndicators.left],
      right: [...cab.frontIndicators.right, ...cab.sideIndicators.right, ...rearIndicators.right],
    },
    display,
  };
}

function buildTrailer(scene, wheelGeometries) {
  const root = new THREE.Group();
  root.name = '13.6 metre European curtainsider trailer';
  const length = 13.35;
  const width = 2.52;
  const sidePaint = new THREE.MeshStandardMaterial({ color: '#e7ebe8', metalness: 0.28, roughness: 0.48 });
  const panelMat = new THREE.MeshStandardMaterial({ color: '#d8ddda', metalness: 0.43, roughness: 0.50 });
  const boxBody = new THREE.Mesh(new RoundedBoxGeometry(width, 2.86, length, 4, 0.055), sidePaint);
  boxBody.position.set(0, 2.83, -7.38);
  boxBody.castShadow = true;
  boxBody.receiveShadow = true;
  root.add(boxBody);

  // Branded side curtains are texture-mapped onto the original body mesh silhouette.
  const logo = makeLiveryTexture();
  const sideMaterial = new THREE.MeshStandardMaterial({ map: logo, color: '#ffffff', metalness: 0.22, roughness: 0.5, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(length - 0.16, 2.66), sideMaterial);
    curtain.position.set(side * (width / 2 + 0.003), 2.84, -7.38);
    curtain.rotation.y = side < 0 ? -Math.PI / 2 : Math.PI / 2;
    curtain.renderOrder = 1;
    root.add(curtain);

    // Four dozen narrow curtain ribs, plus upper/lower polished edge rails.
    for (let i = 0; i <= 30; i += 1) {
      const z = -1.02 - i * 0.424;
      box(root, [0.035, 2.72, 0.035], [side * 1.276, 2.83, z], i % 5 === 0 ? chrome : panelMat, 0.013, 'Trailer curtain stay');
      if (i < 30) {
        const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), chrome);
        rivet.position.set(side * 1.30, 1.53, z);
        root.add(rivet);
      }
    }
    box(root, [0.08, 0.075, length - 0.12], [side * 1.28, 4.31, -7.38], chrome, 0.028, 'Trailer roof rail');
    box(root, [0.08, 0.12, length - 0.10], [side * 1.28, 1.39, -7.38], paintDark, 0.025, 'Trailer lower rub rail');
    box(root, [0.08, 0.10, length - 0.15], [side * 1.29, 1.24, -7.38], warmMetal, 0.02, 'Amber side safety tape');
    box(root, [0.09, 0.07, length - 0.16], [side * 1.30, 1.15, -7.38], new THREE.MeshStandardMaterial({ color: '#f3f0df', emissive: '#f3e8cb', emissiveIntensity: 0.1, metalness: 0.2, roughness: 0.35 }), 0.02, 'Reflective side tape');
  }

  // Roof perimeter rails and the rear double doors with lock bars and hinge leaves.
  box(root, [width - 0.04, 0.07, length - 0.12], [0, 4.29, -7.38], chrome, 0.025, 'Trailer roof perimeter');
  box(root, [width - 0.05, 0.10, 0.07], [0, 2.83, -0.72], chrome, 0.025, 'Front top crossbar');
  box(root, [width - 0.05, 0.10, 0.07], [0, 2.83, -14.04], chrome, 0.025, 'Rear top crossbar');
  box(root, [width - 0.04, 2.75, 0.09], [0, 2.82, -14.07], panelMat, 0.025, 'Rear double doors');
  for (const x of [-0.48, 0.48]) {
    const lockBar = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 2.43, 12), chrome);
    lockBar.position.set(x, 2.80, -14.135);
    root.add(lockBar);
    for (const y of [1.72, 2.43, 3.15, 3.82]) {
      box(root, [0.14, 0.06, 0.055], [x, y, -14.16], graphite, 0.02, 'Door locking cam');
    }
    for (const y of [1.65, 4.00]) {
      box(root, [0.12, 0.32, 0.07], [x * 2.0, y, -14.14], chrome, 0.025, 'Trailer hinge');
    }
  }
  tube(root, [[0, 1.48, -14.13], [0, 4.12, -14.13]], 0.015, graphite, 8);

  // Underframe, kingpin, landing gear and three close-spaced rear axles.
  for (const side of [-1, 1]) {
    box(root, [0.16, 0.24, length - 0.7], [side * 0.78, 1.28, -7.62], graphite, 0.035, 'Trailer chassis rail');
    for (let i = 0; i < 15; i += 1) {
      box(root, [1.62, 0.08, 0.09], [0, 1.24, -1.35 - i * 0.82], graphite, 0.022, 'Trailer cross-member');
    }
    rod(root, [side * 0.72, 1.36, -0.96], [side * 0.72, 0.20, -0.96], 0.052, chrome);
    box(root, [0.34, 0.09, 0.36], [side * 0.72, 0.17, -0.96], graphite, 0.025, 'Landing leg foot');
    const sideGuard = box(root, [0.08, 0.28, 6.4], [side * 1.20, 0.92, -5.6], chrome, 0.035, 'Side underrun protection');
    sideGuard.rotation.x = 0.01;
  }
  const axles = [-11.15, -12.12, -13.09];
  const trailerWheels = [];
  for (const z of axles) {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.6, 16), graphite);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 0.55, z);
    root.add(axle);
    for (const side of [-1, 1]) {
      trailerWheels.push(addWheel(root, [side * 1.04, 0.535, z], wheelGeometries, { dual: true }));
      box(root, [0.07, 0.62, 0.65], [side * 1.28, 0.66, z - 0.32], black, 0.035, 'Trailer wheel mudflap');
    }
  }

  // Working trailer brake, indicator and reverse lamps use individually animated materials.
  const brakeLights = [];
  const reverseLights = [];
  const indicators = { left: [], right: [] };
  for (const side of [-1, 1]) {
    const sideName = side < 0 ? 'left' : 'right';
    box(root, [0.34, 0.54, 0.11], [side * 0.98, 1.46, -14.18], graphite, 0.045, 'Tail-lamp housing');
    brakeLights.push(signalLamp(root, [0.25, 0.20, 0.05], [side * 0.98, 1.57, -14.25], '#5e1414', '#ff3529', 'Trailer brake lamp'));
    indicators[sideName].push(signalLamp(root, [0.23, 0.10, 0.05], [side * 0.98, 1.40, -14.25], '#69400f', '#ff982c', `Trailer ${sideName} indicator`));
    reverseLights.push(signalLamp(root, [0.20, 0.08, 0.05], [side * 0.98, 1.29, -14.25], '#493b25', '#fff0c4', 'Trailer reverse lamp'));
  }
  box(root, [2.42, 0.12, 0.12], [0, 1.10, -14.18], warmMetal, 0.025, 'Rear reflective bar');
  for (let i = 0; i < 12; i += 1) {
    const stripe = box(root, [0.12, 0.10, 0.018], [-1.24 + i * 0.225, 1.10, -14.25], i % 2 ? lampLens : tailLens, 0.006, 'Rear safety chevron');
    stripe.rotation.z = i % 2 ? 0.42 : -0.42;
  }
  const plate = box(root, [0.44, 0.17, 0.045], [0, 1.60, -14.19], new THREE.MeshStandardMaterial({ color: '#e5e9df', metalness: 0.2, roughness: 0.65 }), 0.025, 'Trailer plate');
  plate.userData.plate = true;

  root.position.set(2.9, 0, -3.25);
  root.updateMatrixWorld(true);
  const dynamicLamps = [...brakeLights, ...reverseLights, ...indicators.left, ...indicators.right];
  mergeStaticMeshes(root, [...trailerWheels.map((wheel) => wheel.pivot), ...dynamicLamps]);
  scene.add(root);
  return { root, wheels: trailerWheels, brakeLights, reverseLights, indicators };
}

export function buildVehicle(scene, { mirrorTargets = [] } = {}) {
  const wheelGeometries = createWheelGeometrySet();
  const tractor = buildTractor(scene, wheelGeometries, mirrorTargets);
  const trailer = buildTrailer(scene, wheelGeometries);
  return {
    ...tractor,
    trailerRoot: trailer.root,
    trailerWheels: trailer.wheels,
    trailerLength: 13.35,
    brakeLights: [...tractor.brakeLights, ...trailer.brakeLights],
    reverseLights: [...tractor.reverseLights, ...trailer.reverseLights],
    indicators: {
      left: [...tractor.indicators.left, ...trailer.indicators.left],
      right: [...tractor.indicators.right, ...trailer.indicators.right],
    },
  };
}
