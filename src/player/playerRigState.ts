import * as THREE from 'three';
import type { RapierRigidBody } from '@react-three/rapier';

export type PlayerAnimationState = 'idle' | 'walk' | 'run' | 'jump' | 'sit';

export type PendingBikeAction = 'summon' | 'mount' | 'dismount' | null;

export interface BikeRigState {
  spawned: boolean;
  mounted: boolean;
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  steerAngle: number;
  leanAngle: number;
  wheelSpin: number;
  pedalSpin: number;
  pendingAction: PendingBikeAction;
}

export interface LightingRigState {
  /** Smooth 0 (day) -> ~0.32 (golden-hour) -> 1 (dusk) factor read in useFrame */
  duskFactor: number;
  windStrength: number;
  rainFactor: number;
  windDirX: number;
  windDirZ: number;
}

export interface TouchInputState {
  moveX: number; // -1 left .. +1 right
  moveY: number; // -1 back .. +1 forward
  jumpQueued: boolean;
}

/**
 * Shared 60fps mutable state read/written inside `useFrame`.
 * Intentionally lives outside Zustand so movement, biking, lighting & mouse look
 * never trigger React re-renders.
 */
export interface PlayerRigState {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  facingYaw: number;
  horizontalSpeed: number;
  verticalVelocity: number;
  isGrounded: boolean;
  isMoving: boolean;
  isSprinting: boolean;
  animationState: PlayerAnimationState;
  hasCustomAvatar: boolean;
  cameraSnapNeeded: boolean;
  frozen: boolean;
  pendingInteract: boolean;
  rigidBody: RapierRigidBody | null;
  pendingTeleport: { position: [number, number, number]; yaw?: number } | null;
  bike: BikeRigState;
  lighting: LightingRigState;
  touchInput: TouchInputState;
}

export const playerRigState: PlayerRigState = {
  position: new THREE.Vector3(0, 1.5, 0),
  yaw: 0,
  pitch: -0.12,
  facingYaw: 0,
  horizontalSpeed: 0,
  verticalVelocity: 0,
  isGrounded: false,
  isMoving: false,
  isSprinting: false,
  animationState: 'idle',
  hasCustomAvatar: false,
  cameraSnapNeeded: false,
  frozen: false,
  pendingInteract: false,
  rigidBody: null,
  pendingTeleport: null,
  bike: {
    spawned: false,
    mounted: false,
    position: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    speed: 0,
    steerAngle: 0,
    leanAngle: 0,
    wheelSpin: 0,
    pedalSpin: 0,
    pendingAction: null,
  },
  lighting: {
    duskFactor: 0,
    windStrength: 0.55,
    rainFactor: 0,
    windDirX: 0.78,
    windDirZ: 0.625,
  },
  touchInput: {
    moveX: 0,
    moveY: 0,
    jumpQueued: false,
  },
};
