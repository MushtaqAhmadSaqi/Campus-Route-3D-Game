import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import {
  sampleGroundHeight,
  useStreetlampPositions,
  useTerrainReadyVersion,
} from './terrainHeight';

interface DuskAmbienceProps {
  data: CampusOsmData;
}

/**
 * Lightweight Dusk illumination accents anchored directly to the 56 exact
 * LED streetlamp fixtures embedded in the new 6.49 MB `comsats_campus.glb`.
 * Zero duplicate poles and zero heavy point lights.
 */
export function DuskAmbience(_props: DuskAmbienceProps) {
  const lampPositions = useStreetlampPositions();
  const terrainVersion = useTerrainReadyVersion();

  const pools = useMemo(() => {
    void terrainVersion;
    return lampPositions.map(([x, y, z]) => ({
      x,
      bulbY: y,
      groundY: sampleGroundHeight(x, z, y - 4.5),
      z,
    }));
  }, [lampPositions, terrainVersion]);

  const haloRef = useRef<THREE.InstancedMesh>(null);
  const poolRef = useRef<THREE.InstancedMesh>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const poolMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const poolTexture = useMemo(() => {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(
        size / 2,
        size / 2,
        0,
        size / 2,
        size / 2,
        size / 2
      );
      grad.addColorStop(0, 'rgba(255, 224, 158, 0.92)');
      grad.addColorStop(0.42, 'rgba(255, 200, 118, 0.42)');
      grad.addColorStop(1, 'rgba(255, 185, 92, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      poolTexture.dispose();
    };
  }, [poolTexture]);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (haloRef.current && poolRef.current) {
      pools.forEach((lp, i) => {
        dummy.position.set(lp.x, lp.bulbY, lp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        haloRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(lp.x, lp.groundY + 0.09, lp.z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poolRef.current!.setMatrixAt(i, dummy.matrix);
      });
      haloRef.current.instanceMatrix.needsUpdate = true;
      poolRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [pools]);

  useFrame(() => {
    const dusk = playerRigState.lighting.duskFactor;
    const rain = playerRigState.lighting.rainFactor;
    const visibility = Math.max(dusk, rain * 0.35);
    const active = visibility > 0.05;

    if (haloRef.current) haloRef.current.visible = active;
    if (poolRef.current) poolRef.current.visible = active;
    if (haloMatRef.current) {
      haloMatRef.current.opacity = visibility * 0.28;
    }
    if (poolMatRef.current) {
      poolMatRef.current.opacity = visibility * 0.24;
    }
  });

  if (pools.length === 0) return null;

  return (
    <group name="dusk-ambience">
      <instancedMesh ref={haloRef} args={[undefined, undefined, pools.length]}>
        <sphereGeometry args={[0.34, 10, 8]} />
        <meshBasicMaterial
          ref={haloMatRef}
          color="#ffe6ad"
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>
      <instancedMesh ref={poolRef} args={[undefined, undefined, pools.length]}>
        <planeGeometry args={[10.5, 10.5]} />
        <meshBasicMaterial
          ref={poolMatRef}
          map={poolTexture}
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </instancedMesh>
    </group>
  );
}
