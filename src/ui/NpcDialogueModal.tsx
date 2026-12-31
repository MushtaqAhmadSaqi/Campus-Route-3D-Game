import { useMemo } from 'react';
import { CAMPUS_NPCS } from '../data/campusNpcs';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';
import { buildCampusNavGraph, findShortestPath } from '../world/Pathfinding';

interface NpcDialogueModalProps {
  data: CampusOsmData;
}

export function NpcDialogueModal({ data }: NpcDialogueModalProps) {
  const activeNpcId = useGameStore((s) => s.activeNpcId);
  const setActiveNpcId = useGameStore((s) => s.setActiveNpcId);
  const navGraph = useMemo(() => buildCampusNavGraph(data), [data]);

  const npc = activeNpcId ? CAMPUS_NPCS.find((n) => n.id === activeNpcId) : null;
  if (!npc) return null;

  const handleSetRoute = () => {
    const startXZ: [number, number] = [
      playerRigState.position.x,
      playerRigState.position.z,
    ];
    const result = findShortestPath(navGraph, startXZ, npc.routeTargetPos);
    const store = useGameStore.getState();
    store.setNavRoute({
      destination: {
        id: `npc-route-${npc.id}`,
        name: npc.routeTargetName,
        category: 'building',
        subtitle: `Recommended by ${npc.name}`,
        position: npc.routeTargetPos,
      },
      waypoints: result.waypoints,
      totalDistance: result.totalDistance,
      remainingDistance: result.totalDistance,
    });
    store.showToast(
      `Route set to ${npc.routeTargetName} (${Math.round(result.totalDistance)}m)`,
      'success'
    );
    setActiveNpcId(null);
  };

  return (
    <div className="pointer-events-auto fixed bottom-10 left-1/2 z-40 w-[min(92vw,520px)] -translate-x-1/2 rounded-2xl border border-white/20 bg-slate-950/90 p-5 text-white shadow-2xl backdrop-blur-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className="h-3 w-3 rounded-full"
            style={{ backgroundColor: npc.avatarColor }}
          />
          <div>
            <div className="text-sm font-bold">{npc.name}</div>
            <div className="text-[11px] text-slate-400">{npc.role}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveNpcId(null)}
          className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold hover:bg-white/20"
        >
          Close [Esc]
        </button>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-slate-200">{npc.tip}</p>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleSetRoute}
          className="flex-1 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
        >
          Set Route to {npc.routeTargetName}
        </button>
        <button
          type="button"
          onClick={() => setActiveNpcId(null)}
          className="rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
