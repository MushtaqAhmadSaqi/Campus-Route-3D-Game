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

// ---------------------------------------------------------------------------
// High-resolution daytime Islamabad PBR & alpha-cutout foliage texture suite
// ---------------------------------------------------------------------------

let sunlitLawnCache: PbrTextureSet | null = null;
let tuffTileCache: PbrTextureSet | null = null;
let sunlitAsphaltCache: PbrTextureSet | null = null;
let bwCurbCache: PbrTextureSet | null = null;
let parkingPadCache: PbrTextureSet | null = null;
let comsatsTerracottaCache: PbrTextureSet | null = null;
let comsatsAcademicCache: PbrTextureSet | null = null;
let comsatsUtilityCache: PbrTextureSet | null = null;
let stoneRetainingCache: PbrTextureSet | null = null;
let boxHedgeCache: PbrTextureSet | null = null;
let palmBarkCache: THREE.CanvasTexture | null = null;
let palmFrondCache: THREE.CanvasTexture | null = null;
let dryPalmFrondCache: THREE.CanvasTexture | null = null;
let broadleafBranchCache: THREE.CanvasTexture | null = null;
let treeBarkCache: THREE.CanvasTexture | null = null;
let bushClusterCache: THREE.CanvasTexture | null = null;

function finalizeClampTexture(
  canvas: HTMLCanvasElement,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 512x512 Bright sunlit Islamabad meadow lawn PBR set (clean natural greens,
 * dense fine blade strokes, zero dark blotches or baked satellite shadows).
 */
export function getSunlitLawnPBR(): PbrTextureSet {
  if (sunlitLawnCache) return sunlitLawnCache;
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(44107);

  actx.fillStyle = '#6ea647';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#eaeaea'; // ~0.92 matte grass
  rctx.fillRect(0, 0, size, size);

  // Seamless soft tonal patches (tile-safe via 3x3 wrap draw)
  for (let i = 0; i < 60; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 32 + rand() * 56;
    const bright = rand() > 0.45;
    const col = bright ? 'rgba(130, 186, 86, 0.16)' : 'rgba(86, 138, 52, 0.14)';
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx + rad < 0 || cx - rad > size || cy + rad < 0 || cy - rad > size) continue;
        const g = actx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(110,166,71,0)');
        actx.fillStyle = g;
        actx.beginPath();
        actx.arc(cx, cy, rad, 0, Math.PI * 2);
        actx.fill();
      }
    }
  }

  // Dense multi-directional fine grass blades
  const palette = ['#5f943c', '#6ea647', '#7db553', '#88bf5d', '#6a9e42', '#95c465'];
  for (let i = 0; i < 18000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const angle = rand() * Math.PI * 2;
    const len = 4 + rand() * 7;
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;
    actx.strokeStyle = palette[Math.floor(rand() * palette.length)];
    actx.globalAlpha = 0.35 + rand() * 0.4;
    actx.lineWidth = 1 + rand() * 1.1;
    actx.beginPath();
    actx.moveTo(x, y);
    actx.lineTo(ex, ey);
    actx.stroke();

    if (i % 2 === 0) {
      const bv = rand() > 0.5 ? 168 : 102;
      bctx.strokeStyle = `rgb(${bv},${bv},${bv})`;
      bctx.globalAlpha = 0.32;
      bctx.lineWidth = 1.2;
      bctx.beginPath();
      bctx.moveTo(x, y);
      bctx.lineTo(ex, ey);
      bctx.stroke();
    }
  }
  actx.globalAlpha = 1;
  bctx.globalAlpha = 1;

  // Occasional warm sunlit dry tip / clover fleck
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    actx.fillStyle = rand() > 0.35 ? 'rgba(176, 206, 108, 0.32)' : 'rgba(210, 224, 152, 0.28)';
    actx.fillRect(x, y, 2, 2);
    const rv = Math.round(220 + rand() * 28);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(x, y, 4, 4);
  }

  sunlitLawnCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return sunlitLawnCache;
}

/**
 * 512x512 Authentic Pakistani interlocking tuff-tile pavers PBR set:
 * warm terracotta/salmon-pink alternating with cream sandstone in a crisp
 * interlocking pattern with light-grey sand grout lines.
 */
export function getTuffTilePaverPBR(): PbrTextureSet {
  if (tuffTileCache) return tuffTileCache;
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(71923);

  // Clean sand grout background
  actx.fillStyle = '#c8bfb0';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#383838';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#f2f2f2';
  rctx.fillRect(0, 0, size, size);

  const cols = 8;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;
  const gap = 3;

  const drawInterlockTile = (
    ctx: CanvasRenderingContext2D,
    tx: number,
    ty: number,
    w: number,
    h: number,
    zigAmp: number
  ) => {
    const x0 = tx + gap * 0.5;
    const x1 = tx + w - gap * 0.5;
    const y0 = ty + gap * 0.5;
    const y1 = ty + h - gap * 0.5;
    const midY = (y0 + y1) * 0.5;
    const q1X = x0 + (x1 - x0) * 0.25;
    const midX = (x0 + x1) * 0.5;
    const q3X = x0 + (x1 - x0) * 0.75;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(q1X, y0 + zigAmp);
    ctx.lineTo(midX, y0);
    ctx.lineTo(q3X, y0 + zigAmp);
    ctx.lineTo(x1, y0);
    ctx.lineTo(x1 + zigAmp * 0.85, midY);
    ctx.lineTo(x1, y1);
    ctx.lineTo(q3X, y1 + zigAmp);
    ctx.lineTo(midX, y1);
    ctx.lineTo(q1X, y1 + zigAmp);
    ctx.lineTo(x0, y1);
    ctx.lineTo(x0 + zigAmp * 0.85, midY);
    ctx.closePath();
  };

  for (let r = -1; r <= rows; r++) {
    const stagger = (r & 1) === 0 ? 0 : cw * 0.5;
    for (let c = -1; c <= cols; c++) {
      const tx = c * cw + stagger;
      const ty = r * ch;
      const patternIdx = (Math.abs(r * 3 + c * 2) % 4);
      const isCream = patternIdx === 0 || (r + c) % 3 === 0;
      const j = (rand() - 0.5) * 14;
      let fill: string;
      let bevelLight: string;
      if (isCream) {
        fill = `rgb(${Math.round(230 + j)}, ${Math.round(213 + j)}, ${Math.round(191 + j)})`;
        bevelLight = 'rgba(255,250,242,0.34)';
      } else {
        const pick = rand();
        if (pick < 0.33) {
          fill = `rgb(${Math.round(212 + j)}, ${Math.round(131 + j * 0.6)}, ${Math.round(105 + j * 0.5)})`;
        } else if (pick < 0.66) {
          fill = `rgb(${Math.round(199 + j)}, ${Math.round(115 + j * 0.6)}, ${Math.round(90 + j * 0.5)})`;
        } else {
          fill = `rgb(${Math.round(222 + j)}, ${Math.round(146 + j * 0.6)}, ${Math.round(120 + j * 0.5)})`;
        }
        bevelLight = 'rgba(255,222,205,0.28)';
      }

      drawInterlockTile(actx, tx, ty, cw, ch, 4.5);
      actx.fillStyle = fill;
      actx.fill();
      actx.strokeStyle = bevelLight;
      actx.lineWidth = 1.6;
      actx.stroke();

      drawInterlockTile(bctx, tx, ty, cw, ch, 4.5);
      const bv = Math.round(188 + (rand() - 0.5) * 28);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fill();

      drawInterlockTile(rctx, tx, ty, cw, ch, 4.5);
      const rv = Math.round(202 + rand() * 34); // ~0.79-0.92 matte concrete tile
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fill();
    }
  }

  // Subtle concrete paver mineral micro-grain
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const bright = rand() > 0.5;
    actx.fillStyle = bright ? 'rgba(255,248,240,0.09)' : 'rgba(72,54,44,0.08)';
    actx.fillRect(x, y, 2, 2);
  }

  tuffTileCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return tuffTileCache;
}

/**
 * 512x512 Bright daytime campus asphalt PBR texture set.
 */
export function getSunlitAsphaltPBR(): PbrTextureSet {
  if (sunlitAsphaltCache) return sunlitAsphaltCache;
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(29311);

  actx.fillStyle = '#575c63';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#dadada';
  rctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 14000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const d = rand();
    if (d > 0.6) {
      actx.fillStyle = 'rgba(220,226,232,0.09)';
    } else if (d > 0.25) {
      actx.fillStyle = 'rgba(32,36,42,0.12)';
    } else {
      actx.fillStyle = 'rgba(130,136,144,0.08)';
    }
    actx.fillRect(x, y, 2, 2);
    const bv = d > 0.5 ? 162 : 104;
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Subtle crisp off-white painted road edge lines
  actx.fillStyle = 'rgba(242, 240, 234, 0.72)';
  actx.fillRect(10, 0, 10, size);
  actx.fillRect(size - 20, 0, 10, size);

  // Subtle center dashed divider
  actx.fillStyle = 'rgba(240, 238, 228, 0.42)';
  actx.fillRect(size * 0.5 - 4, 32, 8, 128);
  actx.fillRect(size * 0.5 - 4, 288, 8, 128);

  sunlitAsphaltCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return sunlitAsphaltCache;
}

/**
 * 512x128 Iconic Islamabad alternating black-and-white painted concrete curbs.
 * U = 1 tile spans 2.0m => 1.0m black block (#1f2329) + 1.0m crisp white block (#f4f2ec).
 */
export function getBlackWhiteCurbPBR(): PbrTextureSet {
  if (bwCurbCache) return bwCurbCache;
  const w = 512;
  const h = 128;
  const [ac, actx] = makeCanvas(w, h);
  const [bc, bctx] = makeCanvas(w, h);
  const [rc, rctx] = makeCanvas(w, h);
  const rand = seededRand(55021);

  // Left half black, right half white
  actx.fillStyle = '#1f2329';
  actx.fillRect(0, 0, w * 0.5, h);
  actx.fillStyle = '#f4f2ec';
  actx.fillRect(w * 0.5, 0, w * 0.5, h);

  bctx.fillStyle = '#9a9a9a';
  bctx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(0, 0, w, h);

  // Mortar joint lines between painted blocks
  const joints = [0, w * 0.5 - 2, w - 2];
  for (const jx of joints) {
    actx.fillStyle = 'rgba(70,66,60,0.45)';
    actx.fillRect(jx, 0, 4, h);
    bctx.fillStyle = '#383838';
    bctx.fillRect(jx, 0, 4, h);
  }

  // Subtle weathered concrete grain & lower road-splash darkening
  const bottomGrad = actx.createLinearGradient(0, h * 0.72, 0, h);
  bottomGrad.addColorStop(0, 'rgba(0,0,0,0)');
  bottomGrad.addColorStop(1, 'rgba(40,38,34,0.22)');
  actx.fillStyle = bottomGrad;
  actx.fillRect(0, 0, w, h);

  for (let i = 0; i < 1600; i++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    actx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    actx.fillRect(x, y, 2, 2);
  }

  bwCurbCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return bwCurbCache;
}

/**
 * 512x512 Bright sunlit concrete/asphalt surface for OSM parking lots.
 */
export function getParkingPadPBR(): PbrTextureSet {
  if (parkingPadCache) return parkingPadCache;
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(81409);

  actx.fillStyle = '#7e848c';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#dfdfdf';
  rctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 9000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    actx.fillStyle = rand() > 0.5 ? 'rgba(240,242,245,0.08)' : 'rgba(42,46,52,0.08)';
    actx.fillRect(x, y, 2, 2);
  }

  // Expansion joints & faint parking bay lines
  for (let k = 0; k < size; k += 128) {
    actx.fillStyle = 'rgba(56,60,66,0.28)';
    actx.fillRect(k, 0, 2, size);
    actx.fillRect(0, k, size, 2);
    bctx.fillStyle = '#4a4a4a';
    bctx.fillRect(k, 0, 2, size);
    bctx.fillRect(0, k, size, 2);
  }

  parkingPadCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return parkingPadCache;
}

/**
 * Shared builder for warm sunlit COMSATS brick/sandstone facades with crisp
 * dark recessed reflective windows, pixel-aligned bump & roughness maps.
 * Designed for the GLB's 11.5m/UV scale (~3 floors x 4 bays per tile).
 */
function buildComsatsFacadeSet(
  seed: number,
  style: 'terracotta' | 'academic' | 'utility'
): PbrTextureSet {
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(seed);

  // Base wall color
  if (style === 'terracotta') {
    actx.fillStyle = '#d88560';
  } else if (style === 'academic') {
    actx.fillStyle = '#e4b995';
  } else {
    actx.fillStyle = '#e3ccb0';
  }
  actx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#b4b4b4';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#dcdcdc'; // matte masonry (~0.86)
  rctx.fillRect(0, 0, size, size);

  // Brick courses for terracotta & academic accent bands
  const drawBrickRegion = (yStart: number, yEnd: number, baseR: number, baseG: number, baseB: number) => {
    const bh = 12;
    const bw = 32;
    actx.fillStyle = '#dfd0be'; // warm mortar
    actx.fillRect(0, yStart, size, yEnd - yStart);
    for (let y = yStart; y < yEnd; y += bh) {
      const row = Math.floor(y / bh);
      const off = (row & 1) * (bw * 0.5);
      for (let x = -bw; x < size + bw; x += bw) {
        const v = (rand() - 0.5) * 20;
        actx.fillStyle = `rgb(${Math.round(baseR + v)}, ${Math.round(baseG + v * 0.65)}, ${Math.round(baseB + v * 0.55)})`;
        actx.fillRect(x + off + 1, y + 1, bw - 2, bh - 2);
        const bv = Math.round(168 + (rand() - 0.5) * 32);
        bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bctx.fillRect(x + off + 1, y + 1, bw - 2, bh - 2);
      }
    }
  };

  if (style === 'terracotta') {
    drawBrickRegion(0, size, 212, 126, 88);
  } else if (style === 'academic') {
    drawBrickRegion(0, size, 224, 178, 138);
  } else {
    // Subtle plaster grain on utility buildings
    for (let i = 0; i < 4500; i++) {
      const x = Math.floor(rand() * size);
      const y = Math.floor(rand() * size);
      actx.fillStyle = rand() > 0.5 ? 'rgba(255,250,242,0.08)' : 'rgba(130,104,78,0.07)';
      actx.fillRect(x, y, 3, 2);
    }
  }

  const floors = 3;
  const cols = style === 'utility' ? 3 : 4;
  const fh = size / floors;
  const cw = size / cols;

  for (let f = 0; f < floors; f++) {
    const fy = f * fh;

    // Warm cream sandstone horizontal slab / floor band
    const bandColor = style === 'terracotta' ? '#f0e2cb' : '#f4ead8';
    actx.fillStyle = bandColor;
    actx.fillRect(0, fy, size, 16);
    actx.fillStyle = 'rgba(110, 82, 58, 0.28)';
    actx.fillRect(0, fy + 16, size, 3);
    bctx.fillStyle = '#d4d4d4';
    bctx.fillRect(0, fy, size, 16);

    // Subtle terracotta accent belt below windows on academic blocks
    if (style === 'academic') {
      drawBrickRegion(fy + fh - 38, fy + fh, 208, 128, 92);
    } else if (style === 'utility') {
      actx.fillStyle = '#cc8a66';
      actx.fillRect(0, fy + fh - 22, size, 22);
    }

    for (let c = 0; c < cols; c++) {
      const cx = c * cw;

      // Vertical architectural pier
      actx.fillStyle = style === 'terracotta' ? '#e8d7c0' : '#f2e6d3';
      actx.fillRect(cx, fy + 16, 12, fh - 16);
      bctx.fillStyle = '#cccccc';
      bctx.fillRect(cx, fy + 16, 12, fh - 16);

      // Recessed window opening coordinates
      const wx = cx + (style === 'academic' ? 18 : 22);
      const ww = cw - (style === 'academic' ? 28 : 36);
      const wy = fy + (style === 'utility' ? 40 : 34);
      const wh = fh - (style === 'utility' ? 76 : 82);

      // Outer cream window surround / reveal
      actx.fillStyle = '#f5ede0';
      actx.fillRect(wx - 4, wy - 5, ww + 8, wh + 10);

      // Deep lintel & sill shadow inside reveal
      actx.fillStyle = 'rgba(26, 20, 16, 0.55)';
      actx.fillRect(wx, wy, ww, 8);

      // Crisp dark reflective architectural window glass
      const winGrad = actx.createLinearGradient(wx, wy, wx + ww, wy + wh);
      const warmTint = rand() > 0.72;
      winGrad.addColorStop(0, '#162536');
      winGrad.addColorStop(0.45, warmTint ? '#25394f' : '#1f364e');
      winGrad.addColorStop(1, '#12202e');
      actx.fillStyle = winGrad;
      actx.fillRect(wx, wy + 5, ww, wh - 5);

      // Diagonal subtle sky reflection streak across glass
      actx.fillStyle = 'rgba(165, 212, 248, 0.14)';
      actx.beginPath();
      actx.moveTo(wx + ww * 0.12, wy + 5);
      actx.lineTo(wx + ww * 0.42, wy + 5);
      actx.lineTo(wx + ww * 0.18, wy + wh);
      actx.lineTo(wx + 4, wy + wh);
      actx.closePath();
      actx.fill();

      // Slim dark bronze/aluminum window mullions
      actx.fillStyle = '#2d343d';
      actx.fillRect(wx, wy + 5, ww, 3);
      actx.fillRect(wx, wy + wh - 3, ww, 3);
      actx.fillRect(wx, wy + 5, 3, wh - 5);
      actx.fillRect(wx + ww - 3, wy + 5, 3, wh - 5);
      actx.fillRect(wx + ww * 0.5 - 1.5, wy + 5, 3, wh - 5);
      actx.fillRect(wx, wy + wh * 0.42, ww, 2.5);

      // Projecting cream sandstone window sill
      actx.fillStyle = '#f6efe3';
      actx.fillRect(wx - 5, wy + wh + 2, ww + 10, 6);
      actx.fillStyle = 'rgba(92, 66, 46, 0.35)';
      actx.fillRect(wx - 4, wy + wh + 8, ww + 8, 3);

      // Pixel-aligned bump map: deeply recessed glass
      bctx.fillStyle = '#262626';
      bctx.fillRect(wx, wy, ww, wh);
      bctx.fillStyle = '#f0f0f0';
      bctx.fillRect(wx - 5, wy + wh + 2, ww + 10, 6);

      // Pixel-aligned roughness map: smooth reflective glass (~0.15)
      rctx.fillStyle = '#262626';
      rctx.fillRect(wx, wy + 5, ww, wh - 5);
    }
  }

  return {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
}

export function getComsatsTerracottaFacadePBR(): PbrTextureSet {
  if (!comsatsTerracottaCache) {
    comsatsTerracottaCache = buildComsatsFacadeSet(90127, 'terracotta');
  }
  return comsatsTerracottaCache;
}

export function getComsatsAcademicFacadePBR(): PbrTextureSet {
  if (!comsatsAcademicCache) {
    comsatsAcademicCache = buildComsatsFacadeSet(33649, 'academic');
  }
  return comsatsAcademicCache;
}

export function getComsatsUtilityFacadePBR(): PbrTextureSet {
  if (!comsatsUtilityCache) {
    comsatsUtilityCache = buildComsatsFacadeSet(73155, 'utility');
  }
  return comsatsUtilityCache;
}

/**
 * 512x512 Warm dressed Islamabad Margalla stone retaining wall PBR set.
 */
export function getStoneRetainingWallPBR(): PbrTextureSet {
  if (stoneRetainingCache) return stoneRetainingCache;
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(61903);

  actx.fillStyle = '#9a8e7c';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#363636';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#eaeaea';
  rctx.fillRect(0, 0, size, size);

  const rows = 8;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    let x = (r % 2 === 0 ? 0 : -44);
    while (x < size) {
      const bw = 64 + Math.floor(rand() * 48);
      const tone = (rand() - 0.5) * 26;
      actx.fillStyle = `rgb(${Math.round(202 + tone)}, ${Math.round(189 + tone)}, ${Math.round(166 + tone)})`;
      actx.fillRect(x + 2, y + 2, bw - 4, rh - 4);
      actx.strokeStyle = 'rgba(255,248,236,0.22)';
      actx.lineWidth = 1.5;
      actx.strokeRect(x + 2.5, y + 2.5, bw - 5, rh - 5);

      const bv = Math.round(170 + (rand() - 0.5) * 40);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x + 2, y + 2, bw - 4, rh - 4);

      const rv = Math.round(215 + rand() * 30);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(x + 2, y + 2, bw - 4, rh - 4);
      x += bw;
    }
  }

  for (let i = 0; i < 4500; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    actx.fillStyle = rand() > 0.5 ? 'rgba(255,250,238,0.08)' : 'rgba(62,54,44,0.08)';
    actx.fillRect(x, y, 2, 2);
  }

  stoneRetainingCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return stoneRetainingCache;
}

/**
 * 256x512 Ringed brown Islamabad fan-palm trunk bark texture.
 */
export function getPalmBarkTexture(): THREE.CanvasTexture {
  if (palmBarkCache) return palmBarkCache;
  const w = 256;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(19307);

  ctx.fillStyle = '#7a5a42';
  ctx.fillRect(0, 0, w, h);

  // Horizontal frond-scar rings
  const ringStep = 18;
  for (let y = 0; y < h; y += ringStep) {
    const v = (rand() - 0.5) * 20;
    ctx.fillStyle = `rgb(${Math.round(118 + v)}, ${Math.round(88 + v * 0.7)}, ${Math.round(64 + v * 0.5)})`;
    ctx.fillRect(0, y, w, ringStep - 3);
    // Soft natural scar ridge
    ctx.fillStyle = 'rgba(66, 46, 32, 0.42)';
    ctx.fillRect(0, y + ringStep - 4, w, 4);
    // Subtle sunlit upper rim
    ctx.fillStyle = 'rgba(196, 166, 134, 0.22)';
    ctx.fillRect(0, y, w, 2);
  }

  // Fibrous vertical bark texture
  for (let i = 0; i < 2400; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(64,44,30,0.28)' : 'rgba(168,136,102,0.2)';
    ctx.fillRect(x, y, 2, 7 + rand() * 10);
  }

  palmBarkCache = finalizeTexture(c, 1, 2, true);
  return palmBarkCache;
}

/**
 * 512x512 High-resolution alpha-cutout Islamabad Fan-Palm Frond texture.
 * Radiates 26 serrated pleated leaflet fingers from the bottom-center petiole.
 */
export function getPalmFrondAlphaTexture(): THREE.CanvasTexture {
  if (palmFrondCache) return palmFrondCache;
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const rand = seededRand(40519);

  ctx.clearRect(0, 0, size, size);
  const ox = size * 0.5;
  const oy = size * 0.90;

  // Draw short petiole stem base
  ctx.strokeStyle = '#6c7c32';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ox, size);
  ctx.lineTo(ox, oy - 16);
  ctx.stroke();

  // Radiating pleated serrated fan-palm fingers
  const leaflets = 27;
  for (let i = 0; i < leaflets; i++) {
    const t = i / (leaflets - 1); // 0..1 across fan arc
    const spread = (t - 0.5) * 2; // -1..1
    const angle = -Math.PI * 0.5 + spread * 1.42;
    const archFactor = 1 - Math.abs(spread) * 0.24;
    const length = (355 + (rand() - 0.5) * 32) * archFactor;
    const halfBase = 10.5 - Math.abs(spread) * 2.5;

    const tipX = ox + Math.cos(angle) * length;
    const tipY = oy + Math.sin(angle) * length;
    const midX = ox + Math.cos(angle) * (length * 0.56);
    const midY = oy + Math.sin(angle) * (length * 0.56);
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);

    // Vibrant sunlit green to deep emerald palm pleats
    const pleat = i % 2 === 0;
    const grad = ctx.createLinearGradient(ox, oy, tipX, tipY);
    grad.addColorStop(0, pleat ? '#3e7a28' : '#2f6320');
    grad.addColorStop(0.55, pleat ? '#5ca336' : '#4a8b2e');
    grad.addColorStop(1, pleat ? '#7ec34a' : '#65ad3a');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(ox + nx * 3, oy + ny * 3);
    ctx.lineTo(midX + nx * halfBase, midY + ny * halfBase);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(midX - nx * halfBase, midY - ny * halfBase);
    ctx.lineTo(ox - nx * 3, oy - ny * 3);
    ctx.closePath();
    ctx.fill();

    // Central rib highlight along each blade
    ctx.strokeStyle = pleat ? 'rgba(192, 232, 128, 0.5)' : 'rgba(148, 200, 96, 0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
  }

  // Solid center fan heart joining leaflets cleanly
  const heartGrad = ctx.createRadialGradient(ox, oy - 35, 8, ox, oy - 25, 115);
  heartGrad.addColorStop(0, '#5a9c36');
  heartGrad.addColorStop(1, '#44822a');
  ctx.fillStyle = heartGrad;
  ctx.beginPath();
  ctx.ellipse(ox, oy - 26, 72, 48, 0, Math.PI, 0, false);
  ctx.fill();

  palmFrondCache = finalizeClampTexture(c, true);
  return palmFrondCache;
}

/**
 * 256x256 Alpha-cutout golden-tan hanging dry palm frond texture.
 */
export function getDryPalmFrondAlphaTexture(): THREE.CanvasTexture {
  if (dryPalmFrondCache) return dryPalmFrondCache;
  const size = 256;
  const [c, ctx] = makeCanvas(size, size);
  const rand = seededRand(83207);

  ctx.clearRect(0, 0, size, size);
  const ox = size * 0.5;
  const oy = size * 0.9;
  const leaflets = 17;

  for (let i = 0; i < leaflets; i++) {
    const spread = (i / (leaflets - 1) - 0.5) * 2;
    const angle = -Math.PI * 0.5 + spread * 1.15;
    const len = (178 + (rand() - 0.5) * 24) * (1 - Math.abs(spread) * 0.25);
    const tx = ox + Math.cos(angle) * len;
    const ty = oy + Math.sin(angle) * len;
    const mx = ox + Math.cos(angle) * (len * 0.5);
    const my = oy + Math.sin(angle) * (len * 0.5);
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    const grad = ctx.createLinearGradient(ox, oy, tx, ty);
    grad.addColorStop(0, '#8d6c3d');
    grad.addColorStop(0.6, '#b8965c');
    grad.addColorStop(1, '#c9aa70');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(mx + nx * 6.5, my + ny * 6.5);
    ctx.lineTo(tx, ty);
    ctx.lineTo(mx - nx * 6.5, my - ny * 6.5);
    ctx.closePath();
    ctx.fill();
  }

  dryPalmFrondCache = finalizeClampTexture(c, true);
  return dryPalmFrondCache;
}

/**
 * 512x512 High-resolution alpha-cutout broadleaf branch cluster texture.
 * Renders 85+ individual overlapping leaves on fine twigs with genuine air gaps
 * so sunlight filters through and casts crisp speckled shadows.
 */
export function getBroadleafBranchAlphaTexture(): THREE.CanvasTexture {
  if (broadleafBranchCache) return broadleafBranchCache;
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const rand = seededRand(62819);

  ctx.clearRect(0, 0, size, size);

  // Subtle branching woody twigs behind the leaves
  ctx.strokeStyle = '#574231';
  ctx.lineCap = 'round';
  const twigs: [number, number, number, number, number][] = [
    [256, 488, 256, 170, 8],
    [256, 360, 148, 215, 5],
    [256, 345, 372, 210, 5],
    [256, 265, 190, 128, 4],
    [256, 255, 326, 120, 4],
    [148, 215, 92, 168, 3],
    [372, 210, 424, 164, 3],
  ];
  for (const [x0, y0, x1, y1, lw] of twigs) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  const drawLeaf = (cx: number, cy: number, ang: number, rx: number, ry: number, tone: string, vein: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.quadraticCurveTo(0, -ry * 1.15, rx, 0);
    ctx.quadraticCurveTo(0, ry * 1.15, -rx, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = vein;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.78, 0);
    ctx.lineTo(rx * 0.75, 0);
    ctx.stroke();
    ctx.restore();
  };

  // Three overlapping passes (deep interior shadows -> mid foliage -> bright sunlit outer leaves)
  const layers = [
    { count: 32, tones: ['#2b5e22', '#356f28', '#3c7a2d'], vein: 'rgba(95,152,64,0.45)', rMin: 18, rMax: 30, spread: 145 },
    { count: 36, tones: ['#4a8f34', '#589e3c', '#61a841'], vein: 'rgba(132,196,86,0.45)', rMin: 16, rMax: 28, spread: 175 },
    { count: 28, tones: ['#6fb546', '#7ec44f', '#89cc56'], vein: 'rgba(182,226,120,0.42)', rMin: 14, rMax: 24, spread: 192 },
  ];

  const centerX = 256;
  const centerY = 238;
  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const a = rand() * Math.PI * 2;
      const dist = Math.pow(rand(), 0.72) * layer.spread;
      const lx = centerX + Math.cos(a) * dist * 1.06;
      const ly = centerY + Math.sin(a) * dist * 0.92;
      if (lx < 28 || lx > size - 28 || ly < 28 || ly > size - 52) continue;
      const rx = layer.rMin + rand() * (layer.rMax - layer.rMin);
      const ry = rx * (0.48 + rand() * 0.22);
      const leafAng = a + (rand() - 0.5) * 1.1;
      const tone = layer.tones[Math.floor(rand() * layer.tones.length)];
      drawLeaf(lx, ly, leafAng, rx, ry, tone, layer.vein);
    }
  }

  broadleafBranchCache = finalizeClampTexture(c, true);
  return broadleafBranchCache;
}

/**
 * 256x512 Furrowed warm grey-brown broadleaf tree trunk bark texture.
 */
export function getTreeBarkTexture(): THREE.CanvasTexture {
  if (treeBarkCache) return treeBarkCache;
  const w = 256;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  const rand = seededRand(31177);

  ctx.fillStyle = '#625040';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 180; i++) {
    const x = rand() * w;
    const width = 4 + rand() * 10;
    const shade = Math.round((rand() - 0.5) * 28);
    ctx.fillStyle = `rgb(${94 + shade}, ${76 + shade * 0.8}, ${60 + shade * 0.7})`;
    ctx.fillRect(x, 0, width, h);
  }
  for (let i = 0; i < 420; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.strokeStyle = rand() > 0.35 ? 'rgba(34,26,20,0.45)' : 'rgba(148,128,104,0.22)';
    ctx.lineWidth = 1.5 + rand() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 8, y + 28 + rand() * 64);
    ctx.stroke();
  }

  treeBarkCache = finalizeTexture(c, 1, 2, true);
  return treeBarkCache;
}

/**
 * 512x512 Dense manicured dark-green boxwood hedge PBR texture set.
 */
export function getBoxHedgePBR(): PbrTextureSet {
  if (boxHedgeCache) return boxHedgeCache;
  const size = 512;
  const [ac, actx] = makeCanvas(size, size);
  const [bc, bctx] = makeCanvas(size, size);
  const [rc, rctx] = makeCanvas(size, size);
  const rand = seededRand(97211);

  actx.fillStyle = '#1f451d';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#484848';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#e0e0e0';
  rctx.fillRect(0, 0, size, size);

  const greens = ['#235121', '#2d6629', '#387a33', '#448d3a', '#4f9c41', '#264d24'];
  for (let i = 0; i < 9500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 5 + rand() * 7;
    const ry = 3 + rand() * 4;
    const ang = rand() * Math.PI * 2;
    actx.save();
    actx.translate(x, y);
    actx.rotate(ang);
    actx.fillStyle = greens[Math.floor(rand() * greens.length)];
    actx.beginPath();
    actx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    actx.fill();
    actx.restore();

    if (i % 2 === 0) {
      const bv = Math.round(115 + rand() * 110);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x - 3, y - 3, 6, 6);
    }
  }

  boxHedgeCache = {
    map: finalizeTexture(ac, 1, 1, true),
    bumpMap: finalizeTexture(bc, 1, 1, false),
    roughnessMap: finalizeTexture(rc, 1, 1, false),
  };
  return boxHedgeCache;
}

/**
 * 512x512 Rounded dark-emerald leafy bush cluster alpha-cutout texture.
 */
export function getBushClusterAlphaTexture(): THREE.CanvasTexture {
  if (bushClusterCache) return bushClusterCache;
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const rand = seededRand(52417);

  ctx.clearRect(0, 0, size, size);
  const tones = ['#234f21', '#2c6329', '#387833', '#458e3b', '#56a345'];

  for (let i = 0; i < 190; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.pow(rand(), 0.72);
    const x = 256 + Math.cos(a) * d * 195;
    const y = 315 + Math.sin(a) * d * 145;
    if (y > size - 18 || y < 56 || x < 24 || x > size - 24) continue;
    const rx = 14 + rand() * 18;
    const ry = rx * 0.56;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI * 2);
    // Sunlit leaves near top, deeper shadows near base
    const topBias = Math.max(0, Math.min(4, Math.floor(((420 - y) / 310) * 4.5 + (rand() - 0.5) * 1.4)));
    ctx.fillStyle = tones[topBias];
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  bushClusterCache = finalizeClampTexture(c, true);
  return bushClusterCache;
}
