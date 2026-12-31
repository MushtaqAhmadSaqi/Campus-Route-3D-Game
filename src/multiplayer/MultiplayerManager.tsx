import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';
import { joinCampusRoom, multiplayerRig } from './multiplayerRig';
import { RemotePlayers } from './RemotePlayers';
import { VoiceChat } from './VoiceChat';

const SYNC_INTERVAL_SEC = 0.06; // ~16.7 Hz

/**
 * Orchestrates URL `?room=` auto-join, 16.7 Hz local state broadcasting,
 * remote player interpolation/rendering, and opt-in proximity voice chat.
 */
export function MultiplayerManager() {
  const lastBroadcastRef = useRef(0);
  const autoJoinedRef = useRef(false);

  // Auto-join when user opens an invite link with `?room=XXXX`
  useEffect(() => {
    if (autoJoinedRef.current) return;
    autoJoinedRef.current = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get('room');
      if (roomParam && roomParam.trim().length > 0) {
        void joinCampusRoom(roomParam);
      }
    } catch {
      // ignore URL errors
    }
  }, []);

  useFrame((state) => {
    const store = useGameStore.getState();
    if (store.multiplayer.status !== 'connected') return;

    const now = state.clock.elapsedTime;
    if (now - lastBroadcastRef.current < SYNC_INTERVAL_SEC) return;
    lastBroadcastRef.current = now;

    const p = playerRigState.position;
    const bike = playerRigState.bike;

    multiplayerRig.adapter.broadcastState({
      position: [
        Math.round(p.x * 100) / 100,
        Math.round(p.y * 100) / 100,
        Math.round(p.z * 100) / 100,
      ],
      yaw: Math.round(playerRigState.facingYaw * 1000) / 1000,
      animState: playerRigState.animationState,
      isOnBike: bike.mounted,
      bikeLean: bike.mounted ? Math.round(bike.leanAngle * 1000) / 1000 : 0,
      bikeWheelSpin: bike.mounted ? Math.round(bike.wheelSpin * 100) / 100 : 0,
      bikePedalSpin: bike.mounted ? Math.round(bike.pedalSpin * 100) / 100 : 0,
      activeInterior: store.isIndoors ? store.currentIndoorLabel : null,
      displayName: store.displayName,
      avatarColor: store.avatarColor,
      joinedAt: multiplayerRig.localJoinedAt,
    });
  });

  return (
    <>
      <RemotePlayers />
      <VoiceChat />
    </>
  );
}
