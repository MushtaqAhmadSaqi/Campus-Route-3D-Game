import { useMemo } from 'react';
import { Html } from '@react-three/drei';
import { campusMetadata } from '../data/campusMetadata';
import { useGameStore } from '../stores/useGameStore';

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
  'horticulture',
  'transport',
  'dugout',
  'sports office',
];

export function LandmarkLabels() {
  const labelsVisible = useGameStore((s) => s.labelsVisible);
  const activeInterior = useGameStore((s) => s.activeInterior);
  const mapOpen = useGameStore((s) => s.mapOpen);
  const lobbyOpen = useGameStore((s) => s.lobbyOpen);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const activeNpcId = useGameStore((s) => s.activeNpcId);

  const landmarks = useMemo(() => {
    const seen = new Set<string>();
    return campusMetadata.buildings
      .filter((b) => {
        if (!b.name) return false;
        const lower = b.name.toLowerCase();
        if (SKIP_LABEL_KEYWORDS.some((k) => lower.includes(k))) return false;
        if (seen.has(lower)) return false;
        const isIconic =
          b.is_mosque ||
          lower.includes('mosque') ||
          lower.includes('library') ||
          lower.includes('cafe') ||
          lower.includes('service center');
        if (b.area_sqm < 200 && !isIconic) return false;
        seen.add(lower);
        return true;
      })
      .map((b) => ({
        id: b.osm_id,
        name: b.name!,
        x: b.position[0],
        y: b.roof_y + 3.5,
        z: b.position[2],
        isMosque: b.is_mosque,
      }));
  }, []);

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
                lm.isMosque ? 'bg-teal-400' : 'bg-amber-300/90'
              }`}
            />
            <span>{lm.name}</span>
          </div>
        </Html>
      ))}
    </group>
  );
}
