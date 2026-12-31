import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { PLAYER_CONFIG, QUALITY_PRESETS } from '../data/campusConfig';
import type { CampusOsmData } from '../data/osmTypes';
import { useGameStore } from '../stores/useGameStore';
import { hash01, latLonToWorldMeters } from './osmProjection';

interface InstancedPropsProps {
  data: CampusOsmData;
}

interface TreeSpec {
  x: number;
  z: number;
  scale: number;
  rot: number;
  tint: number;
  isPine: boolean;
}

/**
 * Multi-layered natural Islamabad trees (shade trees + slender chir-pine/cypress silhouettes)
 * with realistic olive, sage, eucalyptus, and deep pine tones (no cartoon neon spheres).
 */
export function InstancedProps({ data }: InstancedPropsProps) {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const propDensity = QUALITY_PRESETS[graphicsQuality].propDensity;

  const { shadeTrees, pineTrees, benches, coolers } = useMemo(() => {
    const shade: TreeSpec[] = [];
    const pine: TreeSpec[] = [];
    const b: { x: number; z: number; rot: number }[] = [];
    const c: { x: number; y: number; z: number }[] = [];

    for (const prop of data.props) {
      const [x, z] = latLonToWorldMeters(prop.lat, prop.lon);
      if (prop.kind === 'tree') {
        const s = 0.78 + hash01(prop.id) * 0.7;
        const spec: TreeSpec = {
          x,
          z,
          scale: s,
          rot: hash01(prop.id + 7) * Math.PI * 2,
          tint: hash01(prop.id + 13),
          isPine: hash01(prop.id + 29) < 0.25,
        };
        if (spec.isPine) pine.push(spec);
        else shade.push(spec);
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
    return { shadeTrees: shade, pineTrees: pine, benches: b, coolers: c };
  }, [data]);

  const shadeTrunkRef = useRef<THREE.InstancedMesh>(null);
  const shadeLowRef = useRef<THREE.InstancedMesh>(null);
  const shadeMidRef = useRef<THREE.InstancedMesh>(null);
  const shadeTopRef = useRef<THREE.InstancedMesh>(null);

  const pineTrunkRef = useRef<THREE.InstancedMesh>(null);
  const pineTier1Ref = useRef<THREE.InstancedMesh>(null);
  const pineTier2Ref = useRef<THREE.InstancedMesh>(null);
  const pineTier3Ref = useRef<THREE.InstancedMesh>(null);

  const benchSeatRef = useRef<THREE.InstancedMesh>(null);
  const benchLegRef = useRef<THREE.InstancedMesh>(null);
  const coolerBodyRef = useRef<THREE.InstancedMesh>(null);
  const coolerTopRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    if (shadeTrunkRef.current && shadeLowRef.current && shadeMidRef.current && shadeTopRef.current) {
      shadeTrees.forEach((tr, i) => {
        const s = tr.scale;
        const cosR = Math.cos(tr.rot);
        const sinR = Math.sin(tr.rot);

        // Trunk
        dummy.position.set(tr.x, 1.55 * s, tr.z);
        dummy.rotation.set(0, tr.rot, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        shadeTrunkRef.current!.setMatrixAt(i, dummy.matrix);

        // Tier 1: broad lower skirt foliage
        dummy.position.set(tr.x + cosR * 0.25 * s, 3.25 * s, tr.z + sinR * 0.25 * s);
        dummy.rotation.set(0.08, tr.rot + 0.4, -0.05);
        dummy.scale.set(1.38 * s, 0.92 * s, 1.28 * s);
        dummy.updateMatrix();
        shadeLowRef.current!.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.25 + tr.tint * 0.08, 0.26 + tr.tint * 0.09, 0.21 + tr.tint * 0.07);
        shadeLowRef.current!.setColorAt(i, color);

        // Tier 2: offset mid crown
        dummy.position.set(tr.x - cosR * 0.35 * s, 4.15 * s, tr.z + sinR * 0.18 * s);
        dummy.rotation.set(-0.06, tr.rot + 1.8, 0.08);
        dummy.scale.set(1.18 * s, 0.95 * s, 1.12 * s);
        dummy.updateMatrix();
        shadeMidRef.current!.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.24 + tr.tint * 0.08, 0.28 + tr.tint * 0.09, 0.25 + tr.tint * 0.07);
        shadeMidRef.current!.setColorAt(i, color);

        // Tier 3: sunlit upper canopy cap
        dummy.position.set(tr.x + sinR * 0.18 * s, 5.0 * s, tr.z - cosR * 0.16 * s);
        dummy.rotation.set(0.05, tr.rot + 3.1, 0.04);
        dummy.scale.set(0.86 * s, 0.72 * s, 0.88 * s);
        dummy.updateMatrix();
        shadeTopRef.current!.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.23 + tr.tint * 0.07, 0.27 + tr.tint * 0.08, 0.28 + tr.tint * 0.07);
        shadeTopRef.current!.setColorAt(i, color);
      });

      shadeTrunkRef.current.instanceMatrix.needsUpdate = true;
      for (const ref of [shadeLowRef, shadeMidRef, shadeTopRef]) {
        ref.current!.instanceMatrix.needsUpdate = true;
        if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
      }
    }

    if (pineTrunkRef.current && pineTier1Ref.current && pineTier2Ref.current && pineTier3Ref.current) {
      pineTrees.forEach((tr, i) => {
        const s = tr.scale;
        dummy.position.set(tr.x, 1.85 * s, tr.z);
        dummy.rotation.set(0, tr.rot, 0);
        dummy.scale.set(s * 0.85, s * 1.15, s * 0.85);
        dummy.updateMatrix();
        pineTrunkRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(tr.x, 3.6 * s, tr.z);
        dummy.scale.set(1.22 * s, 1.05 * s, 1.22 * s);
        dummy.updateMatrix();
        pineTier1Ref.current!.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.32 + tr.tint * 0.05, 0.24 + tr.tint * 0.08, 0.17 + tr.tint * 0.05);
        pineTier1Ref.current!.setColorAt(i, color);

        dummy.position.set(tr.x, 5.25 * s, tr.z);
        dummy.rotation.set(0, tr.rot + 0.65, 0);
        dummy.scale.set(0.95 * s, 1.0 * s, 0.95 * s);
        dummy.updateMatrix();
        pineTier2Ref.current!.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.31 + tr.tint * 0.05, 0.26 + tr.tint * 0.08, 0.2 + tr.tint * 0.05);
        pineTier2Ref.current!.setColorAt(i, color);

        dummy.position.set(tr.x, 6.7 * s, tr.z);
        dummy.rotation.set(0, tr.rot + 1.3, 0);
        dummy.scale.set(0.64 * s, 0.92 * s, 0.64 * s);
        dummy.updateMatrix();
        pineTier3Ref.current!.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.3 + tr.tint * 0.05, 0.27 + tr.tint * 0.07, 0.23 + tr.tint * 0.05);
        pineTier3Ref.current!.setColorAt(i, color);
      });

      pineTrunkRef.current.instanceMatrix.needsUpdate = true;
      for (const ref of [pineTier1Ref, pineTier2Ref, pineTier3Ref]) {
        ref.current!.instanceMatrix.needsUpdate = true;
        if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true;
      }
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
  }, [shadeTrees, pineTrees, benches, coolers]);

  useEffect(() => {
    const shadeCount = shadeTrees.length > 0 ? Math.max(1, Math.floor(shadeTrees.length * propDensity)) : 0;
    const pineCount = pineTrees.length > 0 ? Math.max(1, Math.floor(pineTrees.length * propDensity)) : 0;
    const benchCount = benches.length > 0 ? Math.max(1, Math.floor(benches.length * propDensity)) : 0;

    for (const ref of [shadeTrunkRef, shadeLowRef, shadeMidRef, shadeTopRef]) {
      if (ref.current) ref.current.count = shadeCount;
    }
    for (const ref of [pineTrunkRef, pineTier1Ref, pineTier2Ref, pineTier3Ref]) {
      if (ref.current) ref.current.count = pineCount;
    }
    if (benchSeatRef.current) benchSeatRef.current.count = benchCount;
    if (benchLegRef.current) benchLegRef.current.count = benchCount;
  }, [propDensity, shadeTrees.length, pineTrees.length, benches.length]);

  return (
    <group name="instanced-campus-props">
      {shadeTrees.length > 0 && (
        <>
          <instancedMesh ref={shadeTrunkRef} args={[undefined, undefined, shadeTrees.length]} castShadow receiveShadow>
            <cylinderGeometry args={[0.14, 0.25, 3.1, 7]} />
            <meshStandardMaterial color="#5c4635" roughness={0.94} />
          </instancedMesh>
          <instancedMesh ref={shadeLowRef} args={[undefined, undefined, shadeTrees.length]} castShadow receiveShadow>
            <dodecahedronGeometry args={[1.38, 0]} />
            <meshStandardMaterial roughness={0.9} flatShading />
          </instancedMesh>
          <instancedMesh ref={shadeMidRef} args={[undefined, undefined, shadeTrees.length]} receiveShadow>
            <dodecahedronGeometry args={[1.32, 0]} />
            <meshStandardMaterial roughness={0.88} flatShading />
          </instancedMesh>
          <instancedMesh ref={shadeTopRef} args={[undefined, undefined, shadeTrees.length]} receiveShadow>
            <icosahedronGeometry args={[1.15, 0]} />
            <meshStandardMaterial roughness={0.86} flatShading />
          </instancedMesh>
        </>
      )}

      {pineTrees.length > 0 && (
        <>
          <instancedMesh ref={pineTrunkRef} args={[undefined, undefined, pineTrees.length]} castShadow receiveShadow>
            <cylinderGeometry args={[0.11, 0.21, 3.7, 6]} />
            <meshStandardMaterial color="#4e3d30" roughness={0.94} />
          </instancedMesh>
          <instancedMesh ref={pineTier1Ref} args={[undefined, undefined, pineTrees.length]} castShadow receiveShadow>
            <coneGeometry args={[1.55, 2.5, 7]} />
            <meshStandardMaterial roughness={0.9} flatShading />
          </instancedMesh>
          <instancedMesh ref={pineTier2Ref} args={[undefined, undefined, pineTrees.length]} receiveShadow>
            <coneGeometry args={[1.3, 2.35, 7]} />
            <meshStandardMaterial roughness={0.88} flatShading />
          </instancedMesh>
          <instancedMesh ref={pineTier3Ref} args={[undefined, undefined, pineTrees.length]} receiveShadow>
            <coneGeometry args={[1.05, 2.15, 7]} />
            <meshStandardMaterial roughness={0.86} flatShading />
          </instancedMesh>
        </>
      )}

      {benches.length > 0 && (
        <>
          <instancedMesh ref={benchSeatRef} args={[undefined, undefined, benches.length]} castShadow receiveShadow>
            <boxGeometry args={[1.6, 0.1, 0.5]} />
            <meshStandardMaterial color="#7d583a" roughness={0.86} />
          </instancedMesh>
          <instancedMesh ref={benchLegRef} args={[undefined, undefined, benches.length]} castShadow>
            <boxGeometry args={[1.35, 0.44, 0.36]} />
            <meshStandardMaterial color="#2f353c" roughness={0.62} metalness={0.48} />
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
            <meshStandardMaterial color="#0f766e" roughness={0.42} metalness={0.25} />
          </instancedMesh>
        </>
      )}
    </group>
  );
}
