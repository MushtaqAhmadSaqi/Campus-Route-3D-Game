import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BIKE_CONFIG, PLAYER_CONFIG } from '../data/campusConfig';
import { CAMPUS_NPCS, type CampusNpcSpec } from '../data/campusNpcs';
import { playerRigState } from '../player/playerRigState';
import { useGameStore, type InteractionPrompt } from '../stores/useGameStore';
import type { ElevatorMarker } from './indoorGeometry';
import type { PortalDoorSpec } from './OutdoorBuildings';
import {
  PORTAL_EXIT_POS,
  PORTAL_SPAWN_POS,
  PortalInteriorScene,
} from './PortalInteriorScene';

interface InteriorManagerProps {
  portals: PortalDoorSpec[];
  elevators: ElevatorMarker[];
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function InteriorManager({ portals, elevators }: InteriorManagerProps) {
  const activeInterior = useGameStore((s) => s.activeInterior);
  const lastPromptKey = useRef<string>('');
  const transitioningRef = useRef(false);
  const triggerInteractRef = useRef<() => void>(() => {});

  // Shared interaction executor (invoked by keyboard [E] or mobile Use [E] button)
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
      playerRigState.pendingTeleport = {
        position: [elevator.x, nextFloor * PLAYER_CONFIG.floorHeight + 1.05, elevator.z],
      };
      await sleep(160);
      store.setPortalFadeOpacity(0);
      transitioningRef.current = false;
      return;
    }

    if (prompt.kind === 'portal-enter') {
      const portal = prompt.payload as PortalDoorSpec;
      transitioningRef.current = true;
      const returnPosition: [number, number, number] = [
        portal.x + portal.normalX * 1.4,
        1.15,
        portal.z + portal.normalZ * 1.4,
      ];
      const returnYaw = portal.yaw;

      store.setPortalFadeOpacity(1);
      await sleep(220);
      store.enterPortalInterior({
        buildingId: portal.buildingId,
        buildingName: portal.buildingName,
        template: portal.template,
        returnPosition,
        returnYaw,
      });
      store.setIndoorStatus(true, portal.buildingName);
      playerRigState.pendingTeleport = {
        position: PORTAL_SPAWN_POS,
        yaw: 0,
      };
      await sleep(220);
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

  // Proximity detection + consume mobile touch Interact trigger in useFrame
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
      const dx = pos.x - PORTAL_EXIT_POS[0];
      const dz = pos.z - PORTAL_EXIT_POS[2];
      if (Math.hypot(dx, dz) < 2.6 && pos.y < -40) {
        nextPrompt = {
          kind: 'portal-exit',
          label: `Exit ${store.activeInterior.buildingName}`,
          detail: 'Return to campus',
        };
      }
    } else {
      let bestDist = Infinity;

      // Bike mount candidate
      const bike = playerRigState.bike;
      if (bike.spawned && !store.isIndoors) {
        const dBike = Math.hypot(pos.x - bike.position.x, pos.z - bike.position.z);
        if (dBike < BIKE_CONFIG.interactDistance && Math.abs(pos.y - bike.position.y) < 1.8) {
          bestDist = dBike;
          nextPrompt = {
            kind: 'bike-mount',
            label: 'Ride Bike',
            detail: 'WASD to ride · E to dismount',
          };
        }
      }

      // Friendly campus NPCs
      for (const npc of CAMPUS_NPCS) {
        const dNpc = Math.hypot(pos.x - npc.position[0], pos.z - npc.position[2]);
        if (dNpc < 2.8 && dNpc < bestDist && Math.abs(pos.y - npc.position[1]) < 1.8) {
          bestDist = dNpc;
          nextPrompt = {
            kind: 'npc-talk',
            label: `Talk to ${npc.name}`,
            detail: npc.role,
            payload: npc,
          };
        }
      }

      // Elevators inside mapped buildings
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

      // Outdoor doorway portals
      for (const p of portals) {
        const d = Math.hypot(pos.x - p.x, pos.z - p.z);
        if (d < 2.8 && d < bestDist && Math.abs(pos.y) < 3.0) {
          bestDist = d;
          nextPrompt = {
            kind: 'portal-enter',
            label: `Enter ${p.buildingName}`,
            detail: 'Portal interior',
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

    // Mobile touch Use [E] button trigger
    if (playerRigState.pendingInteract) {
      playerRigState.pendingInteract = false;
      triggerInteractRef.current();
    }
  });

  // Handle [E] interaction and elevator direct floor keys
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
          playerRigState.pendingTeleport = {
            position: [elevator.x, target * PLAYER_CONFIG.floorHeight + 1.05, elevator.z],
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
  return (
    <PortalInteriorScene
      buildingName={activeInterior.buildingName}
      template={activeInterior.template}
    />
  );
}
