import { useEffect, useMemo, useRef } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData } from '../data/osmTypes';
import {
  latLonToWorldMeters,
  pointToSegmentProjection,
  polygonToXZ,
} from './osmProjection';
import { getTerracottaBrickPBR } from './ProceduralTextures';

interface CampusBoundaryWallProps {
  data: CampusOsmData;
}

interface WallSeg {
  cx: number;
  cz: number;
  len: number;
  yaw: number;
}

interface PillarSpec {
  x: number;
  z: number;
  yaw: number;
}

interface Interval {
  start: number;
  end: number;
}

function subtractIntervals(totalLen: number, cuts: Interval[]): Interval[] {
  const sorted = cuts
    .map((c) => ({
      start: Math.max(0, c.start),
      end: Math.min(totalLen, c.end),
    }))
    .filter((c) => c.end > c.start + 0.05)
    .sort((a, b) => a.start - b.start);

  const merged: Interval[] = [];
  for (const c of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && c.start <= prev.end + 0.2) {
      prev.end = Math.max(prev.end, c.end);
    } else {
      merged.push({ ...c });
    }
  }

  const out: Interval[] = [];
  let cursor = 0;
  for (const c of merged) {
    if (c.start - cursor > 0.6) out.push({ start: cursor, end: c.start });
    cursor = Math.max(cursor, c.end);
  }
  if (totalLen - cursor > 0.6) out.push({ start: cursor, end: totalLen });
  return out;
}

/**
 * Architectural COMSATS campus perimeter boundary wall (sandstone/brick lower wall,
 * concrete pilasters, dark wrought-iron fence rails & pickets) traced along the exact
 * OSM campus polygon, with clean openings around Gates 1–3 and road crossings.
 */
export function CampusBoundaryWall({ data }: CampusBoundaryWallProps) {
  const brickPBR = useMemo(() => getTerracottaBrickPBR(), []);

  const { wallSegs, pillars, pickets } = useMemo(() => {
    const boundary = polygonToXZ(data.campusBoundary);
    if (boundary.length < 3) {
      return { wallSegs: [] as WallSeg[], pillars: [] as PillarSpec[], pickets: [] as PillarSpec[] };
    }

    const openingsXZ = [
      ...data.gates.map((g) => ({
        pt: latLonToWorldMeters(g.center[0], g.center[1]),
        halfW: Math.max(6.5, g.width * 0.5 + 3.0),
      })),
      ...data.boundaryOpenings.map((o) => ({
        pt: latLonToWorldMeters(o.center[0], o.center[1]),
        halfW: Math.max(5.5, o.width * 0.5),
      })),
    ];

    const segs: WallSeg[] = [];
    const pils: PillarSpec[] = [];
    const pks: PillarSpec[] = [];

    for (let i = 0; i < boundary.length; i++) {
      const a = boundary[i];
      const b = boundary[(i + 1) % boundary.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.8) continue;

      const ux = dx / len;
      const uz = dz / len;
      const yaw = -Math.atan2(dz, dx);

      const cuts: Interval[] = [];
      for (const op of openingsXZ) {
        const proj = pointToSegmentProjection(op.pt, a, b);
        if (proj.dist <= op.halfW + 4.5) {
          cuts.push({
            start: proj.along - op.halfW,
            end: proj.along + op.halfW,
          });
        }
      }

      const runs = subtractIntervals(len, cuts);
      for (const run of runs) {
        const runLen = run.end - run.start;
        const mid = (run.start + run.end) * 0.5;
        segs.push({
          cx: a[0] + ux * mid,
          cz: a[1] + uz * mid,
          len: runLen,
          yaw,
        });

        // Concrete/brick pilasters at endpoints and every ~9.5m
        const pilStep = 9.5;
        const pilCount = Math.max(2, Math.round(runLen / pilStep) + 1);
        for (let k = 0; k < pilCount; k++) {
          const along = run.start + (k / (pilCount - 1)) * runLen;
          pils.push({
            x: a[0] + ux * along,
            z: a[1] + uz * along,
            yaw,
          });
        }

        // Dark wrought-iron vertical fence bars every 1.4m
        for (let along = run.start + 0.9; along < run.end - 0.6; along += 1.4) {
          pks.push({
            x: a[0] + ux * along,
            z: a[1] + uz * along,
            yaw,
          });
        }
      }
    }

    return { wallSegs: segs, pillars: pils, pickets: pks };
  }, [data]);

  const lowerWallRef = useRef<THREE.InstancedMesh>(null);
  const copingRef = useRef<THREE.InstancedMesh>(null);
  const railTopRef = useRef<THREE.InstancedMesh>(null);
  const railMidRef = useRef<THREE.InstancedMesh>(null);
  const pillarRef = useRef<THREE.InstancedMesh>(null);
  const capRef = useRef<THREE.InstancedMesh>(null);
  const picketRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();

    if (lowerWallRef.current && copingRef.current && railTopRef.current && railMidRef.current) {
      wallSegs.forEach((s, i) => {
        // Lower brick masonry wall (0..1.18m)
        dummy.position.set(s.cx, 0.59, s.cz);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(s.len, 1.18, 0.36);
        dummy.updateMatrix();
        lowerWallRef.current!.setMatrixAt(i, dummy.matrix);

        // Sandstone coping ledge (1.18..1.28m)
        dummy.position.set(s.cx, 1.23, s.cz);
        dummy.scale.set(s.len, 0.1, 0.44);
        dummy.updateMatrix();
        copingRef.current!.setMatrixAt(i, dummy.matrix);

        // Upper & middle wrought-iron rails
        dummy.position.set(s.cx, 2.28, s.cz);
        dummy.scale.set(s.len, 0.06, 0.07);
        dummy.updateMatrix();
        railTopRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(s.cx, 1.72, s.cz);
        dummy.scale.set(s.len, 0.05, 0.06);
        dummy.updateMatrix();
        railMidRef.current!.setMatrixAt(i, dummy.matrix);
      });
      lowerWallRef.current.instanceMatrix.needsUpdate = true;
      copingRef.current.instanceMatrix.needsUpdate = true;
      railTopRef.current.instanceMatrix.needsUpdate = true;
      railMidRef.current.instanceMatrix.needsUpdate = true;
    }

    if (pillarRef.current && capRef.current) {
      pillars.forEach((p, i) => {
        dummy.position.set(p.x, 1.26, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(0.56, 2.52, 0.56);
        dummy.updateMatrix();
        pillarRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, 2.58, p.z);
        dummy.scale.set(0.66, 0.14, 0.66);
        dummy.updateMatrix();
        capRef.current!.setMatrixAt(i, dummy.matrix);
      });
      pillarRef.current.instanceMatrix.needsUpdate = true;
      capRef.current.instanceMatrix.needsUpdate = true;
    }

    if (picketRef.current) {
      pickets.forEach((pk, i) => {
        dummy.position.set(pk.x, 1.78, pk.z);
        dummy.rotation.set(0, pk.yaw, 0);
        dummy.scale.set(0.05, 1.06, 0.05);
        dummy.updateMatrix();
        picketRef.current!.setMatrixAt(i, dummy.matrix);
      });
      picketRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [wallSegs, pillars, pickets]);

  if (wallSegs.length === 0) return null;

  return (
    <group name="campus-boundary-wall">
      <instancedMesh
        ref={lowerWallRef}
        args={[undefined, undefined, wallSegs.length]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          map={brickPBR.map}
          bumpMap={brickPBR.bumpMap}
          bumpScale={0.04}
          roughnessMap={brickPBR.roughnessMap}
          color="#d8c8b6"
          roughness={0.88}
        />
      </instancedMesh>

      <instancedMesh
        ref={copingRef}
        args={[undefined, undefined, wallSegs.length]}
        receiveShadow
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#b7aea2" roughness={0.85} />
      </instancedMesh>

      <instancedMesh ref={railTopRef} args={[undefined, undefined, wallSegs.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#20262e" roughness={0.42} metalness={0.72} />
      </instancedMesh>

      <instancedMesh ref={railMidRef} args={[undefined, undefined, wallSegs.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#20262e" roughness={0.42} metalness={0.72} />
      </instancedMesh>

      {pillars.length > 0 && (
        <>
          <instancedMesh
            ref={pillarRef}
            args={[undefined, undefined, pillars.length]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color="#cec2b1" roughness={0.86} />
          </instancedMesh>
          <instancedMesh ref={capRef} args={[undefined, undefined, pillars.length]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color="#8c8378" roughness={0.84} />
          </instancedMesh>
        </>
      )}

      {pickets.length > 0 && (
        <instancedMesh ref={picketRef} args={[undefined, undefined, pickets.length]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#1f252d" roughness={0.45} metalness={0.7} />
        </instancedMesh>
      )}

      {/* Rapier physics barriers along solid wall runs only (Gates remain completely open) */}
      <RigidBody type="fixed" colliders={false} friction={0.1}>
        {wallSegs.map((s, idx) => (
          <CuboidCollider
            key={`bwc-${idx}`}
            args={[s.len * 0.5, 1.3, 0.24]}
            position={[s.cx, 1.3, s.cz]}
            rotation={[0, s.yaw, 0]}
          />
        ))}
      </RigidBody>
    </group>
  );
}
