import { useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import {
  latLonToWorldMeters,
  polygonToXZ,
  type XZ,
} from './osmProjection';
import {
  getBlackWhiteCurbPBR,
  getComsatsAcademicFacadePBR,
  getComsatsTerracottaFacadePBR,
  getComsatsUtilityFacadePBR,
  getParkingPadPBR,
  getRoofMembranePBR,
  getStoneRetainingWallPBR,
  getSunlitAsphaltPBR,
  getSunlitLawnPBR,
  getTuffTilePaverPBR,
  type PbrTextureSet,
} from './ProceduralTextures';
import {
  sampleGroundHeight,
  setCampusTerrainMeshes,
  setGlbStreetlampPositions,
  useTerrainReadyVersion,
} from './terrainHeight';

const CAMPUS_GLB_URL = '/models/comsats_campus.glb';

// Module-level sets avoid mutating React refs/memo objects inside useFrame (oxlint clean)
const activeDuskFacadeMaterials = new Set<THREE.MeshStandardMaterial>();
const activeWetRoadMaterials = new Set<THREE.MeshStandardMaterial>();
const activeLampGlowMaterials = new Set<THREE.MeshStandardMaterial>();
const activeGateSignMaterials = new Set<THREE.MeshStandardMaterial>();
let lastAppliedDusk = -1;
let lastAppliedRain = -1;

useGLTF.preload(CAMPUS_GLB_URL);

const STRIPPED_TREE_NAMES = new Set([
  'campus_trees_trunks',
  'campus_trees_pine_deep',
  'campus_trees_broadleaf_olive',
  'campus_trees_sunlit_palm',
]);

const BUILDING_COLLIDER_NAMES = new Set([
  'buildings_academic_facades',
  'buildings_terracotta_facades',
  'buildings_mosque_facades',
  'buildings_utility_facades',
]);

const WALKABLE_SURFACE_NAMES = new Set([
  'terrain_satellite',
  'campus_roads_asphalt',
  'campus_footpaths_pavers',
  'campus_sports_courts',
]);

const NO_CAST_SHADOW_NAMES = new Set([
  'terrain_satellite',
  'terrain_skirt',
  'campus_roads_asphalt',
  'campus_footpaths_pavers',
  'campus_sports_courts',
  'campus_streetlamps_glow',
  'greenhouse_glass_panels',
]);

const WET_ROAD_MATERIAL_NAMES = new Set([
  'campus_roads_asphalt',
  'campus_footpaths_pavers',
]);

const REFLECTIVE_GLASS_MATERIAL_NAMES = new Set([
  'greenhouse_translucent_glass',
  'comsats_solar_panels',
]);

function applyMaxAnisotropy(mat: THREE.MeshStandardMaterial, anisotropy: number) {
  const slots: (THREE.Texture | null | undefined)[] = [
    mat.map,
    mat.normalMap,
    mat.bumpMap,
    mat.roughnessMap,
    mat.metalnessMap,
    mat.emissiveMap,
    mat.aoMap,
  ];
  for (const tex of slots) {
    if (tex) {
      tex.anisotropy = anisotropy;
      tex.needsUpdate = true;
    }
  }
}

function applyPbrSet(
  mat: THREE.MeshStandardMaterial,
  set: PbrTextureSet,
  bumpScale: number,
  anisotropy: number
) {
  mat.map = set.map;
  mat.bumpMap = set.bumpMap;
  mat.bumpScale = bumpScale;
  mat.roughnessMap = set.roughnessMap;
  mat.normalMap = null;
  mat.metalnessMap = null;
  mat.color.set('#ffffff');
  mat.roughness = 1.0;
  applyMaxAnisotropy(mat, anisotropy);
}

/** Generate uniform world-XZ UVs so horizontal surfaces tile crisply with zero stretch. */
function buildWorldXZUVGeometry(
  srcGeo: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4,
  scaleMeters: number
): THREE.BufferGeometry {
  const geo = srcGeo.clone();
  const pos = geo.getAttribute('position');
  if (!pos) return geo;
  const uvs = new Float32Array(pos.count * 2);
  const v = new THREE.Vector3();
  const inv = 1 / scaleMeters;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
    uvs[i * 2] = v.x * inv;
    uvs[i * 2 + 1] = v.z * inv;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Compute arc-length UVs along each 12-vertex curb block in `campus_road_curbs`
 * so painted black-and-white Islamabad curb bands wrap crisply every 2.0m.
 */
function buildCurbUVGeometry(srcGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = srcGeo.clone();
  const pos = geo.getAttribute('position');
  if (!pos) return geo;
  const uvs = new Float32Array(pos.count * 2);
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const vi = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const diff = new THREE.Vector3();
  const bandPeriod = 2.0; // 1.0m black + 1.0m white

  let runningDist = 0;
  const prevEnd = new THREE.Vector3();
  let hasPrev = false;

  for (let base = 0; base + 11 < pos.count; base += 12) {
    v0.fromBufferAttribute(pos, base);
    v1.fromBufferAttribute(pos, base + 1);
    tangent.subVectors(v1, v0);
    const segLen = tangent.length();
    if (segLen < 1e-4) {
      tangent.set(1, 0, 0);
    } else {
      tangent.divideScalar(segLen);
    }

    // Keep striping continuous along chained curb segments
    if (hasPrev && v0.distanceToSquared(prevEnd) < 0.08) {
      // continue runningDist
    } else {
      runningDist = 0;
    }

    let minY = Infinity;
    for (let k = 0; k < 12; k++) {
      const y = pos.getY(base + k);
      if (y < minY) minY = y;
    }

    for (let k = 0; k < 12; k++) {
      vi.fromBufferAttribute(pos, base + k);
      diff.subVectors(vi, v0);
      const along = diff.dot(tangent);
      uvs[(base + k) * 2] = (runningDist + along) / bandPeriod;
      uvs[(base + k) * 2 + 1] = THREE.MathUtils.clamp((vi.y - minY) / 0.28, 0, 1);
    }

    runningDist += segLen;
    prevEnd.copy(v1);
    hasPrev = true;
  }

  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/** Generate planar box-projected UVs for stone retaining walls and perimeter masonry. */
function buildBoxWallUVGeometry(
  srcGeo: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4,
  scaleMeters: number
): THREE.BufferGeometry {
  const geo = srcGeo.clone();
  const pos = geo.getAttribute('position');
  let norm = geo.getAttribute('normal');
  if (!pos) return geo;
  if (!norm) {
    geo.computeVertexNormals();
    norm = geo.getAttribute('normal');
  }
  const uvs = new Float32Array(pos.count * 2);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMat = new THREE.Matrix3().getNormalMatrix(matrixWorld);
  const inv = 1 / scaleMeters;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
    n.fromBufferAttribute(norm, i).applyMatrix3(normalMat).normalize();
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    if (ay >= ax && ay >= az) {
      uvs[i * 2] = v.x * inv;
      uvs[i * 2 + 1] = v.z * inv;
    } else if (ax >= az) {
      uvs[i * 2] = v.z * inv;
      uvs[i * 2 + 1] = v.y * inv;
    } else {
      uvs[i * 2] = v.x * inv;
      uvs[i * 2 + 1] = v.y * inv;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/** Inject subtle organic macro tonal variation on the sunlit lawn so it never looks tiled. */
function applyLawnMacroVariation(mat: THREE.MeshStandardMaterial) {
  mat.customProgramCacheKey = () => 'comsats-sunlit-lawn-macro-v1';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
varying vec3 vLawnWorldPos;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
vec4 lawnWp = modelMatrix * vec4(transformed, 1.0);
vLawnWorldPos = lawnWp.xyz;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
varying vec3 vLawnWorldPos;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
float lp1 = sin(vLawnWorldPos.x * 0.032 + vLawnWorldPos.z * 0.024);
float lp2 = cos(vLawnWorldPos.x * 0.071 - vLawnWorldPos.z * 0.058);
float lp3 = sin((vLawnWorldPos.x - vLawnWorldPos.z) * 0.14);
float lawnMacro = 0.995 + lp1 * 0.05 + lp2 * 0.032 + lp3 * 0.018;
diffuseColor.rgb *= clamp(lawnMacro, 0.91, 1.08);`
    );
  };
}

/** Cluster `campus_streetlamps_glow` vertices into unique LED fixture centroids. */
function extractStreetlampCentroids(
  geometry: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4
): [number, number, number][] {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return [];
  const clusters: { sx: number; sy: number; sz: number; n: number; cx: number; cy: number; cz: number }[] = [];
  const v = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(matrixWorld);
    let matched = false;
    for (const c of clusters) {
      if (
        Math.abs(c.cx - v.x) < 0.85 &&
        Math.abs(c.cy - v.y) < 0.85 &&
        Math.abs(c.cz - v.z) < 0.85
      ) {
        c.sx += v.x;
        c.sy += v.y;
        c.sz += v.z;
        c.n += 1;
        c.cx = c.sx / c.n;
        c.cy = c.sy / c.n;
        c.cz = c.sz / c.n;
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({ sx: v.x, sy: v.y, sz: v.z, n: 1, cx: v.x, cy: v.y, cz: v.z });
    }
  }

  return clusters.map((c) => [c.cx, c.cy, c.cz]);
}

interface PerimeterColliderSpec {
  key: string;
  position: [number, number, number];
  rotationY: number;
  halfArgs: [number, number, number];
}

interface CampusGlbWorldProps {
  data: CampusOsmData;
}

/**
 * Loads COMSATS University Islamabad GLB with plastic trees stripped, bright
 * sunlit Islamabad ground PBR, world-XZ interlocking tuff-tile pavers,
 * alternating black-and-white road curbs, warm peach/terracotta brick &
 * sandstone facades, stone retaining walls, paved parking pads, and split
 * lightweight Rapier colliders for steady 50–60 FPS.
 */
export function CampusGlbWorld({ data }: CampusGlbWorldProps) {
  const { scene } = useGLTF(CAMPUS_GLB_URL);
  const { gl } = useThree();
  const maxAniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const terrainVersion = useTerrainReadyVersion();

  const {
    groundColliderGroup,
    buildingColliderGroup,
    visualOnlyGroup,
    walkableMeshes,
    clonedMaterials,
    clonedGeometries,
    duskFacadeMats,
    wetRoadMats,
    lampGlowMats,
    gateSignMats,
    lampCentroids,
  } = useMemo(() => {
    const gndGroup = new THREE.Group();
    gndGroup.name = 'comsats-glb-ground-collider';
    const bldGroup = new THREE.Group();
    bldGroup.name = 'comsats-glb-building-colliders';
    const visGroup = new THREE.Group();
    visGroup.name = 'comsats-glb-visual-only';

    const walkableList: THREE.Object3D[] = [];
    const matsToDispose: THREE.Material[] = [];
    const geosToDispose: THREE.BufferGeometry[] = [];
    const duskList: THREE.MeshStandardMaterial[] = [];
    const roadList: THREE.MeshStandardMaterial[] = [];
    const lampList: THREE.MeshStandardMaterial[] = [];
    const gateList: THREE.MeshStandardMaterial[] = [];
    let lamps: [number, number, number][] = [];

    const lawnPbr = getSunlitLawnPBR();
    const tuffPbr = getTuffTilePaverPBR();
    const asphaltPbr = getSunlitAsphaltPBR();
    const curbPbr = getBlackWhiteCurbPBR();
    const terracottaPbr = getComsatsTerracottaFacadePBR();
    const academicPbr = getComsatsAcademicFacadePBR();
    const utilityPbr = getComsatsUtilityFacadePBR();
    const roofPbr = getRoofMembranePBR();
    const stoneWallPbr = getStoneRetainingWallPBR();

    scene.updateMatrixWorld(true);

    scene.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const srcMesh = obj as THREE.Mesh;
      const meshName = srcMesh.name || srcMesh.parent?.name || '';

      // Strip low-poly untextured GLB trees (replaced by RealisticTrees.tsx)
      if (STRIPPED_TREE_NAMES.has(meshName)) return;

      let meshGeo = srcMesh.geometry;
      if (meshName === 'terrain_satellite') {
        meshGeo = buildWorldXZUVGeometry(srcMesh.geometry, srcMesh.matrixWorld, 7.5);
        geosToDispose.push(meshGeo);
      } else if (meshName === 'campus_footpaths_pavers') {
        meshGeo = buildWorldXZUVGeometry(srcMesh.geometry, srcMesh.matrixWorld, 2.2);
        geosToDispose.push(meshGeo);
      } else if (meshName === 'campus_road_curbs') {
        meshGeo = buildCurbUVGeometry(srcMesh.geometry);
        geosToDispose.push(meshGeo);
      } else if (meshName === 'buildings_roofs') {
        meshGeo = buildWorldXZUVGeometry(srcMesh.geometry, srcMesh.matrixWorld, 8.0);
        geosToDispose.push(meshGeo);
      } else if (meshName === 'campus_perimeter_wall' || meshName === 'terrain_skirt') {
        meshGeo = buildBoxWallUVGeometry(srcMesh.geometry, srcMesh.matrixWorld, 4.5);
        geosToDispose.push(meshGeo);
      }

      const clonedMesh = new THREE.Mesh(meshGeo);
      clonedMesh.name = meshName;

      srcMesh.matrixWorld.decompose(
        clonedMesh.position,
        clonedMesh.quaternion,
        clonedMesh.scale
      );

      clonedMesh.receiveShadow = meshName !== 'campus_streetlamps_glow';
      clonedMesh.castShadow = !NO_CAST_SHADOW_NAMES.has(meshName);

      if (meshName === 'campus_streetlamps_glow') {
        lamps = extractStreetlampCentroids(srcMesh.geometry, srcMesh.matrixWorld);
      }

      const srcMats = Array.isArray(srcMesh.material)
        ? srcMesh.material
        : [srcMesh.material];

      const nextMats = srcMats.map((m) => {
        const cm = m.clone();
        matsToDispose.push(cm);

        if ((cm as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = cm as THREE.MeshStandardMaterial;
          applyMaxAnisotropy(std, maxAniso);

          if (meshName === 'terrain_satellite') {
            applyPbrSet(std, lawnPbr, 0.04, maxAniso);
            std.metalness = 0.0;
            std.envMapIntensity = 0.25;
            applyLawnMacroVariation(std);
          } else if (meshName === 'campus_footpaths_pavers') {
            applyPbrSet(std, tuffPbr, 0.03, maxAniso);
            std.metalness = 0.02;
            std.envMapIntensity = 0.4;
            std.polygonOffset = true;
            std.polygonOffsetFactor = -1;
            std.polygonOffsetUnits = -1;
            roadList.push(std);
          } else if (meshName === 'campus_roads_asphalt') {
            applyPbrSet(std, asphaltPbr, 0.025, maxAniso);
            std.metalness = 0.02;
            std.envMapIntensity = 0.45;
            roadList.push(std);
          } else if (meshName === 'campus_road_curbs') {
            applyPbrSet(std, curbPbr, 0.02, maxAniso);
            std.metalness = 0.0;
            std.envMapIntensity = 0.42;
          } else if (
            meshName === 'buildings_terracotta_facades' ||
            std.name === 'comsats_terracotta_pbr'
          ) {
            applyPbrSet(std, terracottaPbr, 0.06, maxAniso);
            std.metalness = 0.08;
            std.envMapIntensity = 0.9;
            std.emissive = new THREE.Color('#ffd08a');
            std.emissiveIntensity = 0;
            duskList.push(std);
          } else if (
            meshName === 'buildings_academic_facades' ||
            std.name === 'comsats_academic_pbr'
          ) {
            applyPbrSet(std, academicPbr, 0.06, maxAniso);
            std.metalness = 0.08;
            std.envMapIntensity = 0.9;
            std.emissive = new THREE.Color('#ffd08a');
            std.emissiveIntensity = 0;
            duskList.push(std);
          } else if (
            meshName === 'buildings_utility_facades' ||
            std.name === 'comsats_utility_facade'
          ) {
            applyPbrSet(std, utilityPbr, 0.05, maxAniso);
            std.metalness = 0.06;
            std.envMapIntensity = 0.85;
            std.emissive = new THREE.Color('#ffd08a');
            std.emissiveIntensity = 0;
            duskList.push(std);
          } else if (std.name === 'comsats_mosque_pbr') {
            std.color.set('#fff8ee');
            std.envMapIntensity = 1.0;
            std.emissive = new THREE.Color('#ffd08a');
            std.emissiveIntensity = 0;
            duskList.push(std);
          } else if (std.name === 'comsats_parapet_terracotta') {
            std.color.set('#cc6e4b');
            std.roughness = 0.82;
            std.metalness = 0.02;
          } else if (std.name === 'comsats_sandstone_relief') {
            std.color.set('#efe1ca');
            std.roughness = 0.82;
            std.metalness = 0.0;
          } else if (meshName === 'buildings_roofs' || std.name === 'comsats_roof_concrete') {
            applyPbrSet(std, roofPbr, 0.03, maxAniso);
            std.color.set('#dcd3c6');
            std.metalness = 0.0;
            std.envMapIntensity = 0.4;
          } else if (meshName === 'campus_perimeter_wall' || meshName === 'terrain_skirt') {
            applyPbrSet(std, stoneWallPbr, 0.05, maxAniso);
            std.metalness = 0.0;
            std.envMapIntensity = 0.4;
          } else if (WET_ROAD_MATERIAL_NAMES.has(std.name)) {
            std.roughness = 0.86;
            std.metalness = 0.02;
            roadList.push(std);
          } else if (REFLECTIVE_GLASS_MATERIAL_NAMES.has(std.name)) {
            std.envMapIntensity = 1.35;
          } else if (std.name === 'streetlamp_led_glow') {
            std.emissive = new THREE.Color('#ffdf9e');
            std.emissiveIntensity = 0.18;
            std.toneMapped = false;
            lampList.push(std);
          } else if (std.name === 'comsats_gate1_signage') {
            std.emissiveIntensity = 0.55;
            gateList.push(std);
          } else if (
            std.name === 'mosque_dome_ivory' ||
            std.name === 'mosque_teal_accent' ||
            std.name === 'mosque_gold_finial'
          ) {
            std.envMapIntensity = 1.2;
          }
        }
        return cm;
      });

      clonedMesh.material = Array.isArray(srcMesh.material) ? nextMats : nextMats[0];

      if (WALKABLE_SURFACE_NAMES.has(meshName)) {
        walkableList.push(clonedMesh);
      }

      if (meshName === 'terrain_satellite') {
        gndGroup.add(clonedMesh);
      } else if (BUILDING_COLLIDER_NAMES.has(meshName)) {
        bldGroup.add(clonedMesh);
      } else {
        visGroup.add(clonedMesh);
      }
    });

    gndGroup.updateMatrixWorld(true);
    bldGroup.updateMatrixWorld(true);
    visGroup.updateMatrixWorld(true);

    return {
      groundColliderGroup: gndGroup,
      buildingColliderGroup: bldGroup,
      visualOnlyGroup: visGroup,
      walkableMeshes: walkableList,
      clonedMaterials: matsToDispose,
      clonedGeometries: geosToDispose,
      duskFacadeMats: duskList,
      wetRoadMats: roadList,
      lampGlowMats: lampList,
      gateSignMats: gateList,
      lampCentroids: lamps,
    };
  }, [scene, maxAniso]);

  // Lightweight CuboidCollider segments along the campus perimeter (skips gate openings)
  const perimeterColliders = useMemo<PerimeterColliderSpec[]>(() => {
    if (terrainVersion <= 0) return [];
    const boundary = polygonToXZ(data.campusBoundary);
    if (boundary.length < 3) return [];
    const openings = data.boundaryOpenings.map((op) => ({
      pos: latLonToWorldMeters(op.center[0], op.center[1]),
      halfW: op.width * 0.5 + 1.5,
    }));

    const out: PerimeterColliderSpec[] = [];
    for (let i = 0; i < boundary.length; i++) {
      const a: XZ = boundary[i];
      const b: XZ = boundary[(i + 1) % boundary.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.5) continue;
      const mx = (a[0] + b[0]) * 0.5;
      const mz = (a[1] + b[1]) * 0.5;

      let nearOpening = false;
      for (const op of openings) {
        if (Math.hypot(mx - op.pos[0], mz - op.pos[1]) < op.halfW + len * 0.25) {
          nearOpening = true;
          break;
        }
      }
      if (nearOpening) continue;

      const gy = sampleGroundHeight(mx, mz, 0);
      const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
      out.push({
        key: `perim-${i}`,
        position: [mx, gy + 5.0, mz],
        rotationY: yaw,
        halfArgs: [0.45, 9.0, len * 0.5],
      });
    }
    return out;
  }, [data, terrainVersion]);

  // Sunlit concrete/asphalt parking pads over OSM parking polygons so they stay paved
  const parkingPads = useMemo(() => {
    if (terrainVersion <= 0) return null;
    const positions: number[] = [];
    const uvs: number[] = [];

    for (const area of data.areas) {
      if (area.kind !== 'parking') continue;
      const pts = polygonToXZ(area.polygon);
      if (pts.length < 3) continue;
      const contour = pts.map(([x, z]) => new THREE.Vector2(x, -z));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      if (tris.length === 0) continue;

      // Guarantee upward winding in Three.js XZ plane
      const heights = pts.map(([x, z]) => sampleGroundHeight(x, z, 0) + 0.045);

      for (const [ia, ib, ic] of tris) {
        const ax = pts[ia][0], az = pts[ia][1], ay = heights[ia];
        const bx = pts[ib][0], bz = pts[ib][1], by = heights[ib];
        const cx = pts[ic][0], cz = pts[ic][1], cy = heights[ic];
        const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
        const order: [number, number, number][] =
          crossY >= 0
            ? [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]
            : [[ax, ay, az], [cx, cy, cz], [bx, by, bz]];
        for (const [vx, vy, vz] of order) {
          positions.push(vx, vy, vz);
          uvs.push(vx / 6.0, vz / 6.0);
        }
      }
    }

    if (positions.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();

    const pbr = getParkingPadPBR();
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      bumpMap: pbr.bumpMap,
      bumpScale: 0.02,
      roughnessMap: pbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      envMapIntensity: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    applyMaxAnisotropy(mat, maxAniso);
    return { geo, mat };
  }, [data, terrainVersion, maxAniso]);

  useEffect(() => {
    return () => {
      parkingPads?.geo.dispose();
      parkingPads?.mat.dispose();
    };
  }, [parkingPads]);

  useEffect(() => {
    for (const m of duskFacadeMats) activeDuskFacadeMaterials.add(m);
    for (const m of wetRoadMats) activeWetRoadMaterials.add(m);
    for (const m of lampGlowMats) activeLampGlowMaterials.add(m);
    for (const m of gateSignMats) activeGateSignMaterials.add(m);
    lastAppliedDusk = -1;
    lastAppliedRain = -1;

    groundColliderGroup.updateMatrixWorld(true);
    setCampusTerrainMeshes(walkableMeshes);
    setGlbStreetlampPositions(lampCentroids);

    return () => {
      for (const m of duskFacadeMats) activeDuskFacadeMaterials.delete(m);
      for (const m of wetRoadMats) activeWetRoadMaterials.delete(m);
      for (const m of lampGlowMats) activeLampGlowMaterials.delete(m);
      for (const m of gateSignMats) activeGateSignMaterials.delete(m);
      setCampusTerrainMeshes([]);
      setGlbStreetlampPositions([]);
    };
  }, [
    groundColliderGroup,
    walkableMeshes,
    duskFacadeMats,
    wetRoadMats,
    lampGlowMats,
    gateSignMats,
    lampCentroids,
  ]);

  useEffect(() => {
    return () => {
      clonedMaterials.forEach((m) => m.dispose());
      clonedGeometries.forEach((g) => g.dispose());
    };
  }, [clonedMaterials, clonedGeometries]);

  useFrame(() => {
    const dusk = playerRigState.lighting.duskFactor;
    const rain = playerRigState.lighting.rainFactor;
    if (
      Math.abs(dusk - lastAppliedDusk) < 0.002 &&
      Math.abs(rain - lastAppliedRain) < 0.002
    ) {
      return;
    }
    lastAppliedDusk = dusk;
    lastAppliedRain = rain;

    const facadeGlow = dusk * 0.34;
    for (const mat of activeDuskFacadeMaterials) {
      mat.emissiveIntensity = facadeGlow;
    }

    const roadRoughMult = THREE.MathUtils.lerp(1.0, 0.38, rain);
    const roadMetal = THREE.MathUtils.lerp(0.02, 0.09, rain);
    const roadEnv = THREE.MathUtils.lerp(0.42, 1.15, rain);
    for (const mat of activeWetRoadMaterials) {
      mat.roughness = roadRoughMult;
      mat.metalness = roadMetal;
      mat.envMapIntensity = roadEnv;
    }

    const lampGlow = 0.18 + Math.max(dusk, rain * 0.4) * 2.65;
    for (const mat of activeLampGlowMaterials) {
      mat.emissiveIntensity = lampGlow;
    }

    const signGlow = 0.55 + dusk * 1.25;
    for (const mat of activeGateSignMaterials) {
      mat.emissiveIntensity = signGlow;
    }
  });

  return (
    <group name="comsats-campus-glb-root">
      <RigidBody type="fixed" colliders="trimesh" friction={0.85}>
        <primitive object={groundColliderGroup} />
      </RigidBody>
      <RigidBody type="fixed" colliders="trimesh" friction={0.3}>
        <primitive object={buildingColliderGroup} />
      </RigidBody>
      {perimeterColliders.length > 0 && (
        <RigidBody type="fixed" colliders={false} friction={0.3}>
          {perimeterColliders.map((seg) => (
            <CuboidCollider
              key={seg.key}
              args={seg.halfArgs}
              position={seg.position}
              rotation={[0, seg.rotationY, 0]}
            />
          ))}
        </RigidBody>
      )}
      <primitive object={visualOnlyGroup} />
      {parkingPads && (
        <mesh
          name="comsats-parking-pads"
          geometry={parkingPads.geo}
          material={parkingPads.mat}
          receiveShadow
        />
      )}
    </group>
  );
}
