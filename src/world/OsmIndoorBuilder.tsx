import { useEffect, useMemo, useRef } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData } from '../data/osmTypes';
import {
  buildOsmIndoorWorld,
  type BoxInstance,
  type ElevatorMarker,
  type FloorSlab,
  type IndoorVolume,
  type StairRamp,
} from './indoorGeometry';
import { pointInPolygonXZ, polygonBoundsXZ, type XZ } from './osmProjection';

interface OsmIndoorBuilderProps {
  data: CampusOsmData;
  onVolumesReady?: (volumes: IndoorVolume[]) => void;
  onElevatorsReady?: (elevators: ElevatorMarker[]) => void;
}

function makeSlabGeometry(slab: FloorSlab, holes: XZ[][]): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const pts = slab.polygon;
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], -pts[i][1]);
  }
  shape.closePath();

  for (const h of holes) {
    if (h.length < 3) continue;
    const path = new THREE.Path();
    path.moveTo(h[0][0], -h[0][1]);
    for (let i = 1; i < h.length; i++) {
      path.lineTo(h[i][0], -h[i][1]);
    }
    path.closePath();
    shape.holes.push(path);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: slab.thickness,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, slab.yTop - slab.thickness, 0);
  return geo;
}

function stairWellRect(stair: StairRamp): XZ[] {
  const pad = 1.4;
  const minX = Math.min(stair.start[0], stair.end[0]) - pad;
  const maxX = Math.max(stair.start[0], stair.end[0]) + pad;
  const minZ = Math.min(stair.start[2], stair.end[2]) - pad;
  const maxZ = Math.max(stair.start[2], stair.end[2]) + pad;
  return [
    [minX, minZ],
    [maxX, minZ],
    [maxX, maxZ],
    [minX, maxZ],
  ];
}

function applyBoxInstances(mesh: THREE.InstancedMesh | null, items: BoxInstance[]) {
  if (!mesh || items.length === 0) return;
  const dummy = new THREE.Object3D();
  items.forEach((it, i) => {
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(0, it.yaw, 0);
    dummy.scale.set(it.sx, it.sy, it.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
}

export function OsmIndoorBuilder({
  data,
  onVolumesReady,
  onElevatorsReady,
}: OsmIndoorBuilderProps) {
  const built = useMemo(() => buildOsmIndoorWorld(data), [data]);

  const extWalls = useMemo(
    () => built.walls.filter((w) => w.isExterior),
    [built.walls]
  );
  const intWalls = useMemo(
    () => built.walls.filter((w) => !w.isExterior),
    [built.walls]
  );

  const extWallRef = useRef<THREE.InstancedMesh>(null);
  const intWallRef = useRef<THREE.InstancedMesh>(null);
  const deskRef = useRef<THREE.InstancedMesh>(null);
  const chairRef = useRef<THREE.InstancedMesh>(null);
  const monitorRef = useRef<THREE.InstancedMesh>(null);
  const whiteboardRef = useRef<THREE.InstancedMesh>(null);
  const lightRef = useRef<THREE.InstancedMesh>(null);

  // Build visual + collider floor slab geometries (cutting stairwell holes where stairs pierce upper floors)
  const slabGeos = useMemo(() => {
    return built.slabs.map((slab) => {
      const holes: XZ[][] = [];
      if (slab.level > 0) {
        for (const st of built.stairs) {
          if (st.start[1] < slab.yTop && st.end[1] >= slab.yTop - 0.6) {
            if (pointInPolygonXZ([st.cx, st.cz], slab.polygon)) {
              const rect = stairWellRect(st);
              const rb = polygonBoundsXZ(rect);
              const sb = polygonBoundsXZ(slab.polygon);
              // Only punch a hole if it lies safely inside the slab bounds
              if (
                rb.minX > sb.minX + 0.5 &&
                rb.maxX < sb.maxX - 0.5 &&
                rb.minZ > sb.minZ + 0.5 &&
                rb.maxZ < sb.maxZ - 0.5
              ) {
                holes.push(rect);
              }
            }
          }
        }
      }
      return { slab, geo: makeSlabGeometry(slab, holes) };
    });
  }, [built.slabs, built.stairs]);

  const roofGeos = useMemo(
    () => built.roofs.map((r) => ({ roof: r, geo: makeSlabGeometry(r, []) })),
    [built.roofs]
  );

  useEffect(() => {
    onVolumesReady?.(built.volumes);
    onElevatorsReady?.(built.elevators);
  }, [built.volumes, built.elevators, onVolumesReady, onElevatorsReady]);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (extWallRef.current) {
      extWalls.forEach((w, i) => {
        dummy.position.set(w.cx, w.cy, w.cz);
        dummy.rotation.set(0, w.yaw, 0);
        dummy.scale.set(w.length, w.height, w.thickness);
        dummy.updateMatrix();
        extWallRef.current!.setMatrixAt(i, dummy.matrix);
      });
      extWallRef.current.instanceMatrix.needsUpdate = true;
    }
    if (intWallRef.current) {
      intWalls.forEach((w, i) => {
        dummy.position.set(w.cx, w.cy, w.cz);
        dummy.rotation.set(0, w.yaw, 0);
        dummy.scale.set(w.length, w.height, w.thickness);
        dummy.updateMatrix();
        intWallRef.current!.setMatrixAt(i, dummy.matrix);
      });
      intWallRef.current.instanceMatrix.needsUpdate = true;
    }
    applyBoxInstances(deskRef.current, built.desks);
    applyBoxInstances(chairRef.current, built.chairs);
    applyBoxInstances(monitorRef.current, built.monitors);
    applyBoxInstances(whiteboardRef.current, built.whiteboards);
    applyBoxInstances(lightRef.current, built.ceilingLights);
  }, [extWalls, intWalls, built]);

  useEffect(() => {
    return () => {
      slabGeos.forEach((s) => s.geo.dispose());
      roofGeos.forEach((r) => r.geo.dispose());
    };
  }, [slabGeos, roofGeos]);

  return (
    <group name="osm-indoor-buildings">
      {/* Instanced exterior & interior hollow walls */}
      {extWalls.length > 0 && (
        <instancedMesh
          ref={extWallRef}
          args={[undefined, undefined, extWalls.length]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#e0d6c7" roughness={0.85} />
        </instancedMesh>
      )}
      {intWalls.length > 0 && (
        <instancedMesh
          ref={intWallRef}
          args={[undefined, undefined, intWalls.length]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#ece8df" roughness={0.9} />
        </instancedMesh>
      )}

      {/* Exact Rapier cuboid colliders for every solid wall segment (leaves real doorway cutouts open) */}
      <RigidBody type="fixed" colliders={false} friction={0}>
        {built.walls.map((w, idx) => (
          <CuboidCollider
            key={`wc-${idx}`}
            args={[w.length * 0.5, w.height * 0.5, w.thickness * 0.5]}
            position={[w.cx, w.cy, w.cz]}
            rotation={[0, w.yaw, 0]}
          />
        ))}
      </RigidBody>

      {/* Multi-floor slabs with stairwell cutouts */}
      {slabGeos.map(({ slab, geo }, idx) => (
        <RigidBody key={`slab-${idx}`} type="fixed" colliders="trimesh" friction={0.6}>
          <mesh geometry={geo} receiveShadow>
            <meshStandardMaterial
              color={slab.level === 0 ? '#cfc9be' : '#d8d2c6'}
              roughness={0.78}
            />
          </mesh>
        </RigidBody>
      ))}

      {/* Roof caps with colliders so top-floor indoor cameras do not clip through roofs */}
      {roofGeos.map(({ geo }, idx) => (
        <RigidBody key={`roof-${idx}`} type="fixed" colliders="trimesh" friction={0.5}>
          <mesh geometry={geo} castShadow receiveShadow>
            <meshStandardMaterial color="#8a857c" roughness={0.9} />
          </mesh>
        </RigidBody>
      ))}

      {/* Indoor stairs: visual stepped treads + smooth sloped invisible Rapier ramp */}
      {built.stairs.map((st) => {
        const steps = Array.from({ length: st.stepCount }, (_, i) => {
          const t = (i + 0.5) / st.stepCount;
          return {
            x: st.start[0] + (st.end[0] - st.start[0]) * t,
            y: st.start[1] + (st.end[1] - st.start[1]) * t,
            z: st.start[2] + (st.end[2] - st.start[2]) * t,
            depth: st.run / st.stepCount,
            height: Math.max(0.18, st.rise / st.stepCount),
          };
        });

        const rampEuler = new THREE.Euler(-st.pitch, st.yaw, 0, 'YXZ');

        return (
          <group key={`stair-${st.id}`}>
            {steps.map((step, si) => (
              <mesh
                key={si}
                position={[step.x, step.y - step.height * 0.5, step.z]}
                rotation={[0, st.yaw, 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[st.width, step.height, step.depth * 1.08]} />
                <meshStandardMaterial color="#b4aca0" roughness={0.82} />
              </mesh>
            ))}
            <RigidBody type="fixed" colliders={false} friction={0.2}>
              <CuboidCollider
                args={[st.width * 0.5, 0.08, st.rampLen * 0.5]}
                position={[st.cx, st.cy - 0.04, st.cz]}
                rotation={[rampEuler.x, rampEuler.y, rampEuler.z]}
              />
            </RigidBody>
          </group>
        );
      })}

      {/* Elevator shaft markers */}
      {built.elevators.map((el) => {
        const shaftH = Math.max(4, el.maxY - el.minY);
        return (
          <group key={`elev-${el.id}`} position={[el.x, el.minY, el.z]}>
            <mesh position={[0, shaftH * 0.5, 0]}>
              <boxGeometry args={[1.65, shaftH, 1.65]} />
              <meshStandardMaterial
                color="#38bdf8"
                emissive="#0284c7"
                emissiveIntensity={0.4}
                transparent
                opacity={0.24}
                depthWrite={false}
              />
            </mesh>
            <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.62, 0.88, 24]} />
              <meshStandardMaterial
                color="#7dd3fc"
                emissive="#38bdf8"
                emissiveIntensity={1.5}
                side={THREE.DoubleSide}
              />
            </mesh>
          </group>
        );
      })}

      {/* Instanced procedural interior furniture */}
      {built.desks.length > 0 && (
        <instancedMesh ref={deskRef} args={[undefined, undefined, built.desks.length]} castShadow receiveShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#a67c52" roughness={0.78} />
        </instancedMesh>
      )}
      {built.chairs.length > 0 && (
        <instancedMesh ref={chairRef} args={[undefined, undefined, built.chairs.length]} castShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#3b4958" roughness={0.72} />
        </instancedMesh>
      )}
      {built.monitors.length > 0 && (
        <instancedMesh ref={monitorRef} args={[undefined, undefined, built.monitors.length]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#1e293b" emissive="#38bdf8" emissiveIntensity={0.3} />
        </instancedMesh>
      )}
      {built.whiteboards.length > 0 && (
        <instancedMesh ref={whiteboardRef} args={[undefined, undefined, built.whiteboards.length]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.25} />
        </instancedMesh>
      )}
      {built.ceilingLights.length > 0 && (
        <instancedMesh ref={lightRef} args={[undefined, undefined, built.ceilingLights.length]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#ffffff" emissive="#fef9c3" emissiveIntensity={1.35} />
        </instancedMesh>
      )}
    </group>
  );
}
