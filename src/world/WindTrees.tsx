import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { QUALITY_PRESETS } from '../data/campusConfig';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';
import { windUniforms } from './windUniforms';

const MAX_RAIN_DROPS = 220;

interface ParticleSeed {
  ox: number;
  oy: number;
  oz: number;
  speed: number;
  phase: number;
  scale: number;
  isLeaf: boolean;
}

function makeSeededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Advances shared wind uniforms once per frame so 3D grass blades and tree
 * canopies sway in unison, and renders a lightweight single-InstancedMesh
 * ambient atmosphere layer (sunlit pollen/drifting leaves in Clear/Windy,
 * slanted raindrops in Rain).
 */
export function WindTrees() {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const ambientCount = QUALITY_PRESETS[graphicsQuality].particleCount;
  const rainCount = Math.min(
    MAX_RAIN_DROPS,
    Math.round(MAX_RAIN_DROPS * (graphicsQuality === 'low' ? 0.55 : graphicsQuality === 'medium' ? 0.8 : 1.0))
  );

  const pollenRef = useRef<THREE.InstancedMesh>(null);
  const rainRef = useRef<THREE.InstancedMesh>(null);
  const pollenMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const rainMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const dummyRef = useRef(new THREE.Object3D());

  const ambientSeeds = useMemo<ParticleSeed[]>(() => {
    const rand = makeSeededRand(13379);
    return Array.from({ length: ambientCount }, (_, i) => ({
      ox: (rand() - 0.5) * 52,
      oy: 0.6 + rand() * 10.5,
      oz: (rand() - 0.5) * 52,
      speed: 0.4 + rand() * 0.75,
      phase: rand() * Math.PI * 2,
      scale: i % 5 === 0 ? 0.13 + rand() * 0.08 : 0.045 + rand() * 0.03,
      isLeaf: i % 5 === 0,
    }));
  }, [ambientCount]);

  const rainSeeds = useMemo<ParticleSeed[]>(() => {
    const rand = makeSeededRand(99413);
    return Array.from({ length: rainCount }, () => ({
      ox: (rand() - 0.5) * 48,
      oy: rand() * 20,
      oz: (rand() - 0.5) * 48,
      speed: 14 + rand() * 6,
      phase: rand() * Math.PI * 2,
      scale: 0.65 + rand() * 0.6,
      isLeaf: false,
    }));
  }, [rainCount]);

  useEffect(() => {
    const mesh = pollenRef.current;
    if (!mesh) return;
    const c = new THREE.Color();
    ambientSeeds.forEach((p, i) => {
      if (p.isLeaf) {
        c.set(i % 2 === 0 ? '#84a34b' : '#b89a4d');
      } else {
        c.set('#fff3c9');
      }
      mesh.setColorAt(i, c);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [ambientSeeds]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const store = useGameStore.getState();
    const light = playerRigState.lighting;
    const pos = playerRigState.position;

    // Advance shared wind shader uniforms in lockstep with LightingSystem
    windUniforms.uTime.value += dt;
    windUniforms.uWindStrength.value = light.windStrength;
    windUniforms.uWindDir.value.set(light.windDirX, light.windDirZ);
    windUniforms.uPlayerPos.value.copy(pos);
    windUniforms.uRainFactor.value = light.rainFactor;

    const outdoors = !store.isIndoors && store.activeInterior === null;
    const rainFactor = light.rainFactor;
    const dummy = dummyRef.current;

    if (pollenRef.current && pollenMatRef.current) {
      const showAmbient =
        ambientSeeds.length > 0 &&
        outdoors &&
        rainFactor < 0.72 &&
        (store.weather === 'windy' || store.timeOfDay === 'golden-hour');
      pollenRef.current.visible = showAmbient;
      if (showAmbient) {
        const todWarmth = store.timeOfDay === 'golden-hour' ? 0.65 : 0.42;
        pollenMatRef.current.opacity = todWarmth * (1 - rainFactor * 1.15);

        const wrap = 52;
        const half = wrap * 0.5;
        const wind = light.windStrength;
        for (let i = 0; i < ambientSeeds.length; i++) {
          const s = ambientSeeds[i];
          const wx = ((s.ox + t * s.speed * wind * 2.2 + half) % wrap + wrap) % wrap - half;
          const wz = ((s.oz + t * s.speed * wind * 1.6 + half) % wrap + wrap) % wrap - half;
          const wy = s.oy + Math.sin(t * (s.isLeaf ? 1.8 : 0.9) + s.phase) * (s.isLeaf ? 0.9 : 0.45);
          dummy.position.set(pos.x + wx, pos.y + wy, pos.z + wz);
          if (s.isLeaf) {
            dummy.rotation.set(t * 1.8 + s.phase, t * 2.4 + s.phase, Math.sin(t + s.phase) * 0.8);
            dummy.scale.set(s.scale, s.scale * 0.18, s.scale * 0.62);
          } else {
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(s.scale);
          }
          dummy.updateMatrix();
          pollenRef.current.setMatrixAt(i, dummy.matrix);
        }
        pollenRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    if (rainRef.current && rainMatRef.current) {
      const showRain = outdoors && rainFactor > 0.06;
      rainRef.current.visible = showRain;
      if (showRain) {
        rainMatRef.current.opacity = rainFactor * 0.48;
        const wrapH = 20;
        const wrapXZ = 48;
        const halfXZ = wrapXZ * 0.5;
        const tiltZ = -0.14 * light.windDirX * light.windStrength;
        const tiltX = 0.14 * light.windDirZ * light.windStrength;

        for (let i = 0; i < rainSeeds.length; i++) {
          const s = rainSeeds[i];
          const yOff = ((s.oy - t * s.speed) % wrapH + wrapH) % wrapH;
          const wx = ((s.ox + t * light.windDirX * 3.8 + halfXZ) % wrapXZ + wrapXZ) % wrapXZ - halfXZ;
          const wz = ((s.oz + t * light.windDirZ * 3.8 + halfXZ) % wrapXZ + wrapXZ) % wrapXZ - halfXZ;
          dummy.position.set(pos.x + wx, pos.y + yOff - 1.5, pos.z + wz);
          dummy.rotation.set(tiltX, 0, tiltZ);
          dummy.scale.set(0.022, 0.72 * s.scale, 0.022);
          dummy.updateMatrix();
          rainRef.current.setMatrixAt(i, dummy.matrix);
        }
        rainRef.current.instanceMatrix.needsUpdate = true;
      }
    }
  });

  return (
    <group name="ambient-wind-particles">
      {ambientSeeds.length > 0 && (
        <instancedMesh ref={pollenRef} args={[undefined, undefined, ambientSeeds.length]} visible={false}>
          <dodecahedronGeometry args={[1, 0]} />
          <meshBasicMaterial
            ref={pollenMatRef}
            transparent
            opacity={0.45}
            depthWrite={false}
            toneMapped={false}
          />
        </instancedMesh>
      )}
      <instancedMesh ref={rainRef} args={[undefined, undefined, rainSeeds.length]} visible={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial
          ref={rainMatRef}
          color="#c7dcf2"
          transparent
          opacity={0}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
}
