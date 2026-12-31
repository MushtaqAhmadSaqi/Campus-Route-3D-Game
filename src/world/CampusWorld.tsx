import { useCallback, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import type { CampusOsmData } from '../data/osmTypes';
import { BikeGrandPrix } from '../games/BikeGrandPrix';
import { HideAndSeek } from '../games/HideAndSeek';
import { ScavengerHunt } from '../games/ScavengerHunt';
import { MultiplayerManager } from '../multiplayer/MultiplayerManager';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';
import { BikeController } from './BikeController';
import { CampusBoundaryWall } from './CampusBoundaryWall';
import { CampusGround } from './CampusGround';
import { CampusNPCs } from './CampusNPCs';
import { CustomLandmarks } from './CustomLandmarks';
import { DuskAmbience } from './DuskAmbience';
import type { ElevatorMarker, IndoorVolume } from './indoorGeometry';
import { InstancedProps } from './InstancedProps';
import { InteriorManager } from './InteriorManager';
import { LandmarkLabels } from './LandmarkLabels';
import { MainGateLandmark } from './MainGateLandmark';
import { NavRoute3D } from './NavRoute3D';
import { OsmIndoorBuilder } from './OsmIndoorBuilder';
import { OutdoorBuildings, type PortalDoorSpec } from './OutdoorBuildings';
import { pointInPolygonXZ } from './osmProjection';
import { SurroundingTerrain } from './SurroundingTerrain';

interface CampusWorldProps {
  data: CampusOsmData;
}

export function CampusWorld({ data }: CampusWorldProps) {
  const volumesRef = useRef<IndoorVolume[]>([]);
  const [portals, setPortals] = useState<PortalDoorSpec[]>([]);
  const [elevators, setElevators] = useState<ElevatorMarker[]>([]);

  const handleVolumesReady = useCallback((vols: IndoorVolume[]) => {
    volumesRef.current = vols;
  }, []);

  const handlePortalsReady = useCallback((list: PortalDoorSpec[]) => {
    setPortals(list);
  }, []);

  const handleElevatorsReady = useCallback((list: ElevatorMarker[]) => {
    setElevators(list);
  }, []);

  // Detect when player walks inside/outside an OSM indoor-mapped building
  useFrame(() => {
    const store = useGameStore.getState();
    if (store.activeInterior) return;

    const p = playerRigState.position;
    let foundName: string | null = null;
    for (const v of volumesRef.current) {
      if (
        p.x >= v.bounds.minX &&
        p.x <= v.bounds.maxX &&
        p.z >= v.bounds.minZ &&
        p.z <= v.bounds.maxZ &&
        p.y >= v.minY &&
        p.y <= v.maxY &&
        pointInPolygonXZ([p.x, p.z], v.polygon)
      ) {
        foundName = v.buildingName;
        break;
      }
    }

    store.setIndoorStatus(foundName !== null, foundName);
  });

  return (
    <group name="campus-world">
      <SurroundingTerrain data={data} />
      <CampusGround data={data} />
      <CampusBoundaryWall data={data} />
      <MainGateLandmark data={data} />
      <OutdoorBuildings data={data} onPortalsReady={handlePortalsReady} />
      <OsmIndoorBuilder
        data={data}
        onVolumesReady={handleVolumesReady}
        onElevatorsReady={handleElevatorsReady}
      />
      <CustomLandmarks />
      <InstancedProps data={data} />
      <DuskAmbience data={data} />
      <BikeController />
      <CampusNPCs />
      <NavRoute3D />
      <BikeGrandPrix data={data} />
      <HideAndSeek data={data} />
      <ScavengerHunt data={data} />
      <MultiplayerManager />
      <LandmarkLabels data={data} />
      <InteriorManager portals={portals} elevators={elevators} />
    </group>
  );
}
