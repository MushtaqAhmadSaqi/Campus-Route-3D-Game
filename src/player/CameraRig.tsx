import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import { PLAYER_CONFIG } from '../data/campusConfig';
import { useGameStore, type CameraMode } from '../stores/useGameStore';
import { playerRigState } from './playerRigState';

const MOUSE_SENSITIVITY = 0.0022;
const PITCH_MIN = -Math.PI * 0.42; // ~ -75 deg
const PITCH_MAX = Math.PI * 0.38; // ~ +68 deg

export function CameraRig() {
  const { camera, gl } = useThree();
  const { world, rapier } = useRapier();

  const userZoomDistRef = useRef<number>(PLAYER_CONFIG.thirdPersonDistance);
  const dampedZoomRef = useRef<number>(PLAYER_CONFIG.thirdPersonDistance);
  const currentDistRef = useRef<number>(PLAYER_CONFIG.thirdPersonDistance);
  const smoothedCamPos = useRef(new THREE.Vector3());
  const targetCamPosVec = useRef(new THREE.Vector3());
  const pivotVec = useRef(new THREE.Vector3());
  const lookTargetVec = useRef(new THREE.Vector3());
  const initializedRef = useRef(false);
  const lastModeRef = useRef<CameraMode>('third');

  // Release pointer lock automatically when any modal overlay opens
  useEffect(() => {
    const dom = gl.domElement;
    return useGameStore.subscribe((state, prev) => {
      const openNow =
        state.mapOpen || state.lobbyOpen || state.settingsOpen || state.activeNpcId !== null;
      const openPrev =
        prev.mapOpen || prev.lobbyOpen || prev.settingsOpen || prev.activeNpcId !== null;
      if (openNow && !openPrev && document.pointerLockElement === dom) {
        document.exitPointerLock?.();
      }
    });
  }, [gl]);

  // Pointer Lock lifecycle + graceful drag-to-look fallback + wheel zoom
  useEffect(() => {
    const dom = gl.domElement;
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;

    const isOverlayOpen = () => {
      const s = useGameStore.getState();
      return s.mapOpen || s.lobbyOpen || s.settingsOpen || s.activeNpcId !== null;
    };

    const onClick = (e: MouseEvent) => {
      if (e.target !== dom) return;
      if (document.pointerLockElement !== dom && !isOverlayOpen()) {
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
      if (e.target !== dom) return;
      if (document.pointerLockElement === dom || isOverlayOpen()) {
        return;
      }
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
      const sens = useGameStore.getState().mouseSensitivity;
      if (document.pointerLockElement === dom) {
        playerRigState.yaw -= e.movementX * MOUSE_SENSITIVITY * sens;
        playerRigState.pitch = THREE.MathUtils.clamp(
          playerRigState.pitch - e.movementY * MOUSE_SENSITIVITY * sens,
          PITCH_MIN,
          PITCH_MAX
        );
      } else if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        playerRigState.yaw -= dx * MOUSE_SENSITIVITY * 1.4 * sens;
        playerRigState.pitch = THREE.MathUtils.clamp(
          playerRigState.pitch - dy * MOUSE_SENSITIVITY * 1.4 * sens,
          PITCH_MIN,
          PITCH_MAX
        );
      }
    };

    const onWheel = (e: WheelEvent) => {
      const store = useGameStore.getState();
      if (store.cameraMode !== 'third' || isOverlayOpen()) return;
      e.preventDefault();
      userZoomDistRef.current = THREE.MathUtils.clamp(
        userZoomDistRef.current + e.deltaY * 0.0045,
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

    const snapNow = playerRigState.cameraSnapNeeded || !initializedRef.current;
    if (playerRigState.cameraSnapNeeded) {
      playerRigState.cameraSnapNeeded = false;
    }

    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    if (cameraMode === 'first') {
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

    // Third-person spring-arm camera with 5-ray wall/doorway/ceiling collision
    pivotVec.current.set(pos.x, pos.y + PLAYER_CONFIG.shoulderHeight, pos.z);

    // Smoothly damp scroll wheel zoom between 2.0m and 9.0m
    dampedZoomRef.current = THREE.MathUtils.lerp(
      dampedZoomRef.current,
      userZoomDistRef.current,
      1 - Math.exp(-12 * dt)
    );

    const desiredMaxDist = isIndoors
      ? Math.min(dampedZoomRef.current, PLAYER_CONFIG.thirdPersonIndoorMaxZoom)
      : dampedZoomRef.current;

    // Direction from shoulder pivot backward toward camera
    const backX = sinY * cosP;
    const backY = -sinP;
    const backZ = cosY * cosP;

    const excludeBody = playerRigState.rigidBody ?? undefined;
    const buffer = PLAYER_CONFIG.cameraCollisionBuffer;

    // 5 whisker offsets kept strictly inside the 0.35m capsule radius
    const rightX = cosY;
    const rightZ = -sinY;
    const whiskerOffsets: [number, number, number][] = [
      [0, 0, 0],
      [rightX * 0.18, 0, rightZ * 0.18],
      [-rightX * 0.18, 0, -rightZ * 0.18],
      [0, 0.18, 0],
      [0, -0.14, 0],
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
          Math.max(PLAYER_CONFIG.thirdPersonMinDistance, hit.timeOfImpact - buffer)
        );
      }
    }

    if (snapNow) {
      currentDistRef.current = safeDist;
    } else {
      // Pull in fast on obstruction; ease out smoothly when leaving corridors/doorways
      const distRate = safeDist < currentDistRef.current ? 22 : 7.5;
      currentDistRef.current = THREE.MathUtils.lerp(
        currentDistRef.current,
        safeDist,
        1 - Math.exp(-distRate * dt)
      );
    }

    const targetX = pivotVec.current.x + backX * currentDistRef.current;
    let targetY = Math.max(
      pos.y + 0.3,
      pivotVec.current.y + backY * currentDistRef.current
    );
    const targetZ = pivotVec.current.z + backZ * currentDistRef.current;

    // Ceiling clearance raycast anchored safely below or at shoulder pivot
    const ceilOriginY = Math.min(pivotVec.current.y, targetY);
    const ceilMaxDist = Math.max(0.85, targetY - ceilOriginY + buffer + 0.1);
    const ceilRay = new rapier.Ray(
      { x: targetX, y: ceilOriginY, z: targetZ },
      { x: 0, y: 1, z: 0 }
    );
    const ceilHit = world.castRay(
      ceilRay,
      ceilMaxDist,
      true,
      undefined,
      undefined,
      undefined,
      excludeBody
    );
    if (ceilHit) {
      targetY = Math.min(
        targetY,
        Math.max(pos.y + 0.3, ceilOriginY + ceilHit.timeOfImpact - buffer)
      );
    }

    targetCamPosVec.current.set(targetX, targetY, targetZ);

    if (snapNow) {
      smoothedCamPos.current.copy(targetCamPosVec.current);
      initializedRef.current = true;
    } else {
      smoothedCamPos.current.lerp(
        targetCamPosVec.current,
        1 - Math.exp(-16 * dt)
      );
    }

    camera.position.copy(smoothedCamPos.current);
    camera.lookAt(pivotVec.current);
  });

  return null;
}
