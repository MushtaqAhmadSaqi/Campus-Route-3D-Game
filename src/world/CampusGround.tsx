import { useEffect, useMemo } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData, OsmArea, OsmRoad } from '../data/osmTypes';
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
  let offset = 0;

  for (const g of nonIndexed) {
    const pos = g.getAttribute('position');
    if (!pos) continue;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const norm = g.getAttribute('normal');
    positions.set(pos.array as Float32Array, offset * 3);
    if (norm) normals.set(norm.array as Float32Array, offset * 3);
    offset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return merged;
}

function buildFlatPolygonGeometry(area: OsmArea, y: number): THREE.BufferGeometry | null {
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
  return geo;
}

function buildRoadRibbonGeometry(road: OsmRoad, y: number): THREE.BufferGeometry | null {
  const pts = road.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
  if (pts.length < 2) return null;
  const halfW = Math.max(0.7, road.width * 0.5);

  const verts: number[] = [];
  const norms: number[] = [];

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

    // Two triangles facing +Y
    verts.push(
      a1x, y, a1z,
      b1x, y, b1z,
      b2x, y, b2z,
      a1x, y, a1z,
      b2x, y, b2z,
      a2x, y, a2z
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
  const geometries = useMemo(() => {
    const parks: THREE.BufferGeometry[] = [];
    const pitches: THREE.BufferGeometry[] = [];
    const parking: THREE.BufferGeometry[] = [];
    const playgrounds: THREE.BufferGeometry[] = [];

    for (const area of data.areas) {
      if (area.kind === 'park' || area.kind === 'garden') {
        const g = buildFlatPolygonGeometry(area, 0.02);
        if (g) parks.push(g);
      } else if (area.kind === 'pitch') {
        const g = buildFlatPolygonGeometry(area, 0.025);
        if (g) pitches.push(g);
      } else if (area.kind === 'parking') {
        const g = buildFlatPolygonGeometry(area, 0.022);
        if (g) parking.push(g);
      } else if (area.kind === 'playground') {
        const g = buildFlatPolygonGeometry(area, 0.023);
        if (g) playgrounds.push(g);
      }
    }

    const majorRoads: THREE.BufferGeometry[] = [];
    const minorRoads: THREE.BufferGeometry[] = [];
    const footways: THREE.BufferGeometry[] = [];
    const outdoorSteps: THREE.BufferGeometry[] = [];

    for (const road of data.roads) {
      if (road.isSteps) {
        const g = buildRoadRibbonGeometry(road, 0.07);
        if (g) outdoorSteps.push(g);
      } else if (['primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary'].includes(road.highway)) {
        const g = buildRoadRibbonGeometry(road, 0.045);
        if (g) majorRoads.push(g);
      } else if (['footway', 'path', 'pedestrian', 'cycleway'].includes(road.highway)) {
        const g = buildRoadRibbonGeometry(road, 0.055);
        if (g) footways.push(g);
      } else {
        const g = buildRoadRibbonGeometry(road, 0.04);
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
      {/* Infinite-feeling flat Rapier ground collider with top surface exact at y = 0 */}
      <RigidBody type="fixed" colliders={false} friction={0.8}>
        <CuboidCollider args={[800, 0.5, 800]} position={[0, -0.5, 0]} />
      </RigidBody>

      {/* Base campus terrain */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[1600, 1600]} />
        <meshStandardMaterial color="#587049" roughness={0.96} metalness={0.02} />
      </mesh>

      {geometries.parks && (
        <mesh geometry={geometries.parks} receiveShadow>
          <meshStandardMaterial color="#4b7f44" roughness={0.95} />
        </mesh>
      )}
      {geometries.pitches && (
        <mesh geometry={geometries.pitches} receiveShadow>
          <meshStandardMaterial color="#3c7e42" roughness={0.9} />
        </mesh>
      )}
      {geometries.playgrounds && (
        <mesh geometry={geometries.playgrounds} receiveShadow>
          <meshStandardMaterial color="#ab9570" roughness={0.95} />
        </mesh>
      )}
      {geometries.parking && (
        <mesh geometry={geometries.parking} receiveShadow>
          <meshStandardMaterial color="#4c5159" roughness={0.9} />
        </mesh>
      )}
      {geometries.minorRoads && (
        <mesh geometry={geometries.minorRoads} receiveShadow>
          <meshStandardMaterial color="#454a52" roughness={0.88} />
        </mesh>
      )}
      {geometries.majorRoads && (
        <mesh geometry={geometries.majorRoads} receiveShadow>
          <meshStandardMaterial color="#32373e" roughness={0.86} />
        </mesh>
      )}
      {geometries.footways && (
        <mesh geometry={geometries.footways} receiveShadow>
          <meshStandardMaterial color="#aba396" roughness={0.92} />
        </mesh>
      )}
      {geometries.outdoorSteps && (
        <mesh geometry={geometries.outdoorSteps} receiveShadow>
          <meshStandardMaterial color="#c4bdb2" roughness={0.88} />
        </mesh>
      )}
    </group>
  );
}
