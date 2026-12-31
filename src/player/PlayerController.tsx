import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  CapsuleCollider,
  RigidBody,
  useRapier,
  type RapierRigidBody,
} from '@react-three/rapier';
import * as THREE from 'three';
import { PLAYER_CONFIG } from '../data/campusConfig';
import { useGameStore } from '../stores/useGameStore';
import { PlayerAvatar } from './PlayerAvatar';
import { playerRigState, type PlayerAnimationState } from './playerRigState';

interface PlayerControllerProps {
  initialSpawn: [number, number, number];
  initialYaw?: number;
}

const CAPSULE_CENTER_TO_BOTTOM =
  PLAYER_CONFIG.capsuleHalfHeight + PLAYER_CONFIG.capsuleRadius;
const COYOTE_TIME = 0.1;
const AIRBORNE_ANIM_GRACE = 0.12;
const TRANSFORM_SYNC_INTERVAL = 0.1; // ~10 Hz throttled Zustand sync

function shortestAngleDiff(a: number, b: number): number {
  let diff = a - b;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function PlayerController({
  initialSpawn,
  initialYaw = 0,
}: PlayerControllerProps) {
  const bodyRef = useRef<RapierRigidBody>(null);
  const keysRef = useRef<Record<string, boolean>>({});
  const jumpQueuedRef = useRef(false);
  const coyoteTimerRef = useRef(0);
  const airborneTimerRef = useRef(0);
  const animStateRef = useRef<PlayerAnimationState>('idle');
  const lastSyncTimeRef = useRef(0);
  const lastSyncedPosRef = useRef(new THREE.Vector3());
  const lastSyncedYawRef = useRef(0);
  const { world, rapier } = useRapier();

  // Initialize shared mutable rig state and Zustand transform immediately on spawn
  useEffect(() => {
    const footY = initialSpawn[1] - CAPSULE_CENTER_TO_BOTTOM;
    const facingYaw = initialYaw + Math.PI;
    playerRigState.position.set(initialSpawn[0], footY, initialSpawn[2]);
    playerRigState.yaw = initialYaw;
    playerRigState.facingYaw = facingYaw;
    playerRigState.pitch = -0.14;
    playerRigState.horizontalSpeed = 0;
    playerRigState.verticalVelocity = 0;
    playerRigState.animationState = 'idle';
    playerRigState.cameraSnapNeeded = true;
    animStateRef.current = 'idle';

    lastSyncedPosRef.current.set(initialSpawn[0], footY, initialSpawn[2]);
    lastSyncedYawRef.current = facingYaw;
    lastSyncTimeRef.current = 0;

    const store = useGameStore.getState();
    store.setPlayerAnimState('idle');
    store.setPlayerTransform([initialSpawn[0], footY, initialSpawn[2]], facingYaw);
  }, [initialSpawn, initialYaw]);

  useEffect(() => {
    playerRigState.rigidBody = bodyRef.current;
    return () => {
      playerRigState.rigidBody = null;
    };
  }, []);

  // Keyboard listeners + global shortcuts (R summon bike, M campus map, V cam, T time, L labels, H HUD)
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) {
        if (e.code === 'Escape') {
          const s = useGameStore.getState();
          if (s.mapOpen) s.setMapOpen(false);
          if (s.lobbyOpen) s.setLobbyOpen(false);
          if (s.settingsOpen) s.setSettingsOpen(false);
          if (s.activeNpcId !== null) s.setActiveNpcId(null);
        }
        return;
      }

      const store = useGameStore.getState();

      // Always allow toggling/closing overlays
      if (!e.repeat && e.code === 'KeyM') {
        store.toggleMap();
        keysRef.current = {};
        jumpQueuedRef.current = false;
        return;
      }
      if (!e.repeat && e.code === 'KeyP') {
        store.toggleLobby();
        keysRef.current = {};
        jumpQueuedRef.current = false;
        return;
      }
      if (!e.repeat && e.code === 'Escape') {
        if (store.activeNpcId !== null) {
          store.setActiveNpcId(null);
          return;
        }
        if (store.settingsOpen) {
          store.setSettingsOpen(false);
          return;
        }
        if (store.mapOpen) {
          store.setMapOpen(false);
          return;
        }
        if (store.lobbyOpen) {
          store.setLobbyOpen(false);
          return;
        }
      }

      // Pause gameplay shortcuts while overlays are open
      if (store.mapOpen || store.lobbyOpen || store.settingsOpen || store.activeNpcId !== null) {
        return;
      }

      keysRef.current[e.code] = true;

      if (e.code === 'Space' && !e.repeat && !playerRigState.bike.mounted && !playerRigState.frozen) {
        jumpQueuedRef.current = true;
      }
      if (e.repeat) return;

      if (e.code === 'KeyV') store.toggleCameraMode();
      else if (e.code === 'KeyH') store.toggleHud();
      else if (e.code === 'KeyL') store.toggleLabels();
      else if (e.code === 'KeyT') store.cycleTimeOfDay();
      else if (e.code === 'KeyG') store.cycleWeather();
      else if (e.code === 'KeyR') playerRigState.bike.pendingAction = 'summon';
      else if (e.code === 'KeyN') {
        if (store.multiplayer.status !== 'connected') {
          store.showToast('Join a multiplayer room [P] for voice chat', 'info');
        } else {
          store.setVoiceEnabled(!store.voiceEnabled);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };

    const onBlur = () => {
      keysRef.current = {};
      jumpQueuedRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useFrame((state, delta) => {
    const body = bodyRef.current;
    if (!body) return;
    playerRigState.rigidBody = body;

    const dt = Math.min(delta, 0.05);
    const store = useGameStore.getState();
    let teleportedThisFrame = false;

    if (store.mapOpen || store.lobbyOpen) {
      keysRef.current = {};
      jumpQueuedRef.current = false;
    }

    // Handle pending teleports from portals, elevators, or mini-games
    if (playerRigState.pendingTeleport) {
      const tp = playerRigState.pendingTeleport;
      playerRigState.pendingTeleport = null;
      teleportedThisFrame = true;
      body.setTranslation(
        { x: tp.position[0], y: tp.position[1], z: tp.position[2] },
        true
      );
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      if (tp.yaw !== undefined) {
        playerRigState.yaw = tp.yaw;
        playerRigState.facingYaw = tp.yaw + Math.PI;
      }
      playerRigState.cameraSnapNeeded = true;
      coyoteTimerRef.current = 0;
      airborneTimerRef.current = 0;
    }

    const pos = body.translation();
    const vel = body.linvel();

    // Slope-aware downward ground check via Rapier raycast with normal
    const ray = new rapier.Ray(
      { x: pos.x, y: pos.y, z: pos.z },
      { x: 0, y: -1, z: 0 }
    );
    const hit = world.castRayAndGetNormal(
      ray,
      CAPSULE_CENTER_TO_BOTTOM + 0.32,
      true,
      undefined,
      undefined,
      undefined,
      body
    );
    const grounded = hit !== null && hit.normal.y > 0.42;
    const onWalkableSlope =
      grounded && hit !== null && hit.normal.y > 0.5 && hit.normal.y < 0.995;
    playerRigState.isGrounded = grounded;

    if (grounded) {
      coyoteTimerRef.current = COYOTE_TIME;
      airborneTimerRef.current = 0;
    } else {
      coyoteTimerRef.current = Math.max(0, coyoteTimerRef.current - dt);
      airborneTimerRef.current += dt;
    }

    const ridingBike = playerRigState.bike.mounted;
    let nextAnim: PlayerAnimationState = 'idle';

    if (playerRigState.frozen) {
      // Hold player position cleanly during race countdown or Hide & Seek freeze
      body.setLinvel({ x: 0, y: vel.y, z: 0 }, true);
      playerRigState.horizontalSpeed = 0;
      playerRigState.verticalVelocity = vel.y;
      playerRigState.isMoving = false;
      playerRigState.isSprinting = false;
      nextAnim = ridingBike ? 'sit' : 'idle';
      if (store.cameraMode === 'first') {
        playerRigState.facingYaw = playerRigState.yaw + Math.PI;
      } else if (ridingBike) {
        playerRigState.facingYaw = playerRigState.bike.yaw;
      }
    } else if (ridingBike) {
      // BikeController drives horizontal linear velocity while mounted
      playerRigState.isMoving = Math.abs(playerRigState.bike.speed) > 0.2;
      playerRigState.isSprinting = Math.abs(playerRigState.bike.speed) > 10.5;
      playerRigState.verticalVelocity = vel.y;
      if (store.cameraMode === 'first') {
        playerRigState.facingYaw = playerRigState.yaw + Math.PI;
      } else {
        playerRigState.facingYaw = playerRigState.bike.yaw;
      }
      nextAnim = 'sit';
    } else {
      // Camera-relative horizontal movement (keyboard + mobile virtual thumbstick)
      const keys = keysRef.current;
      const touch = playerRigState.touchInput;
      const keyFwd =
        (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) -
        (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
      const keyRight =
        (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) -
        (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);
      const overlayBlocked =
        store.settingsOpen || store.activeNpcId !== null || store.mapOpen || store.lobbyOpen;
      const forwardInput = overlayBlocked ? 0 : THREE.MathUtils.clamp(keyFwd + touch.moveY, -1, 1);
      const rightInput = overlayBlocked ? 0 : THREE.MathUtils.clamp(keyRight + touch.moveX, -1, 1);

      const yaw = playerRigState.yaw;
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);

      // Forward: (-sinY, -cosY), Right: (cosY, -sinY)
      let moveX = -sinY * forwardInput + cosY * rightInput;
      let moveZ = -cosY * forwardInput - sinY * rightInput;
      const moveLen = Math.hypot(moveX, moveZ);
      const isMoving = moveLen > 0.01;
      const touchMag = Math.hypot(touch.moveX, touch.moveY);
      const isSprinting =
        isMoving &&
        (Boolean(keys['ShiftLeft'] || keys['ShiftRight']) || (!overlayBlocked && touchMag > 0.85));

      playerRigState.isMoving = isMoving;
      playerRigState.isSprinting = isSprinting;

      const speed = isSprinting
        ? PLAYER_CONFIG.sprintSpeed
        : PLAYER_CONFIG.walkSpeed;

      let targetVx = 0;
      let targetVz = 0;
      if (isMoving) {
        moveX /= moveLen;
        moveZ /= moveLen;
        targetVx = moveX * speed;
        targetVz = moveZ * speed;
        if (store.cameraMode === 'third') {
          playerRigState.facingYaw = Math.atan2(moveX, moveZ);
        }
      }

      // Keep player facing synced with camera look yaw in first-person mode
      if (store.cameraMode === 'first') {
        playerRigState.facingYaw = yaw + Math.PI;
      }

      const accelRate = grounded ? (isMoving ? 16 : onWalkableSlope ? 24 : 18) : 6;
      const blend = 1 - Math.exp(-accelRate * dt);
      const nextVx = THREE.MathUtils.lerp(vel.x, targetVx, blend);
      const nextVz = THREE.MathUtils.lerp(vel.z, targetVz, blend);

      let nextVy = vel.y;
      let justJumped = false;
      if (touch.jumpQueued) {
        touch.jumpQueued = false;
        if (!overlayBlocked) jumpQueuedRef.current = true;
      }
      if (jumpQueuedRef.current) {
        jumpQueuedRef.current = false;
        if (coyoteTimerRef.current > 0) {
          nextVy = PLAYER_CONFIG.jumpVelocity;
          coyoteTimerRef.current = 0;
          airborneTimerRef.current = AIRBORNE_ANIM_GRACE;
          justJumped = true;
        }
      }

      // Prevent slow backward sliding when standing idle on sloped stair ramps
      const actualSpeed = Math.hypot(nextVx, nextVz);
      let finalVx = nextVx;
      let finalVz = nextVz;
      if (!isMoving && onWalkableSlope && !justJumped && nextVy <= 0.1) {
        if (actualSpeed < 0.35) {
          finalVx = 0;
          finalVz = 0;
        }
        if (nextVy < 0 && nextVy > -1.8) {
          nextVy = 0;
        }
      }

      body.setLinvel({ x: finalVx, y: nextVy, z: finalVz }, true);

      const effectiveSpeed = Math.hypot(finalVx, finalVz);
      playerRigState.horizontalSpeed = effectiveSpeed;
      playerRigState.verticalVelocity = nextVy;

      // Derive discrete animation state with brief airborne grace & speed hysteresis
      const prevAnim = animStateRef.current;
      if (!grounded && (nextVy > 1.5 || airborneTimerRef.current > AIRBORNE_ANIM_GRACE)) {
        nextAnim = 'jump';
      } else if (
        isSprinting &&
        effectiveSpeed > (prevAnim === 'run' ? 6.4 : 7.2)
      ) {
        nextAnim = 'run';
      } else if (effectiveSpeed > (prevAnim === 'walk' || prevAnim === 'run' ? 0.28 : 0.42)) {
        nextAnim = 'walk';
      }
    }

    animStateRef.current = nextAnim;
    playerRigState.animationState = nextAnim;
    store.setPlayerAnimState(nextAnim);

    // Safety respawn if player somehow clips under the campus floor (outside portal pocket)
    if (pos.y < -25 && !store.activeInterior) {
      body.setTranslation(
        { x: initialSpawn[0], y: initialSpawn[1] + 1, z: initialSpawn[2] },
        true
      );
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      playerRigState.cameraSnapNeeded = true;
      teleportedThisFrame = true;
    }

    // Store foot-level position in mutable 60fps rig state
    const curPos = body.translation();
    const footY = curPos.y - CAPSULE_CENTER_TO_BOTTOM;
    playerRigState.position.set(curPos.x, footY, curPos.z);

    // Throttled Zustand transform sync (~10 Hz or immediate on teleport)
    const now = state.clock.elapsedTime;
    const movedDist = Math.hypot(
      curPos.x - lastSyncedPosRef.current.x,
      footY - lastSyncedPosRef.current.y,
      curPos.z - lastSyncedPosRef.current.z
    );
    const yawDiff = Math.abs(
      shortestAngleDiff(playerRigState.facingYaw, lastSyncedYawRef.current)
    );
    if (
      teleportedThisFrame ||
      (now - lastSyncTimeRef.current >= TRANSFORM_SYNC_INTERVAL &&
        (movedDist >= 0.05 || yawDiff >= 0.02))
    ) {
      lastSyncTimeRef.current = now;
      lastSyncedPosRef.current.set(curPos.x, footY, curPos.z);
      lastSyncedYawRef.current = playerRigState.facingYaw;
      store.setPlayerTransform([curPos.x, footY, curPos.z], playerRigState.facingYaw);
    }
  });

  return (
    <RigidBody
      ref={bodyRef}
      colliders={false}
      enabledRotations={[false, false, false]}
      position={initialSpawn}
      linearDamping={0.25}
      friction={0}
      ccd
      mass={1}
    >
      <CapsuleCollider
        args={[PLAYER_CONFIG.capsuleHalfHeight, PLAYER_CONFIG.capsuleRadius]}
        friction={0}
      />
      <PlayerAvatar />
    </RigidBody>
  );
}
