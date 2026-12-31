import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import {
  buildOsmIndoorWorld,
  type BoxInstance,
  type ElevatorMarker,
  type FloorSlab,
  type IndoorVolume,
  type StairRamp,
  type WallBox,
} from './indoorGeometry';
import { pointInPolygonXZ, polygonBoundsXZ, type XZ } from './osmProjection';
import { getRoofMembranePBR, getSandstoneConcretePBR } from './ProceduralTextures';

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
  // Metric planar UVs for concrete slabs/roofs
  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / 6.0;
    uv[i * 2 + 1] = pos.getZ(i) / 6.0;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** Merge exterior wall boxes into one BufferGeometry with true world-metric UVs (zero UV stretch). */
function buildTexturedExteriorWallsGeo(walls: WallBox[]): THREE.BufferGeometry | null {
  if (walls.length === 0) return null;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const posV = new THREE.Vector3();
  const scaleV = new THREE.Vector3();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (const w of walls) {
    const base = new THREE.BoxGeometry(w.length, w.height, w.thickness);
    const nonIdx = base.index ? base.toNonIndexed() : base;
    if (nonIdx !== base) base.dispose();
    const pAttr = nonIdx.getAttribute('position');
    const nAttr = nonIdx.getAttribute('normal');

    euler.set(0, w.yaw, 0);
    quat.setFromEuler(euler);
    posV.set(w.cx, w.cy, w.cz);
    scaleV.set(1, 1, 1);
    mat.compose(posV, quat, scaleV);

    for (let i = 0; i < pAttr.count; i++) {
      const lx = pAttr.getX(i);
      const ly = pAttr.getY(i);
      const lz = pAttr.getZ(i);
      const lnx = nAttr.getX(i);
      const lny = nAttr.getY(i);
      const lnz = nAttr.getZ(i);

      v.set(lx, ly, lz).applyMatrix4(mat);
      n.set(lnx, lny, lnz).applyQuaternion(quat);
      positions.push(v.x, v.y, v.z);
      normals.push(n.x, n.y, n.z);

      if (Math.abs(lny) > 0.5) {
        uvs.push(lx / 4.2, lz / 4.2);
      } else if (Math.abs(lnx) > 0.5) {
        uvs.push(lz / 4.2, (ly + w.cy) / 3.2);
      } else {
        uvs.push(lx / 4.2, (ly + w.cy) / 3.2);
      }
    }
    nonIdx.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return out;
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
  const sandstone = useMemo(() => getSandstoneConcretePBR(), []);
  const roofPBR = useMemo(() => getRoofMembranePBR(), []);
  const built = useMemo(() => buildOsmIndoorWorld(data), [data]);

  const extWalls = useMemo(() => built.walls.filter((w) => w.isExterior), [built.walls]);
  const intWalls = useMemo(() => built.walls.filter((w) => !w.isExterior), [built.walls]);

  const extWallGeo = useMemo(() => buildTexturedExteriorWallsGeo(extWalls), [extWalls]);

  // Add subtle exterior reflective glass windows along solid exterior wall runs (skipping doorway gaps)
  const extWindows = useMemo(() => {
    const list: { x: number; y: number; z: number; yaw: number }[] = [];
    for (const w of extWalls) {
      if (w.length < 3.4 || w.height < 2.5) continue;
      let nx = Math.sin(w.yaw);
      let nz = Math.cos(w.yaw);
      const testInside = built.volumes.some(
        (v) =>
          w.cx + nx * 0.6 >= v.bounds.minX &&
          w.cx + nx * 0.6 <= v.bounds.maxX &&
          w.cz + nz * 0.6 >= v.bounds.minZ &&
          w.cz + nz * 0.6 <= v.bounds.maxZ &&
          pointInPolygonXZ([w.cx + nx * 0.6, w.cz + nz * 0.6], v.polygon)
      );
      if (testInside) {
        nx = -nx;
        nz = -nz;
      }
      const offset = w.thickness * 0.5 + 0.03;
      const cols = Math.max(1, Math.min(6, Math.floor((w.length - 1.2) / 3.4)));
      const tx = Math.cos(w.yaw);
      const tz = -Math.sin(w.yaw);
      for (let c = 0; c < cols; c++) {
        const along = (c + 0.5) / cols - 0.5;
        const wx = w.cx + tx * along * (w.length - 1.2);
        const wz = w.cz + tz * along * (w.length - 1.2);
        const wy = w.cy + 0.15;
        list.push({ x: wx + nx * offset, y: wy, z: wz + nz * offset, yaw: Math.atan2(nx, nz) });
      }
    }
    return list;
  }, [extWalls, built.volumes]);

  // Roof parapets for OSM indoor buildings
  const parapetBoxes = useMemo(() => {
    const list: BoxInstance[] = [];
    for (const r of built.roofs) {
      const pts = r.polygon;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 0.8) continue;
        list.push({
          x: (a[0] + b[0]) * 0.5,
          y: r.yTop + 0.25,
          z: (a[1] + b[1]) * 0.5,
          yaw: -Math.atan2(dz, dx),
          sx: len + 0.2,
          sy: 0.5,
          sz: 0.34,
        });
      }
    }
    return list;
  }, [built.roofs]);

  const intWallRef = useRef<THREE.InstancedMesh>(null);
  const parapetRef = useRef<THREE.InstancedMesh>(null);
  const winPaneRef = useRef<THREE.InstancedMesh>(null);
  const winMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const deskRef = useRef<THREE.InstancedMesh>(null);
  const chairRef = useRef<THREE.InstancedMesh>(null);
  const monitorRef = useRef<THREE.InstancedMesh>(null);
  const whiteboardRef = useRef<THREE.InstancedMesh>(null);
  const lightRef = useRef<THREE.InstancedMesh>(null);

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
    if (winPaneRef.current && extWindows.length > 0) {
      extWindows.forEach((w, i) => {
        dummy.position.set(w.x, w.y, w.z);
        dummy.rotation.set(0, w.yaw, 0);
        dummy.scale.set(1.55, 1.25, 0.05);
        dummy.updateMatrix();
        winPaneRef.current!.setMatrixAt(i, dummy.matrix);
      });
      winPaneRef.current.instanceMatrix.needsUpdate = true;
    }
    applyBoxInstances(parapetRef.current, parapetBoxes);
    applyBoxInstances(deskRef.current, built.desks);
    applyBoxInstances(chairRef.current, built.chairs);
    applyBoxInstances(monitorRef.current, built.monitors);
    applyBoxInstances(whiteboardRef.current, built.whiteboards);
    applyBoxInstances(lightRef.current, built.ceilingLights);
  }, [intWalls, extWindows, parapetBoxes, built]);

  useFrame(() => {
    if (winMatRef.current) {
      winMatRef.current.emissiveIntensity = playerRigState.lighting.duskFactor * 1.15;
    }
  });

  useEffect(() => {
    return () => {
      extWallGeo?.dispose();
      slabGeos.forEach((s) => s.geo.dispose());
      roofGeos.forEach((r) => r.geo.dispose());
    };
  }, [extWallGeo, slabGeos, roofGeos]);

  return (
    <group name="osm-indoor-buildings">
      {/* Warm sandstone PBR exterior walls with exact metric UVs matching OutdoorBuildings */}
      {extWallGeo && (
        <mesh geometry={extWallGeo} castShadow receiveShadow>
          <meshStandardMaterial
            map={sandstone.map}
            bumpMap={sandstone.bumpMap}
            bumpScale={0.03}
            roughnessMap={sandstone.roughnessMap}
            color="#e3dad0"
            roughness={0.86}
          />
        </mesh>
      )}

      {/* Interior plaster walls */}
      {intWalls.length > 0 && (
        <instancedMesh
          ref={intWallRef}
          args={[undefined, undefined, intWalls.length]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#ece7de" roughness={0.9} />
        </instancedMesh>
      )}

      {/* Matching exterior reflective glass windows */}
      {extWindows.length > 0 && (
        <instancedMesh ref={winPaneRef} args={[undefined, undefined, extWindows.length]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial
            ref={winMatRef}
            color="#152432"
            emissive="#f7c978"
            emissiveIntensity={0}
            roughness={0.12}
            metalness={0.72}
            envMapIntensity={1.5}
          />
        </instancedMesh>
      )}

      {/* Matching roof parapets */}
      {parapetBoxes.length > 0 && (
        <instancedMesh ref={parapetRef} args={[undefined, undefined, parapetBoxes.length]} castShadow receiveShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#cfc6b8" roughness={0.86} />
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
              roughness={0.8}
            />
          </mesh>
        </RigidBody>
      ))}

      {/* Roof caps with weathered concrete PBR & colliders */}
      {roofGeos.map(({ geo }, idx) => (
        <RigidBody key={`roof-${idx}`} type="fixed" colliders="trimesh" friction={0.5}>
          <mesh geometry={geo} castShadow receiveShadow>
            <meshStandardMaterial
              map={roofPBR.map}
              bumpMap={roofPBR.bumpMap}
              bumpScale={0.025}
              color="#bab4aa"
              roughness={0.92}
            />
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

      {/* Understated frosted glass & brushed steel elevator markers */}
      {built.elevators.map((el) => {
        const shaftH = Math.max(4, el.maxY - el.minY);
        return (
          <group key={`elev-${el.id}`} position={[el.x, el.minY, el.z]}>
            <mesh position={[0, shaftH * 0.5, 0]}>
              <boxGeometry args={[1.65, shaftH, 1.65]} />
              <meshStandardMaterial
                color="#cbd5e1"
                roughness={0.25}
                metalness={0.5}
                transparent
                opacity={0.18}
                depthWrite={false}
              />
            </mesh>
            <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.62, 0.84, 24]} />
              <meshStandardMaterial
                color="#d4b15f"
                emissive="#a68038"
                emissiveIntensity={0.4}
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
          <meshStandardMaterial color="#1e293b" emissive="#0f766e" emissiveIntensity={0.25} />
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
          <meshStandardMaterial color="#ffffff" emissive="#fef9c3" emissiveIntensity={1.25} />
        </instancedMesh>
      )}
    </group>
  );
}
