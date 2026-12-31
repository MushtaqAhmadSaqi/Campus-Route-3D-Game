import { useCallback, useState } from 'react';
import type { CampusOsmData } from '../data/osmTypes';
import { BikeGrandPrix } from '../games/BikeGrandPrix';
import { HideAndSeek } from '../games/HideAndSeek';
import { ScavengerHunt } from '../games/ScavengerHunt';
import { MultiplayerManager } from '../multiplayer/MultiplayerManager';
import { BikeController } from './BikeController';
import { CampusGlbWorld } from './CampusGlbWorld';
import { CampusNPCs } from './CampusNPCs';
import { CampusPortals, type PortalDoorSpec } from './CampusPortals';
import { CustomLandmarks } from './CustomLandmarks';
import { DuskAmbience } from './DuskAmbience';
import { InteriorManager } from './InteriorManager';
import { LandmarkLabels } from './LandmarkLabels';
import { NavRoute3D } from './NavRoute3D';
import { SurroundingTerrain } from './SurroundingTerrain';

interface CampusWorldProps {
  data: CampusOsmData;
}

/**
 * Primary COMSATS University Islamabad 3D world powered by the real-world
 * `public/models/comsats_campus.glb` (SRTM sloped terrain + 82 buildings +
 * Mosque + Main Gate + perimeter wall + 676 trees). Old flat procedural
 * ground/building builders are unmounted to prevent any overlap or z-fighting.
 */
export function CampusWorld({ data }: CampusWorldProps) {
  const [portals, setPortals] = useState<PortalDoorSpec[]>([]);

  const handlePortalsReady = useCallback((list: PortalDoorSpec[]) => {
    setPortals(list);
  }, []);

  return (
    <group name="campus-world">
      <SurroundingTerrain data={data} />
      <CampusGlbWorld />
      <CampusPortals data={data} onPortalsReady={handlePortalsReady} />
      <CustomLandmarks />
      <DuskAmbience data={data} />
      <BikeController />
      <CampusNPCs />
      <NavRoute3D />
      <BikeGrandPrix data={data} />
      <HideAndSeek data={data} />
      <ScavengerHunt data={data} />
      <MultiplayerManager />
      <LandmarkLabels />
      <InteriorManager portals={portals} elevators={[]} />
    </group>
  );
}
