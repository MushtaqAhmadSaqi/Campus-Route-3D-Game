import { Suspense, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import * as THREE from 'three';
import { QUALITY_PRESETS } from './data/campusConfig';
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
import { latLonToWorldMeters } from './world/osmProjection';

const campusData = rawCampusData as unknown as CampusOsmData;

export function App() {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const preset = QUALITY_PRESETS[graphicsQuality];

  const spawn = useMemo(() => {
    const [x, z] = latLonToWorldMeters(
      campusData.spawnPoint.lat,
      campusData.spawnPoint.lon
    );
    return {
      position: [x, 1.35, z] as [number, number, number],
      yaw: campusData.spawnPoint.yaw ?? 0,
    };
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
      <Canvas
        shadows
        dpr={preset.dpr}
        camera={{
          fov: 55,
          near: 0.15,
          far: 2400,
          position: [spawn.position[0], 4, spawn.position[2] + 6],
        }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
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
