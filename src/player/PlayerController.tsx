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

export function PlayerController({
  initialSpawn,
  initialYaw = 0,
}: PlayerControllerProps) {
  const bodyRef = useRef<RapierRigidBody>(null);
  const keysRef = useRef<Record<string, boolean>>({});
  const jumpQueuedRef = useRef(false);
  const { world, rapier } = useRapier();

  // Initialize shared mutable rig state
  useEffect(() => {
    playerRigState.position.set(
      initialSpawn[0],
      initialSpawn[1] - CAPSULE_CENTER_TO_BOTTOM,
      initialSpawn[2]
    );
    playerRigState.yaw = initialYaw;
    playerRigState.facingYaw = initialYaw + Math.PI;
    playerRigState.pitch = -0.14;
    playerRigState.horizontalSpeed = 0;
    playerRigState.verticalVelocity = 0;
    playerRigState.animationState = 'idle';
  }, [initialSpawn, initialYaw]);

  useEffect(() => {
    playerRigState.rigidBody = bodyRef.current;
    return () => {
      playerRigState.rigidBody = null;
    };
  }, []);

  // Keyboard listeners + global shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      keysRef.current[e.code] = true;

      if (e.code === 'Space' && !e.repeat) {
        jumpQueuedRef.current = true;
      }
      if (e.repeat) return;

      const store = useGameStore.getState();
      if (e.code === 'KeyV') store.toggleCameraMode();
      else if (e.code === 'KeyH') store.toggleHud();
      else if (e.code === 'KeyL') store.toggleLabels();
      else if (e.code === 'KeyT') store.cycleTimeOfDay();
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

  useFrame((_, delta) => {
    const body = bodyRef.current;
    if (!body) return;
    playerRigState.rigidBody = body;

    const dt = Math.min(delta, 0.05);
    const store = useGameStore.getState();

    // Handle pending teleports from portals or elevators
    if (playerRigState.pendingTeleport) {
      const tp = playerRigState.pendingTeleport;
      playerRigState.pendingTeleport = null;
      body.setTranslation(
        { x: tp.position[0], y: tp.position[1], z: tp.position[2] },
        true
      );
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      if (tp.yaw !== undefined) {
        playerRigState.yaw = tp.yaw;
        playerRigState.facingYaw = tp.yaw + Math.PI;
      }
    }

    const pos = body.translation();
    const vel = body.linvel();

    // Ground check via downward Rapier raycast (excludes player body)
    const ray = new rapier.Ray(
      { x: pos.x, y: pos.y, z: pos.z },
      { x: 0, y: -1, z: 0 }
    );
    const hit = world.castRay(
      ray,
      CAPSULE_CENTER_TO_BOTTOM + 0.16,
      true,
      undefined,
      undefined,
      undefined,
      body
    );
    const grounded = hit !== null;
    playerRigState.isGrounded = grounded;

    // Camera-relative horizontal movement
    const keys = keysRef.current;
    const forwardInput =
      (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) -
      (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
    const rightInput =
      (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) -
      (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);

    const yaw = playerRigState.yaw;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);

    // Forward: (-sinY, -cosY), Right: (cosY, -sinY)
    let moveX = -sinY * forwardInput + cosY * rightInput;
    let moveZ = -cosY * forwardInput - sinY * rightInput;
    const moveLen = Math.hypot(moveX, moveZ);
    const isMoving = moveLen > 0.01;
    const isSprinting =
      isMoving && Boolean(keys['ShiftLeft'] || keys['ShiftRight']);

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
      playerRigState.facingYaw = Math.atan2(moveX, moveZ);
    }

    const blend = Math.min(1, dt * (grounded ? 16 : 6));
    const nextVx = THREE.MathUtils.lerp(vel.x, targetVx, blend);
    const nextVz = THREE.MathUtils.lerp(vel.z, targetVz, blend);

    let nextVy = vel.y;
    if (jumpQueuedRef.current) {
      jumpQueuedRef.current = false;
      if (grounded) {
        nextVy = PLAYER_CONFIG.jumpVelocity;
      }
    }

    body.setLinvel({ x: nextVx, y: nextVy, z: nextVz }, true);

    const actualSpeed = Math.hypot(nextVx, nextVz);
    playerRigState.horizontalSpeed = actualSpeed;
    playerRigState.verticalVelocity = nextVy;

    // Derive discrete animation state from actual Rapier velocity + grounded state
    let nextAnim: PlayerAnimationState = 'idle';
    if (store.bikeState.mounted) {
      nextAnim = 'sit';
    } else if (!grounded) {
      nextAnim = 'jump';
    } else if (actualSpeed > 7.2 && isSprinting) {
      nextAnim = 'run';
    } else if (actualSpeed > 0.4) {
      nextAnim = 'walk';
    }

    playerRigState.animationState = nextAnim;
    store.setAnimationState(nextAnim);

    // Safety respawn if player somehow clips under the campus floor (outside portal pocket)
    if (pos.y < -15 && !store.activeInterior) {
      body.setTranslation(
        { x: initialSpawn[0], y: initialSpawn[1] + 1, z: initialSpawn[2] },
        true
      );
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }

    // Store foot-level position in mutable rig state
    playerRigState.position.set(
      pos.x,
      pos.y - CAPSULE_CENTER_TO_BOTTOM,
      pos.z
    );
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
