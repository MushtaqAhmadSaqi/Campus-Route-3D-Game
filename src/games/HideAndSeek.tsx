import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  playCountdownBeep,
  playFanfare,
  playTagSound,
} from '../audio/SoundEngine';
import type { CampusOsmData } from '../data/osmTypes';
import { multiplayerRig } from '../multiplayer/multiplayerRig';
import { playerRigState } from '../player/playerRigState';
import { StylizedAvatarMesh } from '../player/StylizedAvatarMesh';
import { useGameStore, type BotHider } from '../stores/useGameStore';
import { sampleGroundHeight, useTerrainReadyVersion } from '../world/terrainHeight';
import { applyHideAndSeekStart, hnsTimers } from './gameActions';

interface HideAndSeekProps {
  data: CampusOsmData;
}

const TAG_DISTANCE_M = 2.5;

function BotHiderMesh({ bot, y }: { bot: BotHider; y: number }) {
  const getPose = useCallback(
    () => ({
      anim: 'idle' as const,
      speed: 0,
      verticalVelocity: 0,
      pedalSpin: 0,
    }),
    []
  );

  if (bot.tagged) return null;

  return (
    <group position={[bot.position[0], y, bot.position[2]]} rotation={[0, bot.yaw, 0]}>
      {/* Intentionally NO floating name tag during Hide & Seek */}
      <StylizedAvatarMesh accentColor={bot.avatarColor} getPose={getPose} />
    </group>
  );
}

export function HideAndSeek(_props: HideAndSeekProps) {
  const activeMiniGame = useGameStore((s) => s.activeMiniGame);
  const hideAndSeek = useGameStore((s) => s.hideAndSeek);
  const terrainVersion = useTerrainReadyVersion();
  const lastSecRef = useRef(-1);

  const handleTagTarget = useCallback((targetId: string, labelName: string) => {
    const store = useGameStore.getState();
    const hns = store.hideAndSeek;
    if (hns.taggedIds.includes(targetId)) return;

    playTagSound();
    const nextTagged = [...hns.taggedIds, targetId];
    const nextSeekers = hns.seekerIds.includes(targetId)
      ? hns.seekerIds
      : [...hns.seekerIds, targetId];
    const nextBots = hns.botHiders.map((b) =>
      b.id === targetId ? { ...b, tagged: true } : b
    );
    const selfId = store.multiplayer.selfId ?? 'local';
    const nextRole =
      targetId === selfId ? ('seeker' as const) : hns.localRole;

    const remainingHumans = hns.hiderIds.filter((id) => !nextTagged.includes(id)).length;
    const remainingBots = nextBots.filter((b) => !b.tagged).length;
    const remainingTotal = remainingHumans + remainingBots;

    if (remainingTotal === 0) {
      playFanfare();
      playerRigState.frozen = false;
      store.setHideAndSeekState({
        phase: 'finished',
        taggedIds: nextTagged,
        seekerIds: nextSeekers,
        botHiders: nextBots,
        localRole: nextRole,
        winner: 'seekers',
        endReason: 'All Hiders were found!',
      });
      store.showToast(`Tagged ${labelName}! Seekers Win!`, 'success');
    } else {
      store.setHideAndSeekState({
        taggedIds: nextTagged,
        seekerIds: nextSeekers,
        botHiders: nextBots,
        localRole: nextRole,
      });
      store.showToast(`Tagged ${labelName}! (${remainingTotal} left)`, 'success');
    }
  }, []);

  // Listen to multiplayer Hide & Seek events
  useEffect(() => {
    const handler = (_senderId: string, event: Parameters<typeof multiplayerRig.adapter.sendGameEvent>[0]) => {
      if (event.type === 'hns-start') {
        lastSecRef.current = -1;
        applyHideAndSeekStart(
          event.seekerIds,
          event.hiderIds,
          event.hideEndsAtMs,
          event.seekEndsAtMs,
          event.botHiders
        );
      } else if (event.type === 'hns-tag') {
        const s = useGameStore.getState();
        const peer = s.multiplayer.peers.find((p) => p.id === event.targetId);
        const label =
          event.targetId === s.multiplayer.selfId
            ? 'You'
            : peer?.displayName || 'a Hider';
        handleTagTarget(event.targetId, label);
      } else if (event.type === 'hns-end') {
        playFanfare();
        playerRigState.frozen = false;
        useGameStore.getState().setHideAndSeekState({
          phase: 'finished',
          winner: event.winner,
          endReason: event.reason,
        });
      }
    };
    multiplayerRig.eventListeners.add(handler);
    return () => {
      multiplayerRig.eventListeners.delete(handler);
    };
  }, [handleTagTarget]);

  useFrame(() => {
    const store = useGameStore.getState();
    if (store.activeMiniGame !== 'hide-and-seek') return;

    const hns = store.hideAndSeek;
    const nowMs = Date.now();

    if (hns.phase === 'hiding') {
      const rem = Math.max(0, Math.ceil((hnsTimers.hideEndsAtMs - nowMs) / 1000));
      playerRigState.frozen = hns.localRole === 'seeker';

      if (rem !== lastSecRef.current) {
        lastSecRef.current = rem;
        store.setHideAndSeekState({ phaseTimeRemainingSec: rem });
        if (rem > 0 && rem <= 3) playCountdownBeep(false);
      }

      if (nowMs >= hnsTimers.hideEndsAtMs) {
        playCountdownBeep(true);
        playerRigState.frozen = false;
        store.setHideAndSeekState({
          phase: 'seeking',
          phaseTimeRemainingSec: Math.max(1, Math.ceil((hnsTimers.seekEndsAtMs - nowMs) / 1000)),
        });
        store.showToast(
          hns.localRole === 'seeker' ? 'Go find the Hiders!' : 'Seekers are released!',
          'info'
        );
      }
      return;
    }

    if (hns.phase !== 'seeking') {
      playerRigState.frozen = false;
      return;
    }

    const rem = Math.max(0, Math.ceil((hnsTimers.seekEndsAtMs - nowMs) / 1000));
    if (rem !== lastSecRef.current) {
      lastSecRef.current = rem;
      store.setHideAndSeekState({ phaseTimeRemainingSec: rem });
    }

    if (nowMs >= hnsTimers.seekEndsAtMs) {
      playFanfare();
      playerRigState.frozen = false;
      store.setHideAndSeekState({
        phase: 'finished',
        winner: 'hiders',
        endReason: 'Time expired — Hiders survived!',
      });
      if (store.multiplayer.status === 'connected' && store.multiplayer.isHost) {
        multiplayerRig.adapter.sendGameEvent({
          type: 'hns-end',
          winner: 'hiders',
          reason: 'Time expired — Hiders survived!',
        });
      }
      return;
    }

    // Proximity tagging by active Seekers (<= 2.5m)
    if (hns.localRole !== 'seeker') return;
    const p = playerRigState.position;

    // Check remote peer hiders
    for (const hiderId of hns.hiderIds) {
      if (hns.taggedIds.includes(hiderId)) continue;
      const peer = multiplayerRig.peers.get(hiderId);
      if (!peer) continue;
      const dist = Math.hypot(
        p.x - peer.position[0],
        p.y - peer.position[1],
        p.z - peer.position[2]
      );
      if (dist <= TAG_DISTANCE_M) {
        handleTagTarget(hiderId, peer.displayName);
        if (store.multiplayer.status === 'connected') {
          multiplayerRig.adapter.sendGameEvent({
            type: 'hns-tag',
            targetId: hiderId,
            taggerName: store.displayName,
          });
        }
        return;
      }
    }

    // Check solo practice bot hiders
    for (const bot of hns.botHiders) {
      if (bot.tagged) continue;
      const botY = sampleGroundHeight(bot.position[0], bot.position[2], bot.position[1]);
      const dist = Math.hypot(
        p.x - bot.position[0],
        p.y - (botY + 0.9),
        p.z - bot.position[2]
      );
      if (dist <= TAG_DISTANCE_M) {
        handleTagTarget(bot.id, bot.name);
        return;
      }
    }
  });

  const botHeights = useMemo(
    () =>
      hideAndSeek.botHiders.map((bot) =>
        terrainVersion >= 0
          ? sampleGroundHeight(bot.position[0], bot.position[2], bot.position[1])
          : bot.position[1]
      ),
    [hideAndSeek.botHiders, terrainVersion]
  );

  if (activeMiniGame !== 'hide-and-seek' || hideAndSeek.botHiders.length === 0) {
    return null;
  }

  return (
    <group name="hide-and-seek-bots">
      {hideAndSeek.botHiders.map((bot, i) => (
        <BotHiderMesh key={bot.id} bot={bot} y={botHeights[i]} />
      ))}
    </group>
  );
}
