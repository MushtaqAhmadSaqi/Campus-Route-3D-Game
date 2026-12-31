import { useRef } from 'react';
import { Sky } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { TIME_OF_DAY_PRESETS } from '../data/campusConfig';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';

export function LightingSystem() {
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const preset = TIME_OF_DAY_PRESETS[timeOfDay];
  const { gl } = useThree();

  const sunRef = useRef<THREE.DirectionalLight>(null);
  const ambRef = useRef<THREE.AmbientLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const indoorBounceRef = useRef<THREE.PointLight>(null);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const indoors = useGameStore.getState().isIndoors;
    const targetPos = playerRigState.position;

    // Keep shadow frustum centered near the player across the 1.3km campus
    if (sunRef.current) {
      sunRef.current.position.set(
        targetPos.x + preset.sunPosition[0],
        preset.sunPosition[1],
        targetPos.z + preset.sunPosition[2]
      );
      sunRef.current.target.position.set(targetPos.x, 0, targetPos.z);
      sunRef.current.target.updateMatrixWorld();
      sunRef.current.intensity = THREE.MathUtils.lerp(
        sunRef.current.intensity,
        indoors ? preset.sunIntensity * 0.35 : preset.sunIntensity,
        Math.min(1, dt * 4)
      );
    }

    if (ambRef.current) {
      const targetAmb = indoors ? Math.max(0.75, preset.ambientIntensity * 1.9) : preset.ambientIntensity;
      ambRef.current.intensity = THREE.MathUtils.lerp(
        ambRef.current.intensity,
        targetAmb,
        Math.min(1, dt * 4)
      );
    }

    if (hemiRef.current) {
      const targetHemi = indoors ? Math.max(0.95, preset.hemiIntensity * 1.2) : preset.hemiIntensity;
      hemiRef.current.intensity = THREE.MathUtils.lerp(
        hemiRef.current.intensity,
        targetHemi,
        Math.min(1, dt * 4)
      );
    }

    if (indoorBounceRef.current) {
      indoorBounceRef.current.position.set(targetPos.x, targetPos.y + 2.2, targetPos.z);
      indoorBounceRef.current.intensity = THREE.MathUtils.lerp(
        indoorBounceRef.current.intensity,
        indoors ? 12 : 0,
        Math.min(1, dt * 5)
      );
    }

    const targetExposure = indoors ? Math.min(1.22, preset.exposure * 1.18) : preset.exposure;
    gl.toneMappingExposure = THREE.MathUtils.lerp(
      gl.toneMappingExposure,
      targetExposure,
      Math.min(1, dt * 3.5)
    );
  });

  return (
    <>
      <color attach="background" args={[preset.fogColor]} />
      <fog attach="fog" args={[preset.fogColor, 140, 620]} />

      <Sky
        distance={4500}
        sunPosition={preset.sunPosition}
        turbidity={preset.skyTurbidity}
        rayleigh={preset.skyRayleigh}
        mieCoefficient={0.005}
        mieDirectionalG={0.8}
      />

      <ambientLight ref={ambRef} intensity={preset.ambientIntensity} color="#ffffff" />
      <hemisphereLight
        ref={hemiRef}
        args={[preset.hemiSkyColor, preset.hemiGroundColor, preset.hemiIntensity]}
      />
      <directionalLight
        ref={sunRef}
        position={preset.sunPosition}
        color={preset.sunColor}
        intensity={preset.sunIntensity}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.04}
        shadow-camera-left={-95}
        shadow-camera-right={95}
        shadow-camera-top={95}
        shadow-camera-bottom={-95}
        shadow-camera-near={1}
        shadow-camera-far={420}
      />
      <pointLight
        ref={indoorBounceRef}
        intensity={0}
        distance={16}
        decay={2}
        color="#fff6e0"
      />
    </>
  );
}
