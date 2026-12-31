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
  'sculpture',
  'ce computer',
  'medical center',
  'nano lab',
];

export function LandmarkLabels({ data }: LandmarkLabelsProps) {
  const labelsVisible = useGameStore((s) => s.labelsVisible);
  const activeInterior = useGameStore((s) => s.activeInterior);
  const mapOpen = useGameStore((s) => s.mapOpen);
  const lobbyOpen = useGameStore((s) => s.lobbyOpen);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const activeNpcId = useGameStore((s) => s.activeNpcId);

  const landmarks = useMemo(() => {
    const seen = new Set<string>();
    return data.buildings
      .filter((b) => {
        if (!b.name) return false;
        const lower = b.name.toLowerCase();
        if (SKIP_LABEL_KEYWORDS.some((k) => lower.includes(k))) return false;
        if (seen.has(lower)) return false;
        const area = polygonAreaXZ(polygonToXZ(b.polygon));
        const isIconic =
          lower.includes('mosque') ||
          lower.includes('library') ||
          lower.includes('cafe') ||
          lower.includes('service center');
        if (area < 220 && !isIconic) return false;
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

  if (
    !labelsVisible ||
    activeInterior !== null ||
    mapOpen ||
    lobbyOpen ||
    settingsOpen ||
    activeNpcId !== null
  ) {
    return null;
  }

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
          <div className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-white/15 bg-slate-900/80 px-2 py-0.5 text-[10px] font-medium tracking-wide text-stone-100 shadow-sm backdrop-blur-sm">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                lm.isWalkIn ? 'bg-teal-400' : 'bg-amber-300/90'
              }`}
            />
            <span>{lm.name}</span>
          </div>
        </Html>
      ))}
    </group>
  );
}
