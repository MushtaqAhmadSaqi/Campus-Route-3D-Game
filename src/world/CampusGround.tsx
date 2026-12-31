import { useEffect, useMemo } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData, OsmArea, OsmRoad } from '../data/osmTypes';
import { latLonToWorldMeters, polygonToXZ } from './osmProjection';
import {
  getAsphaltRoadTexture,
  getGrassTexture,
  getParkingTexture,
  getWalkwayTileTexture,
} from './ProceduralTextures';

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

function buildFlatPolygonGeometry(
  area: OsmArea,
  y: number,
  uvScale = 12
): THREE.BufferGeometry | null {
  const pts = polygonToXZ(area.polygon);
  if (pts.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], -pts[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);

  // Planar metric UVs
  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / uvScale;
    uv[i * 2 + 1] = pos.getZ(i) / uvScale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function buildRoadRibbonGeometry(
  road: OsmRoad,
  y: number,
  vRepeatMeters = 10
): THREE.BufferGeometry | null {
  const pts = road.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
  if (pts.length < 2) return null;
  const halfW = Math.max(0.7, road.width * 0.5);

  const verts: number[] = [];
  const norms: number[] = [];
  const uvs: number[] = [];
  let accumLen = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = (-dz / len) * halfW;
    const nz = (dx / len) * halfW;

    const a1x = ax + nx;
    const a1z = az + nz;
    const a2x = ax - nx;
    const a2z = az - nz;
    const b1x = bx + nx;
    const b1z = bz + nz;
    const b2x = bx - nx;
    const b2z = bz - nz;

    const v0 = accumLen / vRepeatMeters;
    const v1 = (accumLen + len) / vRepeatMeters;
    accumLen += len;

    // Two triangles facing +Y
    verts.push(
      a1x, y, a1z,
      b1x, y, b1z,
      b2x, y, b2z,
      a1x, y, a1z,
      b2x, y, b2z,
      a2x, y, a2z
    );
    uvs.push(
      0, v0,
      0, v1,
      1, v1,
      0, v0,
      1, v1,
      1, v0
    );
    for (let k = 0; k < 6; k++) norms.push(0, 1, 0);
  }

  if (verts.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

export function CampusGround({ data }: CampusGroundProps) {
  const { terrainGrassTex, grassTex, asphaltTex, walkwayTex, parkingTex } = useMemo(() => {
    const baseGrass = getGrassTexture();
    const tiledTerrainGrass = baseGrass.clone();
    tiledTerrainGrass.wrapS = THREE.RepeatWrapping;
    tiledTerrainGrass.wrapT = THREE.RepeatWrapping;
    tiledTerrainGrass.repeat.set(95, 95);
    tiledTerrainGrass.needsUpdate = true;

    return {
      terrainGrassTex: tiledTerrainGrass,
      grassTex: baseGrass,
      asphaltTex: getAsphaltRoadTexture(),
      walkwayTex: getWalkwayTileTexture(),
      parkingTex: getParkingTexture(),
    };
  }, []);

  useEffect(() => {
    return () => {
      terrainGrassTex.dispose();
    };
  }, [terrainGrassTex]);

  const geometries = useMemo(() => {
    const parks: THREE.BufferGeometry[] = [];
    const pitches: THREE.BufferGeometry[] = [];
    const parking: THREE.BufferGeometry[] = [];
    const playgrounds: THREE.BufferGeometry[] = [];

    for (const area of data.areas) {
      if (area.kind === 'park' || area.kind === 'garden') {
        const g = buildFlatPolygonGeometry(area, 0.02, 10);
        if (g) parks.push(g);
      } else if (area.kind === 'pitch') {
        const g = buildFlatPolygonGeometry(area, 0.025, 10);
        if (g) pitches.push(g);
      } else if (area.kind === 'parking') {
        const g = buildFlatPolygonGeometry(area, 0.022, 8);
        if (g) parking.push(g);
      } else if (area.kind === 'playground') {
        const g = buildFlatPolygonGeometry(area, 0.023, 8);
        if (g) playgrounds.push(g);
      }
    }

    const majorRoads: THREE.BufferGeometry[] = [];
    const minorRoads: THREE.BufferGeometry[] = [];
    const footways: THREE.BufferGeometry[] = [];
    const outdoorSteps: THREE.BufferGeometry[] = [];

    for (const road of data.roads) {
      if (road.isSteps) {
        const g = buildRoadRibbonGeometry(road, 0.07, 4);
        if (g) outdoorSteps.push(g);
      } else if (['primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary'].includes(road.highway)) {
        const g = buildRoadRibbonGeometry(road, 0.045, 12);
        if (g) majorRoads.push(g);
      } else if (['footway', 'path', 'pedestrian', 'cycleway'].includes(road.highway)) {
        const g = buildRoadRibbonGeometry(road, 0.055, 5);
        if (g) footways.push(g);
      } else {
        const g = buildRoadRibbonGeometry(road, 0.04, 10);
        if (g) minorRoads.push(g);
      }
    }

    return {
      parks: mergeGeometriesSimple(parks),
      pitches: mergeGeometriesSimple(pitches),
      parking: mergeGeometriesSimple(parking),
      playgrounds: mergeGeometriesSimple(playgrounds),
      majorRoads: mergeGeometriesSimple(majorRoads),
      minorRoads: mergeGeometriesSimple(minorRoads),
      footways: mergeGeometriesSimple(footways),
      outdoorSteps: mergeGeometriesSimple(outdoorSteps),
    };
  }, [data]);

  useEffect(() => {
    return () => {
      Object.values(geometries).forEach((g) => g?.dispose());
    };
  }, [geometries]);

  return (
    <group name="campus-ground">
      {/* Flat Rapier ground collider with top surface exact at y = 0 */}
      <RigidBody type="fixed" colliders={false} friction={0.8}>
        <CuboidCollider args={[800, 0.5, 800]} position={[0, -0.5, 0]} />
      </RigidBody>

      {/* Textured base campus terrain */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[1600, 1600]} />
        <meshStandardMaterial map={terrainGrassTex} color="#a4bd91" roughness={0.96} metalness={0.02} />
      </mesh>

      {geometries.parks && (
        <mesh geometry={geometries.parks} receiveShadow>
          <meshStandardMaterial map={grassTex} color="#9bc987" roughness={0.95} />
        </mesh>
      )}
      {geometries.pitches && (
        <mesh geometry={geometries.pitches} receiveShadow>
          <meshStandardMaterial map={grassTex} color="#7ed188" roughness={0.9} />
        </mesh>
      )}
      {geometries.playgrounds && (
        <mesh geometry={geometries.playgrounds} receiveShadow>
          <meshStandardMaterial map={walkwayTex} color="#ccb48f" roughness={0.94} />
        </mesh>
      )}
      {geometries.parking && (
        <mesh geometry={geometries.parking} receiveShadow>
          <meshStandardMaterial map={parkingTex} color="#a1a8b3" roughness={0.9} />
        </mesh>
      )}
      {geometries.minorRoads && (
        <mesh geometry={geometries.minorRoads} receiveShadow>
          <meshStandardMaterial map={asphaltTex} color="#b2b8c2" roughness={0.88} />
        </mesh>
      )}
      {geometries.majorRoads && (
        <mesh geometry={geometries.majorRoads} receiveShadow>
          <meshStandardMaterial map={asphaltTex} color="#949ba6" roughness={0.86} />
        </mesh>
      )}
      {geometries.footways && (
        <mesh geometry={geometries.footways} receiveShadow>
          <meshStandardMaterial map={walkwayTex} color="#dfd5c7" roughness={0.9} />
        </mesh>
      )}
      {geometries.outdoorSteps && (
        <mesh geometry={geometries.outdoorSteps} receiveShadow>
          <meshStandardMaterial map={walkwayTex} color="#ebe5dc" roughness={0.88} />
        </mesh>
      )}
    </group>
  );
}
