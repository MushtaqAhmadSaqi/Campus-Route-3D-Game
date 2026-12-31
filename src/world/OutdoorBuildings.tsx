import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData, OsmBuilding } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import type { PortalTemplate } from '../stores/useGameStore';
import {
  hash01,
  latLonToWorldMeters,
  parseBuildingHeight,
  pointInPolygonXZ,
  pointToSegmentProjection,
  polygonAreaXZ,
  polygonCentroidXZ,
  polygonToXZ,
  type XZ,
} from './osmProjection';
import {
  getRoofMembranePBR,
  getSandstoneConcretePBR,
  getTerracottaBrickPBR,
} from './ProceduralTextures';

export interface PortalDoorSpec {
  buildingId: number;
  buildingName: string;
  template: PortalTemplate;
  x: number;
  z: number;
  normalX: number;
  normalZ: number;
  yaw: number;
}

interface OutdoorBuildingsProps {
  data: CampusOsmData;
  onPortalsReady?: (portals: PortalDoorSpec[]) => void;
}

type MaterialBucket = 'sandstone' | 'terracotta' | 'utility';

interface WindowBaySpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  litAtDusk: boolean;
}

interface BoxPropSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  sx: number;
  sy: number;
  sz: number;
}

interface MosqueSpec {
  id: number;
  cx: number;
  cz: number;
  roofY: number;
  domeRadius: number;
  minaretOffsets: [number, number][];
}

const SKIP_WINDOW_TYPES = new Set([
  'shed',
  'garages',
  'parking',
  'greenhouse',
  'cabin',
  'carport',
]);

function bucketForBuilding(b: OsmBuilding): MaterialBucket {
  const mat = (b.tags['building:material'] || '').toLowerCase();
  if (mat.includes('brick')) return 'terracotta';
  const hay = `${b.name || ''} ${b.buildingType}`.toLowerCase();
  if (
    hay.includes('shed') ||
    hay.includes('parking') ||
    hay.includes('wash') ||
    hay.includes('store') ||
    hay.includes('power') ||
    hay.includes('mechanic') ||
    hay.includes('greenhouse') ||
    hay.includes('dugout') ||
    hay.includes('bus stand')
  ) {
    return 'utility';
  }
  if (
    hay.includes('cafe') ||
    hay.includes('service center') ||
    hay.includes('ssbc') ||
    hay.includes('faculty') ||
    hay.includes('studio') ||
    hash01(b.id * 17) < 0.28
  ) {
    return 'terracotta';
  }
  return 'sandstone';
}

function architecturalColorFor(b: OsmBuilding, bucket: MaterialBucket): THREE.Color {
  const colTag = b.tags['building:colour'];
  if (colTag) {
    try {
      return new THREE.Color(colTag);
    } catch {
      // Fallback to curated palette below
    }
  }
  const hay = `${b.name || ''} ${b.buildingType}`.toLowerCase();
  if (hay.includes('mosque') || hay.includes('masjid') || b.tags.amenity === 'place_of_worship') {
    return new THREE.Color('#f0ece3');
  }
  const v = (hash01(b.id * 23) - 0.5) * 0.08; // Subtle ±4% tonal variety
  if (bucket === 'terracotta') {
    return new THREE.Color('#d2b4a0').offsetHSL(0, 0, v);
  }
  if (bucket === 'utility') {
    return new THREE.Color('#b6b2aa').offsetHSL(0, 0, v * 0.6);
  }
  return new THREE.Color('#e6dfd3').offsetHSL(0, 0, v);
}

function templateForBuilding(b: OsmBuilding): PortalTemplate {
  const hay = `${b.name || ''} ${b.buildingType}`.toLowerCase();
  if (hay.includes('mosque') || hay.includes('masjid')) return 'mosque';
  if (hay.includes('library')) return 'library';
  if (hay.includes('cafe') || hay.includes('restaurant') || hay.includes('service center')) return 'cafe';
  if (hay.includes('lab') || hay.includes('chemistry') || hay.includes('nano') || hay.includes('computer')) {
    return 'cs-lab';
  }
  return 'lecture-hall';
}

function isPortalCandidate(b: OsmBuilding): boolean {
  if (b.hasOsmIndoor || b.selfIndoorRoom || !b.name) return false;
  const hay = `${b.name} ${b.buildingType}`.toLowerCase();
  const skip = [
    'parking',
    'bus stand',
    'bus wash',
    'desk',
    'ablution',
    'store',
    'power house',
    'mechanic',
    'securitas',
    'nursery',
    'greenhouse',
    'construction',
    'dugout',
  ];
  return !skip.some((k) => hay.includes(k));
}

function paintVertexColor(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function mergeGeos(geos: THREE.BufferGeometry[], includeColor = false): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of list) total += g.getAttribute('position')?.count ?? 0;
  if (total === 0) return null;

  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);
  const colors = includeColor ? new Float32Array(total * 3) : null;
  let offset = 0;

  for (const g of list) {
    const pos = g.getAttribute('position');
    if (!pos) continue;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const col = g.getAttribute('color');
    positions.set(pos.array as Float32Array, offset * 3);
    if (norm) normals.set(norm.array as Float32Array, offset * 3);
    if (uv) uvs.set(uv.array as Float32Array, offset * 2);
    if (colors) {
      if (col) {
        colors.set(col.array as Float32Array, offset * 3);
      } else {
        colors.fill(1, offset * 3, (offset + pos.count) * 3);
      }
    }
    offset += pos.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out;
}

function buildGabledRoofGeometry(pts: XZ[], eaveY: number, ridgeH: number): THREE.BufferGeometry | null {
  if (pts.length < 3) return null;
  const centroid = polygonCentroidXZ(pts);
  // Find longest edge direction for the gable ridge axis
  let bestLen = 0;
  let ax = 1;
  let az = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const dx = p2[0] - p1[0];
    const dz = p2[1] - p1[1];
    const len = Math.hypot(dx, dz);
    if (len > bestLen) {
      bestLen = len;
      ax = dx / len;
      az = dz / len;
    }
  }
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  const vx = -az;
  const vz = ax;
  for (const [x, z] of pts) {
    const rx = x - centroid[0];
    const rz = z - centroid[1];
    const u = rx * ax + rz * az;
    const v = rx * vx + rz * vz;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const lenU = maxU - minU + 0.5;
  const lenV = maxV - minV + 0.5;
  const midU = (minU + maxU) * 0.5;
  const midV = (minV + maxV) * 0.5;

  const shape = new THREE.Shape();
  shape.moveTo(-lenV * 0.5, 0);
  shape.lineTo(lenV * 0.5, 0);
  shape.lineTo(0, ridgeH);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: lenU, bevelEnabled: false });
  geo.translate(0, 0, -lenU * 0.5);
  // Local shape X is across-ridge (v), Y is up, Z is along-ridge (u)
  const rotY = Math.atan2(ax, az);
  geo.rotateY(rotY);
  const cx = centroid[0] + ax * midU + vx * midV;
  const cz = centroid[1] + az * midU + vz * midV;
  geo.translate(cx, eaveY, cz);
  geo.computeVertexNormals();
  return geo;
}

function buildSplitBuildingGeos(
  b: OsmBuilding,
  pts: XZ[],
  height: number,
  tint: THREE.Color
): {
  wallGeo: THREE.BufferGeometry;
  roofGeo: THREE.BufferGeometry;
  gabledRoofGeo: THREE.BufferGeometry | null;
  parapetGeo: THREE.BufferGeometry | null;
  copingGeo: THREE.BufferGeometry | null;
  plinthGeo: THREE.BufferGeometry | null;
  colliderGeo: THREE.BufferGeometry;
} {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], -pts[i][1]);
  }
  shape.closePath();

  const rawExtrude = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 1,
  });
  rawExtrude.rotateX(-Math.PI / 2);
  const nonIdx = rawExtrude.index ? rawExtrude.toNonIndexed() : rawExtrude;
  if (nonIdx !== rawExtrude) rawExtrude.dispose();
  nonIdx.computeVertexNormals();

  const pos = nonIdx.getAttribute('position');
  const norm = nonIdx.getAttribute('normal');

  const wallPos: number[] = [];
  const wallNorm: number[] = [];
  const wallUv: number[] = [];
  const roofPos: number[] = [];
  const roofNorm: number[] = [];
  const roofUv: number[] = [];

  for (let i = 0; i < pos.count; i += 3) {
    const ny = (norm.getY(i) + norm.getY(i + 1) + norm.getY(i + 2)) / 3;
    const isWall = Math.abs(ny) < 0.5;
    const isRoof = ny >= 0.5;
    if (!isWall && !isRoof) continue;

    const nx = Math.abs((norm.getX(i) + norm.getX(i + 1) + norm.getX(i + 2)) / 3);
    const nz = Math.abs((norm.getZ(i) + norm.getZ(i + 1) + norm.getZ(i + 2)) / 3);

    for (let k = 0; k < 3; k++) {
      const vx = pos.getX(i + k);
      const vy = pos.getY(i + k);
      const vz = pos.getZ(i + k);
      const vnx = norm.getX(i + k);
      const vny = norm.getY(i + k);
      const vnz = norm.getZ(i + k);

      if (isWall) {
        wallPos.push(vx, vy, vz);
        wallNorm.push(vnx, vny, vnz);
        const horiz = nx > nz ? vz : vx;
        wallUv.push(horiz / 4.2, vy / 3.2);
      } else {
        roofPos.push(vx, vy, vz);
        roofNorm.push(vnx, vny, vnz);
        roofUv.push(vx / 7.5, vz / 7.5);
      }
    }
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wallNorm, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2));
  paintVertexColor(wallGeo, tint);

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
  roofGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roofNorm, 3));
  roofGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roofUv, 2));

  const isGabled = (b.tags['roof:shape'] || '').toLowerCase() === 'gabled';
  const gabledRoofGeo = isGabled
    ? buildGabledRoofGeometry(pts, height, Math.min(3.2, Math.max(1.4, height * 0.28)))
    : null;

  const parapetParts: THREE.BufferGeometry[] = [];
  const copingParts: THREE.BufferGeometry[] = [];
  const plinthParts: THREE.BufferGeometry[] = [];
  const isUtilityTiny = b.buildingType === 'greenhouse' || height < 3.6;

  if (!isUtilityTiny) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % pts.length];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.8) continue;
      const rotY = -Math.atan2(dz, dx);
      const mx = (a[0] + c[0]) * 0.5;
      const mz = (a[1] + c[1]) * 0.5;

      // Ground architectural stone plinth band (0..0.75m)
      const pBox = new THREE.BoxGeometry(len + 0.14, 0.78, 0.16);
      pBox.rotateY(rotY);
      pBox.translate(mx, 0.39, mz);
      plinthParts.push(pBox);

      if (!isGabled) {
        // Raised roof parapet wall + dark slate coping cap
        const rimH = 0.54;
        const rimThick = 0.34;
        const rBox = new THREE.BoxGeometry(len + rimThick * 0.5, rimH, rimThick);
        rBox.rotateY(rotY);
        rBox.translate(mx, height + rimH * 0.5 - 0.04, mz);
        parapetParts.push(rBox);

        const cBox = new THREE.BoxGeometry(len + rimThick * 0.75, 0.09, rimThick + 0.1);
        cBox.rotateY(rotY);
        cBox.translate(mx, height + rimH + 0.01, mz);
        copingParts.push(cBox);
      }
    }
  }

  return {
    wallGeo,
    roofGeo,
    gabledRoofGeo,
    parapetGeo: mergeGeos(parapetParts),
    copingGeo: mergeGeos(copingParts),
    plinthGeo: mergeGeos(plinthParts),
    colliderGeo: nonIdx,
  };
}

function CampusMosqueSuperstructure({ spec }: { spec: MosqueSpec }) {
  const domeGeo = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    const r = spec.domeRadius;
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const angle = t * Math.PI * 0.52;
      const rad = Math.max(0.02, Math.cos(angle) * r * (1 + 0.08 * Math.sin(t * Math.PI)));
      const y = Math.sin(angle) * r * 1.15;
      pts.push(new THREE.Vector2(rad, y));
    }
    return new THREE.LatheGeometry(pts, 28);
  }, [spec.domeRadius]);

  useEffect(() => {
    return () => {
      domeGeo.dispose();
    };
  }, [domeGeo]);

  return (
    <group position={[spec.cx, spec.roofY, spec.cz]} name="comsats-mosque-dome">
      {/* Octagonal stone drum */}
      <mesh position={[0, 1.35, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[spec.domeRadius * 1.04, spec.domeRadius * 1.08, 2.7, 8]} />
        <meshStandardMaterial color="#e8e1d5" roughness={0.82} />
      </mesh>
      {/* Drum dark accent collar */}
      <mesh position={[0, 2.72, 0]} castShadow>
        <cylinderGeometry args={[spec.domeRadius * 1.08, spec.domeRadius * 1.08, 0.24, 16]} />
        <meshStandardMaterial color="#2f4f4a" roughness={0.55} metalness={0.2} />
      </mesh>
      {/* Ivory-white ribbed dome */}
      <mesh geometry={domeGeo} position={[0, 2.78, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#f5f3ee" roughness={0.42} metalness={0.08} />
      </mesh>
      {/* Brass crescent finial spire */}
      <mesh position={[0, 2.78 + spec.domeRadius * 1.15 + 1.05, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.12, 2.1, 8]} />
        <meshStandardMaterial color="#c9a24c" roughness={0.28} metalness={0.85} />
      </mesh>
      <mesh position={[0, 2.78 + spec.domeRadius * 1.15 + 2.25, 0]}>
        <torusGeometry args={[0.38, 0.065, 8, 20, Math.PI * 1.55]} />
        <meshStandardMaterial color="#d4b15f" roughness={0.24} metalness={0.88} />
      </mesh>

      {/* Four slender corner minarets */}
      {spec.minaretOffsets.map(([ox, oz], i) => (
        <group key={i} position={[ox, 0, oz]}>
          <mesh position={[0, 1.4, 0]} castShadow>
            <boxGeometry args={[1.9, 2.8, 1.9]} />
            <meshStandardMaterial color="#e4ddd1" roughness={0.84} />
          </mesh>
          <mesh position={[0, 7.6, 0]} castShadow>
            <cylinderGeometry args={[0.62, 0.78, 10.5, 8]} />
            <meshStandardMaterial color="#ece6db" roughness={0.8} />
          </mesh>
          {/* Gallery balcony */}
          <mesh position={[0, 12.85, 0]} castShadow>
            <cylinderGeometry args={[1.08, 0.85, 0.65, 10]} />
            <meshStandardMaterial color="#2f4f4a" roughness={0.55} />
          </mesh>
          {/* Upper lantern shaft */}
          <mesh position={[0, 14.3, 0]} castShadow>
            <cylinderGeometry args={[0.46, 0.5, 2.4, 8]} />
            <meshStandardMaterial color="#f0ece3" roughness={0.78} />
          </mesh>
          {/* Pointed cap + brass finial */}
          <mesh position={[0, 16.45, 0]} castShadow>
            <coneGeometry args={[0.56, 2.1, 10]} />
            <meshStandardMaterial color="#f5f3ee" roughness={0.4} />
          </mesh>
          <mesh position={[0, 17.95, 0]}>
            <cylinderGeometry args={[0.03, 0.06, 1.0, 6]} />
            <meshStandardMaterial color="#c9a24c" roughness={0.25} metalness={0.88} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function OutdoorBuildings({ data, onPortalsReady }: OutdoorBuildingsProps) {
  const sandstone = useMemo(() => getSandstoneConcretePBR(), []);
  const terracotta = useMemo(() => getTerracottaBrickPBR(), []);
  const roofPBR = useMemo(() => getRoofMembranePBR(), []);

  const litWindowMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const {
    bucketMeshes,
    mergedRoofGeo,
    mergedGabledGeo,
    mergedParapetGeo,
    mergedCopingGeo,
    mergedPlinthGeo,
    colliderGeo,
    portals,
    darkWindows,
    litWindows,
    hvacUnits,
    waterTanks,
    solarPanels,
    mosques,
  } = useMemo(() => {
    const buckets: Record<MaterialBucket, THREE.BufferGeometry[]> = {
      sandstone: [],
      terracotta: [],
      utility: [],
    };
    const roofs: THREE.BufferGeometry[] = [];
    const gabledRoofs: THREE.BufferGeometry[] = [];
    const parapets: THREE.BufferGeometry[] = [];
    const copings: THREE.BufferGeometry[] = [];
    const plinths: THREE.BufferGeometry[] = [];
    const allForCollider: THREE.BufferGeometry[] = [];
    const portalList: PortalDoorSpec[] = [];
    const darkWinList: WindowBaySpec[] = [];
    const litWinList: WindowBaySpec[] = [];
    const hvacList: BoxPropSpec[] = [];
    const tankList: BoxPropSpec[] = [];
    const solarList: BoxPropSpec[] = [];
    const mosqueList: MosqueSpec[] = [];
    const mainGateXZ = latLonToWorldMeters(data.mainGate.center[0], data.mainGate.center[1]);

    for (const b of data.buildings) {
      if (b.hasOsmIndoor || b.selfIndoorRoom) continue;
      const pts = polygonToXZ(b.polygon);
      if (pts.length < 3) continue;
      const height = parseBuildingHeight(b);
      const area = polygonAreaXZ(pts);
      const centroid = polygonCentroidXZ(pts);
      if (
        !b.name &&
        (b.buildingType === 'guardhouse' || area < 90) &&
        Math.hypot(centroid[0] - mainGateXZ[0], centroid[1] - mainGateXZ[1]) < 14
      ) {
        continue;
      }

      const bucket = bucketForBuilding(b);
      const tint = architecturalColorFor(b, bucket);
      const built = buildSplitBuildingGeos(b, pts, height, tint);

      buckets[bucket].push(built.wallGeo);
      roofs.push(built.roofGeo);
      if (built.gabledRoofGeo) gabledRoofs.push(built.gabledRoofGeo);
      if (built.parapetGeo) parapets.push(built.parapetGeo);
      if (built.copingGeo) copings.push(built.copingGeo);
      if (built.plinthGeo) plinths.push(built.plinthGeo);
      allForCollider.push(built.colliderGeo);

      // Campus Mosque architectural dome & minarets
      const hay = `${b.name || ''} ${b.buildingType}`.toLowerCase();
      const isMainMosque =
        (b.tags.amenity === 'place_of_worship' || b.buildingType === 'mosque' || hay.includes('mosque')) &&
        !hay.includes('ablution') &&
        area > 80;
      if (isMainMosque) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const [x, z] of pts) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
        const halfW = Math.min(13, (maxX - minX) * 0.42);
        const halfD = Math.min(13, (maxZ - minZ) * 0.42);
        const domeR = Math.max(4.0, Math.min(7.2, Math.min(halfW, halfD) * 0.62));
        mosqueList.push({
          id: b.id,
          cx: centroid[0],
          cz: centroid[1],
          roofY: height,
          domeRadius: domeR,
          minaretOffsets: [
            [-halfW, -halfD],
            [halfW, -halfD],
            [-halfW, halfD],
            [halfW, halfD],
          ],
        });
      }

      // Recessed 3D reflective architectural glass windows on eligible facades
      const skipWins =
        SKIP_WINDOW_TYPES.has((b.buildingType || '').toLowerCase()) ||
        height < 4.2 ||
        bucket === 'utility';
      if (!skipWins) {
        const floorCount = Math.max(1, Math.min(6, Math.floor((height - 0.9) / 3.2)));
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i];
          const c = pts[(i + 1) % pts.length];
          const dx = c[0] - a[0];
          const dz = c[1] - a[1];
          const len = Math.hypot(dx, dz);
          if (len < 3.8) continue;

          const ux = dx / len;
          const uz = dz / len;
          // Robust outward normal test via pointInPolygonXZ
          let nx = -uz;
          let nz = ux;
          const mx = (a[0] + c[0]) * 0.5;
          const mz = (a[1] + c[1]) * 0.5;
          if (pointInPolygonXZ([mx + nx * 0.45, mz + nz * 0.45], pts)) {
            nx = uz;
            nz = -ux;
          }
          const yaw = Math.atan2(nx, nz);

          const cols = Math.max(1, Math.min(10, Math.floor((len - 1.4) / 3.2)));
          for (let f = 0; f < floorCount; f++) {
            const wy = f === 0 ? 2.1 : 1.9 + f * 3.18;
            if (wy + 0.95 > height) continue;

            for (let col = 0; col < cols; col++) {
              const along = 0.7 + ((col + 0.5) / cols) * (len - 1.4);
              const wx = a[0] + ux * along + nx * 0.06;
              const wz = a[1] + uz * along + nz * 0.06;
              const seed = b.id * 31 + i * 17 + f * 13 + col * 7;
              const isLit = hash01(seed) > 0.34;
              const spec: WindowBaySpec = {
                x: wx,
                y: wy,
                z: wz,
                yaw,
                w: 1.72,
                h: 1.38,
                litAtDusk: isLit,
              };
              if (isLit) litWinList.push(spec);
              else darkWinList.push(spec);
            }
          }
        }
      }

      // Rooftop mechanical details (HVAC chillers, overhead water tanks, solar arrays)
      if (!built.gabledRoofGeo && !isMainMosque && area > 120 && bucket !== 'utility' && height >= 5.5) {
        const seed = b.id * 11;
        const rotY = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
        const perpX = Math.cos(rotY);
        const perpZ = -Math.sin(rotY);
        const fwdX = Math.sin(rotY);
        const fwdZ = Math.cos(rotY);

        // HVAC unit near centroid
        const hPosX = centroid[0] + fwdX * 1.5;
        const hPosZ = centroid[1] + fwdZ * 1.5;
        if (pointInPolygonXZ([hPosX, hPosZ], pts)) {
          hvacList.push({ x: hPosX, y: height + 0.55, z: hPosZ, yaw: rotY, sx: 2.2, sy: 1.1, sz: 1.6 });
        }

        // Overhead concrete water tank (common on Islamabad rooftops)
        const tPosX = centroid[0] - fwdX * 2.8 + perpX * 1.8;
        const tPosZ = centroid[1] - fwdZ * 2.8 + perpZ * 1.8;
        if (pointInPolygonXZ([tPosX, tPosZ], pts)) {
          tankList.push({ x: tPosX, y: height + 0.9, z: tPosZ, yaw: rotY, sx: 1.4, sy: 1.8, sz: 1.4 });
        }

        // Tilted photovoltaic solar panel array on ~55% of major blocks
        if (area > 220 && hash01(seed + 5) < 0.55) {
          for (let row = 0; row < 2; row++) {
            const sx = centroid[0] + (row === 0 ? -3.0 : 3.0);
            const sz = centroid[1] + (hash01(seed + row) - 0.5) * 4;
            if (pointInPolygonXZ([sx, sz], pts)) {
              solarList.push({ x: sx, y: height + 0.58, z: sz, yaw: 0, sx: 3.4, sy: 0.08, sz: 1.75 });
            }
          }
        }
      }

      if (isPortalCandidate(b)) {
        const rawDoor = b.entrancePoint
          ? latLonToWorldMeters(b.entrancePoint[0], b.entrancePoint[1])
          : centroid;

        let bestX = rawDoor[0];
        let bestZ = rawDoor[1];
        let bestDist = Infinity;
        for (let i = 0; i < pts.length; i++) {
          const proj = pointToSegmentProjection(rawDoor, pts[i], pts[(i + 1) % pts.length]);
          if (proj.dist < bestDist) {
            bestDist = proj.dist;
            bestX = proj.closest[0];
            bestZ = proj.closest[1];
          }
        }

        let nx = bestX - centroid[0];
        let nz = bestZ - centroid[1];
        const len = Math.hypot(nx, nz) || 1;
        nx /= len;
        nz /= len;

        portalList.push({
          buildingId: b.id,
          buildingName: b.name!,
          template: templateForBuilding(b),
          x: bestX + nx * 1.15,
          z: bestZ + nz * 1.15,
          normalX: nx,
          normalZ: nz,
          yaw: Math.atan2(nx, nz),
        });
      }
    }

    return {
      bucketMeshes: {
        sandstone: mergeGeos(buckets.sandstone, true),
        terracotta: mergeGeos(buckets.terracotta, true),
        utility: mergeGeos(buckets.utility, true),
      },
      mergedRoofGeo: mergeGeos(roofs),
      mergedGabledGeo: mergeGeos(gabledRoofs),
      mergedParapetGeo: mergeGeos(parapets),
      mergedCopingGeo: mergeGeos(copings),
      mergedPlinthGeo: mergeGeos(plinths),
      colliderGeo: mergeGeos(allForCollider),
      portals: portalList,
      darkWindows: darkWinList,
      litWindows: litWinList,
      hvacUnits: hvacList,
      waterTanks: tankList,
      solarPanels: solarList,
      mosques: mosqueList,
    };
  }, [data]);

  const darkFrameRef = useRef<THREE.InstancedMesh>(null);
  const darkPaneRef = useRef<THREE.InstancedMesh>(null);
  const litFrameRef = useRef<THREE.InstancedMesh>(null);
  const litPaneRef = useRef<THREE.InstancedMesh>(null);
  const hvacRef = useRef<THREE.InstancedMesh>(null);
  const tankRef = useRef<THREE.InstancedMesh>(null);
  const solarRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();

    const sets: [WindowBaySpec[], THREE.InstancedMesh | null, THREE.InstancedMesh | null][] = [
      [darkWindows, darkFrameRef.current, darkPaneRef.current],
      [litWindows, litFrameRef.current, litPaneRef.current],
    ];
    for (const [list, frameMesh, paneMesh] of sets) {
      if (!frameMesh || !paneMesh || list.length === 0) continue;
      list.forEach((w, i) => {
        dummy.position.set(w.x, w.y, w.z);
        dummy.rotation.set(0, w.yaw, 0);
        dummy.scale.set(w.w, w.h, 0.08);
        dummy.updateMatrix();
        frameMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(
          w.x + Math.sin(w.yaw) * 0.055,
          w.y,
          w.z + Math.cos(w.yaw) * 0.055
        );
        dummy.scale.set(w.w - 0.16, w.h - 0.16, 0.03);
        dummy.updateMatrix();
        paneMesh.setMatrixAt(i, dummy.matrix);
      });
      frameMesh.instanceMatrix.needsUpdate = true;
      paneMesh.instanceMatrix.needsUpdate = true;
    }

    if (hvacRef.current && hvacUnits.length > 0) {
      hvacUnits.forEach((u, i) => {
        dummy.position.set(u.x, u.y, u.z);
        dummy.rotation.set(0, u.yaw, 0);
        dummy.scale.set(u.sx, u.sy, u.sz);
        dummy.updateMatrix();
        hvacRef.current!.setMatrixAt(i, dummy.matrix);
      });
      hvacRef.current.instanceMatrix.needsUpdate = true;
    }

    if (tankRef.current && waterTanks.length > 0) {
      waterTanks.forEach((u, i) => {
        dummy.position.set(u.x, u.y, u.z);
        dummy.rotation.set(0, u.yaw, 0);
        dummy.scale.set(u.sx, u.sy, u.sz);
        dummy.updateMatrix();
        tankRef.current!.setMatrixAt(i, dummy.matrix);
      });
      tankRef.current.instanceMatrix.needsUpdate = true;
    }

    if (solarRef.current && solarPanels.length > 0) {
      solarPanels.forEach((u, i) => {
        dummy.position.set(u.x, u.y, u.z);
        dummy.rotation.set(0.38, 0, 0); // Tilted ~22 deg south toward Islamabad sun
        dummy.scale.set(u.sx, u.sy, u.sz);
        dummy.updateMatrix();
        solarRef.current!.setMatrixAt(i, dummy.matrix);
      });
      solarRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [darkWindows, litWindows, hvacUnits, waterTanks, solarPanels]);

  useEffect(() => {
    onPortalsReady?.(portals);
  }, [portals, onPortalsReady]);

  useEffect(() => {
    return () => {
      Object.values(bucketMeshes).forEach((g) => g?.dispose());
      mergedRoofGeo?.dispose();
      mergedGabledGeo?.dispose();
      mergedParapetGeo?.dispose();
      mergedCopingGeo?.dispose();
      mergedPlinthGeo?.dispose();
      colliderGeo?.dispose();
    };
  }, [
    bucketMeshes,
    mergedRoofGeo,
    mergedGabledGeo,
    mergedParapetGeo,
    mergedCopingGeo,
    mergedPlinthGeo,
    colliderGeo,
  ]);

  // Smoothly illuminate interior dusk windows inside the recessed glass panes
  useFrame(() => {
    const dusk = playerRigState.lighting.duskFactor;
    if (litWindowMatRef.current) {
      litWindowMatRef.current.emissiveIntensity = dusk * 1.35;
    }
  });

  return (
    <group name="outdoor-buildings">
      {/* Sandstone / warm architectural concrete facades */}
      {bucketMeshes.sandstone && (
        <mesh geometry={bucketMeshes.sandstone} castShadow receiveShadow>
          <meshStandardMaterial
            vertexColors
            map={sandstone.map}
            bumpMap={sandstone.bumpMap}
            bumpScale={0.03}
            roughnessMap={sandstone.roughnessMap}
            roughness={0.86}
            metalness={0.04}
          />
        </mesh>
      )}

      {/* Exposed terracotta red-brown brick facades */}
      {bucketMeshes.terracotta && (
        <mesh geometry={bucketMeshes.terracotta} castShadow receiveShadow>
          <meshStandardMaterial
            vertexColors
            map={terracotta.map}
            bumpMap={terracotta.bumpMap}
            bumpScale={0.045}
            roughnessMap={terracotta.roughnessMap}
            roughness={0.89}
            metalness={0.03}
          />
        </mesh>
      )}

      {/* Utility / parking / shed masonry */}
      {bucketMeshes.utility && (
        <mesh geometry={bucketMeshes.utility} castShadow receiveShadow>
          <meshStandardMaterial
            vertexColors
            map={roofPBR.map}
            bumpMap={roofPBR.bumpMap}
            bumpScale={0.02}
            roughness={0.9}
          />
        </mesh>
      )}

      {/* Dark ground architectural plinths */}
      {mergedPlinthGeo && (
        <mesh geometry={mergedPlinthGeo} castShadow receiveShadow>
          <meshStandardMaterial color="#6e685f" roughness={0.88} />
        </mesh>
      )}

      {/* Weathered concrete flat roofs */}
      {mergedRoofGeo && (
        <mesh geometry={mergedRoofGeo} castShadow receiveShadow>
          <meshStandardMaterial
            map={roofPBR.map}
            bumpMap={roofPBR.bumpMap}
            bumpScale={0.025}
            roughnessMap={roofPBR.roughnessMap}
            color="#c6c0b6"
            roughness={0.92}
          />
        </mesh>
      )}

      {/* Pitched gabled roofs where OSM roof:shape=gabled */}
      {mergedGabledGeo && (
        <mesh geometry={mergedGabledGeo} castShadow receiveShadow>
          <meshStandardMaterial color="#6a483c" roughness={0.84} />
        </mesh>
      )}

      {/* Raised roof parapets + dark stone coping caps */}
      {mergedParapetGeo && (
        <mesh geometry={mergedParapetGeo} castShadow receiveShadow>
          <meshStandardMaterial color="#cfc6b8" roughness={0.86} />
        </mesh>
      )}
      {mergedCopingGeo && (
        <mesh geometry={mergedCopingGeo} castShadow receiveShadow>
          <meshStandardMaterial color="#3c4248" roughness={0.68} metalness={0.18} />
        </mesh>
      )}

      {/* Recessed 3D reflective architectural glass windows (unlit at dusk) */}
      {darkWindows.length > 0 && (
        <>
          <instancedMesh ref={darkFrameRef} args={[undefined, undefined, darkWindows.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color="#272f38" roughness={0.44} metalness={0.65} />
          </instancedMesh>
          <instancedMesh ref={darkPaneRef} args={[undefined, undefined, darkWindows.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              color="#142230"
              roughness={0.12}
              metalness={0.72}
              envMapIntensity={1.55}
            />
          </instancedMesh>
        </>
      )}

      {/* Recessed 3D reflective glass windows (warm interior glow at dusk) */}
      {litWindows.length > 0 && (
        <>
          <instancedMesh ref={litFrameRef} args={[undefined, undefined, litWindows.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color="#272f38" roughness={0.44} metalness={0.65} />
          </instancedMesh>
          <instancedMesh ref={litPaneRef} args={[undefined, undefined, litWindows.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial
              ref={litWindowMatRef}
              color="#182a3b"
              emissive="#f7c978"
              emissiveIntensity={0}
              roughness={0.12}
              metalness={0.72}
              envMapIntensity={1.55}
            />
          </instancedMesh>
        </>
      )}

      {/* Rooftop HVAC units, Islamabad water tanks & solar panel arrays */}
      {hvacUnits.length > 0 && (
        <instancedMesh ref={hvacRef} args={[undefined, undefined, hvacUnits.length]} castShadow receiveShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#868e96" roughness={0.62} metalness={0.38} />
        </instancedMesh>
      )}
      {waterTanks.length > 0 && (
        <instancedMesh ref={tankRef} args={[undefined, undefined, waterTanks.length]} castShadow receiveShadow>
          <cylinderGeometry args={[0.48, 0.5, 1, 10]} />
          <meshStandardMaterial color="#b7b0a4" roughness={0.86} />
        </instancedMesh>
      )}
      {solarPanels.length > 0 && (
        <instancedMesh ref={solarRef} args={[undefined, undefined, solarPanels.length]} castShadow receiveShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial
            color="#192842"
            roughness={0.16}
            metalness={0.72}
            envMapIntensity={1.4}
          />
        </instancedMesh>
      )}

      {/* Campus Mosque Dome & Minarets */}
      {mosques.map((spec) => (
        <CampusMosqueSuperstructure key={spec.id} spec={spec} />
      ))}

      {/* Single static trimesh collider for accurate concave building footprints */}
      {colliderGeo && (
        <RigidBody type="fixed" colliders="trimesh" friction={0}>
          <mesh geometry={colliderGeo} visible={false} />
        </RigidBody>
      )}

      {/* Subtle architectural entrance portal cues (slate & warm brass, zero neon) */}
      {portals.map((p) => (
        <group key={p.buildingId} position={[p.x, 0.04, p.z]} rotation={[0, p.yaw, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.68, 0.88, 28]} />
            <meshStandardMaterial
              color="#c8a55b"
              emissive="#a68038"
              emissiveIntensity={0.35}
              transparent
              opacity={0.75}
              side={THREE.DoubleSide}
              polygonOffset
              polygonOffsetFactor={-2}
              polygonOffsetUnits={-2}
            />
          </mesh>
          <mesh position={[0, 1.12, -0.55]}>
            <boxGeometry args={[1.55, 2.24, 0.1]} />
            <meshStandardMaterial
              color="#2c3e4f"
              roughness={0.18}
              metalness={0.6}
              transparent
              opacity={0.28}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
