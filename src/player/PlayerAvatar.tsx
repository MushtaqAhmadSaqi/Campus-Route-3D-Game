import {
  Component,
  Suspense,
  useCallback,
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
import { StylizedAvatarMesh } from './StylizedAvatarMesh';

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

function useModelExists(url: string): boolean {
  const [exists, setExists] = useState(false);

  useEffect(() => {
    if (!HAS_PLAYER_GLB) return;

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

function LocalStylizedAvatar() {
  const avatarColor = useGameStore((s) => s.avatarColor);

  useEffect(() => {
    playerRigState.hasCustomAvatar = false;
    useGameStore.getState().setHasCustomAvatar(false);
  }, []);

  const getPose = useCallback(
    () => ({
      anim: playerRigState.animationState,
      speed: playerRigState.horizontalSpeed,
      verticalVelocity: playerRigState.verticalVelocity,
      pedalSpin: playerRigState.bike.pedalSpin,
    }),
    []
  );

  return (
    <StylizedAvatarMesh
      accentColor={avatarColor}
      getPose={getPose}
      yOffset={-CAPSULE_CENTER_TO_BOTTOM}
    />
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
      group.rotation.y = targetYaw;
      return;
    }

    let diff = targetYaw - group.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    group.rotation.y += diff * (1 - Math.exp(-12 * dt));
  });

  const fallback = <LocalStylizedAvatar />;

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
