import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { PLAYER_CONFIG, QUALITY_PRESETS } from '../data/campusConfig';
import type { CampusOsmData } from '../data/osmTypes';
import { useGameStore } from '../stores/useGameStore';
import { hash01, latLonToWorldMeters } from './osmProjection';

interface InstancedPropsProps {
  data: CampusOsmData;
}

export function InstancedProps({ data }: InstancedPropsProps) {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const propDensity = QUALITY_PRESETS[graphicsQuality].propDensity;

  const { trees, benches, coolers } = useMemo(() => {
    const t: { x: number; z: number; scale: number; rot: number; tint: number }[] = [];
    const b: { x: number; z: number; rot: number }[] = [];
    const c: { x: number; y: number; z: number }[] = [];

    for (const prop of data.props) {
      const [x, z] = latLonToWorldMeters(prop.lat, prop.lon);
      if (prop.kind === 'tree') {
        const s = 0.8 + hash01(prop.id) * 0.65;
        t.push({
          x,
          z,
          scale: s,
          rot: hash01(prop.id + 7) * Math.PI * 2,
          tint: hash01(prop.id + 13),
        });
      } else if (prop.kind === 'bench') {
        b.push({ x, z, rot: hash01(prop.id + 3) * Math.PI });
      } else if (prop.kind === 'water_cooler') {
        c.push({
          x,
          y: (prop.level ?? 0) * PLAYER_CONFIG.floorHeight,
          z,
        });
      }
    }
    return { trees: t, benches: b, coolers: c };
  }, [data]);

  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRef = useRef<THREE.InstancedMesh>(null);
  const benchSeatRef = useRef<THREE.InstancedMesh>(null);
  const benchLegRef = useRef<THREE.InstancedMesh>(null);
  const coolerBodyRef = useRef<THREE.InstancedMesh>(null);
  const coolerTopRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    if (trunkRef.current && canopyRef.current) {
      trees.forEach((tr, i) => {
        dummy.position.set(tr.x, 1.45 * tr.scale, tr.z);
        dummy.rotation.set(0, tr.rot, 0);
        dummy.scale.set(tr.scale, tr.scale, tr.scale);
        dummy.updateMatrix();
        trunkRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(tr.x, 3.6 * tr.scale, tr.z);
        dummy.scale.set(tr.scale * 1.15, tr.scale * 1.15, tr.scale * 1.15);
        dummy.updateMatrix();
        canopyRef.current!.setMatrixAt(i, dummy.matrix);

        color.setHSL(0.28 + (tr.tint - 0.5) * 0.06, 0.42, 0.28 + tr.tint * 0.12);
        canopyRef.current!.setColorAt(i, color);
      });
      trunkRef.current.instanceMatrix.needsUpdate = true;
      canopyRef.current.instanceMatrix.needsUpdate = true;
      if (canopyRef.current.instanceColor) canopyRef.current.instanceColor.needsUpdate = true;
    }

    if (benchSeatRef.current && benchLegRef.current) {
      benches.forEach((bn, i) => {
        dummy.position.set(bn.x, 0.45, bn.z);
        dummy.rotation.set(0, bn.rot, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        benchSeatRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(bn.x, 0.22, bn.z);
        dummy.updateMatrix();
        benchLegRef.current!.setMatrixAt(i, dummy.matrix);
      });
      benchSeatRef.current.instanceMatrix.needsUpdate = true;
      benchLegRef.current.instanceMatrix.needsUpdate = true;
    }

    if (coolerBodyRef.current && coolerTopRef.current) {
      coolers.forEach((cl, i) => {
        dummy.position.set(cl.x, cl.y + 0.65, cl.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        coolerBodyRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(cl.x, cl.y + 1.38, cl.z);
        dummy.updateMatrix();
        coolerTopRef.current!.setMatrixAt(i, dummy.matrix);
      });
      coolerBodyRef.current.instanceMatrix.needsUpdate = true;
      coolerTopRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [trees, benches, coolers]);

  useEffect(() => {
    const treeCount = Math.max(1, Math.floor(trees.length * propDensity));
    const benchCount = Math.max(1, Math.floor(benches.length * propDensity));
    if (trunkRef.current) trunkRef.current.count = trees.length > 0 ? treeCount : 0;
    if (canopyRef.current) canopyRef.current.count = trees.length > 0 ? treeCount : 0;
    if (benchSeatRef.current) benchSeatRef.current.count = benches.length > 0 ? benchCount : 0;
    if (benchLegRef.current) benchLegRef.current.count = benches.length > 0 ? benchCount : 0;
  }, [propDensity, trees.length, benches.length]);

  return (
    <group name="instanced-campus-props">
      {trees.length > 0 && (
        <>
          <instancedMesh ref={trunkRef} args={[undefined, undefined, trees.length]} castShadow receiveShadow>
            <cylinderGeometry args={[0.16, 0.26, 2.9, 6]} />
            <meshStandardMaterial color="#6e5038" roughness={0.95} />
          </instancedMesh>
          <instancedMesh ref={canopyRef} args={[undefined, undefined, trees.length]} receiveShadow>
            <icosahedronGeometry args={[1.6, 0]} />
            <meshStandardMaterial roughness={0.85} flatShading />
          </instancedMesh>
        </>
      )}

      {benches.length > 0 && (
        <>
          <instancedMesh ref={benchSeatRef} args={[undefined, undefined, benches.length]} castShadow receiveShadow>
            <boxGeometry args={[1.6, 0.1, 0.5]} />
            <meshStandardMaterial color="#8f623d" roughness={0.85} />
          </instancedMesh>
          <instancedMesh ref={benchLegRef} args={[undefined, undefined, benches.length]} castShadow>
            <boxGeometry args={[1.35, 0.44, 0.36]} />
            <meshStandardMaterial color="#34383d" roughness={0.65} metalness={0.4} />
          </instancedMesh>
        </>
      )}

      {coolers.length > 0 && (
        <>
          <instancedMesh ref={coolerBodyRef} args={[undefined, undefined, coolers.length]} castShadow>
            <boxGeometry args={[0.58, 1.3, 0.52]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.35} metalness={0.7} />
          </instancedMesh>
          <instancedMesh ref={coolerTopRef} args={[undefined, undefined, coolers.length]}>
            <boxGeometry args={[0.56, 0.18, 0.5]} />
            <meshStandardMaterial color="#0284c7" roughness={0.4} metalness={0.2} />
          </instancedMesh>
        </>
      )}
    </group>
  );
}
