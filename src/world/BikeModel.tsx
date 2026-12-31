import {
  Component,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HAS_BIKE_GLB } from 'virtual:campus-models';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';

const BIKE_MODEL_URL = '/models/bike.glb';
const TARGET_BIKE_HEIGHT = 1.05;

function useBikeModelExists(url: string): boolean {
  const [exists, setExists] = useState(false);

  useEffect(() => {
    if (!HAS_BIKE_GLB) return;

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

  return HAS_BIKE_GLB && exists;
}

class BikeErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    useGameStore.getState().setBikeState({ hasCustomModel: false });
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function GltfBike({ url }: { url: string }) {
  const gltf = useGLTF(url);
  const leanRef = useRef<THREE.Group>(null);

  const { clonedScene, scale, groundOffsetY } = useMemo(() => {
    const cloned = gltf.scene.clone(true);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const rawHeight = box.max.y - box.min.y;
    const safeH =
      Number.isFinite(rawHeight) && rawHeight > 0.05 ? rawHeight : TARGET_BIKE_HEIGHT;
    const s = TARGET_BIKE_HEIGHT / safeH;
    const offsetY = -box.min.y * s;
    return { clonedScene: cloned, scale: s, groundOffsetY: offsetY };
  }, [gltf.scene]);

  useEffect(() => {
    useGameStore.getState().setBikeState({ hasCustomModel: true });
  }, []);

  useFrame(() => {
    if (leanRef.current) {
      leanRef.current.rotation.z = playerRigState.bike.leanAngle;
    }
  });

  return (
    <group ref={leanRef}>
      <group position={[0, groundOffsetY, 0]} scale={scale}>
        <primitive object={clonedScene} />
      </group>
    </group>
  );
}

interface FrameTubeProps {
  from: [number, number, number];
  to: [number, number, number];
  radius?: number;
  color: string;
  metalness?: number;
  roughness?: number;
}

function FrameTube({
  from,
  to,
  radius = 0.022,
  color,
  metalness = 0.45,
  roughness = 0.35,
}: FrameTubeProps) {
  const { position, quaternion, length } = useMemo(() => {
    const a = new THREE.Vector3(from[0], from[1], from[2]);
    const b = new THREE.Vector3(to[0], to[1], to[2]);
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize()
    );
    return { position: mid, quaternion: quat, length: len };
  }, [from, to]);

  return (
    <mesh position={position} quaternion={quaternion} castShadow receiveShadow>
      <cylinderGeometry args={[radius, radius, length, 8]} />
      <meshStandardMaterial color={color} metalness={metalness} roughness={roughness} />
    </mesh>
  );
}

const SPOKE_ANGLES = [0, Math.PI / 6, (2 * Math.PI) / 6, (3 * Math.PI) / 6, (4 * Math.PI) / 6, (5 * Math.PI) / 6];

function BikeWheel() {
  return (
    <group>
      {/* Tire (outer radius 0.304 + 0.036 = 0.34m) */}
      <mesh rotation={[0, Math.PI / 2, 0]} castShadow receiveShadow>
        <torusGeometry args={[0.304, 0.036, 10, 24]} />
        <meshStandardMaterial color="#18181b" roughness={0.9} metalness={0.05} />
      </mesh>
      {/* Metallic rim */}
      <mesh rotation={[0, Math.PI / 2, 0]} castShadow>
        <torusGeometry args={[0.268, 0.012, 8, 24]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.3} metalness={0.8} />
      </mesh>
      {/* Center hub */}
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.032, 0.032, 0.08, 10]} />
        <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.75} />
      </mesh>
      {/* Spokes */}
      {SPOKE_ANGLES.map((angle) => (
        <mesh key={angle} rotation={[angle, 0, 0]}>
          <cylinderGeometry args={[0.004, 0.004, 0.53, 5]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.35} metalness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

function ProceduralBikeMesh() {
  const leanRef = useRef<THREE.Group>(null);
  const rearWheelRef = useRef<THREE.Group>(null);
  const frontWheelRef = useRef<THREE.Group>(null);
  const steerRef = useRef<THREE.Group>(null);
  const crankRef = useRef<THREE.Group>(null);
  const headlightMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const taillightMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useEffect(() => {
    useGameStore.getState().setBikeState({ hasCustomModel: false });
  }, []);

  useFrame(() => {
    const bike = playerRigState.bike;
    const dusk = playerRigState.lighting.duskFactor;

    if (leanRef.current) {
      leanRef.current.rotation.z = bike.leanAngle;
    }
    if (rearWheelRef.current) {
      rearWheelRef.current.rotation.x = bike.wheelSpin;
    }
    if (frontWheelRef.current) {
      frontWheelRef.current.rotation.x = bike.wheelSpin;
    }
    if (steerRef.current) {
      steerRef.current.rotation.y = bike.steerAngle;
    }
    if (crankRef.current) {
      crankRef.current.rotation.x = bike.pedalSpin;
    }
    if (headlightMatRef.current) {
      headlightMatRef.current.emissiveIntensity = 0.25 + dusk * 2.4;
    }
    if (taillightMatRef.current) {
      taillightMatRef.current.emissiveIntensity = 0.35 + dusk * 2.1;
    }
  });

  const frameColor = '#0284c7';
  const accentColor = '#0f2744';

  return (
    <group ref={leanRef}>
      {/* Rear Wheel */}
      <group ref={rearWheelRef} position={[0, 0.34, -0.56]}>
        <BikeWheel />
      </group>

      {/* Diamond tubular frame */}
      <FrameTube from={[0, 0.3, -0.06]} to={[0, 0.78, -0.22]} radius={0.024} color={frameColor} />
      <FrameTube from={[0, 0.3, -0.06]} to={[0, 0.62, 0.36]} radius={0.026} color={frameColor} />
      <FrameTube from={[0, 0.76, -0.21]} to={[0, 0.76, 0.32]} radius={0.022} color={frameColor} />
      <FrameTube from={[0, 0.6, 0.37]} to={[0, 0.81, 0.3]} radius={0.028} color={accentColor} />

      {/* Rear triangle: chainstays & seatstays */}
      <FrameTube from={[-0.048, 0.34, -0.56]} to={[-0.032, 0.3, -0.06]} radius={0.015} color={frameColor} />
      <FrameTube from={[0.048, 0.34, -0.56]} to={[0.032, 0.3, -0.06]} radius={0.015} color={frameColor} />
      <FrameTube from={[-0.048, 0.34, -0.56]} to={[-0.02, 0.75, -0.21]} radius={0.013} color={accentColor} />
      <FrameTube from={[0.048, 0.34, -0.56]} to={[0.02, 0.75, -0.21]} radius={0.013} color={accentColor} />

      {/* Seat post & saddle */}
      <FrameTube from={[0, 0.76, -0.22]} to={[0, 0.88, -0.25]} radius={0.016} color="#94a3b8" metalness={0.8} />
      <mesh position={[0, 0.9, -0.24]} castShadow receiveShadow>
        <boxGeometry args={[0.14, 0.055, 0.25]} />
        <meshStandardMaterial color="#18181b" roughness={0.78} />
      </mesh>
      {/* Rear red taillight */}
      <mesh position={[0, 0.82, -0.285]}>
        <boxGeometry args={[0.065, 0.036, 0.025]} />
        <meshStandardMaterial
          ref={taillightMatRef}
          color="#ef4444"
          emissive="#ef4444"
          emissiveIntensity={0.35}
          roughness={0.3}
        />
      </mesh>

      {/* Bottom bracket & rotating crankset + pedals */}
      <mesh position={[0, 0.3, -0.06]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.045, 0.045, 0.11, 12]} />
        <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.35} />
      </mesh>
      <mesh position={[0.058, 0.3, -0.06]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.095, 0.095, 0.01, 14]} />
        <meshStandardMaterial color="#64748b" metalness={0.8} roughness={0.3} />
      </mesh>
      <group ref={crankRef} position={[0, 0.3, -0.06]}>
        <mesh position={[-0.075, 0.075, 0]} castShadow>
          <boxGeometry args={[0.018, 0.16, 0.028]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[-0.125, 0.15, 0]} castShadow>
          <boxGeometry args={[0.09, 0.022, 0.065]} />
          <meshStandardMaterial color="#18181b" roughness={0.8} />
        </mesh>
        <mesh position={[0.075, -0.075, 0]} castShadow>
          <boxGeometry args={[0.018, 0.16, 0.028]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[0.125, -0.15, 0]} castShadow>
          <boxGeometry args={[0.09, 0.022, 0.065]} />
          <meshStandardMaterial color="#18181b" roughness={0.8} />
        </mesh>
      </group>

      {/* Steerable front fork, handlebars, headlight & front wheel */}
      <group ref={steerRef} position={[0, 0.72, 0.33]}>
        <FrameTube from={[-0.05, -0.38, 0.23]} to={[-0.04, -0.08, 0.03]} radius={0.017} color={accentColor} />
        <FrameTube from={[0.05, -0.38, 0.23]} to={[0.04, -0.08, 0.03]} radius={0.017} color={accentColor} />
        {/* Stem */}
        <FrameTube from={[0, 0.07, -0.02]} to={[0, 0.22, -0.02]} radius={0.018} color="#94a3b8" metalness={0.75} />
        {/* Handlebar crossbar */}
        <mesh position={[0, 0.23, -0.02]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.016, 0.016, 0.56, 10]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.3} />
        </mesh>
        {/* Rubber grips */}
        <mesh position={[-0.27, 0.23, -0.02]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.022, 0.022, 0.12, 10]} />
          <meshStandardMaterial color="#0f172a" roughness={0.9} />
        </mesh>
        <mesh position={[0.27, 0.23, -0.02]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.022, 0.022, 0.12, 10]} />
          <meshStandardMaterial color="#0f172a" roughness={0.9} />
        </mesh>
        {/* Front LED headlight */}
        <mesh position={[0, 0.18, 0.055]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.038, 0.034, 0.06, 12]} />
          <meshStandardMaterial
            ref={headlightMatRef}
            color="#fef9c3"
            emissive="#fef08a"
            emissiveIntensity={0.25}
            roughness={0.2}
          />
        </mesh>
        {/* Front Wheel */}
        <group ref={frontWheelRef} position={[0, -0.38, 0.23]}>
          <BikeWheel />
        </group>
      </group>
    </group>
  );
}

export function RemoteBikeVisual({
  leanAngle = 0,
  wheelSpin = 0,
  pedalSpin = 0,
}: {
  leanAngle?: number;
  wheelSpin?: number;
  pedalSpin?: number;
}) {
  const frameColor = '#0284c7';
  const accentColor = '#0f2744';

  return (
    <group rotation={[0, 0, leanAngle]}>
      <group position={[0, 0.34, -0.56]} rotation={[wheelSpin, 0, 0]}>
        <BikeWheel />
      </group>
      <FrameTube from={[0, 0.3, -0.06]} to={[0, 0.78, -0.22]} radius={0.024} color={frameColor} />
      <FrameTube from={[0, 0.3, -0.06]} to={[0, 0.62, 0.36]} radius={0.026} color={frameColor} />
      <FrameTube from={[0, 0.76, -0.21]} to={[0, 0.76, 0.32]} radius={0.022} color={frameColor} />
      <FrameTube from={[0, 0.6, 0.37]} to={[0, 0.81, 0.3]} radius={0.028} color={accentColor} />
      <FrameTube from={[-0.048, 0.34, -0.56]} to={[-0.032, 0.3, -0.06]} radius={0.015} color={frameColor} />
      <FrameTube from={[0.048, 0.34, -0.56]} to={[0.032, 0.3, -0.06]} radius={0.015} color={frameColor} />
      <FrameTube from={[-0.048, 0.34, -0.56]} to={[-0.02, 0.75, -0.21]} radius={0.013} color={accentColor} />
      <FrameTube from={[0.048, 0.34, -0.56]} to={[0.02, 0.75, -0.21]} radius={0.013} color={accentColor} />
      <FrameTube from={[0, 0.76, -0.22]} to={[0, 0.88, -0.25]} radius={0.016} color="#94a3b8" metalness={0.8} />
      <mesh position={[0, 0.9, -0.24]} castShadow receiveShadow>
        <boxGeometry args={[0.14, 0.055, 0.25]} />
        <meshStandardMaterial color="#18181b" roughness={0.78} />
      </mesh>
      <group position={[0, 0.3, -0.06]} rotation={[pedalSpin, 0, 0]}>
        <mesh position={[-0.075, 0.075, 0]} castShadow>
          <boxGeometry args={[0.018, 0.16, 0.028]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[0.075, -0.075, 0]} castShadow>
          <boxGeometry args={[0.018, 0.16, 0.028]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
        </mesh>
      </group>
      <group position={[0, 0.72, 0.33]}>
        <FrameTube from={[-0.05, -0.38, 0.23]} to={[-0.04, -0.08, 0.03]} radius={0.017} color={accentColor} />
        <FrameTube from={[0.05, -0.38, 0.23]} to={[0.04, -0.08, 0.03]} radius={0.017} color={accentColor} />
        <FrameTube from={[0, 0.07, -0.02]} to={[0, 0.22, -0.02]} radius={0.018} color="#94a3b8" metalness={0.75} />
        <mesh position={[0, 0.23, -0.02]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.016, 0.016, 0.56, 10]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.3} />
        </mesh>
        <group position={[0, -0.38, 0.23]} rotation={[wheelSpin, 0, 0]}>
          <BikeWheel />
        </group>
      </group>
    </group>
  );
}

export function BikeModel() {
  const hasGlb = useBikeModelExists(BIKE_MODEL_URL);
  const fallback = <ProceduralBikeMesh />;

  return hasGlb ? (
    <BikeErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <GltfBike url={BIKE_MODEL_URL} />
      </Suspense>
    </BikeErrorBoundary>
  ) : (
    fallback
  );
}
