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
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Deterministic PRNG for noise grain without flickering */
function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface BuildingFacadeTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

let sandstoneCache: PbrTextureSet | null = null;
let terracottaCache: PbrTextureSet | null = null;
let roofPbrCache: PbrTextureSet | null = null;
let mainGateSignCache: THREE.CanvasTexture | null = null;
let facadeCache: BuildingFacadeTextures | null = null;
let roofCache: THREE.CanvasTexture | null = null;
let asphaltCache: THREE.CanvasTexture | null = null;
let walkwayCache: THREE.CanvasTexture | null = null;
let grassCache: THREE.CanvasTexture | null = null;
let parkingCache: THREE.CanvasTexture | null = null;

/**
 * 512x512 Warm Islamabad Sandstone / Architectural Concrete PBR texture set.
 */
export function getSandstoneConcretePBR(): PbrTextureSet {
  if (sandstoneCache) return sandstoneCache;
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(104729);

  // Base warm off-white sandstone concrete
  actx.fillStyle = '#ddd4c6';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#909090';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#dadada'; // ~0.85 roughness
  rctx.fillRect(0, 0, size, size);

  // Subtle architectural panel grid (4 cols x 4 rows per 4.2m x 3.2m repeat)
  const cols = 4;
  const rows = 4;
  const pw = size / cols;
  const ph = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tone = Math.round((rand() - 0.5) * 10);
      actx.fillStyle = `rgb(${220 + tone}, ${210 + tone}, ${195 + tone})`;
      actx.fillRect(c * pw + 2, r * ph + 2, pw - 4, ph - 4);
      const rough = Math.round(205 + rand() * 32);
      rctx.fillStyle = `rgb(${rough},${rough},${rough})`;
      rctx.fillRect(c * pw + 2, r * ph + 2, pw - 4, ph - 4);
    }
  }

  // Organic concrete micro-grain & subtle weather streaks
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const d = rand();
    actx.fillStyle =
      d > 0.5 ? `rgba(255,252,245,${0.03 + rand() * 0.05})` : `rgba(105,92,76,${0.03 + rand() * 0.06})`;
    const sz = d > 0.85 ? 3 : 2;
    actx.fillRect(x, y, sz, sz);
    const bv = d > 0.5 ? 160 : 122;
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.28)`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Crisp recessed panel expansion joints
  for (let r = 0; r < rows; r++) {
    const y = r * ph;
    actx.fillStyle = 'rgba(108,96,80,0.28)';
    actx.fillRect(0, y, size, 3);
    bctx.fillStyle = '#404040';
    bctx.fillRect(0, y, size, 3);
    rctx.fillStyle = '#f2f2f2';
    rctx.fillRect(0, y, size, 3);
    // Subtle drip highlight below joint
    actx.fillStyle = 'rgba(255,250,240,0.16)';
    actx.fillRect(0, y + 3, size, 2);
  }
  for (let c = 0; c < cols; c++) {
    const x = c * pw;
    actx.fillStyle = 'rgba(108,96,80,0.16)';
    actx.fillRect(x, 0, 2, size);
    bctx.fillStyle = '#555555';
    bctx.fillRect(x, 0, 2, size);
  }

  // Subtle floor ledge band near bottom
  actx.fillStyle = 'rgba(92,80,68,0.14)';
  actx.fillRect(0, size - 24, size, 24);
  actx.fillStyle = 'rgba(255,252,246,0.2)';
  actx.fillRect(0, size - 26, size, 3);

  sandstoneCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return sandstoneCache;
}

/**
 * 512x512 Exposed COMSATS Terracotta Red-Brown Brick PBR texture set.
 */
export function getTerracottaBrickPBR(): PbrTextureSet {
  if (terracottaCache) return terracottaCache;
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(88217);

  // Recessed warm grey mortar base
  actx.fillStyle = '#a89f92';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#383838';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#f0f0f0';
  rctx.fillRect(0, 0, size, size);

  const brickH = 16;
  const brickW = 42;
  const mortar = 2.5;
  const rows = Math.ceil(size / brickH);

  for (let r = 0; r < rows; r++) {
    const y = r * brickH;
    const offset = r % 2 === 0 ? 0 : brickW * 0.5;
    for (let x = -brickW; x < size + brickW; x += brickW) {
      const bx = x + offset;
      const v = rand();
      const red = Math.round(148 + v * 34 - (rand() * 14));
      const grn = Math.round(80 + v * 20 - (rand() * 10));
      const blu = Math.round(62 + v * 16 - (rand() * 8));
      actx.fillStyle = `rgb(${red},${grn},${blu})`;
      actx.fillRect(bx + mortar * 0.5, y + mortar * 0.5, brickW - mortar, brickH - mortar);

      const bv = Math.round(165 + v * 45);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(bx + mortar * 0.5, y + mortar * 0.5, brickW - mortar, brickH - mortar);

      const rv = Math.round(196 + rand() * 36);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(bx + mortar * 0.5, y + mortar * 0.5, brickW - mortar, brickH - mortar);
    }
  }

  // Fine brick kiln grain
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    actx.fillStyle = rand() > 0.5 ? 'rgba(60,24,18,0.08)' : 'rgba(240,200,175,0.07)';
    actx.fillRect(x, y, 2, 2);
  }

  terracottaCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return terracottaCache;
}

/**
 * 512x512 Weathered Concrete Roof Membrane PBR texture set.
 */
export function getRoofMembranePBR(): PbrTextureSet {
  if (roofPbrCache) return roofPbrCache;
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(51439);

  actx.fillStyle = '#9c978f';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#e5e5e5';
  rctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 7000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const d = rand();
    actx.fillStyle = d > 0.5 ? 'rgba(235,230,222,0.06)' : 'rgba(55,52,48,0.07)';
    actx.fillRect(x, y, 3, 3);
    const bv = d > 0.5 ? 150 : 105;
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Tar expansion joints
  const step = 128;
  for (let k = 0; k < size; k += step) {
    actx.fillStyle = 'rgba(52,50,48,0.34)';
    actx.fillRect(0, k, size, 3);
    actx.fillRect(k, 0, 3, size);
    bctx.fillStyle = '#3c3c3c';
    bctx.fillRect(0, k, size, 3);
    bctx.fillRect(k, 0, 3, size);
    rctx.fillStyle = '#c8c8c8';
    rctx.fillRect(0, k, size, 3);
    rctx.fillRect(k, 0, 3, size);
  }

  roofPbrCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return roofPbrCache;
}

/**
 * Crisp 1024x256 dark granite/slate frieze texture for the COMSATS Main Gate arch.
 */
export function getMainGateSignTexture(): THREE.CanvasTexture {
  if (mainGateSignCache) return mainGateSignCache;
  const w = 1024;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);

  // Rich architectural dark slate/granite backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#1e2833');
  bg.addColorStop(0.5, '#16202a');
  bg.addColorStop(1, '#101820');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed stone horizontal texture
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect((i * 79) % w, (i * 43) % h, 42, 2);
  }

  // Brushed architectural gold trim lines
  ctx.fillStyle = '#c8a55b';
  ctx.fillRect(28, 22, w - 56, 5);
  ctx.fillRect(28, h - 27, w - 56, 5);
  ctx.fillStyle = 'rgba(200,165,91,0.35)';
  ctx.fillRect(28, 32, w - 56, 2);
  ctx.fillRect(28, h - 34, w - 56, 2);

  // Minimalist geometric crest emblems on left & right
  const drawEmblem = (cx: number, cy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#d4b36a';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#d4b36a';
    ctx.font = '700 18px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CUI', 0, 1);
    ctx.restore();
  };
  drawEmblem(96, h * 0.5);
  drawEmblem(w - 96, h * 0.5);

  // Crisp gold-cream serif lettering
  ctx.fillStyle = '#f5eedc';
  ctx.font = '700 44px "Georgia", "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 2;
  ctx.fillText('COMSATS UNIVERSITY', w * 0.5, h * 0.39);

  ctx.fillStyle = '#d9be7c';
  ctx.font = '600 30px "Inter", "Segoe UI", Arial, sans-serif';
  ctx.fillText('ISLAMABAD', w * 0.5, h * 0.67);

  ctx.shadowColor = 'transparent';
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  mainGateSignCache = tex;
  return tex;
}

/**
 * Legacy helper kept for backward compatibility (e.g., indoor props).
 */
export function getBuildingFacadeTextures(): BuildingFacadeTextures {
  if (facadeCache) return facadeCache;
  const pbr = getSandstoneConcretePBR();
  const [ec, ectx] = makeCanvas(256, 256);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 256, 256);
  facadeCache = {
    map: pbr.map,
    emissiveMap: finalizeTexture(ec, 1, 1, true),
  };
  return facadeCache;
}

export function getRoofTexture(): THREE.CanvasTexture {
  if (roofCache) return roofCache;
  roofCache = getRoofMembranePBR().map;
  return roofCache;
}

export function getAsphaltRoadTexture(): THREE.CanvasTexture {
  if (asphaltCache) return asphaltCache;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#3d424a';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect((i * 73) % size, (i * 149) % size, 2, 2);
  }
  ctx.fillStyle = '#a8aeb6';
  ctx.fillRect(0, 0, 8, size);
  ctx.fillRect(size - 8, 0, 8, size);
  ctx.fillStyle = 'rgba(232, 236, 240, 0.58)';
  ctx.fillRect(size * 0.5 - 3, 24, 6, 84);
  ctx.fillRect(size * 0.5 - 3, 152, 6, 84);
  asphaltCache = finalizeTexture(c, 1, 1, true);
  return asphaltCache;
}

export function getWalkwayTileTexture(): THREE.CanvasTexture {
  if (walkwayCache) return walkwayCache;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#b4aa9c';
  ctx.fillRect(0, 0, size, size);
  const tile = 32;
  for (let row = 0; row < size / tile; row++) {
    const offset = row % 2 === 0 ? 0 : tile * 0.5;
    for (let col = -1; col <= size / tile; col++) {
      const shade = ((row * 7 + col * 13) & 3) * 3;
      ctx.fillStyle = `rgb(${176 + shade}, ${166 + shade}, ${152 + shade})`;
      ctx.fillRect(col * tile + offset + 1, row * tile + 1, tile - 2, tile - 2);
    }
  }
  walkwayCache = finalizeTexture(c, 1, 1, true);
  return walkwayCache;
}

export function getGrassTexture(): THREE.CanvasTexture {
  if (grassCache) return grassCache;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#4e6340';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle =
      i % 4 === 0
        ? 'rgba(104, 128, 78, 0.22)'
        : i % 3 === 0
          ? 'rgba(54, 72, 42, 0.24)'
          : 'rgba(84, 106, 62, 0.18)';
    ctx.fillRect((i * 41) % size, (i * 89) % size, 4, 8);
  }
  grassCache = finalizeTexture(c, 1, 1, true);
  return grassCache;
}

export function getParkingTexture(): THREE.CanvasTexture {
  if (parkingCache) return parkingCache;
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#464b53';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 360; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect((i * 37) % size, (i * 61) % size, 2, 2);
  }
  parkingCache = finalizeTexture(c, 1, 1, true);
  return parkingCache;
}
