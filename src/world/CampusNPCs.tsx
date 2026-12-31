import { useCallback, useMemo } from 'react';
import { Html } from '@react-three/drei';
import { CAMPUS_NPCS, type CampusNpcSpec } from '../data/campusNpcs';
import { StylizedAvatarMesh } from '../player/StylizedAvatarMesh';
import { useGameStore } from '../stores/useGameStore';
import { sampleGroundHeight, useTerrainReadyVersion } from './terrainHeight';

function NpcEntity({
  npc,
  y,
  hideLabel,
}: {
  npc: CampusNpcSpec;
  y: number;
  hideLabel: boolean;
}) {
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
    <group position={[npc.position[0], y, npc.position[2]]} rotation={[0, npc.yaw, 0]} name={`npc-${npc.id}`}>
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
  const terrainVersion = useTerrainReadyVersion();

  const hideLabels =
    activeMiniGame === 'hide-and-seek' ||
    mapOpen ||
    lobbyOpen ||
    settingsOpen ||
    activeNpcId !== null;

  const npcHeights = useMemo(() => {
    void terrainVersion;
    return CAMPUS_NPCS.map((npc) =>
      sampleGroundHeight(npc.position[0], npc.position[2], npc.position[1])
    );
  }, [terrainVersion]);

  return (
    <group name="campus-npcs">
      {CAMPUS_NPCS.map((npc, i) => (
        <NpcEntity key={npc.id} npc={npc} y={npcHeights[i]} hideLabel={hideLabels} />
      ))}
    </group>
  );
}
