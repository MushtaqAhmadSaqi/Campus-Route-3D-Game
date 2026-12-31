import { useEffect, useMemo } from 'react';
import { RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData, OsmBuilding } from '../data/osmTypes';
import type { PortalTemplate } from '../stores/useGameStore';
import {
  latLonToWorldMeters,
  parseBuildingHeight,
  pointToSegmentProjection,
  polygonCentroidXZ,
  polygonToXZ,
} from './osmProjection';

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
  university: '#dbd1c2',
  commercial: '#d8b498',
  mosque: '#ece9e1',
  lab: '#c7d0d8',
  utility: '#969ca4',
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
  let offset = 0;
  for (const g of list) {
    const pos = g.getAttribute('position');
    if (!pos) continue;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const norm = g.getAttribute('normal');
    positions.set(pos.array as Float32Array, offset * 3);
    if (norm) normals.set(norm.array as Float32Array, offset * 3);
    offset += pos.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return out;
}

function extrudeBuildingGeometry(b: OsmBuilding): THREE.BufferGeometry | null {
  const pts = polygonToXZ(b.polygon);
  if (pts.length < 3) return null;
  const height = parseBuildingHeight(b);

  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], -pts[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export function OutdoorBuildings({ data, onPortalsReady }: OutdoorBuildingsProps) {
  const { bucketMeshes, colliderGeo, portals } = useMemo(() => {
    const buckets: Record<PaletteBucket, THREE.BufferGeometry[]> = {
      university: [],
      commercial: [],
      mosque: [],
      lab: [],
      utility: [],
    };
    const allForCollider: THREE.BufferGeometry[] = [];
    const portalList: PortalDoorSpec[] = [];

    for (const b of data.buildings) {
      if (b.hasOsmIndoor || b.selfIndoorRoom) continue;

      const geo = extrudeBuildingGeometry(b);
      if (!geo) continue;

      const bucket = bucketForBuilding(b);
      buckets[bucket].push(geo.clone());
      allForCollider.push(geo);

      if (isPortalCandidate(b)) {
        const polyXZ = polygonToXZ(b.polygon);
        const centroid = polygonCentroidXZ(polyXZ);
        const rawDoor = b.entrancePoint
          ? latLonToWorldMeters(b.entrancePoint[0], b.entrancePoint[1])
          : centroid;

        // Snap door onto closest building edge and push slightly outward
        let bestX = rawDoor[0];
        let bestZ = rawDoor[1];
        let bestDist = Infinity;
        for (let i = 0; i < polyXZ.length; i++) {
          const proj = pointToSegmentProjection(rawDoor, polyXZ[i], polyXZ[(i + 1) % polyXZ.length]);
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
      colliderGeo?.dispose();
    };
  }, [bucketMeshes, colliderGeo]);

  return (
    <group name="outdoor-buildings">
      {/* Merged building meshes by architectural palette (5 draw calls total) */}
      {(Object.keys(bucketMeshes) as PaletteBucket[]).map((bucket) => {
        const geo = bucketMeshes[bucket];
        if (!geo) return null;
        return (
          <mesh key={bucket} geometry={geo} castShadow receiveShadow>
            <meshStandardMaterial
              color={PALETTE_COLORS[bucket]}
              roughness={0.86}
              metalness={0.04}
            />
          </mesh>
        );
      })}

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
