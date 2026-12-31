import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import {
  hash01,
  latLonToWorldMeters,
  parseBuildingHeight,
  pointInPolygonXZ,
  polygonSignedAreaXZ,
  polygonToXZ,
  type XZ,
} from './osmProjection';

interface DuskAmbienceProps {
  data: CampusOsmData;
}

interface WindowSpec {
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  color: string;
}

interface LampSpec {
  x: number;
  z: number;
  yaw: number;
}

const SKIP_WINDOW_TYPES = new Set([
  'shed',
  'garages',
  'parking',
  'greenhouse',
  'cabin',
  'carport',
]);

const WARM_WINDOW_COLORS = ['#ffe4a3', '#ffd27d', '#fff3c4', '#fde68a', '#bae6fd'];

export function DuskAmbience({ data }: DuskAmbienceProps) {
  const { windows, lamps } = useMemo(() => {
    const winList: WindowSpec[] = [];
    const buildingPolys: XZ[][] = [];

    for (const b of data.buildings) {
      const poly = polygonToXZ(b.polygon);
      if (poly.length < 3) continue;
      buildingPolys.push(poly);

      if (b.selfIndoorRoom) continue;
      if (SKIP_WINDOW_TYPES.has((b.buildingType || '').toLowerCase())) continue;

      const hay = `${b.name || ''} ${b.buildingType}`.toLowerCase();
      if (
        hay.includes('parking') ||
        hay.includes('shed') ||
        hay.includes('wash') ||
        hay.includes('power house')
      ) {
        continue;
      }

      const height = parseBuildingHeight(b);
      if (height < 4.5) continue;

      const floorCount = Math.max(1, Math.min(5, Math.floor((height - 0.8) / 3.2)));
      // In XZ plane where +Y is up, signedArea < 0 => CCW in screen (x, -z)
      const areaSign = polygonSignedAreaXZ(poly) >= 0 ? 1 : -1;

      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const c = poly[(i + 1) % poly.length];
        const dx = c[0] - a[0];
        const dz = c[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 4.2) continue;

        const ux = dx / len;
        const uz = dz / len;
        // Outward normal in XZ plane
        const nx = uz * areaSign;
        const nz = -ux * areaSign;
        const yaw = -Math.atan2(dz, dx);

        const cols = Math.max(1, Math.min(8, Math.floor((len - 1.6) / 3.6)));
        for (let f = 0; f < floorCount; f++) {
          const wy = f === 0 ? 1.85 : 1.7 + f * 3.15;
          if (wy + 0.85 > height) continue;

          for (let col = 0; col < cols; col++) {
            const seed = b.id * 31 + i * 17 + f * 13 + col * 7;
            // Leave ~32% of windows dark for realistic dusk facade variation
            if (hash01(seed) < 0.32) continue;

            const t = (col + 0.5) / cols;
            const along = 0.8 + t * (len - 1.6);
            // Offset outward (0.14m for hollow walls, 0.08m for solid shells) to avoid z-fighting
            const offset = b.hasOsmIndoor ? 0.16 : 0.08;
            const wx = a[0] + ux * along + nx * offset;
            const wz = a[1] + uz * along + nz * offset;
            const paletteIdx = Math.floor(hash01(seed + 5) * WARM_WINDOW_COLORS.length);

            winList.push({
              x: wx,
              y: wy,
              z: wz,
              yaw,
              w: 1.55,
              h: 1.15,
              color: WARM_WINDOW_COLORS[paletteIdx],
            });
          }
        }
      }
    }

    // Place lightweight campus streetlamps along roads & footways (deduped on 26m grid)
    const lampList: LampSpec[] = [];
    const grid = new Set<string>();
    const MAX_LAMPS = 150;

    for (const r of data.roads) {
      if (lampList.length >= MAX_LAMPS) break;
      if (r.isIndoor || r.isSteps || r.highway === 'ladder' || r.highway === 'construction') {
        continue;
      }
      if (r.highway === 'secondary' || r.highway === 'secondary_link') continue;
      if (r.points.length < 2) continue;

      const pts = r.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
      const offsetDist = Math.max(2.0, r.width * 0.5 + 0.9);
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

          // Keep lamps outside building footprints
          let insideBldg = false;
          for (const poly of buildingPolys) {
            if (pointInPolygonXZ([lx, lz], poly)) {
              insideBldg = true;
              break;
            }
          }
          if (insideBldg) continue;

          grid.add(key);
          lampList.push({ x: lx, z: lz, yaw: Math.atan2(nx, nz) });
        }
        accum += len - posAlong;
      }
    }

    return { windows: winList, lamps: lampList };
  }, [data]);

  const windowsRef = useRef<THREE.InstancedMesh>(null);
  const windowMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const headMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const haloRef = useRef<THREE.InstancedMesh>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    if (windowsRef.current) {
      windows.forEach((win, i) => {
        dummy.position.set(win.x, win.y, win.z);
        dummy.rotation.set(0, win.yaw, 0);
        dummy.scale.set(win.w, win.h, 1);
        dummy.updateMatrix();
        windowsRef.current!.setMatrixAt(i, dummy.matrix);
        color.set(win.color);
        windowsRef.current!.setColorAt(i, color);
      });
      windowsRef.current.instanceMatrix.needsUpdate = true;
      if (windowsRef.current.instanceColor) {
        windowsRef.current.instanceColor.needsUpdate = true;
      }
    }

    if (poleRef.current && headRef.current && haloRef.current) {
      lamps.forEach((lp, i) => {
        // Pole
        dummy.position.set(lp.x, 2.35, lp.z);
        dummy.rotation.set(0, lp.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleRef.current!.setMatrixAt(i, dummy.matrix);

        // Lamp head bulb
        dummy.position.set(lp.x, 4.75, lp.z);
        dummy.updateMatrix();
        headRef.current!.setMatrixAt(i, dummy.matrix);

        // Soft warm ground glow pool disc
        dummy.position.set(lp.x, 0.08, lp.z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.updateMatrix();
        haloRef.current!.setMatrixAt(i, dummy.matrix);
      });
      poleRef.current.instanceMatrix.needsUpdate = true;
      headRef.current.instanceMatrix.needsUpdate = true;
      haloRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [windows, lamps]);

  useFrame(() => {
    const dusk = playerRigState.lighting.duskFactor;
    const active = dusk > 0.06;

    if (windowsRef.current) {
      windowsRef.current.visible = active;
    }
    if (windowMatRef.current) {
      windowMatRef.current.emissiveIntensity = dusk * 1.55;
      windowMatRef.current.opacity = Math.min(0.92, dusk * 1.1);
    }
    if (headMatRef.current) {
      headMatRef.current.emissiveIntensity = 0.1 + dusk * 2.5;
    }
    if (haloRef.current) {
      haloRef.current.visible = active;
    }
    if (haloMatRef.current) {
      haloMatRef.current.opacity = dusk * 0.22;
    }
  });

  return (
    <group name="dusk-ambience">
      {/* Lightweight instanced glowing building windows (zero dynamic point lights) */}
      {windows.length > 0 && (
        <instancedMesh
          ref={windowsRef}
          args={[undefined, undefined, windows.length]}
          visible={false}
        >
          <boxGeometry args={[1, 1, 0.05]} />
          <meshStandardMaterial
            ref={windowMatRef}
            color="#fff8dc"
            emissive="#fbbf24"
            emissiveIntensity={0}
            roughness={0.25}
            transparent
            opacity={0}
          />
        </instancedMesh>
      )}

      {/* Lightweight instanced campus streetlamps */}
      {lamps.length > 0 && (
        <>
          <instancedMesh
            ref={poleRef}
            args={[undefined, undefined, lamps.length]}
            castShadow
          >
            <cylinderGeometry args={[0.065, 0.095, 4.7, 6]} />
            <meshStandardMaterial color="#334155" roughness={0.6} metalness={0.65} />
          </instancedMesh>
          <instancedMesh ref={headRef} args={[undefined, undefined, lamps.length]}>
            <sphereGeometry args={[0.2, 8, 8]} />
            <meshStandardMaterial
              ref={headMatRef}
              color="#fef3c7"
              emissive="#fbbf24"
              emissiveIntensity={0.1}
              roughness={0.2}
            />
          </instancedMesh>
          <instancedMesh
            ref={haloRef}
            args={[undefined, undefined, lamps.length]}
            visible={false}
          >
            <circleGeometry args={[3.4, 14]} />
            <meshBasicMaterial
              ref={haloMatRef}
              color="#fde68a"
              transparent
              opacity={0}
              depthWrite={false}
            />
          </instancedMesh>
        </>
      )}
    </group>
  );
}
