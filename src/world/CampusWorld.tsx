import { Component, Suspense, useCallback, useState, type ReactNode } from 'react';
import type { CampusOsmData } from '../data/osmTypes';
import { BikeGrandPrix } from '../games/BikeGrandPrix';
import { HideAndSeek } from '../games/HideAndSeek';
import { ScavengerHunt } from '../games/ScavengerHunt';
import { MultiplayerManager } from '../multiplayer/MultiplayerManager';
import { BikeController } from './BikeController';
import { CampusGlbWorld } from './CampusGlbWorld';
import { CampusNPCs } from './CampusNPCs';
import { CampusPortals, type PortalDoorSpec } from './CampusPortals';
import { CampusProps } from './CampusProps';
import { CustomLandmarks } from './CustomLandmarks';
import { DuskAmbience } from './DuskAmbience';
import { InteriorManager } from './InteriorManager';
import { LandmarkLabels } from './LandmarkLabels';
import { NavRoute3D } from './NavRoute3D';
import { RoundaboutMonument } from './RoundaboutMonument';
import { SurroundingTerrain } from './SurroundingTerrain';
import { WindGrass } from './WindGrass';
import { WindTrees } from './WindTrees';

interface CampusWorldProps {
  data: CampusOsmData;
}

class CampusPropsBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

/**
 * Primary COMSATS University Islamabad 3D world powered by the upgraded GLB
 * diorama (with plastic trees stripped), curated instanced Quaternius GLB trees,
 * palms, bushes, flowers & rooftop props, iconic Main Roundabout Globe Monument,
 * sunlit ground & tuff-tile pavers, black-and-white curbs, and portal interiors.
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
      <RoundaboutMonument />
      <CampusPropsBoundary>
        <Suspense fallback={null}>
          <CampusProps data={data} />
        </Suspense>
      </CampusPropsBoundary>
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
