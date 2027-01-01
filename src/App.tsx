import { Suspense, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import * as THREE from 'three';
import { QUALITY_PRESETS } from './data/campusConfig';
import { campusMetadata } from './data/campusMetadata';
import rawCampusData from './data/comsats-osm.json';
import type { CampusOsmData } from './data/osmTypes';
import { CameraRig } from './player/CameraRig';
import { PlayerController } from './player/PlayerController';
import { useGameStore } from './stores/useGameStore';
import { CampusMap } from './ui/CampusMap';
import { HUD } from './ui/HUD';
import { MobileControls } from './ui/MobileControls';
import { MultiplayerLobby } from './ui/MultiplayerLobby';
import { NpcDialogueModal } from './ui/NpcDialogueModal';
import { SettingsModal } from './ui/SettingsModal';
import { CampusWorld } from './world/CampusWorld';
import { LightingSystem } from './world/LightingSystem';

const campusData = rawCampusData as unknown as CampusOsmData;

export function App() {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const preset = QUALITY_PRESETS[graphicsQuality];

  // Exact COMSATS Main Gate (Gate 1) spawn & inward heading from campus_metadata.json
  const spawn = useMemo(() => {
    const mg = campusMetadata.main_gate;
    const inwardOffset = 10.5;
    const [ix, , iz] = mg.inward_direction;
    return {
      position: [
        mg.position[0] + ix * inwardOffset,
        mg.position[1] + 1.45,
        mg.position[2] + iz * inwardOffset,
      ] as [number, number, number],
      yaw: mg.yaw_rad,
    };
  }, []);

  const initialCamPos = useMemo<[number, number, number]>(() => {
    const mode = useGameStore.getState().cameraMode;
    if (mode === 'first') {
      return [spawn.position[0], spawn.position[1] + 0.7, spawn.position[2]];
    }
    return [
      spawn.position[0] + Math.sin(spawn.yaw) * 5,
      spawn.position[1] + 2.2,
      spawn.position[2] + Math.cos(spawn.yaw) * 5,
    ];
  }, [spawn]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-sky-300">
      <Canvas
        shadows
        dpr={preset.dpr}
        camera={{
          fov: 58,
          near: 0.15,
          far: 2500,
          position: initialCamPos,
        }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
      >
        <Suspense fallback={null}>
          <LightingSystem />
          <Physics gravity={[0, -20, 0]}>
            <CampusWorld data={campusData} />
            <PlayerController
              initialSpawn={spawn.position}
              initialYaw={spawn.yaw}
            />
            <CameraRig />
          </Physics>
        </Suspense>
      </Canvas>
      <HUD data={campusData} />
      <MobileControls />
      <CampusMap data={campusData} />
      <MultiplayerLobby data={campusData} />
      <NpcDialogueModal data={campusData} />
      <SettingsModal spawnPosition={spawn.position} spawnYaw={spawn.yaw} />
    </div>
  );
}

export default App;
