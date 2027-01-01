import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import { BIKE_CONFIG, PLAYER_CONFIG } from '../data/campusConfig';
import { useGameStore, type CameraMode } from '../stores/useGameStore';
import { playerRigState } from './playerRigState';

const MOUSE_SENSITIVITY = 0.0022;
const PITCH_MIN = -Math.PI * 0.42; // ~ -75 deg
const PITCH_MAX = Math.PI * 0.38; // ~ +68 deg
const BASE_FOV = 58;
const SPRINT_FOV = 64;
const MAX_BIKE_FOV = 70;

export function CameraRig() {
  const { gl } = useThree();
  const { world, rapier } = useRapier();

  const userZoomDistRef = useRef<number>(PLAYER_CONFIG.thirdPersonDistance);
  const dampedZoomRef = useRef<number>(PLAYER_CONFIG.thirdPersonDistance);
  const currentDistRef = useRef<number>(PLAYER_CONFIG.thirdPersonDistance);
  const smoothedYawRef = useRef<number>(playerRigState.yaw);
  const smoothedPitchRef = useRef<number>(playerRigState.pitch);
  const smoothedPivotRef = useRef(new THREE.Vector3());
  const smoothedCamPos = useRef(new THREE.Vector3());
  const targetCamPosVec = useRef(new THREE.Vector3());
  const pivotVec = useRef(new THREE.Vector3());
  const lookTargetVec = useRef(new THREE.Vector3());
  const fovRef = useRef<number>(BASE_FOV);
  const bobPhaseRef = useRef<number>(0);
  const bobWeightRef = useRef<number>(0);
  const initializedRef = useRef(false);
  const lastModeRef = useRef<CameraMode>(useGameStore.getState().cameraMode);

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
      useGameStore.getState().markInteracted();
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
      useGameStore.getState().markInteracted();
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

  useFrame((state, delta) => {
    const camera = state.camera;
    const dt = Math.min(delta, 0.05);
    const { cameraMode, isIndoors } = useGameStore.getState();
    const pos = playerRigState.position;
    const speed = playerRigState.horizontalSpeed;

    if (cameraMode !== lastModeRef.current) {
      lastModeRef.current = cameraMode;
      initializedRef.current = false;
    }

    const snapNow = playerRigState.cameraSnapNeeded || !initializedRef.current;
    if (playerRigState.cameraSnapNeeded) {
      playerRigState.cameraSnapNeeded = false;
    }

    // Smooth exponential orbit damping (zero sluggishness, eliminates micro-jitter)
    if (snapNow) {
      smoothedYawRef.current = playerRigState.yaw;
      smoothedPitchRef.current = playerRigState.pitch;
    } else {
      const orbitBlend = 1 - Math.exp(-22 * dt);
      smoothedYawRef.current = THREE.MathUtils.lerp(
        smoothedYawRef.current,
        playerRigState.yaw,
        orbitBlend
      );
      smoothedPitchRef.current = THREE.MathUtils.lerp(
        smoothedPitchRef.current,
        playerRigState.pitch,
        orbitBlend
      );
    }

    // Dynamic cinematic FOV: 58° walk -> 64° sprint -> 70° high-speed bike
    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const pCam = camera as THREE.PerspectiveCamera;
      let targetFov = BASE_FOV;
      if (playerRigState.bike.mounted) {
        const bikeFrac = Math.min(1, Math.abs(playerRigState.bike.speed) / BIKE_CONFIG.topSpeed);
        targetFov = THREE.MathUtils.lerp(BASE_FOV, MAX_BIKE_FOV, bikeFrac);
      } else if (playerRigState.isSprinting && speed > 6.0) {
        targetFov = SPRINT_FOV;
      }
      const nextFov = snapNow
        ? targetFov
        : THREE.MathUtils.lerp(fovRef.current, targetFov, 1 - Math.exp(-5.5 * dt));
      if (Math.abs(nextFov - pCam.fov) > 0.015) {
        fovRef.current = nextFov;
        pCam.fov = nextFov;
        pCam.updateProjectionMatrix();
      } else {
        fovRef.current = nextFov;
      }
    }

    const yaw = smoothedYawRef.current;
    const pitch = smoothedPitchRef.current;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    if (cameraMode === 'first') {
      // Gentle natural footsteps head-bob on foot (pauses when idle, airborne, or riding bike)
      const isStepping =
        playerRigState.isGrounded && !playerRigState.bike.mounted && speed > 0.35;
      const targetBobW = isStepping ? Math.min(1, speed / PLAYER_CONFIG.walkSpeed) : 0;
      bobWeightRef.current = THREE.MathUtils.lerp(
        bobWeightRef.current,
        targetBobW,
        1 - Math.exp(-10 * dt)
      );
      if (isStepping) {
        bobPhaseRef.current += dt * (4.2 + speed * 0.52);
      }
      const bobY = Math.sin(bobPhaseRef.current * 2) * 0.048 * bobWeightRef.current;
      const bobSide = Math.cos(bobPhaseRef.current) * 0.022 * bobWeightRef.current;
      const rightX = cosY;
      const rightZ = -sinY;

      camera.position.set(
        pos.x + rightX * bobSide,
        pos.y + PLAYER_CONFIG.eyeHeight + bobY,
        pos.z + rightZ * bobSide
      );
      lookTargetVec.current.set(
        camera.position.x - sinY * cosP * 10,
        camera.position.y + sinP * 10,
        camera.position.z - cosY * cosP * 10
      );
      camera.lookAt(lookTargetVec.current);
      smoothedCamPos.current.copy(camera.position);
      smoothedPivotRef.current.set(pos.x, pos.y + PLAYER_CONFIG.shoulderHeight, pos.z);
      initializedRef.current = true;
      return;
    }

    // Third-person spring-arm camera with exponential damping & 5-ray wall/ceiling collision
    bobWeightRef.current = 0;
    pivotVec.current.set(pos.x, pos.y + PLAYER_CONFIG.shoulderHeight, pos.z);
    if (snapNow) {
      smoothedPivotRef.current.copy(pivotVec.current);
    } else {
      smoothedPivotRef.current.lerp(pivotVec.current, 1 - Math.exp(-16 * dt));
    }

    dampedZoomRef.current = THREE.MathUtils.lerp(
      dampedZoomRef.current,
      userZoomDistRef.current,
      1 - Math.exp(-12 * dt)
    );

    const desiredMaxDist = isIndoors
      ? Math.min(dampedZoomRef.current, PLAYER_CONFIG.thirdPersonIndoorMaxZoom)
      : dampedZoomRef.current;

    const backX = sinY * cosP;
    const backY = -sinP;
    const backZ = cosY * cosP;

    const excludeBody = playerRigState.rigidBody ?? undefined;
    const buffer = PLAYER_CONFIG.cameraCollisionBuffer;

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
          x: smoothedPivotRef.current.x + ox,
          y: smoothedPivotRef.current.y + oy,
          z: smoothedPivotRef.current.z + oz,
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
      const distRate = safeDist < currentDistRef.current ? 24 : 6.5;
      currentDistRef.current = THREE.MathUtils.lerp(
        currentDistRef.current,
        safeDist,
        1 - Math.exp(-distRate * dt)
      );
    }

    const targetX = smoothedPivotRef.current.x + backX * currentDistRef.current;
    let targetY = Math.max(
      pos.y + 0.3,
      smoothedPivotRef.current.y + backY * currentDistRef.current
    );
    const targetZ = smoothedPivotRef.current.z + backZ * currentDistRef.current;

    const ceilOriginY = Math.min(smoothedPivotRef.current.y, targetY);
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
        1 - Math.exp(-15 * dt)
      );
    }

    camera.position.copy(smoothedCamPos.current);
    camera.lookAt(smoothedPivotRef.current);
  });

  return null;
}
