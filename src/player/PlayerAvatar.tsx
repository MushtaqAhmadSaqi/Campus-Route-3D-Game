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
import { HAS_PLAYER_GLB } from 'virtual:campus-models';
import { PLAYER_CONFIG } from '../data/campusConfig';
import { useGameStore } from '../stores/useGameStore';
import { playerRigState, type PlayerAnimationState } from './playerRigState';

const PLAYER_MODEL_URL = '/models/player.glb';
const CAPSULE_CENTER_TO_BOTTOM =
  PLAYER_CONFIG.capsuleHalfHeight + PLAYER_CONFIG.capsuleRadius;

interface ClipRule {
  primary: RegExp;
  secondary: RegExp;
  exclude?: RegExp;
}

const CLIP_RULES: Record<PlayerAnimationState, ClipRule> = {
  idle: {
    primary: /(^|[^a-z])(idle|stand|breath|wait)([^a-z]|$)/i,
    secondary: /idle|stand|breath|wait/i,
    exclude: /jump|fall|air|leap|run|sprint|walk|jog|sit|bike|ride|cycle|drive/i,
  },
  walk: {
    primary: /(^|[^a-z])(walk|walking|stroll|jog)([^a-z]|$)/i,
    secondary: /walk|stroll|jog/i,
    exclude: /run|sprint|jump|fall|sit|bike|ride/i,
  },
  run: {
    primary: /(^|[^a-z])(run|running|sprint|sprinting)([^a-z]|$)/i,
    secondary: /run|sprint|fast/i,
    exclude: /jump|fall|sit|bike|ride/i,
  },
  jump: {
    primary: /(^|[^a-z])(jump|jumping|fall|falling|air|leap)([^a-z]|$)/i,
    secondary: /jump|fall|air|leap/i,
  },
  sit: {
    primary: /(^|[^a-z])(sit|sitting|bike|ride|riding|cycle|drive)([^a-z]|$)/i,
    secondary: /sit|bike|ride|cycle|drive/i,
  },
};

function scoreClipForState(name: string, state: PlayerAnimationState): number {
  const trimmed = name.trim();
  const lower = trimmed.toLowerCase();
  const rule = CLIP_RULES[state];
  let score = 0;

  if (lower === state) {
    score = 100;
  } else if (rule.primary.test(trimmed)) {
    score = 60;
  } else if (rule.secondary.test(trimmed)) {
    score = 30;
  }

  if (score > 0 && rule.exclude?.test(trimmed)) {
    score -= 40;
  }
  return score;
}

/**
 * Only probes `/models/player.glb` when the Vite build-time manifest confirms
 * the file exists in `public/models/`. Prevents 404 console errors on static
 * hosts and SPA fallback parse errors when no custom avatar is present.
 */
function useModelExists(url: string): boolean {
  const [exists, setExists] = useState(false);

  useEffect(() => {
    if (!HAS_PLAYER_GLB) {
      return;
    }

    let cancelled = false;

    async function check() {
      try {
        const probe = await fetch(url, {
          method: 'GET',
          headers: { Range: 'bytes=0-3' },
          cache: 'no-store',
        });
        if (!probe.ok) {
          if (!cancelled) setExists(false);
          return;
        }
        const ct = (probe.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) {
          if (!cancelled) setExists(false);
          return;
        }
        const buf = new Uint8Array(await probe.arrayBuffer());
        // Verify GLB binary magic header (`glTF`) or JSON `{`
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

  return HAS_PLAYER_GLB && exists;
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
    playerRigState.hasCustomAvatar = false;
    useGameStore.getState().setHasCustomAvatar(false);
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function buildActionMap(
  actions: Record<string, THREE.AnimationAction | null>,
  names: string[]
): Record<PlayerAnimationState, THREE.AnimationAction | null> {
  const findAction = (
    state: PlayerAnimationState
  ): THREE.AnimationAction | null => {
    let bestName: string | null = null;
    let bestScore = 0;
    for (const name of names) {
      const score = scoreClipForState(name, state);
      if (score > bestScore) {
        bestScore = score;
        bestName = name;
      }
    }
    return bestName ? (actions[bestName] ?? null) : null;
  };

  const idleAction =
    findAction('idle') ?? (names.length > 0 ? (actions[names[0]] ?? null) : null);
  const walkAction = findAction('walk') ?? idleAction;
  const runAction = findAction('run') ?? walkAction;
  const jumpAction = findAction('jump') ?? idleAction;
  const sitAction = findAction('sit') ?? idleAction;

  return {
    idle: idleAction,
    walk: walkAction,
    run: runAction,
    jump: jumpAction,
    sit: sitAction,
  };
}

function GltfAvatar({ url }: { url: string }) {
  const gltf = useGLTF(url);
  const mixerRootRef = useRef<THREE.Group>(null);
  const activeStateRef = useRef<PlayerAnimationState | null>(null);
  const actionMapRef = useRef<Record<PlayerAnimationState, THREE.AnimationAction | null>>({
    idle: null,
    walk: null,
    run: null,
    jump: null,
    sit: null,
  });

  const { clonedScene, scale, groundOffsetY } = useMemo(() => {
    const cloned = cloneSkinned(gltf.scene);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
          const skinned = mesh as THREE.SkinnedMesh;
          skinned.frustumCulled = false;
          skinned.skeleton?.update();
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

  useEffect(() => {
    const map = buildActionMap(actions, names);
    actionMapRef.current = map;

    playerRigState.hasCustomAvatar = true;
    useGameStore.getState().setHasCustomAvatar(true);

    const initial = map.idle;
    if (initial) {
      initial.reset();
      initial.enabled = true;
      initial.setEffectiveWeight(1);
      initial.fadeIn(0.2).play();
      activeStateRef.current = 'idle';
    }
    return () => {
      Object.values(actions).forEach((a) => a?.stop());
    };
  }, [actions, names]);

  useFrame(() => {
    const map = actionMapRef.current;
    const nextState = playerRigState.animationState;
    const prevState = activeStateRef.current;

    if (nextState !== prevState) {
      const prevAction = prevState ? map[prevState] : null;
      const nextAction = map[nextState];

      if (nextAction && nextAction !== prevAction) {
        prevAction?.fadeOut(0.2);
        if (nextState === 'jump') {
          nextAction.setLoop(THREE.LoopOnce, 1);
          nextAction.clampWhenFinished = true;
        } else {
          nextAction.setLoop(THREE.LoopRepeat, Infinity);
          nextAction.clampWhenFinished = false;
        }
        nextAction.reset();
        nextAction.enabled = true;
        nextAction.setEffectiveWeight(1);
        nextAction.fadeIn(0.2).play();
      }
      activeStateRef.current = nextState;
    }

    const active = map[nextState];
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
 * Articulated low-poly ~1.75m COMSATS student avatar used when
 * `/models/player.glb` is absent. Includes shoulder/elbow/hip/knee joints
 * driven procedurally by actual Rapier velocity and grounded state.
 */
function StylizedHumanoidAvatar() {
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

  useEffect(() => {
    playerRigState.hasCustomAvatar = false;
    useGameStore.getState().setHasCustomAvatar(false);
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const anim = playerRigState.animationState;
    const speed = playerRigState.horizontalSpeed;
    const vy = playerRigState.verticalVelocity;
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

      // Right-handed +Z forward: negative X rotation swings hanging limbs forward
      lThighX = -s * stride;
      rThighX = s * stride;
      // Knees bend backward (+X) especially on the recovery / lift swing
      lKneeX =
        (isRun ? 0.25 : 0.08) +
        Math.max(0, s) * (isRun ? 0.92 : 0.52) +
        Math.max(0, -s) * (isRun ? 0.14 : 0.06);
      rKneeX =
        (isRun ? 0.25 : 0.08) +
        Math.max(0, -s) * (isRun ? 0.92 : 0.52) +
        Math.max(0, s) * (isRun ? 0.14 : 0.06);

      // Opposite arm swing
      lArmX = s * stride * (isRun ? 0.95 : 0.78);
      rArmX = -s * stride * (isRun ? 0.95 : 0.78);
      lArmZ = isRun ? 0.09 : 0.05;
      rArmZ = isRun ? -0.09 : -0.05;
      // Elbows bend forward (-X)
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
      // Tucked legs in air
      lThighX = rising ? -0.62 : -0.38;
      rThighX = rising ? -0.32 : -0.52;
      lKneeX = rising ? 1.0 : 0.75;
      rKneeX = rising ? 0.65 : 0.9;
    } else if (anim === 'sit') {
      // Positioned cleanly on saddle (y=0.90, z=-0.24) with pedaling synced to bike crank
      const ped = playerRigState.bike.pedalSpin;
      const pedSin = Math.sin(ped);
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
      // Calm breathing idle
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
      bodyRef.current.position.y = THREE.MathUtils.lerp(
        bodyRef.current.position.y,
        bodyBob,
        blend
      );
      bodyRef.current.position.z = THREE.MathUtils.lerp(
        bodyRef.current.position.z,
        bodyZ,
        blend
      );
    }
    if (torsoRef.current) {
      torsoRef.current.rotation.x = THREE.MathUtils.lerp(
        torsoRef.current.rotation.x,
        torsoLean,
        blend
      );
      torsoRef.current.rotation.y = THREE.MathUtils.lerp(
        torsoRef.current.rotation.y,
        torsoTwist,
        blend
      );
    }
    if (headRef.current) {
      headRef.current.rotation.x = THREE.MathUtils.lerp(
        headRef.current.rotation.x,
        headBobX,
        blend
      );
      headRef.current.rotation.y = THREE.MathUtils.lerp(
        headRef.current.rotation.y,
        headSwayY,
        blend
      );
    }

    if (leftUpperArmRef.current) {
      leftUpperArmRef.current.rotation.x = THREE.MathUtils.lerp(
        leftUpperArmRef.current.rotation.x,
        lArmX,
        blend
      );
      leftUpperArmRef.current.rotation.z = THREE.MathUtils.lerp(
        leftUpperArmRef.current.rotation.z,
        lArmZ,
        blend
      );
    }
    if (rightUpperArmRef.current) {
      rightUpperArmRef.current.rotation.x = THREE.MathUtils.lerp(
        rightUpperArmRef.current.rotation.x,
        rArmX,
        blend
      );
      rightUpperArmRef.current.rotation.z = THREE.MathUtils.lerp(
        rightUpperArmRef.current.rotation.z,
        rArmZ,
        blend
      );
    }
    if (leftForearmRef.current) {
      leftForearmRef.current.rotation.x = THREE.MathUtils.lerp(
        leftForearmRef.current.rotation.x,
        lElbowX,
        blend
      );
    }
    if (rightForearmRef.current) {
      rightForearmRef.current.rotation.x = THREE.MathUtils.lerp(
        rightForearmRef.current.rotation.x,
        rElbowX,
        blend
      );
    }

    if (leftThighRef.current) {
      leftThighRef.current.rotation.x = THREE.MathUtils.lerp(
        leftThighRef.current.rotation.x,
        lThighX,
        blend
      );
    }
    if (rightThighRef.current) {
      rightThighRef.current.rotation.x = THREE.MathUtils.lerp(
        rightThighRef.current.rotation.x,
        rThighX,
        blend
      );
    }
    if (leftShinRef.current) {
      leftShinRef.current.rotation.x = THREE.MathUtils.lerp(
        leftShinRef.current.rotation.x,
        lKneeX,
        blend
      );
    }
    if (rightShinRef.current) {
      rightShinRef.current.rotation.x = THREE.MathUtils.lerp(
        rightShinRef.current.rotation.x,
        rKneeX,
        blend
      );
    }
  });

  return (
    <group position={[0, -CAPSULE_CENTER_TO_BOTTOM, 0]}>
      <group ref={bodyRef}>
        {/* Torso pivot at pelvis/hip line (y = 0.84) */}
        <group ref={torsoRef} position={[0, 0.84, 0]}>
          {/* Waist / belt */}
          <mesh position={[0, 0.02, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.38, 0.1, 0.22]} />
            <meshStandardMaterial color="#1f2937" roughness={0.8} />
          </mesh>
          {/* Jacket / COMSATS hoodie torso */}
          <mesh position={[0, 0.28, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.42, 0.48, 0.24]} />
            <meshStandardMaterial color="#1e3a5f" roughness={0.72} />
          </mesh>
          {/* Jacket collar */}
          <mesh position={[0, 0.525, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.105, 0.125, 0.055, 10]} />
            <meshStandardMaterial color="#0f2744" roughness={0.75} />
          </mesh>
          {/* Front varsity zipper */}
          <mesh position={[0, 0.27, 0.122]} castShadow>
            <boxGeometry args={[0.028, 0.44, 0.015]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.4} metalness={0.3} />
          </mesh>
          {/* Chest teal/sky stripe emblem */}
          <mesh position={[0, 0.34, 0.124]}>
            <boxGeometry args={[0.32, 0.065, 0.015]} />
            <meshStandardMaterial color="#38bdf8" roughness={0.48} />
          </mesh>
          {/* Student backpack on -Z back */}
          <mesh position={[0, 0.27, -0.185]} castShadow receiveShadow>
            <boxGeometry args={[0.31, 0.4, 0.14]} />
            <meshStandardMaterial color="#1e293b" roughness={0.84} />
          </mesh>
          <mesh position={[0, 0.36, -0.258]} castShadow receiveShadow>
            <boxGeometry args={[0.22, 0.08, 0.02]} />
            <meshStandardMaterial color="#0ea5e9" roughness={0.55} />
          </mesh>
          {/* Backpack shoulder straps */}
          <mesh position={[-0.12, 0.31, 0.01]} castShadow>
            <boxGeometry args={[0.045, 0.41, 0.27]} />
            <meshStandardMaterial color="#0f172a" roughness={0.88} />
          </mesh>
          <mesh position={[0.12, 0.31, 0.01]} castShadow>
            <boxGeometry args={[0.045, 0.41, 0.27]} />
            <meshStandardMaterial color="#0f172a" roughness={0.88} />
          </mesh>

          {/* Head pivot at neck base */}
          <group ref={headRef} position={[0, 0.54, 0]}>
            {/* Neck */}
            <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.062, 0.072, 0.08, 8]} />
              <meshStandardMaterial color="#e8b896" roughness={0.76} />
            </mesh>
            {/* Head */}
            <mesh position={[0, 0.19, 0]} castShadow receiveShadow>
              <sphereGeometry args={[0.148, 16, 14]} />
              <meshStandardMaterial color="#f1c29b" roughness={0.72} />
            </mesh>
            {/* Styled hair cap */}
            <mesh position={[0, 0.235, -0.018]} castShadow receiveShadow>
              <sphereGeometry args={[0.156, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
              <meshStandardMaterial color="#1f2937" roughness={0.86} />
            </mesh>
            {/* Campus cap crown & front brim (top ~1.75m) */}
            <mesh position={[0, 0.275, -0.005]} castShadow receiveShadow>
              <cylinderGeometry args={[0.115, 0.145, 0.09, 12]} />
              <meshStandardMaterial color="#0f2744" roughness={0.7} />
            </mesh>
            <mesh position={[0, 0.242, 0.132]} rotation={[0.1, 0, 0]} castShadow>
              <boxGeometry args={[0.175, 0.022, 0.105]} />
              <meshStandardMaterial color="#38bdf8" roughness={0.55} />
            </mesh>
            {/* Eyes */}
            <mesh position={[-0.048, 0.188, 0.132]}>
              <sphereGeometry args={[0.017, 8, 8]} />
              <meshStandardMaterial color="#0f172a" roughness={0.2} />
            </mesh>
            <mesh position={[0.048, 0.188, 0.132]}>
              <sphereGeometry args={[0.017, 8, 8]} />
              <meshStandardMaterial color="#0f172a" roughness={0.2} />
            </mesh>
            {/* Sleek visor / glasses */}
            <mesh position={[0, 0.19, 0.138]}>
              <boxGeometry args={[0.19, 0.048, 0.028]} />
              <meshStandardMaterial
                color="#0f172a"
                roughness={0.2}
                metalness={0.6}
                transparent
                opacity={0.72}
              />
            </mesh>
          </group>

          {/* Left Arm (shoulder -> upper arm -> elbow -> forearm -> hand) */}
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

          {/* Right Arm (shoulder -> upper arm -> elbow -> forearm -> hand) */}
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

        {/* Left Leg (hip y=0.84 -> thigh -> knee y=0.46 -> shin -> shoe sole y=0.00) */}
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

        {/* Right Leg (hip y=0.84 -> thigh -> knee y=0.46 -> shin -> shoe sole y=0.00) */}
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

export function PlayerAvatar() {
  const cameraMode = useGameStore((s) => s.cameraMode);
  const avatarRootRef = useRef<THREE.Group>(null);
  const hasGlb = useModelExists(PLAYER_MODEL_URL);

  useFrame((_, delta) => {
    const group = avatarRootRef.current;
    if (!group) return;

    const dt = Math.min(delta, 0.05);
    const bike = playerRigState.bike;

    if (bike.mounted) {
      group.rotation.y = bike.yaw;
      group.rotation.z = bike.leanAngle;
      return;
    }

    group.rotation.z = THREE.MathUtils.lerp(
      group.rotation.z,
      0,
      1 - Math.exp(-12 * dt)
    );

    const targetYaw = playerRigState.facingYaw;
    if (useGameStore.getState().cameraMode === 'first') {
      // Snap facing in 1st-person so switching back to 3rd-person never spins
      group.rotation.y = targetYaw;
      return;
    }

    let diff = targetYaw - group.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    group.rotation.y += diff * (1 - Math.exp(-12 * dt));
  });

  const fallback = <StylizedHumanoidAvatar />;

  return (
    <group ref={avatarRootRef} visible={cameraMode === 'third'}>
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
