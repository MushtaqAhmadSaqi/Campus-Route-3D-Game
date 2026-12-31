import {
  Component,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAnimations, useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PLAYER_CONFIG } from '../data/campusConfig';
import { useGameStore } from '../stores/useGameStore';
import { playerRigState, type PlayerAnimationState } from './playerRigState';

const PLAYER_MODEL_URL = '/models/player.glb';
const CAPSULE_CENTER_TO_BOTTOM =
  PLAYER_CONFIG.capsuleHalfHeight + PLAYER_CONFIG.capsuleRadius;

const CLIP_PATTERNS: Record<PlayerAnimationState, RegExp> = {
  idle: /idle|stand|breath|wait/i,
  walk: /walk|stroll|jog/i,
  run: /run|sprint|fast/i,
  jump: /jump|air|fall|leap/i,
  sit: /sit|bike|ride|cycle|drive/i,
};

/**
 * Preflight check avoiding Vite's SPA `200 text/html` fallback from triggering
 * GLTFLoader parse errors or console noise when `/models/player.glb` is absent.
 */
function useModelExists(url: string): boolean {
  const [exists, setExists] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const head = await fetch(url, { method: 'HEAD', cache: 'no-store' });
        if (!head.ok) {
          if (!cancelled) setExists(false);
          return;
        }
        const ct = (head.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) {
          if (!cancelled) setExists(false);
          return;
        }

        // Verify GLB binary magic header (`glTF` = 0x67 0x6c 0x54 0x46) or JSON `{`
        const probe = await fetch(url, {
          method: 'GET',
          headers: { Range: 'bytes=0-3' },
          cache: 'no-store',
        });
        if (!probe.ok) {
          if (!cancelled) setExists(false);
          return;
        }
        const buf = new Uint8Array(await probe.arrayBuffer());
        const isGlb =
          buf.length >= 4 &&
          buf[0] === 0x67 &&
          buf[1] === 0x6c &&
          buf[2] === 0x54 &&
          buf[3] === 0x46;
        const isGltfJson = buf.length >= 1 && buf[0] === 0x7b;
        if (!cancelled) setExists(isGlb || isGltfJson);
      } catch {
        if (!cancelled) setExists(false);
      }
    }

    check();
    return () => {
      cancelled = true;
    };
  }, [url]);

  return exists;
}

class AvatarErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    playerRigState.avatarSource = 'procedural';
    useGameStore.getState().setAvatarSource('procedural');
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function GltfAvatar({ url }: { url: string }) {
  const gltf = useGLTF(url);
  const mixerRootRef = useRef<THREE.Group>(null);
  const activeStateRef = useRef<PlayerAnimationState | null>(null);

  const { clonedScene, scale, groundOffsetY } = useMemo(() => {
    const cloned = cloneSkinned(gltf.scene);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          mesh.frustumCulled = false;
        }
      }
    });

    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const rawHeight = box.max.y - box.min.y;
    const safeHeight =
      Number.isFinite(rawHeight) && rawHeight > 0.05
        ? rawHeight
        : PLAYER_CONFIG.targetAvatarHeight;
    const s = PLAYER_CONFIG.targetAvatarHeight / safeHeight;
    const offsetY = -CAPSULE_CENTER_TO_BOTTOM - box.min.y * s;

    return { clonedScene: cloned, scale: s, groundOffsetY: offsetY };
  }, [gltf.scene]);

  const { actions, names } = useAnimations(gltf.animations, mixerRootRef);

  const actionMap = useMemo(() => {
    const findAction = (state: PlayerAnimationState): THREE.AnimationAction | null => {
      const pattern = CLIP_PATTERNS[state];
      const match = names.find((n) => pattern.test(n));
      return match ? (actions[match] ?? null) : null;
    };

    const idleAction =
      findAction('idle') ?? (names.length > 0 ? (actions[names[0]] ?? null) : null);
    const walkAction = findAction('walk') ?? idleAction;
    const runAction = findAction('run') ?? walkAction;
    const jumpAction = findAction('jump') ?? idleAction;
    const sitAction = findAction('sit') ?? idleAction;

    const map: Record<PlayerAnimationState, THREE.AnimationAction | null> = {
      idle: idleAction,
      walk: walkAction,
      run: runAction,
      jump: jumpAction,
      sit: sitAction,
    };
    return map;
  }, [actions, names]);

  useEffect(() => {
    playerRigState.avatarSource = 'glb';
    useGameStore.getState().setAvatarSource('glb');
    const initial = actionMap.idle;
    if (initial) {
      initial.reset().fadeIn(0.15).play();
      activeStateRef.current = 'idle';
    }
    return () => {
      Object.values(actions).forEach((a) => a?.stop());
    };
  }, [actionMap, actions]);

  useFrame(() => {
    const nextState = playerRigState.animationState;
    const prevState = activeStateRef.current;

    if (nextState !== prevState) {
      const prevAction = prevState ? actionMap[prevState] : null;
      const nextAction = actionMap[nextState];

      if (nextAction && nextAction !== prevAction) {
        prevAction?.fadeOut(0.2);
        if (nextState === 'jump') {
          nextAction.setLoop(THREE.LoopOnce, 1);
          nextAction.clampWhenFinished = true;
        } else {
          nextAction.setLoop(THREE.LoopRepeat, Infinity);
          nextAction.clampWhenFinished = false;
        }
        nextAction.reset().fadeIn(0.2).play();
      }
      activeStateRef.current = nextState;
    }

    const active = actionMap[nextState];
    if (active) {
      const speed = playerRigState.horizontalSpeed;
      if (nextState === 'walk') {
        active.timeScale = THREE.MathUtils.clamp(speed / 4.8, 0.65, 1.5);
      } else if (nextState === 'run') {
        active.timeScale = THREE.MathUtils.clamp(speed / 9.2, 0.85, 1.45);
      } else {
        active.timeScale = 1;
      }
    }
  });

  return (
    <group ref={mixerRootRef} position={[0, groundOffsetY, 0]} scale={scale}>
      <primitive object={clonedScene} />
    </group>
  );
}

/**
 * Clean, grounded 1.75m stylized humanoid student placeholder used when
 * `/models/player.glb` is absent. Procedurally animated from Rapier velocity.
 */
function StylizedHumanoidAvatar() {
  const bodyRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const phaseRef = useRef(0);

  useEffect(() => {
    playerRigState.avatarSource = 'procedural';
    useGameStore.getState().setAvatarSource('procedural');
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const anim = playerRigState.animationState;
    const speed = playerRigState.horizontalSpeed;
    const t = state.clock.elapsedTime;

    let bodyBob = 0;
    let bodyLean = 0;
    let armSwing = 0;
    let legSwing = 0;

    if (anim === 'walk' || anim === 'run') {
      const freq = anim === 'run' ? 12.5 : 8.2;
      phaseRef.current += dt * freq * THREE.MathUtils.clamp(speed / (anim === 'run' ? 9.5 : 5.2), 0.7, 1.35);
      const s = Math.sin(phaseRef.current);
      const maxSwing = anim === 'run' ? 0.82 : 0.48;
      armSwing = s * maxSwing;
      legSwing = -s * maxSwing * 1.05;
      bodyBob = Math.abs(Math.cos(phaseRef.current)) * (anim === 'run' ? 0.075 : 0.038);
      bodyLean = anim === 'run' ? 0.16 : 0.06;
    } else if (anim === 'jump') {
      armSwing = -0.65;
      legSwing = 0.35;
      bodyLean = 0.08;
      bodyBob = 0.06;
    } else if (anim === 'sit') {
      armSwing = -0.5;
      legSwing = -1.15;
      bodyLean = 0.22;
      bodyBob = -0.14;
    } else {
      bodyBob = Math.sin(t * 2.2) * 0.012;
      armSwing = Math.sin(t * 1.6) * 0.03;
    }

    const blend = Math.min(1, dt * 12);

    if (bodyRef.current) {
      bodyRef.current.position.y = THREE.MathUtils.lerp(bodyRef.current.position.y, bodyBob, blend);
      bodyRef.current.rotation.x = THREE.MathUtils.lerp(bodyRef.current.rotation.x, bodyLean, blend);
    }
    if (leftArmRef.current) {
      leftArmRef.current.rotation.x = THREE.MathUtils.lerp(
        leftArmRef.current.rotation.x,
        armSwing,
        blend
      );
    }
    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = THREE.MathUtils.lerp(
        rightArmRef.current.rotation.x,
        anim === 'jump' || anim === 'sit' ? armSwing : -armSwing,
        blend
      );
    }
    if (leftLegRef.current) {
      leftLegRef.current.rotation.x = THREE.MathUtils.lerp(
        leftLegRef.current.rotation.x,
        legSwing,
        blend
      );
    }
    if (rightLegRef.current) {
      rightLegRef.current.rotation.x = THREE.MathUtils.lerp(
        rightLegRef.current.rotation.x,
        anim === 'sit' ? legSwing : -legSwing,
        blend
      );
    }
  });

  return (
    <group position={[0, -CAPSULE_CENTER_TO_BOTTOM, 0]}>
      <group ref={bodyRef}>
        {/* Torso / COMSATS Hoodie */}
        <mesh position={[0, 1.07, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.42, 0.56, 0.24]} />
          <meshStandardMaterial color="#1e3a5f" roughness={0.72} />
        </mesh>
        {/* Hoodie accent stripe */}
        <mesh position={[0, 1.12, 0.125]}>
          <boxGeometry args={[0.3, 0.08, 0.02]} />
          <meshStandardMaterial color="#38bdf8" roughness={0.5} />
        </mesh>
        {/* Backpack on -Z back */}
        <mesh position={[0, 1.1, -0.18]} castShadow receiveShadow>
          <boxGeometry args={[0.32, 0.42, 0.14]} />
          <meshStandardMaterial color="#1e293b" roughness={0.85} />
        </mesh>

        {/* Neck & Head */}
        <mesh position={[0, 1.39, 0]} castShadow>
          <cylinderGeometry args={[0.065, 0.075, 0.08, 8]} />
          <meshStandardMaterial color="#e8b896" roughness={0.75} />
        </mesh>
        <mesh position={[0, 1.56, 0]} castShadow receiveShadow>
          <sphereGeometry args={[0.155, 16, 14]} />
          <meshStandardMaterial color="#f1c29b" roughness={0.72} />
        </mesh>
        {/* Hair cap */}
        <mesh position={[0, 1.615, -0.02]} castShadow>
          <sphereGeometry args={[0.162, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
          <meshStandardMaterial color="#1f2937" roughness={0.85} />
        </mesh>
        {/* Subtle sunglasses/visor on +Z front */}
        <mesh position={[0, 1.57, 0.135]}>
          <boxGeometry args={[0.2, 0.055, 0.04]} />
          <meshStandardMaterial color="#0f172a" roughness={0.25} metalness={0.55} />
        </mesh>

        {/* Left Arm */}
        <group ref={leftArmRef} position={[-0.275, 1.3, 0]}>
          <mesh position={[0, -0.22, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.12, 0.48, 0.12]} />
            <meshStandardMaterial color="#1e3a5f" roughness={0.74} />
          </mesh>
          <mesh position={[0, -0.5, 0]} castShadow>
            <sphereGeometry args={[0.058, 10, 10]} />
            <meshStandardMaterial color="#f1c29b" roughness={0.75} />
          </mesh>
        </group>

        {/* Right Arm */}
        <group ref={rightArmRef} position={[0.275, 1.3, 0]}>
          <mesh position={[0, -0.22, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.12, 0.48, 0.12]} />
            <meshStandardMaterial color="#1e3a5f" roughness={0.74} />
          </mesh>
          <mesh position={[0, -0.5, 0]} castShadow>
            <sphereGeometry args={[0.058, 10, 10]} />
            <meshStandardMaterial color="#f1c29b" roughness={0.75} />
          </mesh>
        </group>

        {/* Left Leg */}
        <group ref={leftLegRef} position={[-0.115, 0.78, 0]}>
          <mesh position={[0, -0.33, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.15, 0.66, 0.15]} />
            <meshStandardMaterial color="#334155" roughness={0.82} />
          </mesh>
          <mesh position={[0, -0.71, 0.04]} castShadow receiveShadow>
            <boxGeometry args={[0.155, 0.12, 0.25]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.65} />
          </mesh>
        </group>

        {/* Right Leg */}
        <group ref={rightLegRef} position={[0.115, 0.78, 0]}>
          <mesh position={[0, -0.33, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.15, 0.66, 0.15]} />
            <meshStandardMaterial color="#334155" roughness={0.82} />
          </mesh>
          <mesh position={[0, -0.71, 0.04]} castShadow receiveShadow>
            <boxGeometry args={[0.155, 0.12, 0.25]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.65} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

export function PlayerAvatar() {
  const cameraMode = useGameStore((s) => s.cameraMode);
  const avatarRootRef = useRef<THREE.Group>(null);
  const hasGlb = useModelExists(PLAYER_MODEL_URL);

  useFrame((_, delta) => {
    const group = avatarRootRef.current;
    if (!group) return;
    const dt = Math.min(delta, 0.05);
    const targetYaw = playerRigState.facingYaw;
    let diff = targetYaw - group.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    group.rotation.y += diff * Math.min(1, dt * 12);
  });

  const fallback = <StylizedHumanoidAvatar />;

  return (
    <group ref={avatarRootRef} visible={cameraMode === 'third-person'}>
      {hasGlb ? (
        <AvatarErrorBoundary fallback={fallback}>
          <Suspense fallback={fallback}>
            <GltfAvatar url={PLAYER_MODEL_URL} />
          </Suspense>
        </AvatarErrorBoundary>
      ) : (
        fallback
      )}
    </group>
  );
}
