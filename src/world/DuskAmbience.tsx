import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { campusMetadata } from '../data/campusMetadata';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import {
  latLonToWorldMeters,
  pointInPolygonXZ,
  polygonToXZ,
  type XZ,
} from './osmProjection';
import { sampleGroundHeight, useTerrainReadyVersion } from './terrainHeight';

interface DuskAmbienceProps {
  data: CampusOsmData;
}

interface LampSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/**
 * Lightweight instanced campus streetlamps (strictly inside campusBoundary),
 * dynamically snapped to the real 22.4m sloped SRTM terrain from comsats_campus.glb.
 */
export function DuskAmbience({ data }: DuskAmbienceProps) {
  const terrainVersion = useTerrainReadyVersion();

  const lamps = useMemo(() => {
    void terrainVersion;
    const buildingPolys: XZ[][] = [];
    for (const b of data.buildings) {
      const poly = polygonToXZ(b.polygon);
      if (poly.length >= 3) buildingPolys.push(poly);
    }
    const boundary = polygonToXZ(data.campusBoundary);

    const lampList: LampSpec[] = [];
    const grid = new Set<string>();
    const MAX_LAMPS = 140;

    for (const r of data.roads) {
      if (lampList.length >= MAX_LAMPS) break;
      if (r.isIndoor || r.isSteps || r.highway === 'ladder' || r.highway === 'construction') {
        continue;
      }
      if (r.points.length < 2) continue;

      const pts = r.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
      const offsetDist = Math.max(2.1, r.width * 0.5 + 0.9);
      let accum = 8;

      for (let i = 0; i < pts.length - 1 && lampList.length < MAX_LAMPS; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 1.0) continue;

        const ux = dx / len;
        const uz = dz / len;
        const side = i % 2 === 0 ? 1 : -1;
        const nx = -uz * side;
        const nz = ux * side;

        let posAlong = 0;
        while (accum + (len - posAlong) >= 32 && lampList.length < MAX_LAMPS) {
          posAlong += 32 - accum;
          accum = 0;
          const lx = a[0] + ux * posAlong + nx * offsetDist;
          const lz = a[1] + uz * posAlong + nz * offsetDist;

          const gx = Math.round(lx / 26);
          const gz = Math.round(lz / 26);
          const key = `${gx}:${gz}`;
          if (grid.has(key)) continue;

          const [mgX, , mgZ] = campusMetadata.main_gate.position;
          if (Math.hypot(lx - mgX, lz - mgZ) < 15) continue;

          if (boundary.length >= 3 && !pointInPolygonXZ([lx, lz], boundary)) continue;

          let insideBldg = false;
          for (const poly of buildingPolys) {
            if (pointInPolygonXZ([lx, lz], poly)) {
              insideBldg = true;
              break;
            }
          }
          if (insideBldg) continue;

          grid.add(key);
          const ly = sampleGroundHeight(lx, lz, 0);
          lampList.push({ x: lx, y: ly, z: lz, yaw: Math.atan2(nx, nz) });
        }
        accum += len - posAlong;
      }
    }

    return lampList;
  }, [data, terrainVersion]);

  const poleRef = useRef<THREE.InstancedMesh>(null);
  const armRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const headMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const haloRef = useRef<THREE.InstancedMesh>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (poleRef.current && armRef.current && headRef.current && haloRef.current) {
      lamps.forEach((lp, i) => {
        dummy.position.set(lp.x, lp.y + 2.35, lp.z);
        dummy.rotation.set(0, lp.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(lp.x, lp.y + 4.66, lp.z);
        dummy.updateMatrix();
        armRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(lp.x, lp.y + 4.78, lp.z);
        dummy.updateMatrix();
        headRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(lp.x, lp.y + 0.08, lp.z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.updateMatrix();
        haloRef.current!.setMatrixAt(i, dummy.matrix);
      });
      poleRef.current.instanceMatrix.needsUpdate = true;
      armRef.current.instanceMatrix.needsUpdate = true;
      headRef.current.instanceMatrix.needsUpdate = true;
      haloRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [lamps]);

  useFrame(() => {
    const dusk = playerRigState.lighting.duskFactor;
    const active = dusk > 0.06;

    if (headMatRef.current) {
      headMatRef.current.emissiveIntensity = 0.08 + dusk * 2.2;
    }
    if (haloRef.current) {
      haloRef.current.visible = active;
    }
    if (haloMatRef.current) {
      haloMatRef.current.opacity = dusk * 0.16;
    }
  });

  if (lamps.length === 0) return null;

  return (
    <group name="dusk-ambience">
      <instancedMesh ref={poleRef} args={[undefined, undefined, lamps.length]} castShadow>
        <cylinderGeometry args={[0.06, 0.095, 4.7, 6]} />
        <meshStandardMaterial color="#272e36" roughness={0.55} metalness={0.68} />
      </instancedMesh>
      <instancedMesh ref={armRef} args={[undefined, undefined, lamps.length]}>
        <boxGeometry args={[0.14, 0.08, 0.55]} />
        <meshStandardMaterial color="#272e36" roughness={0.5} metalness={0.7} />
      </instancedMesh>
      <instancedMesh ref={headRef} args={[undefined, undefined, lamps.length]}>
        <cylinderGeometry args={[0.18, 0.12, 0.16, 8]} />
        <meshStandardMaterial
          ref={headMatRef}
          color="#f7edd5"
          emissive="#f5c26b"
          emissiveIntensity={0.08}
          roughness={0.25}
        />
      </instancedMesh>
      <instancedMesh ref={haloRef} args={[undefined, undefined, lamps.length]} visible={false}>
        <circleGeometry args={[3.2, 16]} />
        <meshBasicMaterial
          ref={haloMatRef}
          color="#f7d58b"
          transparent
          opacity={0}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </instancedMesh>
    </group>
  );
}
