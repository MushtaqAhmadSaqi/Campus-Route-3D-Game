import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';
import { computeRemainingRouteDistance } from './Pathfinding';

const RIBBON_Y = 0.14;
const RIBBON_HALF_W = 0.34;
const CHEVRON_SPACING = 6.5;

function buildRibbonGeometry(waypoints: [number, number][]): THREE.BufferGeometry | null {
  if (waypoints.length < 2) return null;
  const verts: number[] = [];

  for (let i = 0; i < waypoints.length - 1; i++) {
    const [ax, az] = waypoints[i];
    const [bx, bz] = waypoints[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = (-dz / len) * RIBBON_HALF_W;
    const nz = (dx / len) * RIBBON_HALF_W;

    verts.push(
      ax + nx, RIBBON_Y, az + nz,
      bx + nx, RIBBON_Y, bz + nz,
      bx - nx, RIBBON_Y, bz - nz,
      ax + nx, RIBBON_Y, az + nz,
      bx - nx, RIBBON_Y, bz - nz,
      ax - nx, RIBBON_Y, az - nz
    );
  }

  if (verts.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildChevronGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.55);
  shape.lineTo(0.42, -0.15);
  shape.lineTo(0.24, -0.32);
  shape.lineTo(0, 0.12);
  shape.lineTo(-0.24, -0.32);
  shape.lineTo(-0.42, -0.15);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

interface SegmentInfo {
  ax: number;
  az: number;
  ux: number;
  uz: number;
  len: number;
  startDist: number;
  yaw: number;
}

export function NavRoute3D() {
  const navRoute = useGameStore((s) => s.navRoute);
  const beaconRingRef = useRef<THREE.Mesh>(null);
  const beaconDiamondRef = useRef<THREE.Mesh>(null);
  const chevronsRef = useRef<THREE.InstancedMesh>(null);
  const dummyObj = useMemo(() => new THREE.Object3D(), []);
  const chevronGeo = useMemo(() => buildChevronGeometry(), []);

  useEffect(() => {
    return () => {
      chevronGeo.dispose();
    };
  }, [chevronGeo]);

  const { ribbonGeo, segments, totalLen, chevronCount } = useMemo(() => {
    if (!navRoute || navRoute.waypoints.length < 2) {
      return { ribbonGeo: null, segments: [] as SegmentInfo[], totalLen: 0, chevronCount: 0 };
    }
    const segs: SegmentInfo[] = [];
    let dist = 0;
    for (let i = 0; i < navRoute.waypoints.length - 1; i++) {
      const [ax, az] = navRoute.waypoints[i];
      const [bx, bz] = navRoute.waypoints[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      segs.push({
        ax,
        az,
        ux: dx / len,
        uz: dz / len,
        len,
        startDist: dist,
        yaw: Math.atan2(dx, dz) + Math.PI,
      });
      dist += len;
    }
    return {
      ribbonGeo: buildRibbonGeometry(navRoute.waypoints),
      segments: segs,
      totalLen: dist,
      chevronCount: Math.min(120, Math.max(1, Math.floor(dist / CHEVRON_SPACING))),
    };
  }, [navRoute]);

  useEffect(() => {
    return () => {
      ribbonGeo?.dispose();
    };
  }, [ribbonGeo]);

  useFrame((state) => {
    const store = useGameStore.getState();
    const route = store.navRoute;
    if (!route) return;

    const t = state.clock.elapsedTime;
    const p = playerRigState.position;
    const [destX, destZ] = route.destination.position;
    const directDist = Math.hypot(destX - p.x, destZ - p.z);

    // Auto-clear with arrival toast when within 8m outdoors
    if (directDist <= 8.0 && !store.activeInterior) {
      const destName = route.destination.name;
      store.clearNavRoute();
      store.showToast(`Arrived at ${destName}!`, 'success');
      return;
    }

    const remaining = computeRemainingRouteDistance([p.x, p.z], route.waypoints);
    store.updateNavRemainingDistance(remaining);

    // Animate glowing ground chevrons flowing toward destination
    if (chevronsRef.current && segments.length > 0 && totalLen > 1) {
      const flowOffset = (t * 4.5) % CHEVRON_SPACING;
      let segIdx = 0;
      for (let i = 0; i < chevronCount; i++) {
        const d = i * CHEVRON_SPACING + flowOffset;
        if (d > totalLen) {
          dummyObj.position.set(0, -50, 0);
          dummyObj.scale.set(0, 0, 0);
          dummyObj.updateMatrix();
          chevronsRef.current.setMatrixAt(i, dummyObj.matrix);
          continue;
        }
        while (segIdx < segments.length - 1 && d > segments[segIdx].startDist + segments[segIdx].len) {
          segIdx++;
        }
        const seg = segments[segIdx];
        const local = Math.max(0, Math.min(seg.len, d - seg.startDist));
        dummyObj.position.set(seg.ax + seg.ux * local, RIBBON_Y + 0.05, seg.az + seg.uz * local);
        dummyObj.rotation.set(0, seg.yaw, 0);
        dummyObj.scale.set(1, 1, 1);
        dummyObj.updateMatrix();
        chevronsRef.current.setMatrixAt(i, dummyObj.matrix);
      }
      chevronsRef.current.instanceMatrix.needsUpdate = true;
    }

    // Pulse beacon ring and bob diamond marker
    if (beaconRingRef.current) {
      const s = 1 + Math.sin(t * 3.5) * 0.18;
      beaconRingRef.current.scale.set(s, s, 1);
    }
    if (beaconDiamondRef.current) {
      beaconDiamondRef.current.position.y = 4.6 + Math.sin(t * 2.8) * 0.45;
      beaconDiamondRef.current.rotation.y = t * 1.6;
    }
  });

  if (!navRoute || !ribbonGeo) return null;
  const [destX, destZ] = navRoute.destination.position;

  return (
    <group name="nav-route-3d">
      {/* Clean architectural teal ground ribbon */}
      <mesh geometry={ribbonGeo}>
        <meshBasicMaterial
          color="#0f766e"
          transparent
          opacity={0.62}
          side={THREE.DoubleSide}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>

      {/* Flowing directional chevrons */}
      {chevronCount > 0 && (
        <instancedMesh
          ref={chevronsRef}
          args={[chevronGeo, undefined, chevronCount]}
          frustumCulled={false}
        >
          <meshBasicMaterial
            color="#f5eedc"
            transparent
            opacity={0.85}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </instancedMesh>
      )}

      {/* Subtle architectural destination marker */}
      <group position={[destX, 0, destZ]}>
        <mesh position={[0, 12, 0]}>
          <cylinderGeometry args={[0.18, 0.42, 24, 12, 1, true]} />
          <meshBasicMaterial
            color="#d97706"
            transparent
            opacity={0.18}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
        <mesh ref={beaconRingRef} position={[0, 0.16, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.45, 1.95, 28]} />
          <meshBasicMaterial
            color="#d97706"
            transparent
            opacity={0.78}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
        <mesh ref={beaconDiamondRef} position={[0, 4.4, 0]}>
          <octahedronGeometry args={[0.62, 0]} />
          <meshStandardMaterial
            color="#d97706"
            emissive="#b45309"
            emissiveIntensity={0.65}
            roughness={0.28}
            metalness={0.5}
          />
        </mesh>
      </group>
    </group>
  );
}
