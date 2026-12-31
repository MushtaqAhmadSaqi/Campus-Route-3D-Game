import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';
import { computeRemainingRouteDistance } from './Pathfinding';
import { sampleGroundHeight, useTerrainReadyVersion } from './terrainHeight';

const RIBBON_Y_OFFSET = 0.24;
const RIBBON_HALF_W = 0.36;
const CHEVRON_SPACING = 6.5;
const MAX_SEG_LEN = 6.0;

function densifyWaypoints(waypoints: [number, number][]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [ax, az] = waypoints[i];
    const [bx, bz] = waypoints[i + 1];
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(dist / MAX_SEG_LEN));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      out.push([x, sampleGroundHeight(x, z, 0) + RIBBON_Y_OFFSET, z]);
    }
  }
  const last = waypoints[waypoints.length - 1];
  out.push([last[0], sampleGroundHeight(last[0], last[1], 0) + RIBBON_Y_OFFSET, last[1]]);
  return out;
}

function buildRibbonGeometry(pts3: [number, number, number][]): THREE.BufferGeometry | null {
  if (pts3.length < 2) return null;
  const verts: number[] = [];

  for (let i = 0; i < pts3.length - 1; i++) {
    const [ax, ay, az] = pts3[i];
    const [bx, by, bz] = pts3[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = (-dz / len) * RIBBON_HALF_W;
    const nz = (dx / len) * RIBBON_HALF_W;

    verts.push(
      ax + nx, ay, az + nz,
      bx + nx, by, bz + nz,
      bx - nx, by, bz - nz,
      ax + nx, ay, az + nz,
      bx - nx, by, bz - nz,
      ax - nx, ay, az - nz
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
  ay: number;
  az: number;
  ux: number;
  uy: number;
  uz: number;
  len: number;
  startDist: number;
  yaw: number;
}

export function NavRoute3D() {
  const navRoute = useGameStore((s) => s.navRoute);
  const terrainVersion = useTerrainReadyVersion();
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

  const { ribbonGeo, segments, totalLen, chevronCount, destY } = useMemo(() => {
    void terrainVersion;
    if (!navRoute || navRoute.waypoints.length < 2) {
      return {
        ribbonGeo: null,
        segments: [] as SegmentInfo[],
        totalLen: 0,
        chevronCount: 0,
        destY: 0,
      };
    }
    const pts3 = densifyWaypoints(navRoute.waypoints);
    const segs: SegmentInfo[] = [];
    let dist = 0;
    for (let i = 0; i < pts3.length - 1; i++) {
      const [ax, ay, az] = pts3[i];
      const [bx, by, bz] = pts3[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      segs.push({
        ax,
        ay,
        az,
        ux: dx / len,
        uy: dy / len,
        uz: dz / len,
        len,
        startDist: dist,
        yaw: Math.atan2(dx, dz) + Math.PI,
      });
      dist += len;
    }
    const [dx, dz] = navRoute.destination.position;
    return {
      ribbonGeo: buildRibbonGeometry(pts3),
      segments: segs,
      totalLen: dist,
      chevronCount: Math.min(140, Math.max(1, Math.floor(dist / CHEVRON_SPACING))),
      destY: sampleGroundHeight(dx, dz, 0),
    };
  }, [navRoute, terrainVersion]);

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

    if (directDist <= 8.0 && !store.activeInterior) {
      const destName = route.destination.name;
      store.clearNavRoute();
      store.showToast(`Arrived at ${destName}!`, 'success');
      return;
    }

    const remaining = computeRemainingRouteDistance([p.x, p.z], route.waypoints);
    store.updateNavRemainingDistance(remaining);

    if (chevronsRef.current && segments.length > 0 && totalLen > 1) {
      const flowOffset = (t * 4.5) % CHEVRON_SPACING;
      let segIdx = 0;
      for (let i = 0; i < chevronCount; i++) {
        const d = i * CHEVRON_SPACING + flowOffset;
        if (d > totalLen) {
          dummyObj.position.set(0, -100, 0);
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
        dummyObj.position.set(
          seg.ax + seg.ux * local,
          seg.ay + seg.uy * local + 0.08,
          seg.az + seg.uz * local
        );
        dummyObj.rotation.set(0, seg.yaw, 0);
        dummyObj.scale.set(1, 1, 1);
        dummyObj.updateMatrix();
        chevronsRef.current.setMatrixAt(i, dummyObj.matrix);
      }
      chevronsRef.current.instanceMatrix.needsUpdate = true;
    }

    if (beaconRingRef.current) {
      const s = 1 + Math.sin(t * 3.5) * 0.18;
      beaconRingRef.current.scale.set(s, s, 1);
    }
    if (beaconDiamondRef.current) {
      beaconDiamondRef.current.position.y = 4.4 + Math.sin(t * 2.8) * 0.45;
      beaconDiamondRef.current.rotation.y = t * 1.6;
    }
  });

  if (!navRoute || !ribbonGeo) return null;
  const [destX, destZ] = navRoute.destination.position;

  return (
    <group name="nav-route-3d">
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

      {chevronCount > 0 && (
        <instancedMesh
          ref={chevronsRef}
          args={[chevronGeo, undefined, chevronCount]}
          frustumCulled={false}
        >
          <meshBasicMaterial
            color="#f5eedc"
            transparent
            opacity={0.88}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </instancedMesh>
      )}

      <group position={[destX, destY, destZ]}>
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
        <mesh ref={beaconRingRef} position={[0, 0.18, 0]} rotation={[-Math.PI / 2, 0, 0]}>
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
