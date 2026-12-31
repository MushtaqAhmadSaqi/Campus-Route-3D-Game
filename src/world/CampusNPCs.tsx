import { useCallback } from 'react';
import { Html } from '@react-three/drei';
import { CAMPUS_NPCS, type CampusNpcSpec } from '../data/campusNpcs';
import { StylizedAvatarMesh } from '../player/StylizedAvatarMesh';
import { useGameStore } from '../stores/useGameStore';

function NpcEntity({ npc, hideLabel }: { npc: CampusNpcSpec; hideLabel: boolean }) {
  const getPose = useCallback(
    () => ({
      anim: 'idle' as const,
      speed: 0,
      verticalVelocity: 0,
      pedalSpin: 0,
    }),
    []
  );

  return (
    <group position={npc.position} rotation={[0, npc.yaw, 0]} name={`npc-${npc.id}`}>
      <StylizedAvatarMesh accentColor={npc.avatarColor} getPose={getPose} />
      {!hideLabel && (
        <Html position={[0, 2.08, 0]} center distanceFactor={36} occlude={false} style={{ pointerEvents: 'none' }}>
          <div className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/25 bg-slate-950/85 px-2.5 py-0.5 text-[10px] font-semibold text-white shadow-md">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: npc.avatarColor }}
            />
            <span>{npc.name}</span>
            <span className="text-slate-400">· {npc.role}</span>
          </div>
        </Html>
      )}
    </group>
  );
}

export function CampusNPCs() {
  const activeMiniGame = useGameStore((s) => s.activeMiniGame);
  const mapOpen = useGameStore((s) => s.mapOpen);
  const lobbyOpen = useGameStore((s) => s.lobbyOpen);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const activeNpcId = useGameStore((s) => s.activeNpcId);
  const hideLabels =
    activeMiniGame === 'hide-and-seek' ||
    mapOpen ||
    lobbyOpen ||
    settingsOpen ||
    activeNpcId !== null;

  return (
    <group name="campus-npcs">
      {CAMPUS_NPCS.map((npc) => (
        <NpcEntity key={npc.id} npc={npc} hideLabel={hideLabels} />
      ))}
    </group>
  );
}
