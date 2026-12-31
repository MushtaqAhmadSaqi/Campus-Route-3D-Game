import { useCallback, useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { BIKE_CONFIG, PLAYER_CONFIG, PORTAL_POCKET_Y } from '../data/campusConfig';
import { CAMPUS_NPCS, type CampusNpcSpec } from '../data/campusNpcs';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import { useGameStore, type InteractionPrompt } from '../stores/useGameStore';
import type { PortalDoorSpec } from './CampusPortals';
import type { ElevatorMarker } from './indoorGeometry';
import { OsmIndoorPocket } from './OsmIndoorPocket';
import { PORTAL_EXIT_POS, PORTAL_SPAWN_POS } from './portalConstants';
import { PortalInteriorScene } from './PortalInteriorScene';
import { sampleGroundHeight } from './terrainHeight';

interface InteriorManagerProps {
  data: CampusOsmData;
  portals: PortalDoorSpec[];
  elevators: ElevatorMarker[];
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function InteriorManager({ data, portals, elevators }: InteriorManagerProps) {
  const activeInterior = useGameStore((s) => s.activeInterior);
  const lastPromptKey = useRef<string>('');
  const transitioningRef = useRef(false);
  const triggerInteractRef = useRef<() => void>(() => {});
  const [pocketExitPos, setPocketExitPos] = useState<[number, number, number]>(PORTAL_EXIT_POS);
  const [pocketElevators, setPocketElevators] = useState<ElevatorMarker[]>([]);
  const pendingOsmTeleportRef = useRef(false);

  const handleOsmReady = useCallback(
    (payload: {
      spawnPos: [number, number, number];
      exitPos: [number, number, number];
      elevators: ElevatorMarker[];
    }) => {
      setPocketExitPos(payload.exitPos);
      setPocketElevators(payload.elevators);
      if (pendingOsmTeleportRef.current) {
        pendingOsmTeleportRef.current = false;
        playerRigState.pendingTeleport = {
          position: payload.spawnPos,
          yaw: 0,
        };
      }
    },
    []
  );

  const executeInteract = async (prompt: InteractionPrompt | null) => {
    if (transitioningRef.current) return;
    const store = useGameStore.getState();

    if (store.bikeState.mounted) {
      playerRigState.bike.pendingAction = 'dismount';
      return;
    }

    if (!prompt) return;

    if (prompt.kind === 'bike-mount') {
      playerRigState.bike.pendingAction = 'mount';
      return;
    }

    if (prompt.kind === 'npc-talk') {
      const npc = prompt.payload as CampusNpcSpec;
      store.setActiveNpcId(npc.id);
      return;
    }

    if (prompt.kind === 'elevator') {
      const { elevator, nextFloor } = prompt.payload as {
        elevator: ElevatorMarker;
        nextFloor: number;
      };
      transitioningRef.current = true;
      store.setPortalFadeOpacity(0.65);
      await sleep(120);
      const baseY = elevator.minY < -40 ? PORTAL_POCKET_Y : 0;
      playerRigState.pendingTeleport = {
        position: [elevator.x, baseY + nextFloor * PLAYER_CONFIG.floorHeight + 1.05, elevator.z],
      };
      await sleep(160);
      store.setPortalFadeOpacity(0);
      transitioningRef.current = false;
      return;
    }

    if (prompt.kind === 'portal-enter') {
      const portal = prompt.payload as PortalDoorSpec;
      transitioningRef.current = true;
      const rx = portal.x + portal.normalX * 1.4;
      const rz = portal.z + portal.normalZ * 1.4;
      const ry = sampleGroundHeight(rx, rz, portal.y);
      const returnPosition: [number, number, number] = [rx, ry + 1.15, rz];
      const returnYaw = portal.yaw;

      store.setPortalFadeOpacity(1);
      await sleep(220);

      if (portal.useOsmIndoor) {
        pendingOsmTeleportRef.current = true;
      } else {
        setPocketExitPos(PORTAL_EXIT_POS);
        setPocketElevators([]);
        playerRigState.pendingTeleport = {
          position: PORTAL_SPAWN_POS,
          yaw: 0,
        };
      }

      store.enterPortalInterior({
        buildingId: portal.buildingId,
        buildingName: portal.buildingName,
        template: portal.template,
        returnPosition,
        returnYaw,
        useOsmIndoor: portal.useOsmIndoor,
      });
      store.setIndoorStatus(true, portal.buildingName);
      await sleep(240);
      store.setPortalFadeOpacity(0);
      transitioningRef.current = false;
      return;
    }

    if (prompt.kind === 'portal-exit' && store.activeInterior) {
      const ret = store.activeInterior;
      transitioningRef.current = true;
      store.setPortalFadeOpacity(1);
      await sleep(220);
      store.exitPortalInterior();
      setPocketElevators([]);
      setPocketExitPos(PORTAL_EXIT_POS);
      store.setIndoorStatus(false, null);
      playerRigState.pendingTeleport = {
        position: ret.returnPosition,
        yaw: ret.returnYaw,
      };
      await sleep(220);
      store.setPortalFadeOpacity(0);
      transitioningRef.current = false;
    }
  };

  useEffect(() => {
    triggerInteractRef.current = () => {
      const store = useGameStore.getState();
      if (store.mapOpen || store.lobbyOpen || store.settingsOpen || store.activeNpcId !== null) {
        return;
      }
      void executeInteract(store.nearbyInteraction);
    };
  });

  useFrame(() => {
    if (transitioningRef.current) return;
    const pos = playerRigState.position;
    const store = useGameStore.getState();

    let nextPrompt: InteractionPrompt | null = null;

    if (store.bikeState.mounted) {
      nextPrompt = {
        kind: 'bike-mount',
        label: 'Dismount Bike',
        detail: 'Park bike here',
      };
    } else if (store.activeInterior) {
      const activeExit = store.activeInterior.useOsmIndoor ? pocketExitPos : PORTAL_EXIT_POS;
      const dx = pos.x - activeExit[0];
      const dz = pos.z - activeExit[2];
      let bestIndoorDist = Infinity;

      if (Math.hypot(dx, dz) < 2.8 && pos.y < -40) {
        bestIndoorDist = Math.hypot(dx, dz);
        nextPrompt = {
          kind: 'portal-exit',
          label: `Exit ${store.activeInterior.buildingName}`,
          detail: 'Return to campus',
        };
      }

      // Support working multi-floor elevators inside OSM indoor pockets
      for (const el of pocketElevators) {
        const d = Math.hypot(pos.x - el.x, pos.z - el.z);
        if (d < 2.4 && d < bestIndoorDist && pos.y >= el.minY - 0.5 && pos.y <= el.maxY + 1.0) {
          bestIndoorDist = d;
          const curFloor = Math.max(0, Math.round((pos.y - PORTAL_POCKET_Y) / PLAYER_CONFIG.floorHeight));
          const sorted = [...el.levels].sort((a, b) => a - b);
          const nextIdx = (sorted.indexOf(curFloor) + 1) % sorted.length;
          const nextFloor = sorted[nextIdx >= 0 ? nextIdx : 0];
          nextPrompt = {
            kind: 'elevator',
            label: `${el.name} (Floor ${curFloor} → ${nextFloor})`,
            detail: `Press E or keys ${sorted.join(', ')}`,
            payload: { elevator: el, nextFloor },
          };
        }
      }
    } else {
      let bestDist = Infinity;

      const bike = playerRigState.bike;
      if (bike.spawned && !store.isIndoors) {
        const dBike = Math.hypot(pos.x - bike.position.x, pos.z - bike.position.z);
        if (dBike <= BIKE_CONFIG.interactDistance && Math.abs(pos.y - bike.position.y) < 2.0) {
          bestDist = dBike;
          nextPrompt = {
            kind: 'bike-mount',
            label: 'Ride Bike',
            detail: 'WASD to ride · E to dismount',
          };
        }
      }

      for (const npc of CAMPUS_NPCS) {
        const dNpc = Math.hypot(pos.x - npc.position[0], pos.z - npc.position[2]);
        if (dNpc < 3.0 && dNpc < bestDist) {
          const npcY = sampleGroundHeight(npc.position[0], npc.position[2], npc.position[1]);
          if (Math.abs(pos.y - npcY) < 2.2) {
            bestDist = dNpc;
            nextPrompt = {
              kind: 'npc-talk',
              label: `Talk to ${npc.name}`,
              detail: npc.role,
              payload: npc,
            };
          }
        }
      }

      for (const el of elevators) {
        const d = Math.hypot(pos.x - el.x, pos.z - el.z);
        if (d < 2.4 && d < bestDist && pos.y >= el.minY - 0.5 && pos.y <= el.maxY + 1.0) {
          bestDist = d;
          const curFloor = Math.max(0, Math.round(pos.y / PLAYER_CONFIG.floorHeight));
          const sorted = [...el.levels].sort((a, b) => a - b);
          const nextIdx = (sorted.indexOf(curFloor) + 1) % sorted.length;
          const nextFloor = sorted[nextIdx >= 0 ? nextIdx : 0];
          nextPrompt = {
            kind: 'elevator',
            label: `${el.name} (Floor ${curFloor} → ${nextFloor})`,
            detail: `Press E or keys ${sorted.join(', ')}`,
            payload: { elevator: el, nextFloor },
          };
        }
      }

      for (const p of portals) {
        const d = Math.hypot(pos.x - p.x, pos.z - p.z);
        if (d < 3.2 && d < bestDist && Math.abs(pos.y - p.y) < 3.2) {
          bestDist = d;
          nextPrompt = {
            kind: 'portal-enter',
            label: `Enter ${p.buildingName}`,
            detail: p.useOsmIndoor
              ? `${p.osmRoomCount} OSM Rooms · Stairs & Elevator`
              : 'Furnished interior',
            payload: p,
          };
        }
      }
    }

    const key = nextPrompt ? `${nextPrompt.kind}:${nextPrompt.label}` : '';
    if (key !== lastPromptKey.current) {
      lastPromptKey.current = key;
      store.setNearbyInteraction(nextPrompt);
    }

    if (playerRigState.pendingInteract) {
      playerRigState.pendingInteract = false;
      triggerInteractRef.current();
    }
  });

  useEffect(() => {
    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (transitioningRef.current || e.repeat || isEditable(e.target)) return;
      const store = useGameStore.getState();
      if (store.mapOpen || store.lobbyOpen || store.settingsOpen || store.activeNpcId !== null) {
        return;
      }

      const prompt = store.nearbyInteraction;
      if (prompt?.kind === 'elevator' && /^[0-6]$/.test(e.key)) {
        const { elevator } = prompt.payload as {
          elevator: ElevatorMarker;
          nextFloor: number;
        };
        const target = Number(e.key);
        if (elevator.levels.includes(target)) {
          const baseY = elevator.minY < -40 ? PORTAL_POCKET_Y : 0;
          playerRigState.pendingTeleport = {
            position: [elevator.x, baseY + target * PLAYER_CONFIG.floorHeight + 1.05, elevator.z],
          };
        }
        return;
      }

      if (e.code === 'KeyE') {
        triggerInteractRef.current();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!activeInterior) return null;
  if (activeInterior.useOsmIndoor) {
    return (
      <OsmIndoorPocket
        data={data}
        buildingId={activeInterior.buildingId}
        buildingName={activeInterior.buildingName}
        onReady={handleOsmReady}
      />
    );
  }
  return (
    <PortalInteriorScene
      buildingName={activeInterior.buildingName}
      template={activeInterior.template}
    />
  );
}
