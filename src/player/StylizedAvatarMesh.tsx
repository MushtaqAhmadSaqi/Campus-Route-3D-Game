import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlayerAnimationState } from './playerRigState';

export interface AvatarPoseInput {
  anim: PlayerAnimationState;
  speed: number;
  verticalVelocity: number;
  pedalSpin: number;
}

interface StylizedAvatarMeshProps {
  accentColor: string;
  getPose: () => AvatarPoseInput;
  /** Vertical offset relative to parent origin (0 when origin is at feet; -CAPSULE_CENTER_TO_BOTTOM when inside RigidBody). */
  yOffset?: number;
}

/**
 * Shared articulated ~1.75m low-poly COMSATS student humanoid.
 * Used by local PlayerAvatar (fallback when player.glb is absent),
 * RemotePlayers (multiplayer peers), and Hide & Seek solo practice hiders.
 */
export function StylizedAvatarMesh({
  accentColor,
  getPose,
  yOffset = 0,
}: StylizedAvatarMeshProps) {
  const bodyRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftUpperArmRef = useRef<THREE.Group>(null);
  const leftForearmRef = useRef<THREE.Group>(null);
  const rightUpperArmRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);
  const leftThighRef = useRef<THREE.Group>(null);
  const leftShinRef = useRef<THREE.Group>(null);
  const rightThighRef = useRef<THREE.Group>(null);
  const rightShinRef = useRef<THREE.Group>(null);
  const phaseRef = useRef(0);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { anim, speed, verticalVelocity: vy, pedalSpin } = getPose();
    const t = state.clock.elapsedTime;

    let bodyBob = 0;
    let bodyZ = 0;
    let torsoLean = 0;
    let torsoTwist = 0;
    let headBobX = 0;
    let headSwayY = 0;

    let lArmX = 0;
    let rArmX = 0;
    let lArmZ = 0.04;
    let rArmZ = -0.04;
    let lElbowX = -0.14;
    let rElbowX = -0.14;

    let lThighX = 0;
    let rThighX = 0;
    let lKneeX = 0.03;
    let rKneeX = 0.03;

    if (anim === 'walk' || anim === 'run') {
      const isRun = anim === 'run';
      const freq = isRun ? 12.2 : 8.2;
      const speedScale = THREE.MathUtils.clamp(
        speed / (isRun ? 9.5 : 5.2),
        0.65,
        1.35
      );
      phaseRef.current += dt * freq * speedScale;

      const ph = phaseRef.current;
      const s = Math.sin(ph);
      const stride = (isRun ? 0.78 : 0.48) * Math.min(1.15, 0.55 + speedScale * 0.45);

      lThighX = -s * stride;
      rThighX = s * stride;
      lKneeX =
        (isRun ? 0.25 : 0.08) +
        Math.max(0, s) * (isRun ? 0.92 : 0.52) +
        Math.max(0, -s) * (isRun ? 0.14 : 0.06);
      rKneeX =
        (isRun ? 0.25 : 0.08) +
        Math.max(0, -s) * (isRun ? 0.92 : 0.52) +
        Math.max(0, s) * (isRun ? 0.14 : 0.06);

      lArmX = s * stride * (isRun ? 0.95 : 0.78);
      rArmX = -s * stride * (isRun ? 0.95 : 0.78);
      lArmZ = isRun ? 0.09 : 0.05;
      rArmZ = isRun ? -0.09 : -0.05;
      lElbowX = isRun
        ? -0.95 - Math.max(0, -s) * 0.25
        : -0.18 - Math.max(0, -s) * 0.26;
      rElbowX = isRun
        ? -0.95 - Math.max(0, s) * 0.25
        : -0.18 - Math.max(0, s) * 0.26;

      bodyBob = Math.abs(Math.cos(ph)) * (isRun ? 0.07 : 0.036);
      torsoLean = isRun ? 0.2 : 0.07;
      torsoTwist = s * (isRun ? 0.14 : 0.075);
      headBobX = -torsoLean * 0.45;
    } else if (anim === 'jump') {
      const rising = vy > 0.35;
      bodyBob = rising ? 0.05 : 0.02;
      torsoLean = rising ? 0.1 : 0.18;
      lArmX = rising ? -0.85 : -0.45;
      rArmX = rising ? -0.85 : -0.45;
      lArmZ = 0.28;
      rArmZ = -0.28;
      lElbowX = rising ? -0.55 : -0.35;
      rElbowX = rising ? -0.55 : -0.35;
      lThighX = rising ? -0.62 : -0.38;
      rThighX = rising ? -0.32 : -0.52;
      lKneeX = rising ? 1.0 : 0.75;
      rKneeX = rising ? 0.65 : 0.9;
    } else if (anim === 'sit') {
      const pedSin = Math.sin(pedalSpin);
      bodyBob = 0.06;
      bodyZ = -0.18;
      torsoLean = 0.34;
      lThighX = -0.95 + pedSin * 0.28;
      rThighX = -0.95 - pedSin * 0.28;
      lKneeX = 0.85 - pedSin * 0.24;
      rKneeX = 0.85 + pedSin * 0.24;
      lArmX = -1.05;
      rArmX = -1.05;
      lArmZ = 0.16;
      rArmZ = -0.16;
      lElbowX = -0.28;
      rElbowX = -0.28;
      headBobX = -0.26;
    } else {
      const breath = Math.sin(t * 2.1);
      bodyBob = breath * 0.011;
      torsoLean = 0.02 + breath * 0.01;
      lArmX = Math.sin(t * 1.5) * 0.025;
      rArmX = -Math.sin(t * 1.5) * 0.025;
      lElbowX = -0.14 - breath * 0.02;
      rElbowX = -0.14 - breath * 0.02;
      headSwayY = Math.sin(t * 0.8) * 0.04;
      headBobX = -breath * 0.01;
    }

    const blend = 1 - Math.exp(-12 * dt);

    if (bodyRef.current) {
      bodyRef.current.position.y = THREE.MathUtils.lerp(bodyRef.current.position.y, bodyBob, blend);
      bodyRef.current.position.z = THREE.MathUtils.lerp(bodyRef.current.position.z, bodyZ, blend);
    }
    if (torsoRef.current) {
      torsoRef.current.rotation.x = THREE.MathUtils.lerp(torsoRef.current.rotation.x, torsoLean, blend);
      torsoRef.current.rotation.y = THREE.MathUtils.lerp(torsoRef.current.rotation.y, torsoTwist, blend);
    }
    if (headRef.current) {
      headRef.current.rotation.x = THREE.MathUtils.lerp(headRef.current.rotation.x, headBobX, blend);
      headRef.current.rotation.y = THREE.MathUtils.lerp(headRef.current.rotation.y, headSwayY, blend);
    }
    if (leftUpperArmRef.current) {
      leftUpperArmRef.current.rotation.x = THREE.MathUtils.lerp(leftUpperArmRef.current.rotation.x, lArmX, blend);
      leftUpperArmRef.current.rotation.z = THREE.MathUtils.lerp(leftUpperArmRef.current.rotation.z, lArmZ, blend);
    }
    if (rightUpperArmRef.current) {
      rightUpperArmRef.current.rotation.x = THREE.MathUtils.lerp(rightUpperArmRef.current.rotation.x, rArmX, blend);
      rightUpperArmRef.current.rotation.z = THREE.MathUtils.lerp(rightUpperArmRef.current.rotation.z, rArmZ, blend);
    }
    if (leftForearmRef.current) {
      leftForearmRef.current.rotation.x = THREE.MathUtils.lerp(leftForearmRef.current.rotation.x, lElbowX, blend);
    }
    if (rightForearmRef.current) {
      rightForearmRef.current.rotation.x = THREE.MathUtils.lerp(rightForearmRef.current.rotation.x, rElbowX, blend);
    }
    if (leftThighRef.current) {
      leftThighRef.current.rotation.x = THREE.MathUtils.lerp(leftThighRef.current.rotation.x, lThighX, blend);
    }
    if (rightThighRef.current) {
      rightThighRef.current.rotation.x = THREE.MathUtils.lerp(rightThighRef.current.rotation.x, rThighX, blend);
    }
    if (leftShinRef.current) {
      leftShinRef.current.rotation.x = THREE.MathUtils.lerp(leftShinRef.current.rotation.x, lKneeX, blend);
    }
    if (rightShinRef.current) {
      rightShinRef.current.rotation.x = THREE.MathUtils.lerp(rightShinRef.current.rotation.x, rKneeX, blend);
    }
  });

  return (
    <group position={[0, yOffset, 0]}>
      <group ref={bodyRef}>
        <group ref={torsoRef} position={[0, 0.84, 0]}>
          <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.38, 0.1, 0.22]} />
            <meshStandardMaterial color="#1f2937" roughness={0.8} />
          </mesh>
          <mesh position={[0, 0.28, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.42, 0.48, 0.24]} />
            <meshStandardMaterial color="#1e3a5f" roughness={0.72} />
          </mesh>
          <mesh position={[0, 0.525, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.105, 0.125, 0.055, 10]} />
            <meshStandardMaterial color="#0f2744" roughness={0.75} />
          </mesh>
          <mesh position={[0, 0.27, 0.122]} castShadow>
            <boxGeometry args={[0.028, 0.44, 0.015]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.4} metalness={0.3} />
          </mesh>
          {/* Customizable chest stripe accent */}
          <mesh position={[0, 0.34, 0.124]}>
            <boxGeometry args={[0.32, 0.065, 0.015]} />
            <meshStandardMaterial color={accentColor} roughness={0.48} />
          </mesh>
          {/* Backpack */}
          <mesh position={[0, 0.27, -0.185]} castShadow receiveShadow>
            <boxGeometry args={[0.31, 0.4, 0.14]} />
            <meshStandardMaterial color="#1e293b" roughness={0.84} />
          </mesh>
          <mesh position={[0, 0.36, -0.258]} castShadow receiveShadow>
            <boxGeometry args={[0.22, 0.08, 0.02]} />
            <meshStandardMaterial color={accentColor} roughness={0.55} />
          </mesh>
          <mesh position={[-0.12, 0.31, 0.01]} castShadow>
            <boxGeometry args={[0.045, 0.41, 0.27]} />
            <meshStandardMaterial color="#0f172a" roughness={0.88} />
          </mesh>
          <mesh position={[0.12, 0.31, 0.01]} castShadow>
            <boxGeometry args={[0.045, 0.41, 0.27]} />
            <meshStandardMaterial color="#0f172a" roughness={0.88} />
          </mesh>

          <group ref={headRef} position={[0, 0.54, 0]}>
            <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.062, 0.072, 0.08, 8]} />
              <meshStandardMaterial color="#e8b896" roughness={0.76} />
            </mesh>
            <mesh position={[0, 0.19, 0]} castShadow receiveShadow>
              <sphereGeometry args={[0.148, 16, 14]} />
              <meshStandardMaterial color="#f1c29b" roughness={0.72} />
            </mesh>
            <mesh position={[0, 0.235, -0.018]} castShadow receiveShadow>
              <sphereGeometry args={[0.156, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
              <meshStandardMaterial color="#1f2937" roughness={0.86} />
            </mesh>
            <mesh position={[0, 0.275, -0.005]} castShadow receiveShadow>
              <cylinderGeometry args={[0.115, 0.145, 0.09, 12]} />
              <meshStandardMaterial color="#0f2744" roughness={0.7} />
            </mesh>
            <mesh position={[0, 0.242, 0.132]} rotation={[0.1, 0, 0]} castShadow>
              <boxGeometry args={[0.175, 0.022, 0.105]} />
              <meshStandardMaterial color={accentColor} roughness={0.55} />
            </mesh>
            <mesh position={[-0.048, 0.188, 0.132]}>
              <sphereGeometry args={[0.017, 8, 8]} />
              <meshStandardMaterial color="#0f172a" roughness={0.2} />
            </mesh>
            <mesh position={[0.048, 0.188, 0.132]}>
              <sphereGeometry args={[0.017, 8, 8]} />
              <meshStandardMaterial color="#0f172a" roughness={0.2} />
            </mesh>
            <mesh position={[0, 0.19, 0.138]}>
              <boxGeometry args={[0.19, 0.048, 0.028]} />
              <meshStandardMaterial color="#0f172a" roughness={0.2} metalness={0.6} transparent opacity={0.72} />
            </mesh>
          </group>

          <group ref={leftUpperArmRef} position={[-0.275, 0.47, 0]}>
            <mesh castShadow receiveShadow>
              <sphereGeometry args={[0.062, 10, 10]} />
              <meshStandardMaterial color="#1e3a5f" roughness={0.74} />
            </mesh>
            <mesh position={[0, -0.13, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.115, 0.26, 0.115]} />
              <meshStandardMaterial color="#1e3a5f" roughness={0.74} />
            </mesh>
            <group ref={leftForearmRef} position={[0, -0.26, 0]}>
              <mesh castShadow receiveShadow>
                <sphereGeometry args={[0.052, 8, 8]} />
                <meshStandardMaterial color="#0f2744" roughness={0.76} />
              </mesh>
              <mesh position={[0, -0.11, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.098, 0.22, 0.098]} />
                <meshStandardMaterial color="#1e3a5f" roughness={0.74} />
              </mesh>
              <mesh position={[0, -0.22, 0]} castShadow>
                <boxGeometry args={[0.104, 0.036, 0.104]} />
                <meshStandardMaterial color="#e2e8f0" roughness={0.65} />
              </mesh>
              <mesh position={[0, -0.265, 0]} castShadow receiveShadow>
                <sphereGeometry args={[0.052, 10, 10]} />
                <meshStandardMaterial color="#f1c29b" roughness={0.74} />
              </mesh>
            </group>
          </group>

          <group ref={rightUpperArmRef} position={[0.275, 0.47, 0]}>
            <mesh castShadow receiveShadow>
              <sphereGeometry args={[0.062, 10, 10]} />
              <meshStandardMaterial color="#1e3a5f" roughness={0.74} />
            </mesh>
            <mesh position={[0, -0.13, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.115, 0.26, 0.115]} />
              <meshStandardMaterial color="#1e3a5f" roughness={0.74} />
            </mesh>
            <group ref={rightForearmRef} position={[0, -0.26, 0]}>
              <mesh castShadow receiveShadow>
                <sphereGeometry args={[0.052, 8, 8]} />
                <meshStandardMaterial color="#0f2744" roughness={0.76} />
              </mesh>
              <mesh position={[0, -0.11, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.098, 0.22, 0.098]} />
                <meshStandardMaterial color="#1e3a5f" roughness={0.74} />
              </mesh>
              <mesh position={[0, -0.22, 0]} castShadow>
                <boxGeometry args={[0.104, 0.036, 0.104]} />
                <meshStandardMaterial color="#e2e8f0" roughness={0.65} />
              </mesh>
              <mesh position={[0, -0.265, 0]} castShadow receiveShadow>
                <sphereGeometry args={[0.052, 10, 10]} />
                <meshStandardMaterial color="#f1c29b" roughness={0.74} />
              </mesh>
            </group>
          </group>
        </group>

        <group ref={leftThighRef} position={[-0.11, 0.84, 0]}>
          <mesh position={[0, -0.19, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.15, 0.4, 0.15]} />
            <meshStandardMaterial color="#334155" roughness={0.82} />
          </mesh>
          <group ref={leftShinRef} position={[0, -0.38, 0]}>
            <mesh castShadow receiveShadow>
              <sphereGeometry args={[0.068, 8, 8]} />
              <meshStandardMaterial color="#273449" roughness={0.82} />
            </mesh>
            <mesh position={[0, -0.18, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.132, 0.36, 0.132]} />
              <meshStandardMaterial color="#334155" roughness={0.82} />
            </mesh>
            <mesh position={[0, -0.385, 0.04]} castShadow receiveShadow>
              <boxGeometry args={[0.148, 0.09, 0.24]} />
              <meshStandardMaterial color="#0f2744" roughness={0.62} />
            </mesh>
            <mesh position={[0, -0.445, 0.045]} castShadow receiveShadow>
              <boxGeometry args={[0.156, 0.03, 0.255]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.58} />
            </mesh>
          </group>
        </group>

        <group ref={rightThighRef} position={[0.11, 0.84, 0]}>
          <mesh position={[0, -0.19, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.15, 0.4, 0.15]} />
            <meshStandardMaterial color="#334155" roughness={0.82} />
          </mesh>
          <group ref={rightShinRef} position={[0, -0.38, 0]}>
            <mesh castShadow receiveShadow>
              <sphereGeometry args={[0.068, 8, 8]} />
              <meshStandardMaterial color="#273449" roughness={0.82} />
            </mesh>
            <mesh position={[0, -0.18, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.132, 0.36, 0.132]} />
              <meshStandardMaterial color="#334155" roughness={0.82} />
            </mesh>
            <mesh position={[0, -0.385, 0.04]} castShadow receiveShadow>
              <boxGeometry args={[0.148, 0.09, 0.24]} />
              <meshStandardMaterial color="#0f2744" roughness={0.62} />
            </mesh>
            <mesh position={[0, -0.445, 0.045]} castShadow receiveShadow>
              <boxGeometry args={[0.156, 0.03, 0.255]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.58} />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}
