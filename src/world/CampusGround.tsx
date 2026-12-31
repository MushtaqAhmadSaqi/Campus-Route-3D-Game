import { useEffect, useMemo } from 'react';
import { useLoader } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import campusBounds from '../data/campusBounds.json';
import type { CampusOsmData, OsmRoad } from '../data/osmTypes';
import { latLonToWorldMeters, polygonToXZ } from './osmProjection';

interface CampusGroundProps {
  data: CampusOsmData;
}

function mergeGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    const pos = g.getAttribute('position');
    if (pos) totalVerts += pos.count;
  }
  if (totalVerts === 0) return null;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  let offset = 0;

  for (const g of nonIndexed) {
    const pos = g.getAttribute('position');
    if (!pos) continue;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const norm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    positions.set(pos.array as Float32Array, offset * 3);
    if (norm) normals.set(norm.array as Float32Array, offset * 3);
    if (uv) uvs.set(uv.array as Float32Array, offset * 2);
    offset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

function buildCurbStripsForRoad(road: OsmRoad): THREE.BufferGeometry[] {
  const pts = road.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
  if (pts.length < 2) return [];
  const halfW = Math.max(2.0, road.width * 0.5);
  const curbH = 0.08;
  const curbW = 0.16;
  const geos: THREE.BufferGeometry[] = [];

  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.8) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const rotY = -Math.atan2(dz, dx);
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;

    for (const side of [-1, 1]) {
      const box = new THREE.BoxGeometry(len, curbH, curbW);
      box.rotateY(rotY);
      box.translate(mx + nx * halfW * side, curbH * 0.5, mz + nz * halfW * side);
      geos.push(box);
    }
  }
  return geos;
}

function buildSubtleWalkwayRibbon(road: OsmRoad, y: number): THREE.BufferGeometry | null {
  const pts = road.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
  if (pts.length < 2) return null;
  const halfW = Math.max(0.65, road.width * 0.46);
  const verts: number[] = [];
  const norms: number[] = [];

  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.1) continue;
    const nx = (-dz / len) * halfW;
    const nz = (dx / len) * halfW;
    verts.push(
      ax + nx, y, az + nz,
      bx + nx, y, bz + nz,
      bx - nx, y, bz - nz,
      ax + nx, y, az + nz,
      bx - nx, y, bz - nz,
      ax - nx, y, az - nz
    );
    for (let k = 0; k < 6; k++) norms.push(0, 1, 0);
  }
  if (verts.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  return geo;
}

export function CampusGround({ data }: CampusGroundProps) {
  const rawSatelliteTex = useLoader(THREE.TextureLoader, '/textures/comsats-satellite.jpg');

  const satelliteTex = useMemo(() => {
    const tex = rawSatelliteTex.clone();
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }, [rawSatelliteTex]);

  useEffect(() => {
    return () => {
      satelliteTex.dispose();
    };
  }, [satelliteTex]);

  const { campusGeo, curbGeo, walkwayOverlayGeo, stepsOverlayGeo } = useMemo(() => {
    const boundaryPts = polygonToXZ(data.campusBoundary);
    const shape = new THREE.Shape();
    shape.moveTo(boundaryPts[0][0], -boundaryPts[0][1]);
    for (let i = 1; i < boundaryPts.length; i++) {
      shape.lineTo(boundaryPts[i][0], -boundaryPts[i][1]);
    }
    shape.closePath();

    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);

    // Exact 1:1 Web Mercator world-metric UV projection matching campusBounds.json
    const wb = campusBounds.worldBounds;
    const spanX = wb.maxX - wb.minX;
    const spanZ = wb.maxZ - wb.minZ;
    const pos = geo.getAttribute('position');
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      uv[i * 2] = (vx - wb.minX) / spanX;
      uv[i * 2 + 1] = 1 - (vz - wb.minZ) / spanZ;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeVertexNormals();

    // Subtle 3D curb edges along vehicular campus roads & faint translucent walkways
    const curbParts: THREE.BufferGeometry[] = [];
    const walkwayParts: THREE.BufferGeometry[] = [];
    const stepParts: THREE.BufferGeometry[] = [];

    for (const road of data.roads) {
      if (road.isSteps) {
        const g = buildSubtleWalkwayRibbon(road, 0.03);
        if (g) stepParts.push(g);
      } else if (
        ['service', 'tertiary', 'residential', 'unclassified', 'primary', 'secondary'].includes(
          road.highway
        )
      ) {
        curbParts.push(...buildCurbStripsForRoad(road));
      } else if (['footway', 'pedestrian', 'cycleway'].includes(road.highway)) {
        const g = buildSubtleWalkwayRibbon(road, 0.015);
        if (g) walkwayParts.push(g);
      }
    }

    return {
      campusGeo: geo,
      curbGeo: mergeGeometriesSimple(curbParts),
      walkwayOverlayGeo: mergeGeometriesSimple(walkwayParts),
      stepsOverlayGeo: mergeGeometriesSimple(stepParts),
    };
  }, [data]);

  useEffect(() => {
    return () => {
      campusGeo.dispose();
      curbGeo?.dispose();
      walkwayOverlayGeo?.dispose();
      stepsOverlayGeo?.dispose();
    };
  }, [campusGeo, curbGeo, walkwayOverlayGeo, stepsOverlayGeo]);

  return (
    <group name="campus-ground">
      {/* Flat Rapier ground collider with top surface exact at y = 0 */}
      <RigidBody type="fixed" colliders={false} friction={0.8}>
        <CuboidCollider args={[900, 0.5, 900]} position={[0, -0.5, 0]} />
      </RigidBody>

      {/* Real Esri World Imagery zoom-18 satellite ground masked strictly to COMSATS polygon */}
      <mesh geometry={campusGeo} receiveShadow>
        <meshStandardMaterial
          map={satelliteTex}
          color="#d8d6d0"
          roughness={0.94}
          metalness={0.02}
        />
      </mesh>

      {/* Subtle 3D concrete road curbs for tactile depth without obscuring satellite markings */}
      {curbGeo && (
        <mesh geometry={curbGeo} receiveShadow castShadow>
          <meshStandardMaterial color="#b4afa6" roughness={0.88} />
        </mesh>
      )}

      {/* Faint translucent stone trim hint along footpaths (zero z-fighting) */}
      {walkwayOverlayGeo && (
        <mesh geometry={walkwayOverlayGeo} receiveShadow>
          <meshStandardMaterial
            color="#cfc7ba"
            transparent
            opacity={0.14}
            roughness={0.92}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-2}
          />
        </mesh>
      )}

      {stepsOverlayGeo && (
        <mesh geometry={stepsOverlayGeo} receiveShadow>
          <meshStandardMaterial
            color="#d8d1c5"
            transparent
            opacity={0.5}
            roughness={0.88}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      )}
    </group>
  );
}
