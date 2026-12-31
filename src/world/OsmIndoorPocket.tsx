import { useEffect, useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { PORTAL_POCKET_Y } from '../data/campusConfig';
import type { CampusOsmData } from '../data/osmTypes';
import {
  buildOsmIndoorWorld,
  type BoxInstance,
  type ElevatorMarker,
  type FloorSlab,
} from './indoorGeometry';
import {
  latLonToWorldMeters,
  pointToSegmentProjection,
  polygonBoundsXZ,
  polygonCentroidXZ,
  polygonToXZ,
} from './osmProjection';

interface OsmIndoorPocketProps {
  data: CampusOsmData;
  buildingId: number;
  buildingName: string;
  onReady?: (payload: {
    spawnPos: [number, number, number];
    exitPos: [number, number, number];
    elevators: ElevatorMarker[];
  }) => void;
}

function makePocketSlabGeo(slab: FloorSlab, cx: number, cz: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const pts = slab.polygon;
  shape.moveTo(pts[0][0] - cx, -(pts[0][1] - cz));
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0] - cx, -(pts[i][1] - cz));
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: slab.thickness,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, slab.yTop - slab.thickness, 0);
  return geo;
}

function applyInstances(
  mesh: THREE.InstancedMesh | null,
  items: BoxInstance[],
  cx: number,
  cz: number
) {
  if (!mesh || items.length === 0) return;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x - cx, it.y, it.z - cz);
    dummy.rotation.set(0, it.yaw, 0);
    dummy.scale.set(it.sx, it.sy, it.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

/**
 * Hosts a building's exact multi-floor OSM indoor layout (rooms, corridors,
 * doorway cutouts, stairs, elevators, furniture, warm ceiling LED strips)
 * cleanly inside the isolated portal pocket at `PORTAL_POCKET_Y = -80` so
 * there is zero collision/z-fighting with the solid GLB exterior shell.
 */
export function OsmIndoorPocket({
  data,
  buildingId,
  buildingName,
  onReady,
}: OsmIndoorPocketProps) {
  const built = useMemo(
    () => buildOsmIndoorWorld(data, { filterBuildingId: buildingId }),
    [data, buildingId]
  );

  const layout = useMemo(() => {
    const bldg = data.buildings.find((b) => b.id === buildingId);
    const poly = bldg ? polygonToXZ(bldg.polygon) : [];
    const bounds =
      poly.length >= 3
        ? polygonBoundsXZ(poly)
        : { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cz = (bounds.minZ + bounds.maxZ) * 0.5;

    // Anchor spawn & exit inside ground-floor main entrance edge facing inward
    let exitLocalX = 0;
    let exitLocalZ = (bounds.maxZ - bounds.minZ) * 0.35;
    let spawnLocalX = 0;
    let spawnLocalZ = exitLocalZ - 1.5;

    if (poly.length >= 3) {
      const centroid = polygonCentroidXZ(poly);
      let bestEdgePt = [centroid[0], centroid[1]];
      const level0Doors = data.indoor.doors.filter(
        (d) => (d.kind === 'entrance' || d.kind === 'door') && (d.level ?? 0) === 0
      );

      let foundDoor = false;
      for (const door of level0Doors) {
        const dp = latLonToWorldMeters(door.lat, door.lon);
        for (let i = 0; i < poly.length; i++) {
          const proj = pointToSegmentProjection(dp, poly[i], poly[(i + 1) % poly.length]);
          if (proj.dist <= 2.4) {
            bestEdgePt = proj.closest;
            foundDoor = true;
            break;
          }
        }
        if (foundDoor) break;
      }

      if (!foundDoor && bldg?.entrancePoint) {
        const ep = latLonToWorldMeters(bldg.entrancePoint[0], bldg.entrancePoint[1]);
        let bestD = Infinity;
        for (let i = 0; i < poly.length; i++) {
          const proj = pointToSegmentProjection(ep, poly[i], poly[(i + 1) % poly.length]);
          if (proj.dist < bestD) {
            bestD = proj.dist;
            bestEdgePt = proj.closest;
          }
        }
      } else if (!foundDoor) {
        bestEdgePt = [poly[0][0], poly[0][1]];
      }

      let inX = centroid[0] - bestEdgePt[0];
      let inZ = centroid[1] - bestEdgePt[1];
      const len = Math.hypot(inX, inZ) || 1;
      inX /= len;
      inZ /= len;

      exitLocalX = bestEdgePt[0] + inX * 1.1 - cx;
      exitLocalZ = bestEdgePt[1] + inZ * 1.1 - cz;
      spawnLocalX = bestEdgePt[0] + inX * 2.8 - cx;
      spawnLocalZ = bestEdgePt[1] + inZ * 2.8 - cz;
    }

    const translatedElevators: ElevatorMarker[] = built.elevators.map((el) => ({
      ...el,
      x: el.x - cx,
      z: el.z - cz,
      minY: PORTAL_POCKET_Y + el.minY,
      maxY: PORTAL_POCKET_Y + el.maxY,
    }));

    const roomLabels = data.indoor.spaces
      .filter((s) => s.buildingId === buildingId && s.name && s.polygon.length >= 3)
      .slice(0, 18)
      .map((s) => {
        const c = polygonCentroidXZ(polygonToXZ(s.polygon));
        return {
          id: s.id,
          name: s.name as string,
          x: c[0] - cx,
          y: (s.level === 0 ? 0.06 : s.minHeight) + 2.1,
          z: c[1] - cz,
        };
      });

    const floorGeos = built.slabs.map((s) => makePocketSlabGeo(s, cx, cz));
    const roofGeos = built.roofs.map((s) => makePocketSlabGeo(s, cx, cz));

    return {
      cx,
      cz,
      floorGeos,
      roofGeos,
      roomLabels,
      spawnPos: [spawnLocalX, PORTAL_POCKET_Y + 1.15, spawnLocalZ] as [number, number, number],
      exitPos: [exitLocalX, PORTAL_POCKET_Y + 0.08, exitLocalZ] as [number, number, number],
      exitLocal: [exitLocalX, exitLocalZ] as [number, number],
      elevators: translatedElevators,
      bounds,
    };
  }, [data, buildingId, built]);

  useEffect(() => {
    onReady?.({
      spawnPos: layout.spawnPos,
      exitPos: layout.exitPos,
      elevators: layout.elevators,
    });
  }, [layout, onReady]);

  useEffect(() => {
    return () => {
      layout.floorGeos.forEach((g) => g.dispose());
      layout.roofGeos.forEach((g) => g.dispose());
    };
  }, [layout]);

  const desksRef = useRef<THREE.InstancedMesh>(null);
  const chairsRef = useRef<THREE.InstancedMesh>(null);
  const monitorsRef = useRef<THREE.InstancedMesh>(null);
  const boardsRef = useRef<THREE.InstancedMesh>(null);
  const lightsRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    applyInstances(desksRef.current, built.desks, layout.cx, layout.cz);
    applyInstances(chairsRef.current, built.chairs, layout.cx, layout.cz);
    applyInstances(monitorsRef.current, built.monitors, layout.cx, layout.cz);
    applyInstances(boardsRef.current, built.whiteboards, layout.cx, layout.cz);
    applyInstances(lightsRef.current, built.ceilingLights, layout.cx, layout.cz);
  }, [built, layout.cx, layout.cz]);

  const floorW = Math.max(24, layout.bounds.maxX - layout.bounds.minX + 16);
  const floorD = Math.max(24, layout.bounds.maxZ - layout.bounds.minZ + 16);

  return (
    <group name={`osm-indoor-pocket-${buildingId}`} position={[0, PORTAL_POCKET_Y, 0]}>
      {/* Warm architectural fill lights */}
      <ambientLight intensity={0.42} color="#fff7eb" />
      <pointLight position={[0, 3.6, 0]} intensity={26} distance={34} color="#fff6e0" />
      <pointLight position={[8, 3.6, -6]} intensity={22} distance={28} color="#e6f2ff" />
      <pointLight position={[-8, 3.6, 6]} intensity={22} distance={28} color="#fff3dc" />

      {/* Safety floor slab beneath building footprint */}
      <RigidBody type="fixed" colliders={false} friction={0.6}>
        <CuboidCollider args={[floorW * 0.5, 0.25, floorD * 0.5]} position={[0, -0.25, 0]} />
      </RigidBody>

      {/* Real multi-floor OSM slabs with Rapier trimesh colliders */}
      <RigidBody type="fixed" colliders="trimesh" friction={0.6}>
        {layout.floorGeos.map((geo, i) => (
          <mesh key={`fl-${i}`} geometry={geo} receiveShadow>
            <meshStandardMaterial color="#d8d1c5" roughness={0.74} />
          </mesh>
        ))}
        {layout.roofGeos.map((geo, i) => (
          <mesh key={`rf-${i}`} geometry={geo}>
            <meshStandardMaterial color="#ebe6dc" roughness={0.92} />
          </mesh>
        ))}
      </RigidBody>

      {/* Interior & exterior walls with real OSM doorway cutouts */}
      <RigidBody type="fixed" colliders={false} friction={0.4}>
        {built.walls.map((w, i) => (
          <group
            key={`w-${i}`}
            position={[w.cx - layout.cx, w.cy, w.cz - layout.cz]}
            rotation={[0, w.yaw, 0]}
          >
            <CuboidCollider args={[w.length * 0.5, w.height * 0.5, w.thickness * 0.5]} />
            <mesh castShadow receiveShadow>
              <boxGeometry args={[w.length, w.height, w.thickness]} />
              <meshStandardMaterial
                color={w.isExterior ? '#e2d8c7' : '#f0ece4'}
                roughness={0.86}
              />
            </mesh>
          </group>
        ))}
      </RigidBody>

      {/* Walkable multi-floor OSM stair ramps */}
      {built.stairs.map((st) => (
        <RigidBody
          key={`st-${st.id}`}
          type="fixed"
          colliders="cuboid"
          position={[st.cx - layout.cx, st.cy, st.cz - layout.cz]}
          rotation={[0, st.yaw, 0]}
        >
          <mesh rotation={[-st.pitch, 0, 0]} receiveShadow>
            <boxGeometry args={[st.width, 0.22, st.rampLen]} />
            <meshStandardMaterial color="#b9ae9c" roughness={0.8} />
          </mesh>
        </RigidBody>
      ))}

      {/* Elevator shaft beacons */}
      {layout.elevators.map((el) => (
        <mesh
          key={`el-${el.id}`}
          position={[el.x, (el.maxY - el.minY) * 0.5, el.z]}
        >
          <boxGeometry args={[1.6, el.maxY - el.minY, 1.6]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#0ea5e9"
            emissiveIntensity={0.45}
            transparent
            opacity={0.28}
          />
        </mesh>
      ))}

      {/* Instanced OSM furniture */}
      {built.desks.length > 0 && (
        <instancedMesh ref={desksRef} args={[undefined, undefined, built.desks.length]} castShadow receiveShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#a67c52" roughness={0.72} />
        </instancedMesh>
      )}
      {built.chairs.length > 0 && (
        <instancedMesh ref={chairsRef} args={[undefined, undefined, built.chairs.length]} castShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#334155" roughness={0.68} />
        </instancedMesh>
      )}
      {built.monitors.length > 0 && (
        <instancedMesh ref={monitorsRef} args={[undefined, undefined, built.monitors.length]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial
            color="#0f172a"
            emissive="#38bdf8"
            emissiveIntensity={0.55}
          />
        </instancedMesh>
      )}
      {built.whiteboards.length > 0 && (
        <instancedMesh ref={boardsRef} args={[undefined, undefined, built.whiteboards.length]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.28} />
        </instancedMesh>
      )}
      {built.ceilingLights.length > 0 && (
        <instancedMesh ref={lightsRef} args={[undefined, undefined, built.ceilingLights.length]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial
            color="#ffffff"
            emissive="#fef3c7"
            emissiveIntensity={1.55}
            toneMapped={false}
          />
        </instancedMesh>
      )}

      {/* Subtle room name badges */}
      {layout.roomLabels.map((lbl) => (
        <Html
          key={lbl.id}
          position={[lbl.x, lbl.y, lbl.z]}
          center
          distanceFactor={20}
          style={{ pointerEvents: 'none' }}
        >
          <div className="whitespace-nowrap rounded bg-slate-950/70 px-1.5 py-0.5 text-[10px] font-medium text-amber-100 ring-1 ring-white/15">
            {lbl.name}
          </div>
        </Html>
      ))}

      {/* Glowing Exit Portal back to sloped campus exterior */}
      <group position={[layout.exitLocal[0], 0.06, layout.exitLocal[1]]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.7, 1.05, 28]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#0ea5e9"
            emissiveIntensity={1.65}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
        <Html position={[0, 1.85, 0]} center distanceFactor={16} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-lg border border-sky-400/50 bg-slate-950/80 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
            Exit {buildingName} [E]
          </div>
        </Html>
      </group>
    </group>
  );
}
