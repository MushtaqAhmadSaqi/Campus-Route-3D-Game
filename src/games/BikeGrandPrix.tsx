import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  playCheckpointChime,
  playCountdownBeep,
  playFanfare,
} from '../audio/SoundEngine';
import type { CampusOsmData } from '../data/osmTypes';
import { multiplayerRig } from '../multiplayer/multiplayerRig';
import { playerRigState } from '../player/playerRigState';
import { useGameStore, type RaceLeaderboardEntry } from '../stores/useGameStore';
import { sampleGroundHeight, useTerrainReadyVersion } from '../world/terrainHeight';
import { applyBikeRaceStart } from './gameActions';

interface BikeGrandPrixProps {
  data: CampusOsmData;
}

const CHECKPOINT_PASS_RADIUS = 5.5;

function upsertLeaderboard(
  list: RaceLeaderboardEntry[],
  entry: RaceLeaderboardEntry
): RaceLeaderboardEntry[] {
  const next = list.filter((e) => e.playerId !== entry.playerId);
  next.push(entry);
  next.sort((a, b) => {
    if (a.finishedTimeMs !== null && b.finishedTimeMs !== null) {
      return a.finishedTimeMs - b.finishedTimeMs;
    }
    if (a.finishedTimeMs !== null) return -1;
    if (b.finishedTimeMs !== null) return 1;
    return b.checkpointIndex - a.checkpointIndex;
  });
  return next;
}

export function BikeGrandPrix(_props: BikeGrandPrixProps) {
  const activeMiniGame = useGameStore((s) => s.activeMiniGame);
  const bikeRace = useGameStore((s) => s.bikeRace);
  const terrainVersion = useTerrainReadyVersion();

  const activeCp = bikeRace.checkpoints[bikeRace.currentCheckpoint];
  const nextCp = bikeRace.checkpoints[bikeRace.currentCheckpoint + 1];

  const activeCpY = useMemo(() => {
    if (!activeCp || terrainVersion < 0) return 0;
    return sampleGroundHeight(activeCp[0], activeCp[1], 0);
  }, [activeCp, terrainVersion]);

  const nextCpY = useMemo(() => {
    if (!nextCp || terrainVersion < 0) return 0;
    return sampleGroundHeight(nextCp[0], nextCp[1], 0);
  }, [nextCp, terrainVersion]);

  const ringRef = useRef<THREE.Mesh>(null);
  const arrowRef = useRef<THREE.Group>(null);
  const lastCountdownRef = useRef<number>(4);
  const lastElapsedSyncRef = useRef<number>(0);

  // Listen to multiplayer race events
  useEffect(() => {
    const handler = (_senderId: string, event: Parameters<typeof multiplayerRig.adapter.sendGameEvent>[0]) => {
      if (event.type === 'mode-change' && event.mode === 'none') {
        playerRigState.frozen = false;
        useGameStore.getState().resetBikeRace();
        useGameStore.getState().resetHideAndSeek();
        useGameStore.getState().resetScavengerHunt();
        useGameStore.getState().setActiveMiniGame('none');
      } else if (event.type === 'race-start') {
        lastCountdownRef.current = 4;
        applyBikeRaceStart(event.checkpoints, event.startTimeMs);
      } else if (event.type === 'race-progress') {
        const s = useGameStore.getState();
        s.setBikeRaceState({
          leaderboard: upsertLeaderboard(s.bikeRace.leaderboard, {
            playerId: event.playerId,
            displayName: event.displayName,
            avatarColor: event.avatarColor,
            checkpointIndex: event.checkpointIndex,
            finishedTimeMs: event.finishedTimeMs,
          }),
        });
      }
    };
    multiplayerRig.eventListeners.add(handler);
    return () => {
      multiplayerRig.eventListeners.delete(handler);
    };
  }, []);

  useFrame((state) => {
    const store = useGameStore.getState();
    if (store.activeMiniGame !== 'bike-race') return;

    const race = store.bikeRace;
    const t = state.clock.elapsedTime;
    const nowMs = Date.now();

    if (race.phase === 'countdown') {
      playerRigState.frozen = true;
      const msLeft = race.startTimeMs - nowMs;
      if (msLeft <= 0) {
        if (lastCountdownRef.current !== 0) {
          lastCountdownRef.current = 0;
          playCountdownBeep(true);
        }
        playerRigState.frozen = false;
        store.setBikeRaceState({ phase: 'racing', countdownValue: 0, elapsedMs: 0 });
      } else {
        const sec = Math.min(3, Math.ceil(msLeft / 1000));
        if (sec !== lastCountdownRef.current) {
          lastCountdownRef.current = sec;
          playCountdownBeep(false);
          store.setBikeRaceState({ countdownValue: sec });
        }
      }
      return;
    }

    if (race.phase !== 'racing') {
      playerRigState.frozen = false;
      return;
    }

    // Update live race timer (~10Hz)
    if (t - lastElapsedSyncRef.current >= 0.1) {
      lastElapsedSyncRef.current = t;
      store.setBikeRaceState({ elapsedMs: Math.max(0, nowMs - race.startTimeMs) });
    }

    const activeCp = race.checkpoints[race.currentCheckpoint];
    if (!activeCp) return;

    const p = playerRigState.position;

    // Pulse checkpoint gate ring & rotate floating directional guide arrow above rider
    if (ringRef.current) {
      const s = 1 + Math.sin(t * 5) * 0.08;
      ringRef.current.scale.set(s, s, 1);
      ringRef.current.rotation.y = t * 1.4;
    }
    if (arrowRef.current) {
      arrowRef.current.position.set(p.x, p.y + 3.1, p.z);
      const yawToCp = Math.atan2(activeCp[0] - p.x, activeCp[1] - p.z);
      arrowRef.current.rotation.set(0, yawToCp, 0);
    }

    // Checkpoint pass detection
    const dist = Math.hypot(p.x - activeCp[0], p.z - activeCp[1]);
    if (dist <= CHECKPOINT_PASS_RADIUS) {
      const nextIdx = race.currentCheckpoint + 1;
      const total = race.checkpoints.length;
      const selfId = store.multiplayer.selfId ?? 'local';

      if (nextIdx >= total) {
        const finishedMs = Math.max(0, nowMs - race.startTimeMs);
        playFanfare();
        const entry: RaceLeaderboardEntry = {
          playerId: selfId,
          displayName: store.displayName,
          avatarColor: store.avatarColor,
          checkpointIndex: total,
          finishedTimeMs: finishedMs,
        };
        store.setBikeRaceState({
          phase: 'finished',
          currentCheckpoint: total,
          elapsedMs: finishedMs,
          leaderboard: upsertLeaderboard(race.leaderboard, entry),
        });
        if (store.multiplayer.status === 'connected') {
          multiplayerRig.adapter.sendGameEvent({
            type: 'race-progress',
            ...entry,
          });
        }
        store.showToast(`Race finished in ${(finishedMs / 1000).toFixed(1)}s!`, 'success');
      } else {
        playCheckpointChime(nextIdx);
        const entry: RaceLeaderboardEntry = {
          playerId: selfId,
          displayName: store.displayName,
          avatarColor: store.avatarColor,
          checkpointIndex: nextIdx,
          finishedTimeMs: null,
        };
        store.setBikeRaceState({
          currentCheckpoint: nextIdx,
          leaderboard: upsertLeaderboard(race.leaderboard, entry),
        });
        if (store.multiplayer.status === 'connected') {
          multiplayerRig.adapter.sendGameEvent({
            type: 'race-progress',
            ...entry,
          });
        }
      }
    }
  });

  if (activeMiniGame !== 'bike-race' || bikeRace.checkpoints.length === 0) return null;

  return (
    <group name="bike-grand-prix">
      {/* Active glowing checkpoint ring */}
      {activeCp && bikeRace.phase !== 'finished' && (
        <group position={[activeCp[0], activeCpY, activeCp[1]]}>
          <mesh ref={ringRef} position={[0, 2.8, 0]}>
            <torusGeometry args={[3.1, 0.24, 12, 32]} />
            <meshStandardMaterial
              color="#38bdf8"
              emissive="#0ea5e9"
              emissiveIntensity={2.0}
              roughness={0.2}
            />
          </mesh>
          <mesh position={[0, 0.14, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.6, 3.6, 32]} />
            <meshBasicMaterial
              color="#38bdf8"
              transparent
              opacity={0.45}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        </group>
      )}

      {/* Subtle next checkpoint preview ring */}
      {nextCp && bikeRace.phase === 'racing' && (
        <mesh position={[nextCp[0], nextCpY + 0.14, nextCp[1]]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[2.0, 2.8, 24]} />
          <meshBasicMaterial
            color="#fbbf24"
            transparent
            opacity={0.25}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Floating directional guide arrow above rider */}
      {activeCp && bikeRace.phase === 'racing' && (
        <group ref={arrowRef}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.38, 1.05, 8]} />
            <meshStandardMaterial
              color="#fde047"
              emissive="#f59e0b"
              emissiveIntensity={1.6}
              roughness={0.25}
            />
          </mesh>
        </group>
      )}
    </group>
  );
}
