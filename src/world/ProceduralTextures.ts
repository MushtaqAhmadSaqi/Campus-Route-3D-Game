import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface BuildingFacadeTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

let facadeCache: BuildingFacadeTextures | null = null;
let roofCache: THREE.CanvasTexture | null = null;
let asphaltCache: THREE.CanvasTexture | null = null;
let walkwayCache: THREE.CanvasTexture | null = null;
let grassCache: THREE.CanvasTexture | null = null;
let parkingCache: THREE.CanvasTexture | null = null;

/**
 * Generates warm brick/concrete facade + recessed tinted window grid texture
 * and a matching emissiveMap that glows softly at Dusk (zero external downloads).
 */
export function getBuildingFacadeTextures(): BuildingFacadeTextures {
  if (facadeCache) return facadeCache;

  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const [ec, ectx] = makeCanvas(size, size);

  // Masonry base
  ctx.fillStyle = '#e6e0d6';
  ctx.fillRect(0, 0, size, size);

  // Emissive base: completely dark masonry
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Subtle horizontal concrete/brick courses
  for (let y = 0; y < size; y += 8) {
    const shade = (y / 8) % 2 === 0 ? 'rgba(100, 88, 72, 0.06)' : 'rgba(255, 255, 255, 0.08)';
    ctx.fillStyle = shade;
    ctx.fillRect(0, y, size, 1);
    if ((y / 8) % 2 === 0) {
      for (let x = ((y / 8) % 4 === 0 ? 0 : 16); x < size; x += 32) {
        ctx.fillStyle = 'rgba(100, 88, 72, 0.05)';
        ctx.fillRect(x, y, 1, 8);
      }
    }
  }

  // Floor spandrel band at bottom & top edge
  ctx.fillStyle = 'rgba(90, 82, 72, 0.16)';
  ctx.fillRect(0, 0, size, 22);
  ctx.fillRect(0, size - 22, size, 22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fillRect(0, 22, size, 4);

  // 2 columns of clean recessed architectural windows per 4m x 3.2m tile
  const winCols = [
    { x: 26, y: 58, w: 80, h: 120, lit: '#ffdfa0' },
    { x: 150, y: 58, w: 80, h: 120, lit: '#fde68a' },
  ];

  for (const w of winCols) {
    // Subtle outer frame shadow
    ctx.fillStyle = '#9aa5b1';
    ctx.fillRect(w.x - 4, w.y - 4, w.w + 8, w.h + 8);
    // Sill
    ctx.fillStyle = '#d1ccc2';
    ctx.fillRect(w.x - 6, w.y + w.h + 2, w.w + 12, 8);
    // Glass gradient
    const grad = ctx.createLinearGradient(w.x, w.y, w.x, w.y + w.h);
    grad.addColorStop(0, '#4f6d8a');
    grad.addColorStop(0.5, '#6485a3');
    grad.addColorStop(1, '#3b536b');
    ctx.fillStyle = grad;
    ctx.fillRect(w.x, w.y, w.w, w.h);
    // Glass mullions
    ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.fillRect(w.x + w.w * 0.5 - 2, w.y, 4, w.h);
    ctx.fillRect(w.x, w.y + w.h * 0.5 - 2, w.w, 4);

    // Matching dusk glowing pane in emissive map
    ectx.fillStyle = w.lit;
    ectx.fillRect(w.x + 2, w.y + 2, w.w - 4, w.h - 4);
    ectx.fillStyle = '#18181b';
    ectx.fillRect(w.x + w.w * 0.5 - 3, w.y, 6, w.h);
    ectx.fillRect(w.x, w.y + w.h * 0.5 - 3, w.w, 6);
  }

  facadeCache = {
    map: finalizeTexture(c, 1, 1, true),
    emissiveMap: finalizeTexture(ec, 1, 1, true),
  };
  return facadeCache;
}

export function getRoofTexture(): THREE.CanvasTexture {
  if (roofCache) return roofCache;
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#a8a298';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 420; i++) {
    const x = (i * 53) % size;
    const y = (i * 97) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, y, 3, 3);
  }

  ctx.strokeStyle = 'rgba(65, 62, 58, 0.2)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 0);
  ctx.lineTo(size * 0.5, size);
  ctx.moveTo(0, size * 0.5);
  ctx.lineTo(size, size * 0.5);
  ctx.stroke();

  roofCache = finalizeTexture(c, 1, 1, true);
  return roofCache;
}

export function getAsphaltRoadTexture(): THREE.CanvasTexture {
  if (asphaltCache) return asphaltCache;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);

  ctx.fillStyle = '#3f454f';
  ctx.fillRect(0, 0, size, size);

  // Subtle asphalt aggregate noise
  for (let i = 0; i < 1600; i++) {
    const x = (i * 73) % size;
    const y = (i * 149) % size;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle curb edges along u=0 and u=1
  ctx.fillStyle = '#b4b8bf';
  ctx.fillRect(0, 0, 8, size);
  ctx.fillRect(size - 8, 0, 8, size);

  // Dashed center lane marking
  ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
  ctx.fillRect(size * 0.5 - 4, 24, 8, 86);
  ctx.fillRect(size * 0.5 - 4, 152, 8, 86);

  asphaltCache = finalizeTexture(c, 1, 1, true);
  return asphaltCache;
}

export function getWalkwayTileTexture(): THREE.CanvasTexture {
  if (walkwayCache) return walkwayCache;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);

  ctx.fillStyle = '#bdb3a4';
  ctx.fillRect(0, 0, size, size);

  const tile = 32;
  for (let row = 0; row < size / tile; row++) {
    const offset = row % 2 === 0 ? 0 : tile * 0.5;
    for (let col = -1; col <= size / tile; col++) {
      const shade = ((row * 7 + col * 13) & 3) * 4;
      ctx.fillStyle = `rgb(${184 + shade}, ${174 + shade}, ${158 + shade})`;
      ctx.fillRect(col * tile + offset + 1, row * tile + 1, tile - 2, tile - 2);
    }
  }

  // Subtle walkway border stripes
  ctx.fillStyle = '#9a8f7f';
  ctx.fillRect(0, 0, 6, size);
  ctx.fillRect(size - 6, 0, 6, size);

  walkwayCache = finalizeTexture(c, 1, 1, true);
  return walkwayCache;
}

export function getGrassTexture(): THREE.CanvasTexture {
  if (grassCache) return grassCache;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);

  ctx.fillStyle = '#5c7c4a';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1200; i++) {
    const x = (i * 41) % size;
    const y = (i * 89) % size;
    ctx.fillStyle =
      i % 4 === 0
        ? 'rgba(134, 173, 97, 0.28)'
        : i % 3 === 0
          ? 'rgba(63, 94, 48, 0.25)'
          : 'rgba(98, 133, 72, 0.22)';
    ctx.fillRect(x, y, 4, 8);
  }

  // Soft lawn mowing stripe feel
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.fillRect(0, 0, size * 0.5, size);

  grassCache = finalizeTexture(c, 1, 1, true);
  return grassCache;
}

export function getParkingTexture(): THREE.CanvasTexture {
  if (parkingCache) return parkingCache;
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#4e545d';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 360; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect((i * 37) % size, (i * 61) % size, 2, 2);
  }
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.lineTo(size, 4);
  ctx.moveTo(64, 4);
  ctx.lineTo(64, 80);
  ctx.stroke();

  parkingCache = finalizeTexture(c, 1, 1, true);
  return parkingCache;
}
