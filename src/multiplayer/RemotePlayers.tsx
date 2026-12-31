import { useCallback, useEffect, useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { StylizedAvatarMesh, type AvatarPoseInput } from '../player/StylizedAvatarMesh';
import { useGameStore, type PeerSummary } from '../stores/useGameStore';
import { RemoteBikeVisual } from '../world/BikeModel';
import { multiplayerRig } from './multiplayerRig';

function RemotePlayerEntity({ peer }: { peer: PeerSummary }) {
  const groupRef = useRef<THREE.Group>(null);
  const posAudioRef = useRef<THREE.PositionalAudio | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const interpPosRef = useRef(new THREE.Vector3(0, 0, 0));
  const interpYawRef = useRef(0);
  const interpLeanRef = useRef(0);
  const initializedRef = useRef(false);
  const poseRef = useRef<AvatarPoseInput>({
    anim: 'idle',
    speed: 0,
    verticalVelocity: 0,
    pedalSpin: 0,
  });

  const activeMiniGame = useGameStore((s) => s.activeMiniGame);
  const hideAndSeek = useGameStore((s) => s.hideAndSeek);
  const isUntaggedHider =
    activeMiniGame === 'hide-and-seek' &&
    hideAndSeek.phase !== 'idle' &&
    hideAndSeek.phase !== 'finished' &&
    hideAndSeek.hiderIds.includes(peer.id) &&
    !hideAndSeek.taggedIds.includes(peer.id);

  // Attach Three.js PositionalAudio (max ~35m) whenever peer voice stream arrives
  useEffect(() => {
    const group = groupRef.current;
    const listener = multiplayerRig.audioListener;
    if (!group || !listener) return;

    const stream = multiplayerRig.peerStreams.get(peer.id);
    if (!stream) return;

    const audioEl = document.createElement('audio');
    audioEl.srcObject = stream;
    audioEl.autoplay = true;
    audioEl.setAttribute('playsinline', '');
    audioEl.muted = true; // Chromium requires playback sink; spatial audio routed via PositionalAudio
    void audioEl.play().catch(() => {});
    audioElRef.current = audioEl;

    const posAudio = new THREE.PositionalAudio(listener);
    posAudio.setMediaStreamSource(stream);
    posAudio.setRefDistance(3);
    posAudio.setMaxDistance(35);
    posAudio.setRolloffFactor(1.5);
    posAudio.setDistanceModel('linear');
    group.add(posAudio);
    posAudioRef.current = posAudio;

    return () => {
      if (posAudioRef.current) {
        group.remove(posAudioRef.current);
        try {
          posAudioRef.current.disconnect();
        } catch {
          // ignore
        }
        posAudioRef.current = null;
      }
      if (audioElRef.current) {
        audioElRef.current.srcObject = null;
        audioElRef.current = null;
      }
    };
  }, [peer.id]);

  const getPose = useCallback(() => poseRef.current, []);

  useFrame((_, delta) => {
    const snap = multiplayerRig.peers.get(peer.id);
    const group = groupRef.current;
    if (!snap || !group) return;

    const dt = Math.min(delta, 0.05);
    const blend = 1 - Math.exp(-12 * dt);

    if (!initializedRef.current) {
      interpPosRef.current.set(snap.position[0], snap.position[1], snap.position[2]);
      interpYawRef.current = snap.yaw;
      interpLeanRef.current = snap.bikeLean;
      initializedRef.current = true;
    } else {
      const prevX = interpPosRef.current.x;
      const prevZ = interpPosRef.current.z;
      interpPosRef.current.lerp(
        { x: snap.position[0], y: snap.position[1], z: snap.position[2] } as THREE.Vector3,
        blend
      );
      const speed = dt > 0.001 ? Math.hypot(interpPosRef.current.x - prevX, interpPosRef.current.z - prevZ) / dt : 0;

      let yawDiff = snap.yaw - interpYawRef.current;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      interpYawRef.current += yawDiff * blend;
      interpLeanRef.current = THREE.MathUtils.lerp(interpLeanRef.current, snap.bikeLean, blend);

      poseRef.current = {
        anim: snap.animState,
        speed,
        verticalVelocity: 0,
        pedalSpin: snap.bikePedalSpin,
      };
    }

    group.position.copy(interpPosRef.current);
    group.rotation.y = interpYawRef.current;
  });

  const snap = multiplayerRig.peers.get(peer.id);

  return (
    <group ref={groupRef}>
      <group rotation={[0, 0, peer.isOnBike ? snap?.bikeLean ?? 0 : 0]}>
        <StylizedAvatarMesh accentColor={peer.avatarColor} getPose={getPose} />
      </group>
      {peer.isOnBike && (
        <RemoteBikeVisual
          leanAngle={snap?.bikeLean ?? 0}
          wheelSpin={snap?.bikeWheelSpin ?? 0}
          pedalSpin={snap?.bikePedalSpin ?? 0}
        />
      )}
      {!isUntaggedHider && (
        <Html position={[0, 2.08, 0]} center occlude={false} style={{ pointerEvents: 'none' }}>
          <div className="flex items-center gap-1 whitespace-nowrap rounded-full border border-white/25 bg-slate-950/80 px-2 py-0.5 text-[10px] font-semibold text-white shadow">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: peer.avatarColor }}
            />
            <span>{peer.displayName}</span>
          </div>
        </Html>
      )}
    </group>
  );
}

export function RemotePlayers() {
  const peers = useGameStore((s) => s.multiplayer.peers);
  if (peers.length === 0) return null;

  return (
    <group name="remote-players">
      {peers.map((peer) => (
        <RemotePlayerEntity key={peer.id} peer={peer} />
      ))}
    </group>
  );
}
