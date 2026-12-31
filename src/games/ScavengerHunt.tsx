import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  playCollectChime,
  playFanfare,
  playProximityPing,
} from '../audio/SoundEngine';
import type { CampusOsmData } from '../data/osmTypes';
import { multiplayerRig } from '../multiplayer/multiplayerRig';
import { playerRigState } from '../player/playerRigState';
import { useGameStore, type ScavengerItem } from '../stores/useGameStore';
import { sampleGroundHeight, useTerrainReadyVersion } from '../world/terrainHeight';
import { applyScavengerHuntStart } from './gameActions';

interface ScavengerHuntProps {
  data: CampusOsmData;
}

const COLLECT_RADIUS_M = 2.6;
const PING_RADIUS_M = 14.0;

function CollectibleMesh({
  item,
  groundY,
}: {
  item: ScavengerItem;
  groundY: number;
}) {
  const meshRef = useRef<THREE.Group>(null);
  const floatBaseY = groundY + 1.05;

  useFrame((state) => {
    const g = meshRef.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    g.rotation.y = t * 1.9;
    g.position.y = floatBaseY + Math.sin(t * 2.8 + item.position[0]) * 0.22;
  });

  if (item.collected) return null;

  return (
    <group position={[item.position[0], groundY, item.position[2]]}>
      <mesh position={[0, 4.5, 0]}>
        <cylinderGeometry args={[0.14, 0.34, 9, 8, 1, true]} />
        <meshBasicMaterial
          color={item.kind === 'badge' ? '#fbbf24' : '#fb923c'}
          transparent
          opacity={0.18}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, 0.16, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.6, 0.95, 20]} />
        <meshBasicMaterial
          color={item.kind === 'badge' ? '#fde047' : '#fdba74'}
          transparent
          opacity={0.75}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      <group ref={meshRef} position={[0, 1.05, 0]}>
        {item.kind === 'badge' ? (
          <>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.42, 0.42, 0.14, 16]} />
              <meshStandardMaterial
                color="#fbbf24"
                emissive="#f59e0b"
                emissiveIntensity={1.4}
                metalness={0.85}
                roughness={0.2}
              />
            </mesh>
            <mesh position={[0, 0, 0]}>
              <octahedronGeometry args={[0.25, 0]} />
              <meshStandardMaterial
                color="#fef08a"
                emissive="#fde047"
                emissiveIntensity={1.8}
              />
            </mesh>
          </>
        ) : (
          <>
            <mesh castShadow>
              <cylinderGeometry args={[0.26, 0.2, 0.52, 12]} />
              <meshStandardMaterial
                color="#f97316"
                emissive="#ea580c"
                emissiveIntensity={1.2}
                roughness={0.35}
              />
            </mesh>
            <mesh position={[0, 0.28, 0]}>
              <cylinderGeometry args={[0.28, 0.28, 0.08, 12]} />
              <meshStandardMaterial color="#fef3c7" roughness={0.5} />
            </mesh>
          </>
        )}
      </group>
    </group>
  );
}

export function ScavengerHunt(_props: ScavengerHuntProps) {
  const activeMiniGame = useGameStore((s) => s.activeMiniGame);
  const items = useGameStore((s) => s.scavengerHunt.items);
  const terrainVersion = useTerrainReadyVersion();
  const lastPingRef = useRef(0);
  const lastElapsedSyncRef = useRef(0);

  const groundHeights = useMemo(() => {
    void terrainVersion;
    return items.map((item) =>
      sampleGroundHeight(item.position[0], item.position[2], item.position[1] - 1.05)
    );
  }, [items, terrainVersion]);

  const collectItem = (itemId: string, collectorLabel: string) => {
    const store = useGameStore.getState();
    const hunt = store.scavengerHunt;
    const target = hunt.items.find((i) => i.id === itemId);
    if (!target || target.collected) return;

    const nextItems = hunt.items.map((i) =>
      i.id === itemId ? { ...i, collected: true } : i
    );
    const collectedCount = nextItems.filter((i) => i.collected).length;
    const total = nextItems.length;

    if (collectedCount >= total) {
      const elapsedMs = Math.max(0, Date.now() - hunt.startTimeMs);
      playFanfare();
      store.setScavengerHuntState({
        phase: 'finished',
        items: nextItems,
        elapsedMs,
      });
      store.showToast(
        `Scavenger Hunt complete! ${total}/${total} found in ${(elapsedMs / 1000).toFixed(1)}s!`,
        'success'
      );
    } else {
      playCollectChime(collectedCount);
      store.setScavengerHuntState({ items: nextItems });
      store.showToast(
        `${collectorLabel} found ${target.label} (${collectedCount}/${total})`,
        'success'
      );
    }
  };

  useEffect(() => {
    const handler = (
      _senderId: string,
      event: Parameters<typeof multiplayerRig.adapter.sendGameEvent>[0]
    ) => {
      if (event.type === 'scavenger-start') {
        applyScavengerHuntStart(event.items, event.startTimeMs);
      } else if (event.type === 'scavenger-collect') {
        collectItem(event.itemId, event.collectorName);
      }
    };
    multiplayerRig.eventListeners.add(handler);
    return () => {
      multiplayerRig.eventListeners.delete(handler);
    };
  }, []);

  useFrame((state) => {
    const store = useGameStore.getState();
    if (store.activeMiniGame !== 'scavenger-hunt') return;
    const hunt = store.scavengerHunt;
    if (hunt.phase !== 'active') return;

    const t = state.clock.elapsedTime;
    if (t - lastElapsedSyncRef.current >= 0.25) {
      lastElapsedSyncRef.current = t;
      store.setScavengerHuntState({
        elapsedMs: Math.max(0, Date.now() - hunt.startTimeMs),
      });
    }

    const p = playerRigState.position;
    let nearestDist = Infinity;

    for (const item of hunt.items) {
      if (item.collected) continue;
      const itemY =
        sampleGroundHeight(item.position[0], item.position[2], item.position[1] - 1.05) + 1.05;
      const dist = Math.hypot(
        p.x - item.position[0],
        p.y + 0.9 - itemY,
        p.z - item.position[2]
      );
      if (dist < nearestDist) nearestDist = dist;

      if (dist <= COLLECT_RADIUS_M) {
        collectItem(item.id, 'You');
        if (store.multiplayer.status === 'connected') {
          multiplayerRig.adapter.sendGameEvent({
            type: 'scavenger-collect',
            itemId: item.id,
            collectorName: store.displayName,
          });
        }
        return;
      }
    }

    if (nearestDist <= PING_RADIUS_M) {
      const closeness = 1 - nearestDist / PING_RADIUS_M;
      const interval = THREE.MathUtils.lerp(1.4, 0.32, closeness);
      if (t - lastPingRef.current >= interval) {
        lastPingRef.current = t;
        playProximityPing(closeness);
      }
    }
  });

  if (activeMiniGame !== 'scavenger-hunt' || items.length === 0) return null;

  return (
    <group name="scavenger-hunt">
      {items.map((item, i) => (
        <CollectibleMesh key={item.id} item={item} groundY={groundHeights[i]} />
      ))}
    </group>
  );
}
