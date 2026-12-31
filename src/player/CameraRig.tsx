import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import { PLAYER_CONFIG } from '../data/campusConfig';
import { useGameStore } from '../stores/useGameStore';
import { playerRigState } from './playerRigState';

const MOUSE_SENSITIVITY = 0.0022;
const PITCH_MIN = -Math.PI * 0.42;
const PITCH_MAX = Math.PI * 0.36;

export function CameraRig() {
  const { camera, gl } = useThree();
  const { world, rapier } = useRapier();

  const currentDistRef = useRef<number>(PLAYER_CONFIG.thirdPersonDistance);
  const smoothedCamPos = useRef(new THREE.Vector3());
  const pivotVec = useRef(new THREE.Vector3());
  const lookTargetVec = useRef(new THREE.Vector3());
  const initializedRef = useRef(false);

  // Pointer Lock lifecycle + graceful drag-to-look fallback
  useEffect(() => {
    const dom = gl.domElement;
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;

    const onClick = () => {
      if (document.pointerLockElement !== dom && !useGameStore.getState().mapOpen) {
        try {
          const res = dom.requestPointerLock?.() as unknown as Promise<void> | undefined;
          if (res && typeof res.catch === 'function') {
            res.catch(() => {
              // Pointer lock may be blocked in embedded previews; drag-to-look remains active.
            });
          }
        } catch {
          // Ignore synchronous pointer lock errors gracefully.
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (document.pointerLockElement === dom) return;
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerUp = () => {
      isDragging = false;
    };

    const onPointerLockChange = () => {
      useGameStore
        .getState()
        .setPointerLocked(document.pointerLockElement === dom);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === dom) {
        playerRigState.yaw -= e.movementX * MOUSE_SENSITIVITY;
        playerRigState.pitch = THREE.MathUtils.clamp(
          playerRigState.pitch - e.movementY * MOUSE_SENSITIVITY,
          PITCH_MIN,
          PITCH_MAX
        );
      } else if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        playerRigState.yaw -= dx * MOUSE_SENSITIVITY * 1.4;
        playerRigState.pitch = THREE.MathUtils.clamp(
          playerRigState.pitch - dy * MOUSE_SENSITIVITY * 1.4,
          PITCH_MIN,
          PITCH_MAX
        );
      }
    };

    dom.addEventListener('click', onClick);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('mousemove', onMouseMove);
    return () => {
      dom.removeEventListener('click', onClick);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('mousemove', onMouseMove);
    };
  }, [gl]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const { cameraMode, isIndoors } = useGameStore.getState();
    const pos = playerRigState.position;
    const yaw = playerRigState.yaw;
    const pitch = playerRigState.pitch;

    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    if (cameraMode === 'first-person') {
      camera.position.set(pos.x, pos.y + PLAYER_CONFIG.eyeHeight, pos.z);
      lookTargetVec.current.set(
        camera.position.x - sinY * cosP * 10,
        camera.position.y + sinP * 10,
        camera.position.z - cosY * cosP * 10
      );
      camera.lookAt(lookTargetVec.current);
      smoothedCamPos.current.copy(camera.position);
      initializedRef.current = true;
      return;
    }

    // Third-person spring-arm camera with Rapier raycast wall collision
    pivotVec.current.set(pos.x, pos.y + PLAYER_CONFIG.shoulderHeight, pos.z);

    const desiredMaxDist = isIndoors
      ? PLAYER_CONFIG.thirdPersonIndoorDistance
      : PLAYER_CONFIG.thirdPersonDistance;

    // Direction from shoulder pivot backward toward camera
    const backX = sinY * cosP;
    const backY = -sinP;
    const backZ = cosY * cosP;

    const ray = new rapier.Ray(
      { x: pivotVec.current.x, y: pivotVec.current.y, z: pivotVec.current.z },
      { x: backX, y: backY, z: backZ }
    );
    const hit = world.castRay(
      ray,
      desiredMaxDist,
      true,
      undefined,
      undefined,
      undefined,
      playerRigState.rigidBody ?? undefined
    );

    const clampedDist = hit
      ? Math.max(PLAYER_CONFIG.thirdPersonMinDistance, hit.timeOfImpact - 0.35)
      : desiredMaxDist;

    // Pull in immediately on wall hit; ease out gently when leaving tight corridors
    const distRate = clampedDist < currentDistRef.current ? 18 : 8;
    currentDistRef.current = THREE.MathUtils.lerp(
      currentDistRef.current,
      clampedDist,
      Math.min(1, dt * distRate)
    );

    const targetX = pivotVec.current.x + backX * currentDistRef.current;
    const targetY = Math.max(
      pos.y + 0.35,
      pivotVec.current.y + backY * currentDistRef.current
    );
    const targetZ = pivotVec.current.z + backZ * currentDistRef.current;

    if (!initializedRef.current) {
      smoothedCamPos.current.set(targetX, targetY, targetZ);
      initializedRef.current = true;
    } else {
      smoothedCamPos.current.lerp(
        { x: targetX, y: targetY, z: targetZ } as THREE.Vector3,
        Math.min(1, dt * 16)
      );
    }

    camera.position.copy(smoothedCamPos.current);
    camera.lookAt(pivotVec.current);
  });

  return null;
}
