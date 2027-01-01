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
import { RealisticTrees } from './RealisticTrees';
import { RoundaboutMonument } from './RoundaboutMonument';
import { SurroundingTerrain } from './SurroundingTerrain';
import { WindGrass } from './WindGrass';
import { WindTrees } from './WindTrees';

interface CampusWorldProps {
  data: CampusOsmData;
}

/**
 * Primary COMSATS University Islamabad 3D world powered by the upgraded GLB
 * diorama (with plastic trees stripped), realistic alpha-cutout fan palms &
 * broadleaf foliage, iconic Main Roundabout Globe Monument, sunlit ground &
 * tuff-tile pavers, black-and-white curbs, and seamless portal interiors.
 */
export function CampusWorld({ data }: CampusWorldProps) {
  const [portals, setPortals] = useState<PortalDoorSpec[]>([]);

  const handlePortalsReady = useCallback((list: PortalDoorSpec[]) => {
    setPortals(list);
  }, []);

  return (
    <group name="campus-world">
      <SurroundingTerrain data={data} />
      <CampusGlbWorld data={data} />
      <RealisticTrees data={data} />
      <RoundaboutMonument />
      <WindGrass data={data} />
      <WindTrees />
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
      <InteriorManager data={data} portals={portals} elevators={[]} />
    </group>
  );
}
