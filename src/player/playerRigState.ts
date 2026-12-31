import * as THREE from 'three';
import type { RapierRigidBody } from '@react-three/rapier';

export type PlayerAnimationState = 'idle' | 'walk' | 'run' | 'jump' | 'sit';

/**
 * Shared 60fps mutable state read/written inside `useFrame`.
 * Intentionally lives outside Zustand so movement & mouse look never trigger React re-renders.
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
  rigidBody: RapierRigidBody | null;
  pendingTeleport: { position: [number, number, number]; yaw?: number } | null;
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
  rigidBody: null,
  pendingTeleport: null,
};
