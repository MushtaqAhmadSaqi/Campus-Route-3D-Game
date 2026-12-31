import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { campusMetadata, numericOsmId } from '../data/campusMetadata';
import type { CampusOsmData } from '../data/osmTypes';
import type { PortalTemplate } from '../stores/useGameStore';
import {
  latLonToWorldMeters,
  pointToSegmentProjection,
  polygonCentroidXZ,
  polygonToXZ,
} from './osmProjection';
import { sampleGroundHeight, useTerrainReadyVersion } from './terrainHeight';

export interface PortalDoorSpec {
  buildingId: number;
  buildingName: string;
  template: PortalTemplate;
  x: number;
  y: number;
  z: number;
  normalX: number;
  normalZ: number;
  yaw: number;
}

interface CampusPortalsProps {
  data: CampusOsmData;
  onPortalsReady?: (portals: PortalDoorSpec[]) => void;
}

const SKIP_PORTAL_KEYWORDS = [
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
  'guardhouse',
  'horticulture',
  'transport',
  'sports office',
];

function templateForBuilding(name: string, bType: string): PortalTemplate {
  const hay = `${name} ${bType}`.toLowerCase();
  if (hay.includes('mosque') || hay.includes('masjid')) return 'mosque';
  if (hay.includes('library')) return 'library';
  if (hay.includes('cafe') || hay.includes('restaurant') || hay.includes('service center')) {
    return 'cafe';
  }
  if (
    hay.includes('lab') ||
    hay.includes('chemistry') ||
    hay.includes('nano') ||
    hay.includes('computer')
  ) {
    return 'cs-lab';
  }
  return 'lecture-hall';
}

/**
 * Places furnished-interior doorway `E` portals outside major named COMSATS
 * buildings using `campus_metadata.json` + OSM wall footprints, snapped
 * cleanly onto the sloped `terrain_satellite` mesh from `comsats_campus.glb`.
 */
export function CampusPortals({ data, onPortalsReady }: CampusPortalsProps) {
  const terrainVersion = useTerrainReadyVersion();

  const portals = useMemo<PortalDoorSpec[]>(() => {
    void terrainVersion;
    const osmById = new Map(data.buildings.map((b) => [b.id, b]));
    const roadPoints = data.roads
      .filter((r) => !r.isSteps && r.points.length > 0)
      .flatMap((r) => r.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon)));

    const list: PortalDoorSpec[] = [];

    for (const mb of campusMetadata.buildings) {
      if (!mb.name) continue;
      const lower = mb.name.toLowerCase();
      if (SKIP_PORTAL_KEYWORDS.some((k) => lower.includes(k))) continue;

      const numericId = numericOsmId(mb.osm_id);
      const osmB = numericId !== null ? osmById.get(numericId) : undefined;
      let px = mb.position[0];
      let pz = mb.position[2];
      let nx = 0;
      let nz = 1;

      if (osmB) {
        const pts = polygonToXZ(osmB.polygon);
        if (pts.length >= 3) {
          const centroid = polygonCentroidXZ(pts);
          const rawTarget = osmB.entrancePoint
            ? latLonToWorldMeters(osmB.entrancePoint[0], osmB.entrancePoint[1])
            : centroid;

          let bestX = rawTarget[0];
          let bestZ = rawTarget[1];
          let bestDist = Infinity;
          for (let i = 0; i < pts.length; i++) {
            const proj = pointToSegmentProjection(rawTarget, pts[i], pts[(i + 1) % pts.length]);
            if (proj.dist < bestDist) {
              bestDist = proj.dist;
              bestX = proj.closest[0];
              bestZ = proj.closest[1];
            }
          }

          nx = bestX - centroid[0];
          nz = bestZ - centroid[1];
          const len = Math.hypot(nx, nz) || 1;
          nx /= len;
          nz /= len;
          px = bestX + nx * 1.75;
          pz = bestZ + nz * 1.75;
        }
      } else if (roadPoints.length > 0) {
        let bestD = Infinity;
        let bestR = roadPoints[0];
        for (const rp of roadPoints) {
          const d = Math.hypot(rp[0] - px, rp[1] - pz);
          if (d < bestD) {
            bestD = d;
            bestR = rp;
          }
        }
        nx = bestR[0] - px;
        nz = bestR[1] - pz;
        const len = Math.hypot(nx, nz) || 1;
        nx /= len;
        nz /= len;
        const offset = Math.min(10, Math.sqrt(mb.area_sqm) * 0.45 + 1.8);
        px += nx * offset;
        pz += nz * offset;
      }

      const py = sampleGroundHeight(px, pz, mb.position[1]);
      list.push({
        buildingId: numericId ?? list.length + 1,
        buildingName: mb.name,
        template: templateForBuilding(mb.name, mb.building_type),
        x: px,
        y: py,
        z: pz,
        normalX: nx,
        normalZ: nz,
        yaw: Math.atan2(nx, nz),
      });
    }

    return list;
  }, [data, terrainVersion]);

  useEffect(() => {
    onPortalsReady?.(portals);
  }, [portals, onPortalsReady]);

  return (
    <group name="campus-portals">
      {portals.map((p) => (
        <group key={p.buildingId} position={[p.x, p.y + 0.06, p.z]} rotation={[0, p.yaw, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.72, 0.94, 28]} />
            <meshStandardMaterial
              color="#d4b15f"
              emissive="#b48a34"
              emissiveIntensity={0.45}
              transparent
              opacity={0.82}
              side={THREE.DoubleSide}
              polygonOffset
              polygonOffsetFactor={-2}
              polygonOffsetUnits={-2}
            />
          </mesh>
          <mesh position={[0, 1.12, -0.45]}>
            <boxGeometry args={[1.55, 2.24, 0.09]} />
            <meshStandardMaterial
              color="#1e3a4c"
              roughness={0.16}
              metalness={0.62}
              transparent
              opacity={0.28}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
