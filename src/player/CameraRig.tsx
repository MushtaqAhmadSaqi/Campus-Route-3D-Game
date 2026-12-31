import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import { PLAYER_CONFIG } from '../data/campusConfig';
import { useGameStore, type CameraMode } from '../stores/useGameStore';
import { playerRigState } from './playerRigState';

const MOUSE_SENSITIVITY = 0.0022;
const PITCH_MIN = -Math.PI * 0.42;
const PITCH_MAX = Math.PI * 0.36;

export function CameraRig() {
  const { camera, gl } = useThree();
  const { world, rapier } = useRapier();

  const userZoomDistRef = useRef<number>(PLAYER_CONFIG.thirdPersonDistance);
  const currentDistRef = useRef<number>(PLAYER_CONFIG.thirdPersonDistance);
  const smoothedCamPos = useRef(new THREE.Vector3());
  const pivotVec = useRef(new THREE.Vector3());
  const lookTargetVec = useRef(new THREE.Vector3());
  const initializedRef = useRef(false);
  const lastModeRef = useRef<CameraMode>('third-person');

  // Pointer Lock lifecycle + graceful drag-to-look fallback + scroll zoom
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

    const onWheel = (e: WheelEvent) => {
      const store = useGameStore.getState();
      if (store.cameraMode !== 'third-person' || store.mapOpen) return;
      e.preventDefault();
      userZoomDistRef.current = THREE.MathUtils.clamp(
        userZoomDistRef.current + e.deltaY * 0.004,
        PLAYER_CONFIG.thirdPersonMinZoom,
        PLAYER_CONFIG.thirdPersonMaxZoom
      );
    };

    dom.addEventListener('click', onClick);
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('mousemove', onMouseMove);
    return () => {
      dom.removeEventListener('click', onClick);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('wheel', onWheel);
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

    if (cameraMode !== lastModeRef.current) {
      lastModeRef.current = cameraMode;
      initializedRef.current = false;
    }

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

    // Third-person spring-arm camera with wall, doorway & low-ceiling collision checks
    pivotVec.current.set(pos.x, pos.y + PLAYER_CONFIG.shoulderHeight, pos.z);

    const desiredMaxDist = isIndoors
      ? Math.min(userZoomDistRef.current, PLAYER_CONFIG.thirdPersonIndoorMaxZoom)
      : userZoomDistRef.current;

    // Direction from shoulder pivot backward toward camera
    const backX = sinY * cosP;
    const backY = -sinP;
    const backZ = cosY * cosP;

    const excludeBody = playerRigState.rigidBody ?? undefined;

    // Side perpendicular vector for doorway jamb safety whiskers
    const rightX = cosY;
    const rightZ = -sinY;
    const whiskerOffsets: [number, number, number][] = [
      [0, 0, 0],
      [rightX * 0.22, 0, rightZ * 0.22],
      [-rightX * 0.22, 0, -rightZ * 0.22],
    ];

    let safeDist = desiredMaxDist;
    for (const [ox, oy, oz] of whiskerOffsets) {
      const ray = new rapier.Ray(
        {
          x: pivotVec.current.x + ox,
          y: pivotVec.current.y + oy,
          z: pivotVec.current.z + oz,
        },
        { x: backX, y: backY, z: backZ }
      );
      const hit = world.castRay(
        ray,
        desiredMaxDist,
        true,
        undefined,
        undefined,
        undefined,
        excludeBody
      );
      if (hit) {
        safeDist = Math.min(
          safeDist,
          Math.max(PLAYER_CONFIG.thirdPersonMinDistance, hit.timeOfImpact - 0.35)
        );
      }
    }

    // Pull in fast on obstruction; ease out smoothly when leaving corridors/doorways
    const distRate = safeDist < currentDistRef.current ? 20 : 7.5;
    currentDistRef.current = THREE.MathUtils.lerp(
      currentDistRef.current,
      safeDist,
      Math.min(1, dt * distRate)
    );

    const targetX = pivotVec.current.x + backX * currentDistRef.current;
    let targetY = Math.max(
      pos.y + 0.35,
      pivotVec.current.y + backY * currentDistRef.current
    );
    const targetZ = pivotVec.current.z + backZ * currentDistRef.current;

    // Low ceiling clearance raycast directly above the target camera position
    const ceilRay = new rapier.Ray(
      { x: targetX, y: Math.max(pos.y + 0.5, targetY - 0.5), z: targetZ },
      { x: 0, y: 1, z: 0 }
    );
    const ceilHit = world.castRay(
      ceilRay,
      0.85,
      true,
      undefined,
      undefined,
      undefined,
      excludeBody
    );
    if (ceilHit) {
      targetY = Math.min(targetY, pos.y + 0.5 + ceilHit.timeOfImpact - 0.25);
    }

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
