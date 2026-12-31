import { useEffect, useRef, type ComponentRef } from 'react';
import { Environment, Lightformer, Sky } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  QUALITY_PRESETS,
  TIME_OF_DAY_PRESETS,
  type TimeOfDay,
} from '../data/campusConfig';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';

const DUSK_FACTOR_BY_TIME: Record<TimeOfDay, number> = {
  morning: 0,
  noon: 0,
  'golden-hour': 0.34,
  dusk: 1,
};

const SHADOW_FRUSTUM_HALF = 85;

interface SkyLikeMesh {
  material?: THREE.ShaderMaterial;
}

export function LightingSystem() {
  const initialPreset = TIME_OF_DAY_PRESETS.morning;
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const qualityPreset = QUALITY_PRESETS[graphicsQuality];

  const sunRef = useRef<THREE.DirectionalLight>(null);
  const ambRef = useRef<THREE.AmbientLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const indoorBounceRef = useRef<THREE.PointLight>(null);
  const bgColorRef = useRef<THREE.Color>(null);
  const fogRef = useRef<THREE.Fog>(null);
  const skyRef = useRef<ComponentRef<typeof Sky>>(null);

  const sunOffsetRef = useRef(new THREE.Vector3(...initialPreset.sunPosition));
  const targetSunOffsetRef = useRef(new THREE.Vector3(...initialPreset.sunPosition));
  const sunColorRef = useRef(new THREE.Color(initialPreset.sunColor));
  const targetSunColorRef = useRef(new THREE.Color(initialPreset.sunColor));
  const hemiSkyColorRef = useRef(new THREE.Color(initialPreset.hemiSkyColor));
  const targetHemiSkyRef = useRef(new THREE.Color(initialPreset.hemiSkyColor));
  const hemiGroundColorRef = useRef(new THREE.Color(initialPreset.hemiGroundColor));
  const targetHemiGroundRef = useRef(new THREE.Color(initialPreset.hemiGroundColor));
  const fogColorRef = useRef(new THREE.Color(initialPreset.fogColor));
  const targetFogColorRef = useRef(new THREE.Color(initialPreset.fogColor));
  const turbidityRef = useRef(initialPreset.skyTurbidity);
  const rayleighRef = useRef(initialPreset.skyRayleigh);
  const sunDirNormRef = useRef(new THREE.Vector3());

  // Reconfigure shadow map resolution cleanly whenever graphics quality changes
  useEffect(() => {
    const sun = sunRef.current;
    if (!sun) return;
    sun.castShadow = qualityPreset.shadowsEnabled;
    if (
      sun.shadow.mapSize.x !== qualityPreset.shadowMapSize ||
      sun.shadow.mapSize.y !== qualityPreset.shadowMapSize
    ) {
      sun.shadow.mapSize.set(qualityPreset.shadowMapSize, qualityPreset.shadowMapSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
  }, [qualityPreset.shadowMapSize, qualityPreset.shadowsEnabled]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { isIndoors, timeOfDay, graphicsQuality: curQuality } = useGameStore.getState();
    const preset = TIME_OF_DAY_PRESETS[timeOfDay];
    const qPreset = QUALITY_PRESETS[curQuality];
    const targetPos = playerRigState.position;
    const todBlend = 1 - Math.exp(-3.2 * dt);
    const indoorBlend = 1 - Math.exp(-4.5 * dt);

    targetSunOffsetRef.current.set(
      preset.sunPosition[0],
      preset.sunPosition[1],
      preset.sunPosition[2]
    );
    sunOffsetRef.current.lerp(targetSunOffsetRef.current, todBlend);

    targetSunColorRef.current.set(preset.sunColor);
    sunColorRef.current.lerp(targetSunColorRef.current, todBlend);

    targetHemiSkyRef.current.set(preset.hemiSkyColor);
    hemiSkyColorRef.current.lerp(targetHemiSkyRef.current, todBlend);

    targetHemiGroundRef.current.set(preset.hemiGroundColor);
    hemiGroundColorRef.current.lerp(targetHemiGroundRef.current, todBlend);

    targetFogColorRef.current.set(preset.fogColor);
    fogColorRef.current.lerp(targetFogColorRef.current, todBlend);

    turbidityRef.current = THREE.MathUtils.lerp(
      turbidityRef.current,
      preset.skyTurbidity,
      todBlend
    );
    rayleighRef.current = THREE.MathUtils.lerp(
      rayleighRef.current,
      preset.skyRayleigh,
      todBlend
    );

    playerRigState.lighting.duskFactor = THREE.MathUtils.lerp(
      playerRigState.lighting.duskFactor,
      DUSK_FACTOR_BY_TIME[timeOfDay],
      todBlend
    );

    if (bgColorRef.current) {
      bgColorRef.current.copy(fogColorRef.current);
    }
    if (fogRef.current) {
      fogRef.current.color.copy(fogColorRef.current);
      fogRef.current.near = THREE.MathUtils.lerp(fogRef.current.near, qPreset.fogNear, todBlend);
      fogRef.current.far = THREE.MathUtils.lerp(fogRef.current.far, qPreset.fogFar, todBlend);
    }

    const skyObj = skyRef.current as unknown as SkyLikeMesh | null;
    const uniforms = skyObj?.material?.uniforms;
    if (uniforms) {
      if (uniforms.sunPosition?.value instanceof THREE.Vector3) {
        sunDirNormRef.current.copy(sunOffsetRef.current).normalize();
        uniforms.sunPosition.value.copy(sunDirNormRef.current);
      }
      if (uniforms.turbidity) uniforms.turbidity.value = turbidityRef.current;
      if (uniforms.rayleigh) uniforms.rayleigh.value = rayleighRef.current;
    }

    if (sunRef.current) {
      // Texel-snap shadow target so architectural shadows never swim during movement
      const worldPerTexel = (SHADOW_FRUSTUM_HALF * 2) / qPreset.shadowMapSize;
      const snapX = Math.round(targetPos.x / worldPerTexel) * worldPerTexel;
      const snapZ = Math.round(targetPos.z / worldPerTexel) * worldPerTexel;
      sunRef.current.position.set(
        snapX + sunOffsetRef.current.x,
        targetPos.y + sunOffsetRef.current.y,
        snapZ + sunOffsetRef.current.z
      );
      sunRef.current.target.position.set(snapX, targetPos.y, snapZ);
      sunRef.current.target.updateMatrixWorld();
      sunRef.current.color.copy(sunColorRef.current);
      sunRef.current.intensity = THREE.MathUtils.lerp(
        sunRef.current.intensity,
        isIndoors ? preset.sunIntensity * 0.35 : preset.sunIntensity,
        indoorBlend
      );
    }

    if (ambRef.current) {
      const targetAmb = isIndoors
        ? Math.max(0.7, preset.ambientIntensity * 1.9)
        : preset.ambientIntensity;
      ambRef.current.intensity = THREE.MathUtils.lerp(
        ambRef.current.intensity,
        targetAmb,
        indoorBlend
      );
    }

    if (hemiRef.current) {
      hemiRef.current.color.copy(hemiSkyColorRef.current);
      hemiRef.current.groundColor.copy(hemiGroundColorRef.current);
      const targetHemi = isIndoors
        ? Math.max(0.9, preset.hemiIntensity * 1.2)
        : preset.hemiIntensity;
      hemiRef.current.intensity = THREE.MathUtils.lerp(
        hemiRef.current.intensity,
        targetHemi,
        indoorBlend
      );
    }

    if (indoorBounceRef.current) {
      indoorBounceRef.current.position.set(
        targetPos.x,
        targetPos.y + 2.2,
        targetPos.z
      );
      indoorBounceRef.current.intensity = THREE.MathUtils.lerp(
        indoorBounceRef.current.intensity,
        isIndoors ? 11 : 0,
        indoorBlend
      );
    }

    const targetExposure = isIndoors
      ? Math.min(1.22, preset.exposure * 1.15)
      : preset.exposure;
    state.gl.toneMappingExposure = THREE.MathUtils.lerp(
      state.gl.toneMappingExposure,
      targetExposure,
      todBlend
    );
  });

  return (
    <>
      <color ref={bgColorRef} attach="background" args={[initialPreset.fogColor]} />
      <fog
        ref={fogRef}
        attach="fog"
        args={[initialPreset.fogColor, qualityPreset.fogNear, qualityPreset.fogFar]}
      />

      <Sky
        ref={skyRef}
        distance={4500}
        sunPosition={initialPreset.sunPosition}
        turbidity={initialPreset.skyTurbidity}
        rayleigh={initialPreset.skyRayleigh}
        mieCoefficient={0.005}
        mieDirectionalG={0.82}
      />

      {/* Zero-network procedural IBL sky environment so reflective windows & metal catch sky light */}
      <Environment resolution={256} frames={1} environmentIntensity={0.72}>
        <Lightformer
          form="rect"
          intensity={1.5}
          color="#a8ccf5"
          position={[0, 12, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[32, 32, 1]}
        />
        <Lightformer
          form="ring"
          intensity={1.15}
          color="#dde8f2"
          position={[0, 3, -14]}
          scale={[24, 8, 1]}
        />
        <Lightformer
          form="circle"
          intensity={3.0}
          color="#fff1d6"
          position={[14, 9, 10]}
          scale={5}
        />
        <Lightformer
          form="rect"
          intensity={0.55}
          color="#6c6957"
          position={[0, -6, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[36, 36, 1]}
        />
      </Environment>

      <ambientLight
        ref={ambRef}
        intensity={initialPreset.ambientIntensity}
        color="#ffffff"
      />
      <hemisphereLight
        ref={hemiRef}
        args={[
          initialPreset.hemiSkyColor,
          initialPreset.hemiGroundColor,
          initialPreset.hemiIntensity,
        ]}
      />
      <directionalLight
        ref={sunRef}
        position={initialPreset.sunPosition}
        color={initialPreset.sunColor}
        intensity={initialPreset.sunIntensity}
        castShadow={qualityPreset.shadowsEnabled}
        shadow-mapSize={[qualityPreset.shadowMapSize, qualityPreset.shadowMapSize]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.035}
        shadow-camera-left={-SHADOW_FRUSTUM_HALF}
        shadow-camera-right={SHADOW_FRUSTUM_HALF}
        shadow-camera-top={SHADOW_FRUSTUM_HALF}
        shadow-camera-bottom={-SHADOW_FRUSTUM_HALF}
        shadow-camera-near={1}
        shadow-camera-far={340}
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
