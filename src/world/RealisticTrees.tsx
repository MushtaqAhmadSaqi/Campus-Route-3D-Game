import { useEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { QUALITY_PRESETS } from '../data/campusConfig';
import type { CampusOsmData } from '../data/osmTypes';
import { useGameStore } from '../stores/useGameStore';
import {
  latLonToWorldMeters,
  pointInPolygonXZ,
  pointToSegmentProjection,
  polygonBoundsXZ,
  polygonToXZ,
  type XZ,
} from './osmProjection';
import {
  getBoxHedgePBR,
  getBroadleafBranchAlphaTexture,
  getBushClusterAlphaTexture,
  getDryPalmFrondAlphaTexture,
  getPalmBarkTexture,
  getPalmFrondAlphaTexture,
  getTreeBarkTexture,
} from './ProceduralTextures';
import { sampleGroundHeight, useTerrainReadyVersion } from './terrainHeight';
import { windUniforms } from './windUniforms';

interface RealisticTreesProps {
  data: CampusOsmData;
}

interface Placement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scaleXZ: number;
  scaleY: number;
  colorHex?: string;
}

interface HedgePlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  len: number;
}

const ROUNDABOUT_CX = 48.42;
const ROUNDABOUT_CZ = -210.48;
const ROUNDABOUT_EXCLUSION_R = 17.5;

function makeSeededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Ensures non-indexed matching attributes before mergeGeometries. */
function normalizeGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

/** Build a gently curved 7-sided tapered fan-palm trunk (height ~7.4m). */
function buildPalmTrunkGeometry(): THREE.BufferGeometry {
  const height = 7.4;
  const radSegs = 7;
  const hSegs = 8;
  const geo = new THREE.CylinderGeometry(0.16, 0.28, height, radSegs, hSegs, false);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, y / height);
    // Subtle graceful lean + slight flared root base
    const flare = t < 0.14 ? 1 + (1 - t / 0.14) * 0.22 : 1;
    const swayX = Math.sin(t * Math.PI * 0.72) * 0.24;
    const swayZ = t * t * 0.14;
    pos.setX(i, pos.getX(i) * flare + swayX);
    pos.setZ(i, pos.getZ(i) * flare + swayZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Build a single arched, cupped alpha-cutout palm frond card (3 segments long). */
function buildArchedFrondCard(
  length: number,
  width: number,
  pitch: number,
  droop: number,
  yaw: number,
  crownY: number,
  crownX: number,
  crownZ: number
): THREE.BufferGeometry {
  const segW = 2;
  const segL = 3;
  const geo = new THREE.PlaneGeometry(width, length, segW, segL);
  // Shift base (bottom edge, y=-length/2) to origin so card radiates outward along +Y then curves along +Z
  geo.translate(0, length * 0.5, 0);

  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const t = py / length; // 0 base -> 1 tip
    // Natural arching palm curve + slight V-pleat cupping across width
    const cup = Math.abs(px / (width * 0.5)) * 0.16 * Math.sin(t * Math.PI);
    const zOut = py * Math.cos(pitch) + t * t * droop * 0.35;
    const yOut = py * Math.sin(pitch) - t * t * droop - cup;
    pos.setXYZ(i, px, yOut, zOut);
  }

  geo.rotateY(yaw);
  geo.translate(crownX, crownY, crownZ);
  geo.computeVertexNormals();
  return normalizeGeo(geo);
}

/** Build merged 16-frond Islamabad Fan-Palm crown at the top of the curved trunk. */
function buildPalmCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const crownX = Math.sin(Math.PI * 0.72) * 0.24;
  const crownY = 7.35;
  const crownZ = 0.14;

  // Inner upright tier (4 fronds)
  for (let i = 0; i < 4; i++) {
    const yaw = (i / 4) * Math.PI * 2 + 0.35;
    parts.push(buildArchedFrondCard(2.45, 1.95, 1.05, 0.9, yaw, crownY + 0.12, crownX, crownZ));
  }
  // Mid sweeping tier (7 fronds)
  for (let i = 0; i < 7; i++) {
    const yaw = (i / 7) * Math.PI * 2 + 0.12;
    parts.push(buildArchedFrondCard(2.85, 2.25, 0.55, 1.45, yaw, crownY + 0.02, crownX, crownZ));
  }
  // Lower wide arched tier (5 fronds)
  for (let i = 0; i < 5; i++) {
    const yaw = (i / 5) * Math.PI * 2 + 0.55;
    parts.push(buildArchedFrondCard(2.95, 2.2, 0.16, 1.85, yaw, crownY - 0.14, crownX, crownZ));
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/** Build merged 5-frond hanging dry frond skirt beneath the palm crown. */
function buildDryPalmSkirtGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const crownX = Math.sin(Math.PI * 0.72) * 0.24;
  const crownY = 6.95;
  const crownZ = 0.14;

  for (let i = 0; i < 5; i++) {
    const yaw = (i / 5) * Math.PI * 2 + 0.42;
    parts.push(buildArchedFrondCard(1.75, 1.25, -0.78, 0.95, yaw, crownY, crownX, crownZ));
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/** Build merged furrowed broadleaf trunk + 3 splayed upper branches. */
function buildBroadleafTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.CylinderGeometry(0.18, 0.31, 4.1, 7, 3);
  main.translate(0, 2.05, 0);
  parts.push(normalizeGeo(main));

  const branchSpecs: { yaw: number; tilt: number; len: number; y: number }[] = [
    { yaw: 0.4, tilt: 0.58, len: 2.35, y: 3.1 },
    { yaw: 2.5, tilt: 0.64, len: 2.15, y: 3.35 },
    { yaw: 4.5, tilt: 0.52, len: 2.2, y: 3.0 },
  ];
  for (const b of branchSpecs) {
    const br = new THREE.CylinderGeometry(0.08, 0.14, b.len, 6, 1);
    br.translate(0, b.len * 0.5, 0);
    br.rotateZ(b.tilt);
    br.rotateY(b.yaw);
    br.translate(0, b.y, 0);
    parts.push(normalizeGeo(br));
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/** Build curved alpha-cutout leafy branch card for volumetric broadleaf canopy. */
function buildBroadleafCard(
  size: number,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(size, size, 2, 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    // Gentle dome bowing so cards never read as flat billboards
    const distSq = (px * px + py * py) / (size * size * 0.5);
    pos.setZ(i, -distSq * size * 0.14);
  }
  geo.rotateX(rx);
  geo.rotateY(ry);
  geo.rotateZ(rz);
  geo.translate(x, y, z);
  geo.computeVertexNormals();
  return normalizeGeo(geo);
}

/** Build volumetric 16-card domed alpha-cutout broadleaf crown. */
function buildBroadleafCrownGeometry(): THREE.BufferGeometry {
  const rand = makeSeededRand(77101);
  const parts: THREE.BufferGeometry[] = [];
  const centerY = 5.45;

  // Lower skirt ring (6 angled cards wrapping sides & underside)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (rand() - 0.5) * 0.25;
    parts.push(
      buildBroadleafCard(
        3.25 + rand() * 0.45,
        Math.cos(a) * 1.45,
        centerY - 0.65 + (rand() - 0.5) * 0.35,
        Math.sin(a) * 1.45,
        -0.42 + (rand() - 0.5) * 0.28,
        -a + Math.PI * 0.5,
        (rand() - 0.5) * 0.4
      )
    );
  }
  // Mid volumetric crown ring (6 steeper cards)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.52;
    parts.push(
      buildBroadleafCard(
        3.35 + rand() * 0.4,
        Math.cos(a) * 1.05,
        centerY + 0.38 + (rand() - 0.5) * 0.35,
        Math.sin(a) * 1.05,
        -0.82 + (rand() - 0.5) * 0.3,
        -a + Math.PI * 0.5,
        (rand() - 0.5) * 0.35
      )
    );
  }
  // Top cap & crossed interior cards (4 cards so looking down or up stays lush)
  parts.push(buildBroadleafCard(3.2, 0, centerY + 1.15, 0, -Math.PI * 0.48, 0.4, 0.1));
  parts.push(buildBroadleafCard(3.0, 0.2, centerY + 1.35, -0.15, -Math.PI * 0.52, 1.9, -0.1));
  parts.push(buildBroadleafCard(3.4, 0, centerY + 0.15, 0, 0.1, 0.2, 0.15));
  parts.push(buildBroadleafCard(3.4, 0, centerY + 0.2, 0, -0.1, Math.PI * 0.52, -0.1));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/** Build low 5-card alpha-cutout ornamental leafy bush cluster. */
function buildBushGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.2;
    const g = new THREE.PlaneGeometry(1.55, 1.12, 2, 1);
    g.translate(0, 0.52, 0);
    g.rotateX(-0.22);
    g.rotateY(a);
    parts.push(normalizeGeo(g));
  }
  const cap = new THREE.PlaneGeometry(1.45, 1.35, 1, 1);
  cap.rotateX(-Math.PI * 0.5);
  cap.translate(0, 0.72, 0);
  parts.push(normalizeGeo(cap));
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}

/** Inject gentle wind sway onto instanced foliage crowns (zero Union-Find). */
function applyLightweightFoliageWind(
  mat: THREE.MeshStandardMaterial,
  cacheKey: string,
  swayStart: number,
  amp: number
) {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.uniforms.uWindDir = windUniforms.uWindDir;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
uniform float uTime;
uniform float uWindStrength;
uniform vec2 uWindDir;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
vec4 fwOrig = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float fwPhase = fwOrig.x * 0.17 + fwOrig.z * 0.21;
float fwHeight = max(0.0, position.y - ${swayStart.toFixed(2)});
float fwWave = sin(uTime * 1.45 + fwPhase) * 0.75 + sin(uTime * 3.1 + fwPhase * 1.9 + position.x * 0.8) * 0.25;
float fwAmt = fwWave * ${amp.toFixed(3)} * uWindStrength * min(1.0, fwHeight * 0.45);
transformed.x += uWindDir.x * fwAmt;
transformed.z += uWindDir.y * fwAmt;`
    );
  };
}

/**
 * Replaces untextured GLB blob/cone trees with high-resolution procedural
 * alpha-cutout Islamabad Fan Palms, volumetric Broadleaf campus trees,
 * trimmed dark-green box hedges, and ornamental leafy bushes — all rendered
 * via InstancedMesh (~7 draw calls) with customDepthMaterial speckled shadows.
 */
export function RealisticTrees({ data }: RealisticTreesProps) {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const propDensity = QUALITY_PRESETS[graphicsQuality].propDensity;
  const terrainVersion = useTerrainReadyVersion();
  const { gl } = useThree();
  const maxAniso = Math.min(8, gl.capabilities.getMaxAnisotropy());

  const palmTrunkRef = useRef<THREE.InstancedMesh>(null);
  const palmCrownRef = useRef<THREE.InstancedMesh>(null);
  const palmDryRef = useRef<THREE.InstancedMesh>(null);
  const broadTrunkRef = useRef<THREE.InstancedMesh>(null);
  const broadCrownRef = useRef<THREE.InstancedMesh>(null);
  const hedgeRef = useRef<THREE.InstancedMesh>(null);
  const bushRef = useRef<THREE.InstancedMesh>(null);

  // Build shared geometries, materials, and alpha-tested depth materials once
  const assets = useMemo(() => {
    const palmTrunkGeo = buildPalmTrunkGeometry();
    const palmCrownGeo = buildPalmCrownGeometry();
    const palmDryGeo = buildDryPalmSkirtGeometry();
    const broadTrunkGeo = buildBroadleafTrunkGeometry();
    const broadCrownGeo = buildBroadleafCrownGeometry();
    const hedgeGeo = new THREE.BoxGeometry(2.4, 0.82, 0.72);
    hedgeGeo.translate(0, 0.41, 0);
    const bushGeo = buildBushGeometry();

    const palmBarkTex = getPalmBarkTexture();
    const palmFrondTex = getPalmFrondAlphaTexture();
    const dryFrondTex = getDryPalmFrondAlphaTexture();
    const treeBarkTex = getTreeBarkTexture();
    const branchTex = getBroadleafBranchAlphaTexture();
    const hedgePbr = getBoxHedgePBR();
    const bushTex = getBushClusterAlphaTexture();

    const setAniso = (t: THREE.Texture) => {
      t.anisotropy = maxAniso;
      t.needsUpdate = true;
    };
    setAniso(palmBarkTex);
    setAniso(palmFrondTex);
    setAniso(dryFrondTex);
    setAniso(treeBarkTex);
    setAniso(branchTex);
    setAniso(hedgePbr.map);
    setAniso(hedgePbr.bumpMap);
    setAniso(hedgePbr.roughnessMap);
    setAniso(bushTex);

    const palmTrunkMat = new THREE.MeshStandardMaterial({
      map: palmBarkTex,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.35,
    });
    const palmCrownMat = new THREE.MeshStandardMaterial({
      map: palmFrondTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.38,
    });
    applyLightweightFoliageWind(palmCrownMat, 'comsats-palm-wind-v1', 5.8, 0.24);

    const palmDryMat = new THREE.MeshStandardMaterial({
      map: dryFrondTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.25,
    });

    const broadTrunkMat = new THREE.MeshStandardMaterial({
      map: treeBarkTex,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.32,
    });
    const broadCrownMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: branchTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.36,
    });
    applyLightweightFoliageWind(broadCrownMat, 'comsats-broadleaf-wind-v1', 3.4, 0.16);

    const hedgeMat = new THREE.MeshStandardMaterial({
      map: hedgePbr.map,
      bumpMap: hedgePbr.bumpMap,
      bumpScale: 0.06,
      roughnessMap: hedgePbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.32,
    });

    const bushMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: bushTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.34,
    });

    // Alpha-tested custom depth materials guarantee speckled leaf/frond shadows
    const palmDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: palmFrondTex,
      alphaTest: 0.45,
    });
    const dryPalmDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: dryFrondTex,
      alphaTest: 0.45,
    });
    const broadDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: branchTex,
      alphaTest: 0.45,
    });
    const bushDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: bushTex,
      alphaTest: 0.45,
    });

    return {
      palmTrunkGeo,
      palmCrownGeo,
      palmDryGeo,
      broadTrunkGeo,
      broadCrownGeo,
      hedgeGeo,
      bushGeo,
      palmTrunkMat,
      palmCrownMat,
      palmDryMat,
      broadTrunkMat,
      broadCrownMat,
      hedgeMat,
      bushMat,
      palmDepthMat,
      dryPalmDepthMat,
      broadDepthMat,
      bushDepthMat,
    };
  }, [maxAniso]);

  useEffect(() => {
    return () => {
      assets.palmTrunkGeo.dispose();
      assets.palmCrownGeo.dispose();
      assets.palmDryGeo.dispose();
      assets.broadTrunkGeo.dispose();
      assets.broadCrownGeo.dispose();
      assets.hedgeGeo.dispose();
      assets.bushGeo.dispose();
      assets.palmTrunkMat.dispose();
      assets.palmCrownMat.dispose();
      assets.palmDryMat.dispose();
      assets.broadTrunkMat.dispose();
      assets.broadCrownMat.dispose();
      assets.hedgeMat.dispose();
      assets.bushMat.dispose();
      assets.palmDepthMat.dispose();
      assets.dryPalmDepthMat.dispose();
      assets.broadDepthMat.dispose();
      assets.bushDepthMat.dispose();
    };
  }, [assets]);

  // Spatial exclusion structures computed once from OSM data
  const spatial = useMemo(() => {
    const boundary = polygonToXZ(data.campusBoundary);
    const buildings = data.buildings
      .filter((b) => !b.selfIndoorRoom)
      .map((b) => {
        const poly = polygonToXZ(b.polygon);
        return poly.length >= 3 ? { poly, bounds: polygonBoundsXZ(poly) } : null;
      })
      .filter((x): x is { poly: XZ[]; bounds: { minX: number; maxX: number; minZ: number; maxZ: number } } => x !== null);

    const roadSegs: { a: XZ; b: XZ; halfW: number; isService: boolean; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
    const footpathSegs: { a: XZ; b: XZ; width: number }[] = [];

    for (const r of data.roads) {
      if (r.isIndoor || r.points.length < 2) continue;
      const pts = r.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
      const isService = r.highway === 'service';
      const pad = r.width * 0.5 + (isService ? 1.4 : 0.75);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        roadSegs.push({
          a,
          b,
          halfW: pad,
          isService,
          minX: Math.min(a[0], b[0]) - pad,
          maxX: Math.max(a[0], b[0]) + pad,
          minZ: Math.min(a[1], b[1]) - pad,
          maxZ: Math.max(a[1], b[1]) + pad,
        });
        if (!isService && r.highway !== 'steps' && r.highway !== 'ladder') {
          footpathSegs.push({ a, b, width: r.width });
        }
      }
    }

    const isBlocked = (x: number, z: number, extraRoadPad = 0): boolean => {
      if (!pointInPolygonXZ([x, z], boundary)) return true;
      if (Math.hypot(x - ROUNDABOUT_CX, z - ROUNDABOUT_CZ) < ROUNDABOUT_EXCLUSION_R) return true;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (x < b.bounds.minX - 0.8 || x > b.bounds.maxX + 0.8 || z < b.bounds.minZ - 0.8 || z > b.bounds.maxZ + 0.8) {
          continue;
        }
        if (pointInPolygonXZ([x, z], b.poly)) return true;
      }
      for (let i = 0; i < roadSegs.length; i++) {
        const s = roadSegs[i];
        const pad = s.halfW + extraRoadPad;
        if (x < s.minX - extraRoadPad || x > s.maxX + extraRoadPad || z < s.minZ - extraRoadPad || z > s.maxZ + extraRoadPad) {
          continue;
        }
        if (pointToSegmentProjection([x, z], s.a, s.b).dist < pad) return true;
      }
      return false;
    };

    const parkingPolys = data.areas
      .filter((a) => a.kind === 'parking')
      .map((a) => {
        const poly = polygonToXZ(a.polygon);
        return poly.length >= 3 ? { poly, bounds: polygonBoundsXZ(poly) } : null;
      })
      .filter((x): x is { poly: XZ[]; bounds: { minX: number; maxX: number; minZ: number; maxZ: number } } => x !== null);

    const isInParking = (x: number, z: number): boolean => {
      for (const p of parkingPolys) {
        if (x < p.bounds.minX || x > p.bounds.maxX || z < p.bounds.minZ || z > p.bounds.maxZ) continue;
        if (pointInPolygonXZ([x, z], p.poly)) return true;
      }
      return false;
    };

    return { boundary, buildings, roadSegs, footpathSegs, isBlocked, isInParking };
  }, [data]);

  // Compute all tree, palm, hedge, and bush placements snapped to SRTM ground
  const placements = useMemo(() => {
    if (terrainVersion <= 0) {
      return {
        palms: [] as Placement[],
        broadleaf: [] as Placement[],
        hedges: [] as HedgePlacement[],
        bushes: [] as Placement[],
      };
    }

    const rand = makeSeededRand(20270101);
    const palms: Placement[] = [];
    const broadleaf: Placement[] = [];
    const hedges: HedgePlacement[] = [];
    const bushes: Placement[] = [];

    const addPalmIfClear = (x: number, z: number, minScale: number, maxScale: number, allowCloseRoad = false) => {
      if (Math.hypot(x - ROUNDABOUT_CX, z - ROUNDABOUT_CZ) < 16.4) return;
      if (!allowCloseRoad && spatial.isBlocked(x, z, 0.35)) return;
      if (allowCloseRoad && !pointInPolygonXZ([x, z], spatial.boundary)) return;
      // Avoid tight duplicates
      for (let i = 0; i < palms.length; i++) {
        if (Math.hypot(x - palms[i].x, z - palms[i].z) < 4.0) return;
      }
      const s = minScale + rand() * (maxScale - minScale);
      const y = sampleGroundHeight(x, z, 0);
      palms.push({
        x,
        y: y - 0.12,
        z,
        yaw: rand() * Math.PI * 2,
        scaleXZ: s * (0.94 + rand() * 0.14),
        scaleY: s * (0.95 + rand() * 0.22),
      });
    };

    // 1a. Curated Entrance Boulevard Fan Palms along Gate 1 -> Main Roundabout axis
    const bx0 = 88.0;
    const bz0 = -280.0;
    const bx1 = 55.2;
    const bz1 = -224.2;
    const bdx = bx1 - bx0;
    const bdz = bz1 - bz0;
    const blen = Math.hypot(bdx, bdz);
    const bux = bdx / blen;
    const buz = bdz / blen;
    const bpx = -buz;
    const bpz = bux;
    const palmSteps = 6;
    for (let i = 0; i <= palmSteps; i++) {
      const dist = 4 + (i / palmSteps) * (blen - 6);
      const cx = bx0 + bux * dist;
      const cz = bz0 + buz * dist;
      // Left & right boulevard verges clear of dual carriageways
      addPalmIfClear(cx + bpx * 10.6, cz + bpz * 10.6, 0.95, 1.24, false);
      addPalmIfClear(cx - bpx * 10.6, cz - bpz * 10.6, 0.95, 1.24, false);
      // Central boulevard median
      if (i >= 1 && i <= palmSteps - 1) {
        addPalmIfClear(cx, cz, 0.92, 1.18, true);
      }
    }

    // 1b. Outer ring of majestic palms framing the Main Roundabout plaza
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      addPalmIfClear(
        ROUNDABOUT_CX + Math.cos(a) * 19.6,
        ROUNDABOUT_CZ + Math.sin(a) * 19.6,
        0.95,
        1.25,
        false
      );
    }

    // 2. OSM trees classified into Fan Palms (date_palms / entrance zone) vs Broadleaf
    const osmTrees = data.props.filter((p) => p.kind === 'tree');
    const canopyColors = ['#84bd55', '#488a3e', '#92ad52', '#64a348', '#529440'];
    const maxBroadleaf = Math.round(620 * propDensity);

    for (let i = 0; i < osmTrees.length; i++) {
      const t = osmTrees[i];
      const [x, z] = latLonToWorldMeters(t.lat, t.lon);
      if (spatial.isBlocked(x, z, 0.2) || spatial.isInParking(x, z)) continue;

      const distToRb = Math.hypot(x - ROUNDABOUT_CX, z - ROUNDABOUT_CZ);
      const isDatePalm = t.tags?.trees === 'date_palms' || distToRb < 68;

      if (isDatePalm && rand() < 0.72) {
        addPalmIfClear(x, z, 0.85, 1.22, false);
        continue;
      }

      if (broadleaf.length >= maxBroadleaf) continue;
      // Thin deterministically by propDensity
      if (propDensity < 0.99 && rand() > propDensity) continue;

      let tooClose = false;
      for (let j = 0; j < broadleaf.length; j++) {
        if (Math.hypot(x - broadleaf[j].x, z - broadleaf[j].z) < 3.6) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const s = 0.78 + rand() * 0.54;
      const y = sampleGroundHeight(x, z, 0);
      broadleaf.push({
        x,
        y: y - 0.14,
        z,
        yaw: rand() * Math.PI * 2,
        scaleXZ: s * (0.9 + rand() * 0.22),
        scaleY: s * (0.9 + rand() * 0.24),
        colorHex: canopyColors[Math.floor(rand() * canopyColors.length)],
      });
    }

    // 3. Trimmed dark-green box hedges lining major walkways & entrance boulevard
    const targetHedges = Math.round(145 * propDensity);
    for (let i = 0; i < spatial.footpathSegs.length && hedges.length < targetHedges; i += 2) {
      const seg = spatial.footpathSegs[i];
      const len = Math.hypot(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]);
      if (len < 3.6) continue;
      const dx = (seg.b[0] - seg.a[0]) / len;
      const dz = (seg.b[1] - seg.a[1]) / len;
      const nx = -dz;
      const nz = dx;
      const side = i % 4 === 0 ? 1 : -1;
      const off = seg.width * 0.5 + 1.15;
      const mx = (seg.a[0] + seg.b[0]) * 0.5 + nx * off * side;
      const mz = (seg.a[1] + seg.b[1]) * 0.5 + nz * off * side;

      if (spatial.isBlocked(mx, mz, -0.15) || spatial.isInParking(mx, mz)) continue;
      let overlap = false;
      for (let j = 0; j < hedges.length; j++) {
        if (Math.hypot(mx - hedges[j].x, mz - hedges[j].z) < 2.65) {
          overlap = true;
          break;
        }
      }
      if (overlap) continue;

      const gy = sampleGroundHeight(mx, mz, 0);
      hedges.push({
        x: mx,
        y: gy - 0.04,
        z: mz,
        yaw: Math.atan2(dx, dz) + Math.PI * 0.5,
        len: Math.min(1.18, Math.max(0.75, len / 3.1)),
      });
    }

    // 4. Leafy ornamental bushes around palm bases, roundabout plaza, & building edges
    const targetBushes = Math.round(165 * propDensity);
    const bushColors = ['#3b7d34', '#4d963f', '#2f682b', '#62a846'];

    for (let i = 0; i < palms.length && bushes.length < targetBushes * 0.45; i++) {
      const p = palms[i];
      const ang = rand() * Math.PI * 2;
      const bx = p.x + Math.cos(ang) * 1.45;
      const bz = p.z + Math.sin(ang) * 1.45;
      if (spatial.isBlocked(bx, bz, -0.3)) continue;
      bushes.push({
        x: bx,
        y: sampleGroundHeight(bx, bz, p.y) - 0.04,
        z: bz,
        yaw: rand() * Math.PI * 2,
        scaleXZ: 0.72 + rand() * 0.5,
        scaleY: 0.65 + rand() * 0.4,
        colorHex: bushColors[Math.floor(rand() * bushColors.length)],
      });
    }

    for (let i = 0; i < broadleaf.length && bushes.length < targetBushes; i += 2) {
      const t = broadleaf[i];
      const ang = rand() * Math.PI * 2;
      const bx = t.x + Math.cos(ang) * (1.8 + rand() * 1.6);
      const bz = t.z + Math.sin(ang) * (1.8 + rand() * 1.6);
      if (spatial.isBlocked(bx, bz, -0.25) || spatial.isInParking(bx, bz)) continue;
      bushes.push({
        x: bx,
        y: sampleGroundHeight(bx, bz, t.y) - 0.04,
        z: bz,
        yaw: rand() * Math.PI * 2,
        scaleXZ: 0.78 + rand() * 0.6,
        scaleY: 0.7 + rand() * 0.5,
        colorHex: bushColors[Math.floor(rand() * bushColors.length)],
      });
    }

    return { palms, broadleaf, hedges, bushes };
  }, [data, propDensity, spatial, terrainVersion]);

  // Upload instance matrices and color variation once placements update
  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const applyList = (
      mesh: THREE.InstancedMesh | null,
      list: Placement[],
      tinted: boolean
    ) => {
      if (!mesh || list.length === 0) return;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(p.scaleXZ, p.scaleY, p.scaleXZ);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        if (tinted && p.colorHex) {
          color.set(p.colorHex);
          mesh.setColorAt(i, color);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (tinted && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    applyList(palmTrunkRef.current, placements.palms, false);
    applyList(palmCrownRef.current, placements.palms, false);
    applyList(palmDryRef.current, placements.palms, false);
    applyList(broadTrunkRef.current, placements.broadleaf, false);
    applyList(broadCrownRef.current, placements.broadleaf, true);
    applyList(bushRef.current, placements.bushes, true);

    if (hedgeRef.current && placements.hedges.length > 0) {
      for (let i = 0; i < placements.hedges.length; i++) {
        const h = placements.hedges[i];
        dummy.position.set(h.x, h.y, h.z);
        dummy.rotation.set(0, h.yaw, 0);
        dummy.scale.set(h.len, 1, 1);
        dummy.updateMatrix();
        hedgeRef.current.setMatrixAt(i, dummy.matrix);
      }
      hedgeRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [placements]);

  if (terrainVersion <= 0) return null;

  return (
    <group name="comsats-realistic-foliage">
      {placements.palms.length > 0 && (
        <>
          <instancedMesh
            ref={palmTrunkRef}
            name="fan-palm-trunks"
            args={[assets.palmTrunkGeo, assets.palmTrunkMat, placements.palms.length]}
            castShadow
            receiveShadow
            frustumCulled={false}
          />
          <instancedMesh
            ref={palmCrownRef}
            name="fan-palm-crowns"
            args={[assets.palmCrownGeo, assets.palmCrownMat, placements.palms.length]}
            customDepthMaterial={assets.palmDepthMat}
            castShadow
            receiveShadow
            frustumCulled={false}
          />
          <instancedMesh
            ref={palmDryRef}
            name="fan-palm-dry-fronds"
            args={[assets.palmDryGeo, assets.palmDryMat, placements.palms.length]}
            customDepthMaterial={assets.dryPalmDepthMat}
            castShadow
            receiveShadow
            frustumCulled={false}
          />
        </>
      )}

      {placements.broadleaf.length > 0 && (
        <>
          <instancedMesh
            ref={broadTrunkRef}
            name="broadleaf-trunks"
            args={[assets.broadTrunkGeo, assets.broadTrunkMat, placements.broadleaf.length]}
            castShadow
            receiveShadow
            frustumCulled={false}
          />
          <instancedMesh
            ref={broadCrownRef}
            name="broadleaf-crowns"
            args={[assets.broadCrownGeo, assets.broadCrownMat, placements.broadleaf.length]}
            customDepthMaterial={assets.broadDepthMat}
            castShadow
            receiveShadow
            frustumCulled={false}
          />
        </>
      )}

      {placements.hedges.length > 0 && (
        <instancedMesh
          ref={hedgeRef}
          name="trimmed-box-hedges"
          args={[assets.hedgeGeo, assets.hedgeMat, placements.hedges.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}

      {placements.bushes.length > 0 && (
        <instancedMesh
          ref={bushRef}
          name="leafy-ornamental-bushes"
          args={[assets.bushGeo, assets.bushMat, placements.bushes.length]}
          customDepthMaterial={assets.bushDepthMat}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}
    </group>
  );
}
