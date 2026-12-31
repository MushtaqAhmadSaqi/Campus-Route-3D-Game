import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { CampusOsmData } from '../data/osmTypes';
import {
  pointInPolygonXZ,
  pointToSegmentProjection,
  polygonToXZ,
} from './osmProjection';

interface SurroundingTerrainProps {
  data: CampusOsmData;
}

function buildMargallaRidgeGeometry(
  zBase: number,
  width: number,
  depth: number,
  peakHeight: number,
  seedOffset: number
): THREE.BufferGeometry {
  const segX = 96;
  const segZ = 8;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const zLocal = pos.getZ(i); // -depth/2 .. +depth/2
    const ridgeT = 1 - Math.abs(zLocal) / (depth * 0.5);
    const envelope = Math.pow(Math.max(0, ridgeT), 1.35);
    const wave =
      0.52 +
      0.24 * Math.sin(x * 0.0042 + seedOffset) +
      0.16 * Math.cos(x * 0.0091 - seedOffset * 1.7) +
      0.09 * Math.sin(x * 0.019 + seedOffset * 0.6) +
      0.05 * Math.cos(x * 0.037 + zLocal * 0.015);
    const y = Math.max(-2, envelope * wave * peakHeight - 2);
    pos.setY(i, y);
    pos.setZ(i, zBase + zLocal);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Clean rolling green Islamabad valley terrain outside the COMSATS campus wall
 * (zero floating off-campus buildings/roads) with a subtle Margalla Hills
 * silhouette across the northern horizon.
 */
export function SurroundingTerrain({ data }: SurroundingTerrainProps) {
  const { valleyGeo, nearRidgeGeo, farRidgeGeo } = useMemo(() => {
    const boundary = polygonToXZ(data.campusBoundary);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of boundary) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    const size = 2500;
    const segs = 120;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + cx;
      const wz = pos.getZ(i) + cz;
      pos.setX(i, wx);
      pos.setZ(i, wz);

      // Fast outside distance approximation
      const inBbox =
        wx >= minX - 2 && wx <= maxX + 2 && wz >= minZ - 2 && wz <= maxZ + 2;
      const inside = inBbox && pointInPolygonXZ([wx, wz], boundary);

      if (inside) {
        // Tuck cleanly underneath the real Esri satellite ground mesh at y=0
        pos.setY(i, -0.78);
        col.set('#3e4e35');
      } else {
        let edgeDist = 999;
        if (wx >= minX - 180 && wx <= maxX + 180 && wz >= minZ - 180 && wz <= maxZ + 180) {
          for (let e = 0; e < boundary.length; e++) {
            const d = pointToSegmentProjection(
              [wx, wz],
              boundary[e],
              boundary[(e + 1) % boundary.length]
            ).dist;
            if (d < edgeDist) edgeDist = d;
          }
        } else {
          const dx = Math.max(minX - wx, 0, wx - maxX);
          const dz = Math.max(minZ - wz, 0, wz - maxZ);
          edgeDist = Math.hypot(dx, dz);
        }

        // Smooth ramp from wall edge into gentle rolling Islamabad hills
        const ramp = Math.min(1, Math.max(0, (edgeDist - 12) / 110));
        const smoothRamp = ramp * ramp * (3 - 2 * ramp);
        const hWave =
          (Math.sin(wx * 0.0085) * Math.cos(wz * 0.0072) * 0.55 +
            Math.sin((wx + wz) * 0.016) * 0.25 +
            Math.cos(wx * 0.029 - wz * 0.021) * 0.2 +
            0.35) *
          18;
        const northLift = wz < minZ ? Math.min(28, (minZ - wz) * 0.022) : 0;
        const y = -0.06 + smoothRamp * Math.max(0, hWave) + smoothRamp * northLift;
        pos.setY(i, y);

        // Realistic muted olive/sage/meadow Islamabad valley coloration
        const shade =
          0.5 +
          0.3 * Math.sin(wx * 0.013 + wz * 0.011) +
          0.2 * Math.cos(wx * 0.031 - wz * 0.024);
        const hTint = Math.min(1, Math.max(0, y / 28));
        col.setRGB(
          0.28 + shade * 0.09 + hTint * 0.07,
          0.37 + shade * 0.1 + hTint * 0.04,
          0.24 + shade * 0.05 + hTint * 0.03
        );
      }

      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    // Northern horizon Margalla Hills silhouettes (-Z is North)
    const nearRidge = buildMargallaRidgeGeometry(-680, 2600, 320, 118, 0.8);
    const farRidge = buildMargallaRidgeGeometry(-980, 3100, 420, 195, 2.7);

    return { valleyGeo: geo, nearRidgeGeo: nearRidge, farRidgeGeo: farRidge };
  }, [data]);

  useEffect(() => {
    return () => {
      valleyGeo.dispose();
      nearRidgeGeo.dispose();
      farRidgeGeo.dispose();
    };
  }, [valleyGeo, nearRidgeGeo, farRidgeGeo]);

  return (
    <group name="surrounding-islamabad-terrain">
      <mesh geometry={valleyGeo} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.97} metalness={0.0} />
      </mesh>
      <mesh geometry={nearRidgeGeo}>
        <meshStandardMaterial color="#4e635a" roughness={0.98} metalness={0.0} />
      </mesh>
      <mesh geometry={farRidgeGeo}>
        <meshStandardMaterial color="#677e84" roughness={0.98} metalness={0.0} />
      </mesh>
    </group>
  );
}
