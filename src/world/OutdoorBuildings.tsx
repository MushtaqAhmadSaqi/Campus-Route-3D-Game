import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData, OsmBuilding } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import type { PortalTemplate } from '../stores/useGameStore';
import {
  latLonToWorldMeters,
  parseBuildingHeight,
  pointToSegmentProjection,
  polygonCentroidXZ,
  polygonToXZ,
  type XZ,
} from './osmProjection';
import { getBuildingFacadeTextures, getRoofTexture } from './ProceduralTextures';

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

type PaletteBucket = 'university' | 'commercial' | 'mosque' | 'lab' | 'utility';

const PALETTE_COLORS: Record<PaletteBucket, string> = {
  university: '#e6ded2',
  commercial: '#e0bfa5',
  mosque: '#f0ede6',
  lab: '#d2dbe3',
  utility: '#a4aab3',
};

function bucketForBuilding(b: OsmBuilding): PaletteBucket {
  const hay = `${b.name || ''} ${b.buildingType}`.toLowerCase();
  if (hay.includes('mosque') || hay.includes('masjid') || hay.includes('worship')) {
    return 'mosque';
  }
  if (hay.includes('cafe') || hay.includes('restaurant') || hay.includes('commercial') || hay.includes('food')) {
    return 'commercial';
  }
  if (hay.includes('lab') || hay.includes('chemistry') || hay.includes('physics') || hay.includes('office')) {
    return 'lab';
  }
  if (hay.includes('shed') || hay.includes('parking') || hay.includes('wash') || hay.includes('store') || hay.includes('power') || hay.includes('cabin') || hay.includes('greenhouse')) {
    return 'utility';
  }
  return 'university';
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
  const skip = ['parking', 'bus stand', 'bus wash', 'desk', 'ablution', 'store', 'power house', 'mechanic', 'securitas', 'nursery', 'greenhouse', 'construction', 'dugout'];
  if (skip.some((k) => hay.includes(k))) return false;
  return true;
}

function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  const list = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of list) total += g.getAttribute('position')?.count ?? 0;
  if (total === 0) return null;

  const positions = new Float32Array(total * 3);
  const normals = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);
  let offset = 0;

  for (const g of list) {
    const pos = g.getAttribute('position');
    if (!pos) continue;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    positions.set(pos.array as Float32Array, offset * 3);
    if (norm) normals.set(norm.array as Float32Array, offset * 3);
    if (uv) {
      uvs.set(uv.array as Float32Array, offset * 2);
    }
    offset += pos.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return out;
}

function buildSplitBuildingGeos(
  b: OsmBuilding,
  pts: XZ[],
  height: number
): {
  wallGeo: THREE.BufferGeometry;
  roofGeo: THREE.BufferGeometry;
  parapetGeo: THREE.BufferGeometry | null;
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
        roofUv.push(vx / 6.0, vz / 6.0);
      }
    }
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wallNorm, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2));

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
  roofGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roofNorm, 3));
  roofGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roofUv, 2));

  // Crisp roof parapet trim border along perimeter edges (skip tiny sheds)
  const parapetParts: THREE.BufferGeometry[] = [];
  if (height >= 4.0 && !(b.buildingType === 'greenhouse')) {
    const rimH = 0.36;
    const rimThick = 0.32;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % pts.length];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.8) continue;
      const box = new THREE.BoxGeometry(len + rimThick * 0.5, rimH, rimThick);
      box.rotateY(-Math.atan2(dz, dx));
      box.translate((a[0] + c[0]) * 0.5, height + rimH * 0.5 - 0.04, (a[1] + c[1]) * 0.5);
      parapetParts.push(box);
    }
  }

  return {
    wallGeo,
    roofGeo,
    parapetGeo: mergeGeos(parapetParts),
    colliderGeo: nonIdx,
  };
}

export function OutdoorBuildings({ data, onPortalsReady }: OutdoorBuildingsProps) {
  const facadeTextures = useMemo(() => getBuildingFacadeTextures(), []);
  const roofTexture = useMemo(() => getRoofTexture(), []);
  const facadeMatRefs = useRef<Partial<Record<PaletteBucket, THREE.MeshStandardMaterial | null>>>({});

  const { bucketMeshes, mergedRoofGeo, mergedParapetGeo, colliderGeo, portals } = useMemo(() => {
    const buckets: Record<PaletteBucket, THREE.BufferGeometry[]> = {
      university: [],
      commercial: [],
      mosque: [],
      lab: [],
      utility: [],
    };
    const roofs: THREE.BufferGeometry[] = [];
    const parapets: THREE.BufferGeometry[] = [];
    const allForCollider: THREE.BufferGeometry[] = [];
    const portalList: PortalDoorSpec[] = [];

    for (const b of data.buildings) {
      if (b.hasOsmIndoor || b.selfIndoorRoom) continue;
      const pts = polygonToXZ(b.polygon);
      if (pts.length < 3) continue;
      const height = parseBuildingHeight(b);

      const built = buildSplitBuildingGeos(b, pts, height);
      const bucket = bucketForBuilding(b);
      buckets[bucket].push(built.wallGeo);
      roofs.push(built.roofGeo);
      if (built.parapetGeo) parapets.push(built.parapetGeo);
      allForCollider.push(built.colliderGeo);

      if (isPortalCandidate(b)) {
        const centroid = polygonCentroidXZ(pts);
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

    const mergedBuckets: Record<PaletteBucket, THREE.BufferGeometry | null> = {
      university: mergeGeos(buckets.university),
      commercial: mergeGeos(buckets.commercial),
      mosque: mergeGeos(buckets.mosque),
      lab: mergeGeos(buckets.lab),
      utility: mergeGeos(buckets.utility),
    };

    return {
      bucketMeshes: mergedBuckets,
      mergedRoofGeo: mergeGeos(roofs),
      mergedParapetGeo: mergeGeos(parapets),
      colliderGeo: mergeGeos(allForCollider),
      portals: portalList,
    };
  }, [data]);

  useEffect(() => {
    onPortalsReady?.(portals);
  }, [portals, onPortalsReady]);

  useEffect(() => {
    return () => {
      Object.values(bucketMeshes).forEach((g) => g?.dispose());
      mergedRoofGeo?.dispose();
      mergedParapetGeo?.dispose();
      colliderGeo?.dispose();
    };
  }, [bucketMeshes, mergedRoofGeo, mergedParapetGeo, colliderGeo]);

  // Automatically illuminate building window grids at Dusk
  useFrame(() => {
    const dusk = playerRigState.lighting.duskFactor;
    const glow = dusk * 1.4;
    (['university', 'commercial', 'mosque', 'lab'] as PaletteBucket[]).forEach((bucket) => {
      const mat = facadeMatRefs.current[bucket];
      if (mat) {
        mat.emissiveIntensity = glow;
      }
    });
  });

  return (
    <group name="outdoor-buildings">
      {/* Textured building facades with dusk glowing emissive window grids */}
      {(Object.keys(bucketMeshes) as PaletteBucket[]).map((bucket) => {
        const geo = bucketMeshes[bucket];
        if (!geo) return null;
        const hasWindows = bucket !== 'utility';
        return (
          <mesh key={bucket} geometry={geo} castShadow receiveShadow>
            <meshStandardMaterial
              ref={(mat) => {
                facadeMatRefs.current[bucket] = mat;
              }}
              color={PALETTE_COLORS[bucket]}
              map={hasWindows ? facadeTextures.map : roofTexture}
              emissive={hasWindows ? '#ffd27d' : '#000000'}
              emissiveMap={hasWindows ? facadeTextures.emissiveMap : null}
              emissiveIntensity={0}
              roughness={0.86}
              metalness={0.05}
            />
          </mesh>
        );
      })}

      {/* Textured concrete roofs */}
      {mergedRoofGeo && (
        <mesh geometry={mergedRoofGeo} castShadow receiveShadow>
          <meshStandardMaterial map={roofTexture} color="#b5afa5" roughness={0.92} />
        </mesh>
      )}

      {/* Crisp roof parapet trim borders */}
      {mergedParapetGeo && (
        <mesh geometry={mergedParapetGeo} castShadow receiveShadow>
          <meshStandardMaterial color="#8c8478" roughness={0.85} />
        </mesh>
      )}

      {/* Single static trimesh collider for accurate concave building footprints */}
      {colliderGeo && (
        <RigidBody type="fixed" colliders="trimesh" friction={0}>
          <mesh geometry={colliderGeo} visible={false} />
        </RigidBody>
      )}

      {/* Glowing doorway portal pads for non-OSM-mapped named buildings */}
      {portals.map((p) => (
        <group key={p.buildingId} position={[p.x, 0.08, p.z]} rotation={[0, p.yaw, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.7, 1.05, 24]} />
            <meshStandardMaterial
              color="#38bdf8"
              emissive="#0ea5e9"
              emissiveIntensity={1.6}
              transparent
              opacity={0.9}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh position={[0, 1.15, -0.55]}>
            <boxGeometry args={[1.6, 2.3, 0.14]} />
            <meshStandardMaterial
              color="#0284c7"
              emissive="#38bdf8"
              emissiveIntensity={0.45}
              transparent
              opacity={0.45}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
