import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import { BIKE_CONFIG, PLAYER_CONFIG } from '../data/campusConfig';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';
import { BikeModel } from './BikeModel';
import { sampleGroundHeight } from './terrainHeight';

const CAPSULE_CENTER_TO_BOTTOM =
  PLAYER_CONFIG.capsuleHalfHeight + PLAYER_CONFIG.capsuleRadius;
const SYNC_INTERVAL = 0.1;

export function BikeController() {
  const bikeSpawned = useGameStore((s) => s.bikeState.spawned);
  const bikeGroupRef = useRef<THREE.Group>(null);
  const keysRef = useRef<Record<string, boolean>>({});
  const lastSyncTimeRef = useRef(0);
  const { world, rapier } = useRapier();

  useEffect(() => {
    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      keysRef.current[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };
    const onBlur = () => {
      keysRef.current = {};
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
    const dt = Math.min(delta, 0.05);
    const store = useGameStore.getState();
    const bike = playerRigState.bike;
    const body = playerRigState.rigidBody;
    const excludeBody = body ?? undefined;

    // Clear stale input while full-screen map or lobby overlay is open
    if (store.mapOpen || store.lobbyOpen || playerRigState.frozen) {
      keysRef.current = {};
    }

    // Handle discrete summon / mount / dismount commands
    if (bike.pendingAction) {
      const action = bike.pendingAction;
      bike.pendingAction = null;

      if (action === 'summon') {
        if (store.isIndoors || store.activeInterior !== null) {
          store.showToast('Go outdoors to summon your bike', 'warning');
        } else if (bike.mounted) {
          store.showToast('Already riding your bike', 'info');
        } else {
          const p = playerRigState.position;
          const sinY = Math.sin(playerRigState.yaw);
          const cosY = Math.cos(playerRigState.yaw);
          // Camera forward direction in XZ
          const fwdX = -sinY;
          const fwdZ = -cosY;

          const fwdRay = new rapier.Ray(
            { x: p.x, y: p.y + 0.9, z: p.z },
            { x: fwdX, y: 0, z: fwdZ }
          );
          const fwdHit = world.castRay(
            fwdRay,
            BIKE_CONFIG.summonDistance + 0.5,
            true,
            undefined,
            undefined,
            undefined,
            excludeBody
          );
          const dist = fwdHit
            ? Math.max(1.2, fwdHit.timeOfImpact - 0.6)
            : BIKE_CONFIG.summonDistance;

          const sx = p.x + fwdX * dist;
          const sz = p.z + fwdZ * dist;
          const sampledY = sampleGroundHeight(sx, sz, Number.NaN);
          let sy = sampledY;
          if (!Number.isFinite(sy)) {
            const downRay = new rapier.Ray(
              { x: sx, y: p.y + 4.0, z: sz },
              { x: 0, y: -1, z: 0 }
            );
            const downHit = world.castRay(
              downRay,
              12.0,
              true,
              undefined,
              undefined,
              undefined,
              excludeBody
            );
            sy = downHit ? p.y + 4.0 - downHit.timeOfImpact : p.y;
          }
          const spawnYaw = playerRigState.yaw + Math.PI;

          bike.spawned = true;
          bike.mounted = false;
          bike.speed = 0;
          bike.steerAngle = 0;
          bike.leanAngle = 0;
          bike.position.set(sx, sy, sz);
          bike.yaw = spawnYaw;

          store.setBikeState({
            spawned: true,
            mounted: false,
            position: [sx, sy, sz],
            yaw: spawnYaw,
            speedKmh: 0,
          });
          store.showToast('Bike summoned — press E to ride', 'info');
        }
      } else if (action === 'mount') {
        if (bike.spawned && !bike.mounted && !store.activeInterior && body) {
          bike.mounted = true;
          bike.speed = 0;
          bike.steerAngle = 0;
          bike.leanAngle = 0;
          body.setTranslation(
            {
              x: bike.position.x,
              y: bike.position.y + CAPSULE_CENTER_TO_BOTTOM + 0.04,
              z: bike.position.z,
            },
            true
          );
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          playerRigState.facingYaw = bike.yaw;
          playerRigState.yaw = bike.yaw + Math.PI;
          playerRigState.cameraSnapNeeded = true;
          store.setBikeState({ mounted: true, speedKmh: 0 });
        }
      } else if (action === 'dismount') {
        if (bike.mounted && body) {
          bike.mounted = false;
          bike.speed = 0;
          bike.steerAngle = 0;
          bike.leanAngle = 0;

          const bx = bike.position.x;
          const by = bike.position.y;
          const bz = bike.position.z;
          const rightX = Math.cos(bike.yaw);
          const rightZ = -Math.sin(bike.yaw);
          const backX = -Math.sin(bike.yaw);
          const backZ = -Math.cos(bike.yaw);

          const candidates: [number, number][] = [
            [-rightX * BIKE_CONFIG.dismountSideOffset, -rightZ * BIKE_CONFIG.dismountSideOffset],
            [rightX * BIKE_CONFIG.dismountSideOffset, rightZ * BIKE_CONFIG.dismountSideOffset],
            [backX * BIKE_CONFIG.dismountSideOffset, backZ * BIKE_CONFIG.dismountSideOffset],
          ];

          let dx = bx - rightX * BIKE_CONFIG.dismountSideOffset;
          let dz = bz - rightZ * BIKE_CONFIG.dismountSideOffset;
          for (const [ox, oz] of candidates) {
            const len = Math.hypot(ox, oz) || 1;
            const sideRay = new rapier.Ray(
              { x: bx, y: by + 0.9, z: bz },
              { x: ox / len, y: 0, z: oz / len }
            );
            const hit = world.castRay(
              sideRay,
              len + 0.35,
              true,
              undefined,
              undefined,
              undefined,
              excludeBody
            );
            if (!hit) {
              dx = bx + ox;
              dz = bz + oz;
              break;
            }
          }

          const dismountY = sampleGroundHeight(dx, dz, by);
          body.setTranslation(
            { x: dx, y: dismountY + CAPSULE_CENTER_TO_BOTTOM + 0.08, z: dz },
            true
          );
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          playerRigState.cameraSnapNeeded = true;

          store.setBikeState({
            mounted: false,
            speedKmh: 0,
            position: [bx, by, bz],
            yaw: bike.yaw,
          });
        }
      }
    }

    // Active arcade bike physics while mounted (paused when frozen during race countdown or overlays)
    if (
      bike.mounted &&
      body &&
      !playerRigState.frozen &&
      !store.settingsOpen &&
      store.activeNpcId === null
    ) {
      const keys = keysRef.current;
      const touch = playerRigState.touchInput;
      const keyThrottle =
        (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) -
        (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
      const keySteer =
        (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) -
        (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
      const throttle = THREE.MathUtils.clamp(keyThrottle + touch.moveY, -1, 1);
      const steerInput = THREE.MathUtils.clamp(keySteer - touch.moveX, -1, 1);

      let speed = bike.speed;
      if (throttle > 0) {
        if (speed < 0) {
          speed = Math.min(0, speed + BIKE_CONFIG.brakeDeceleration * dt);
        } else {
          speed = Math.min(BIKE_CONFIG.topSpeed, speed + BIKE_CONFIG.acceleration * dt);
        }
      } else if (throttle < 0) {
        if (speed > 0.2) {
          speed = Math.max(0, speed - BIKE_CONFIG.brakeDeceleration * dt);
        } else {
          speed = Math.max(
            -BIKE_CONFIG.reverseTopSpeed,
            speed - BIKE_CONFIG.acceleration * 0.55 * dt
          );
        }
      } else {
        const drag = BIKE_CONFIG.coastFriction * dt;
        if (Math.abs(speed) <= drag) speed = 0;
        else speed -= Math.sign(speed) * drag;
      }

      const absSpeed = Math.abs(speed);
      const speedTurnFactor =
        absSpeed < 0.35 ? 0 : THREE.MathUtils.clamp(absSpeed / 6.0, 0.35, 1.0);
      const turnDir = speed >= 0 ? 1 : -1;
      bike.yaw += steerInput * BIKE_CONFIG.turnRate * speedTurnFactor * turnDir * dt;

      // Smoothly trail camera yaw slightly behind bike heading while steering forward
      if (absSpeed > 1.5 && steerInput !== 0 && store.cameraMode === 'third') {
        playerRigState.yaw +=
          steerInput * BIKE_CONFIG.turnRate * speedTurnFactor * 0.55 * turnDir * dt;
      }

      const steerTarget = steerInput * 0.38;
      bike.steerAngle = THREE.MathUtils.lerp(
        bike.steerAngle,
        steerTarget,
        1 - Math.exp(-10 * dt)
      );
      const leanTarget =
        -steerInput * Math.min(1, absSpeed / 14) * BIKE_CONFIG.maxLeanAngle;
      bike.leanAngle = THREE.MathUtils.lerp(
        bike.leanAngle,
        leanTarget,
        1 - Math.exp(-8 * dt)
      );

      const dirX = Math.sin(bike.yaw);
      const dirZ = Math.cos(bike.yaw);
      const curVel = body.linvel();
      body.setLinvel({ x: dirX * speed, y: curVel.y, z: dirZ * speed }, true);

      // Sync actual post-collision speed into wheel & pedal spin
      const postVel = body.linvel();
      const actualForwardSpeed = postVel.x * dirX + postVel.z * dirZ;
      bike.speed = THREE.MathUtils.lerp(speed, actualForwardSpeed, 0.35);
      bike.wheelSpin += (actualForwardSpeed / BIKE_CONFIG.wheelRadius) * dt;
      if (throttle > 0 && actualForwardSpeed > 0.2) {
        bike.pedalSpin += actualForwardSpeed * 1.9 * dt;
      }

      const p = body.translation();
      bike.position.set(p.x, p.y - CAPSULE_CENTER_TO_BOTTOM, p.z);
      playerRigState.facingYaw = bike.yaw;
      playerRigState.horizontalSpeed = Math.abs(actualForwardSpeed);

      const now = state.clock.elapsedTime;
      if (now - lastSyncTimeRef.current >= SYNC_INTERVAL) {
        lastSyncTimeRef.current = now;
        store.setBikeState({
          speedKmh: Math.round(Math.abs(actualForwardSpeed) * 3.6),
          position: [bike.position.x, bike.position.y, bike.position.z],
          yaw: bike.yaw,
        });
      }
    }

    // Apply bike transform every frame with zero React re-renders
    if (bikeGroupRef.current && bike.spawned) {
      bikeGroupRef.current.position.copy(bike.position);
      bikeGroupRef.current.rotation.set(0, bike.yaw, 0);
    }
  });

  return (
    <group ref={bikeGroupRef} visible={bikeSpawned} name="campus-bike">
      <BikeModel />
    </group>
  );
}
