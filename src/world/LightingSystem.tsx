import { useEffect, useRef, type ComponentRef } from 'react';
import { Environment, Lightformer, Sky } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import {
  QUALITY_PRESETS,
  TIME_OF_DAY_PRESETS,
  WEATHER_PRESETS,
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

const SHADOW_FRUSTUM_HALF = 65;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const OVERCAST_DAY = new THREE.Color('#7c8b9c');
const OVERCAST_DUSK = new THREE.Color('#1d2436');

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
  const fogRef = useRef<THREE.FogExp2>(null);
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
  const overcastTargetRef = useRef(new THREE.Color());
  const turbidityRef = useRef(initialPreset.skyTurbidity);
  const rayleighRef = useRef(initialPreset.skyRayleigh);
  const sunDirNormRef = useRef(new THREE.Vector3());
  const lightFwdRef = useRef(new THREE.Vector3());
  const lightRightRef = useRef(new THREE.Vector3());
  const lightUpRef = useRef(new THREE.Vector3());
  const snappedTargetRef = useRef(new THREE.Vector3());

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
    const {
      isIndoors,
      timeOfDay,
      weather,
      graphicsQuality: curQuality,
    } = useGameStore.getState();
    const preset = TIME_OF_DAY_PRESETS[timeOfDay];
    const wPreset = WEATHER_PRESETS[weather];
    const qPreset = QUALITY_PRESETS[curQuality];
    const desiredToneMapping = qPreset.postProcessing
      ? THREE.NoToneMapping
      : THREE.ACESFilmicToneMapping;
    if (state.gl.toneMapping !== desiredToneMapping) {
      state.gl.toneMapping = desiredToneMapping;
    }
    const targetPos = playerRigState.position;
    const todBlend = 1 - Math.exp(-3.0 * dt);
    const weatherBlend = 1 - Math.exp(-2.0 * dt);
    const indoorBlend = 1 - Math.exp(-4.5 * dt);

    // Smoothly blend wind & rain factors shared across grass, trees, roads, and particles
    playerRigState.lighting.windStrength = THREE.MathUtils.lerp(
      playerRigState.lighting.windStrength,
      wPreset.windStrength,
      weatherBlend
    );
    playerRigState.lighting.rainFactor = THREE.MathUtils.lerp(
      playerRigState.lighting.rainFactor,
      wPreset.rainFactor,
      weatherBlend
    );
    playerRigState.lighting.duskFactor = THREE.MathUtils.lerp(
      playerRigState.lighting.duskFactor,
      DUSK_FACTOR_BY_TIME[timeOfDay],
      todBlend
    );

    const duskFactor = playerRigState.lighting.duskFactor;
    const rainFactor = playerRigState.lighting.rainFactor;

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
    overcastTargetRef.current.copy(OVERCAST_DAY).lerp(OVERCAST_DUSK, duskFactor);
    targetFogColorRef.current.lerp(overcastTargetRef.current, wPreset.overcastTint);
    fogColorRef.current.lerp(targetFogColorRef.current, todBlend);

    const targetTurbidity = preset.skyTurbidity + wPreset.skyTurbidityAdd;
    turbidityRef.current = THREE.MathUtils.lerp(
      turbidityRef.current,
      targetTurbidity,
      todBlend
    );
    rayleighRef.current = THREE.MathUtils.lerp(
      rayleighRef.current,
      preset.skyRayleigh,
      todBlend
    );

    if (bgColorRef.current) {
      bgColorRef.current.copy(fogColorRef.current);
    }
    if (fogRef.current) {
      fogRef.current.color.copy(fogColorRef.current);
      const targetDensity = isIndoors
        ? 0.00005
        : preset.fogDensity * qPreset.fogDensityScale * wPreset.fogDensityMult;
      fogRef.current.density = THREE.MathUtils.lerp(
        fogRef.current.density,
        targetDensity,
        isIndoors ? indoorBlend : todBlend
      );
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
      // Light-space texel snapping so ±65m follow shadows never shimmer on sloped terrain
      lightFwdRef.current.copy(sunOffsetRef.current).normalize();
      lightRightRef.current.crossVectors(WORLD_UP, lightFwdRef.current);
      if (lightRightRef.current.lengthSq() < 1e-5) {
        lightRightRef.current.set(1, 0, 0);
      } else {
        lightRightRef.current.normalize();
      }
      lightUpRef.current.crossVectors(lightFwdRef.current, lightRightRef.current).normalize();

      const worldPerTexel = (SHADOW_FRUSTUM_HALF * 2) / qPreset.shadowMapSize;
      const projR = targetPos.dot(lightRightRef.current);
      const projU = targetPos.dot(lightUpRef.current);
      const projF = targetPos.dot(lightFwdRef.current);
      const snapR = Math.round(projR / worldPerTexel) * worldPerTexel;
      const snapU = Math.round(projU / worldPerTexel) * worldPerTexel;

      snappedTargetRef.current
        .set(0, 0, 0)
        .addScaledVector(lightRightRef.current, snapR)
        .addScaledVector(lightUpRef.current, snapU)
        .addScaledVector(lightFwdRef.current, projF);

      sunRef.current.position.copy(snappedTargetRef.current).add(sunOffsetRef.current);
      sunRef.current.target.position.copy(snappedTargetRef.current);
      sunRef.current.target.updateMatrixWorld();
      sunRef.current.color.copy(sunColorRef.current);

      const weatherDim = THREE.MathUtils.lerp(1, wPreset.sunDim, rainFactor * 0.9 + 0.1 * (wPreset.sunDim < 1 ? 1 : 0));
      const targetSunInt = (isIndoors ? preset.sunIntensity * 0.25 : preset.sunIntensity) * weatherDim;
      sunRef.current.intensity = THREE.MathUtils.lerp(
        sunRef.current.intensity,
        targetSunInt,
        indoorBlend
      );
    }

    if (ambRef.current) {
      const targetAmb = isIndoors
        ? Math.max(0.72, preset.ambientIntensity * 2.0)
        : preset.ambientIntensity + rainFactor * 0.1;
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
        ? Math.max(0.85, preset.hemiIntensity * 1.15)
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
        isIndoors ? 9.5 : 0,
        indoorBlend
      );
    }

    const targetExposure = isIndoors
      ? Math.min(1.18, preset.exposure * 1.12)
      : preset.exposure - rainFactor * 0.04;
    state.gl.toneMappingExposure = THREE.MathUtils.lerp(
      state.gl.toneMappingExposure,
      targetExposure,
      todBlend
    );
  });

  return (
    <>
      <color ref={bgColorRef} attach="background" args={[initialPreset.fogColor]} />
      <fogExp2
        ref={fogRef}
        attach="fog"
        args={[initialPreset.fogColor, initialPreset.fogDensity]}
      />

      <Sky
        ref={skyRef}
        distance={4500}
        sunPosition={initialPreset.sunPosition}
        turbidity={initialPreset.skyTurbidity}
        rayleigh={initialPreset.skyRayleigh}
        mieCoefficient={0.0055}
        mieDirectionalG={0.82}
      />

      {/* Zero-network procedural urban-sky IBL environment so glass & wet roads reflect sky light */}
      <Environment resolution={256} frames={1} environmentIntensity={0.45}>
        <Lightformer
          form="rect"
          intensity={1.65}
          color="#a8ccf5"
          position={[0, 14, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[34, 34, 1]}
        />
        <Lightformer
          form="ring"
          intensity={1.25}
          color="#dfe9f5"
          position={[0, 3.5, -16]}
          scale={[28, 9, 1]}
        />
        <Lightformer
          form="circle"
          intensity={3.2}
          color="#fff1d6"
          position={[14, 9, 10]}
          scale={5.5}
        />
        <Lightformer
          form="rect"
          intensity={0.45}
          color="#787266"
          position={[0, -6, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[36, 36, 1]}
        />
        <Lightformer
          form="rect"
          intensity={0.6}
          color="#c8bfb0"
          position={[-16, 2, 0]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[24, 6, 1]}
        />
        <Lightformer
          form="rect"
          intensity={0.6}
          color="#c5d0dc"
          position={[16, 2, 0]}
          rotation={[0, -Math.PI / 2, 0]}
          scale={[24, 6, 1]}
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
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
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

      {qualityPreset.postProcessing && (
        <EffectComposer multisampling={graphicsQuality === 'high' ? 4 : 0}>
          <Bloom luminanceThreshold={1.1} intensity={0.35} mipmapBlur />
          <Vignette eskil={false} offset={0.22} darkness={0.28} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </>
  );
}
