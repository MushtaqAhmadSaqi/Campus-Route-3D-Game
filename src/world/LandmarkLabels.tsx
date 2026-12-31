import { useMemo } from 'react';
import { Html } from '@react-three/drei';
import type { CampusOsmData } from '../data/osmTypes';
import { useGameStore } from '../stores/useGameStore';
import {
  parseBuildingHeight,
  polygonAreaXZ,
  polygonCentroidXZ,
  polygonToXZ,
} from './osmProjection';

interface LandmarkLabelsProps {
  data: CampusOsmData;
}

const SKIP_LABEL_KEYWORDS = [
  'desk',
  'ablution',
  'bus stand',
  'bus wash',
  'power house',
  'mechanic',
  'securitas',
  'store',
  'car parking',
  'greenhouse',
  'nursery',
  'construction',
];

export function LandmarkLabels({ data }: LandmarkLabelsProps) {
  const labelsVisible = useGameStore((s) => s.labelsVisible);
  const activeInterior = useGameStore((s) => s.activeInterior);

  const landmarks = useMemo(() => {
    const seen = new Set<string>();
    return data.buildings
      .filter((b) => {
        if (!b.name) return false;
        const lower = b.name.toLowerCase();
        if (SKIP_LABEL_KEYWORDS.some((k) => lower.includes(k))) return false;
        if (seen.has(lower)) return false;
        const area = polygonAreaXZ(polygonToXZ(b.polygon));
        if (area < 55 && !b.hasOsmIndoor) return false;
        seen.add(lower);
        return true;
      })
      .map((b) => {
        const centroid = polygonCentroidXZ(polygonToXZ(b.polygon));
        const height = parseBuildingHeight(b);
        return {
          id: b.id,
          name: b.name!,
          x: centroid[0],
          y: height + 4.5,
          z: centroid[1],
          isWalkIn: b.hasOsmIndoor,
        };
      });
  }, [data]);

  if (!labelsVisible || activeInterior !== null) return null;

  return (
    <group name="landmark-labels">
      {landmarks.map((lm) => (
        <Html
          key={lm.id}
          position={[lm.x, lm.y, lm.z]}
          center
          distanceFactor={95}
          occlude={false}
          style={{ pointerEvents: 'none' }}
        >
          <div className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/20 bg-slate-950/85 px-2.5 py-1 text-[11px] font-medium text-white shadow-md">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                lm.isWalkIn ? 'bg-emerald-400' : 'bg-sky-400'
              }`}
            />
            <span>{lm.name}</span>
          </div>
        </Html>
      ))}
    </group>
  );
}
