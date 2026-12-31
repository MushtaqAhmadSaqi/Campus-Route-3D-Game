import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { PLAYER_CONFIG } from '../data/campusConfig';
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

  // Proximity detection in useFrame (reads mutable ref, updates Zustand ONLY on change)
  useFrame(() => {
    if (transitioningRef.current) return;
    const pos = playerRigState.position;
    const store = useGameStore.getState();

    let nextPrompt: InteractionPrompt | null = null;

    if (store.activeInterior) {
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
      // Check elevators first when inside a mapped building
      for (const el of elevators) {
        const d = Math.hypot(pos.x - el.x, pos.z - el.z);
        if (d < 2.4 && pos.y >= el.minY - 0.5 && pos.y <= el.maxY + 1.0) {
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
          break;
        }
      }

      // Check outdoor doorway portals
      if (!nextPrompt) {
        let bestDist = 2.8;
        for (const p of portals) {
          const d = Math.hypot(pos.x - p.x, pos.z - p.z);
          if (d < bestDist && Math.abs(pos.y) < 3.0) {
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
    }

    const key = nextPrompt ? `${nextPrompt.kind}:${nextPrompt.label}` : '';
    if (key !== lastPromptKey.current) {
      lastPromptKey.current = key;
      store.setNearbyInteraction(nextPrompt);
    }
  });

  // Handle [E] interaction and elevator direct floor selection (0-6)
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      if (transitioningRef.current) return;
      const store = useGameStore.getState();
      const prompt = store.nearbyInteraction;
      if (!prompt) return;

      // Elevator direct floor keys
      if (prompt.kind === 'elevator' && /^[0-6]$/.test(e.key)) {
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

      if (e.code !== 'KeyE') return;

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
