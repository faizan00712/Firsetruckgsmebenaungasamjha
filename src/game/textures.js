import * as THREE from 'three';

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function finishTexture(canvas, repeatX = 1, repeatY = 1) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export function makeRoadMaterials() {
  const size = 768;
  const random = seededRandom(915);
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  colorCanvas.width = colorCanvas.height = size;
  bumpCanvas.width = bumpCanvas.height = size;
  const colorCtx = colorCanvas.getContext('2d');
  const bumpCtx = bumpCanvas.getContext('2d');
  colorCtx.fillStyle = '#30373a';
  colorCtx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = '#858585';
  bumpCtx.fillRect(0, 0, size, size);

  // Fine aggregate, tiny tar flecks and a few worn repair marks give the motorway
  // a visibly material surface without loading a photographic road texture.
  for (let i = 0; i < 24000; i += 1) {
    const x = random() * size;
    const y = random() * size;
    const r = 0.35 + random() * 1.8;
    const shade = Math.floor(36 + random() * 44);
    colorCtx.fillStyle = `rgba(${shade},${shade + 3},${shade + 4},${0.08 + random() * 0.23})`;
    colorCtx.beginPath();
    colorCtx.ellipse(x, y, r, r * (0.5 + random()), random() * Math.PI, 0, Math.PI * 2);
    colorCtx.fill();
    const bump = Math.floor(75 + random() * 125);
    bumpCtx.fillStyle = `rgba(${bump},${bump},${bump},${0.22 + random() * 0.28})`;
    bumpCtx.fillRect(x, y, 1 + random() * 2.4, 1 + random() * 2.4);
  }

  // Asphalt repair seams and faint longitudinal wear.
  for (let i = 0; i < 10; i += 1) {
    const x = 60 + random() * (size - 120);
    const y = random() * size;
    const width = 18 + random() * 42;
    colorCtx.fillStyle = `rgba(13,18,20,${0.05 + random() * 0.06})`;
    colorCtx.fillRect(x, y, width, size * (0.08 + random() * 0.16));
    colorCtx.strokeStyle = `rgba(7,10,11,${0.12 + random() * 0.12})`;
    colorCtx.lineWidth = 1 + random() * 2;
    colorCtx.beginPath();
    colorCtx.moveTo(x + width, y);
    colorCtx.lineTo(x + width, y + size * (0.1 + random() * 0.1));
    colorCtx.stroke();
  }

  const map = finishTexture(colorCanvas, 1, 1);
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 1);
  bumpMap.anisotropy = 8;
  return { map, bumpMap };
}

export function makeGrassTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const random = seededRandom(4421);
  ctx.fillStyle = '#536b49';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i += 1) {
    const x = random() * 512;
    const y = random() * 512;
    const g = Math.floor(55 + random() * 74);
    const r = Math.floor(31 + random() * 29);
    ctx.fillStyle = `rgba(${r},${g},${Math.floor(g * 0.66)},${0.14 + random() * 0.26})`;
    ctx.fillRect(x, y, 1 + random() * 2, 1 + random() * 5);
  }
  const texture = finishTexture(canvas, 3, 3);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function makeLiveryTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, '#f4f3ed');
  gradient.addColorStop(0.48, '#eef0ec');
  gradient.addColorStop(1, '#d9dedb');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = '#122a3c';
  ctx.fillRect(0, 0, 1024, 20);
  ctx.fillStyle = '#df9c38';
  ctx.fillRect(0, 20, 1024, 6);
  ctx.fillStyle = '#12334b';
  ctx.font = '800 66px Arial, sans-serif';
  ctx.letterSpacing = '5px';
  ctx.fillText('FAIZAN', 78, 228);
  ctx.font = '600 24px Arial, sans-serif';
  ctx.letterSpacing = '7px';
  ctx.fillStyle = '#3b5565';
  ctx.fillText('EUROPEAN HAULAGE', 82, 277);
  ctx.fillStyle = '#d38d2d';
  ctx.fillRect(82, 308, 150, 5);
  ctx.font = '500 18px Arial, sans-serif';
  ctx.letterSpacing = '3px';
  ctx.fillStyle = '#60717a';
  ctx.fillText('RELIABLE MILES  •  24/7 TRANSIT', 82, 354);
  ctx.strokeStyle = 'rgba(17,48,65,0.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(28, 30, 968, 452);
  const texture = finishTexture(canvas, 1, 1);
  return texture;
}

export function makeDisplayTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const draw = (data) => {
    const speed = Math.round(data.speedKmh ?? 0);
    const rpm = Math.round(data.rpm ?? 700);
    const fuel = Math.max(0, Math.round(data.fuel ?? 620));
    const gear = data.gearMode === 'R' ? 'R' : data.gearMode === 'N' ? 'N' : `${Math.max(1, data.gear ?? 1)}`;
    ctx.clearRect(0, 0, 512, 256);
    ctx.fillStyle = '#071117';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#1a3138';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, 492, 236);
    ctx.fillStyle = '#92a9aa';
    ctx.font = '600 15px Arial, sans-serif';
    ctx.fillText('FAIZAN  •  EURO 6', 28, 36);
    ctx.textAlign = 'right';
    ctx.fillText('TRANSIT', 484, 36);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e7f3ed';
    ctx.font = '700 86px Arial, sans-serif';
    ctx.fillText(String(speed).padStart(2, '0'), 28, 140);
    ctx.fillStyle = '#789193';
    ctx.font = '600 17px Arial, sans-serif';
    ctx.fillText('km/h', 32, 170);
    ctx.fillStyle = '#dea548';
    ctx.font = '700 40px Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(gear, 480, 132);
    ctx.fillStyle = '#91a5a2';
    ctx.font = '600 15px Arial, sans-serif';
    ctx.fillText('GEAR', 480, 157);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#91a5a2';
    ctx.font = '600 15px Arial, sans-serif';
    ctx.fillText(`FUEL  ${fuel} L`, 184, 174);
    ctx.fillStyle = '#d3e1d9';
    ctx.font = '600 18px Arial, sans-serif';
    ctx.fillText(`${rpm} rpm`, 184, 204);
    ctx.fillStyle = '#263e42';
    ctx.fillRect(184, 218, 270, 9);
    ctx.fillStyle = '#d99b3c';
    ctx.fillRect(184, 218, 270 * Math.min(1, rpm / 2500), 9);
    texture.needsUpdate = true;
  };
  draw({});
  return { texture, draw };
}

export function makeRoadSignTexture(top = 'E 45', bottom = 'NORTH  ·  1 km') {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 250;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#114332';
  ctx.fillRect(0, 0, 768, 250);
  ctx.strokeStyle = '#eaf2e8';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 752, 234);
  ctx.fillStyle = '#eaf4e9';
  ctx.font = '700 76px Arial, sans-serif';
  ctx.fillText(top, 44, 104);
  ctx.font = '600 36px Arial, sans-serif';
  ctx.fillText(bottom, 44, 177);
  ctx.fillStyle = '#e5a643';
  ctx.fillRect(44, 200, 130, 6);
  return finishTexture(canvas, 1, 1);
}
