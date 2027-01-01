import { useEffect, useMemo, useRef } from 'react';
import { Environment, Lightformer } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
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

const SHADOW_FRUSTUM_HALF = 55;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const OVERCAST_DAY = new THREE.Color('#9ab0c4');
const OVERCAST_DUSK = new THREE.Color('#232c42');

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Generates a crisp 2048x1024 equirectangular daytime Islamabad sky texture:
 * vibrant azure zenith -> cerulean mid-sky -> bright soft horizon with layered
 * sunlit white cumulus clouds that wrap seamlessly horizontally.
 */
function buildIslamabadSkyTexture(): THREE.CanvasTexture {
  const w = 2048;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(120419);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#1663b8');
  grad.addColorStop(0.24, '#247ad6');
  grad.addColorStop(0.41, '#58aff0');
  grad.addColorStop(0.495, '#bce2fc');
  grad.addColorStop(0.54, '#d3ecfd');
  grad.addColorStop(1.0, '#8db9dc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle sunlit atmospheric glow band near horizon
  const haze = ctx.createRadialGradient(w * 0.28, h * 0.43, 18, w * 0.28, h * 0.43, 360);
  haze.addColorStop(0, 'rgba(255, 251, 232, 0.55)');
  haze.addColorStop(0.35, 'rgba(255, 245, 212, 0.18)');
  haze.addColorStop(1, 'rgba(255, 245, 212, 0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, w, h);

  const drawWrapEllipse = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    fill: string | CanvasGradient
  ) => {
    for (const ox of [-w, 0, w]) {
      const x = cx + ox;
      if (x + rx < 0 || x - rx > w) continue;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(x, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  // Distant soft cumulus cloud banks along the mid-horizon sky belt (y = 26%..47%)
  const clusters = 24;
  for (let i = 0; i < clusters; i++) {
    const cx = rand() * w;
    const cy = h * (0.28 + rand() * 0.17);
    const scale = 0.72 + rand() * 0.95;
    const puffs = 6 + Math.floor(rand() * 6);

    // Cool soft-blue cloud underside shadow puffs
    for (let p = 0; p < puffs; p++) {
      const px = cx + (rand() - 0.5) * 165 * scale;
      const py = cy + (6 + rand() * 14) * scale;
      const rx = (28 + rand() * 34) * scale;
      const ry = (14 + rand() * 14) * scale;
      drawWrapEllipse(px, py, rx, ry, 'rgba(192, 219, 244, 0.55)');
    }

    // Crisp bright sunlit white cumulus puffs
    for (let p = 0; p < puffs + 2; p++) {
      const px = cx + (rand() - 0.5) * 145 * scale;
      const py = cy + (rand() - 0.65) * 24 * scale;
      const rx = (22 + rand() * 32) * scale;
      const ry = (14 + rand() * 18) * scale;
      const g = ctx.createRadialGradient(px, py - ry * 0.25, 2, px, py, Math.max(rx, ry));
      g.addColorStop(0, 'rgba(255, 255, 255, 0.84)');
      g.addColorStop(0.6, 'rgba(245, 250, 255, 0.62)');
      g.addColorStop(1, 'rgba(225, 240, 255, 0)');
      drawWrapEllipse(px, py, rx, ry, g);
    }
  }

  // Higher wispy cirrus streaks
  for (let i = 0; i < 16; i++) {
    const cx = rand() * w;
    const cy = h * (0.14 + rand() * 0.14);
    const rx = 90 + rand() * 110;
    const ry = 8 + rand() * 10;
    drawWrapEllipse(cx, cy, rx, ry, 'rgba(255, 255, 255, 0.18)');
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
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
  const skyDomeRef = useRef<THREE.Mesh>(null);
  const skyMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const skyTexture = useMemo(() => buildIslamabadSkyTexture(), []);
  useEffect(() => {
    return () => {
      skyTexture.dispose();
    };
  }, [skyTexture]);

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
  const skyTintRef = useRef(new THREE.Color('#ffffff'));
  const targetSkyTintRef = useRef(new THREE.Color('#ffffff'));
  const overcastTargetRef = useRef(new THREE.Color());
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

    // Always use native WebGL ACESFilmicToneMapping (zero post-processing overhead)
    if (state.gl.toneMapping !== THREE.ACESFilmicToneMapping) {
      state.gl.toneMapping = THREE.ACESFilmicToneMapping;
    }

    const targetPos = playerRigState.position;
    const todBlend = 1 - Math.exp(-3.0 * dt);
    const weatherBlend = 1 - Math.exp(-2.0 * dt);
    const indoorBlend = 1 - Math.exp(-4.5 * dt);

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

    // Keep sky dome vibrant during clear daytime; smoothly tint for golden-hour, dusk, rain
    if (timeOfDay === 'morning' || timeOfDay === 'noon') {
      targetSkyTintRef.current.set('#ffffff');
    } else if (timeOfDay === 'golden-hour') {
      targetSkyTintRef.current.set('#ffcfb0');
    } else {
      targetSkyTintRef.current.set('#283760');
    }
    if (rainFactor > 0.02) {
      targetSkyTintRef.current.lerp(overcastTargetRef.current, rainFactor * 0.65);
    }
    skyTintRef.current.lerp(targetSkyTintRef.current, todBlend);

    if (skyDomeRef.current) {
      skyDomeRef.current.position.set(targetPos.x, 0, targetPos.z);
      skyDomeRef.current.rotation.y += dt * 0.0045;
    }
    if (skyMatRef.current) {
      skyMatRef.current.color.copy(skyTintRef.current);
    }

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

    if (sunRef.current) {
      // Light-space texel snapping so ±55m follow shadows never shimmer on sloped terrain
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

      const weatherDim = THREE.MathUtils.lerp(
        1,
        wPreset.sunDim,
        rainFactor * 0.9 + 0.1 * (wPreset.sunDim < 1 ? 1 : 0)
      );
      const targetSunInt = (isIndoors ? preset.sunIntensity * 0.25 : preset.sunIntensity) * weatherDim;
      sunRef.current.intensity = THREE.MathUtils.lerp(
        sunRef.current.intensity,
        targetSunInt,
        indoorBlend
      );
    }

    if (ambRef.current) {
      const targetAmb = isIndoors
        ? Math.max(0.7, preset.ambientIntensity * 2.1)
        : preset.ambientIntensity + rainFactor * 0.08;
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
        ? Math.max(0.85, preset.hemiIntensity * 1.1)
        : preset.hemiIntensity;
      hemiRef.current.intensity = THREE.MathUtils.lerp(
        hemiRef.current.intensity,
        targetHemi,
        indoorBlend
      );
    }

    if (indoorBounceRef.current) {
      indoorBounceRef.current.position.set(targetPos.x, targetPos.y + 2.2, targetPos.z);
      indoorBounceRef.current.intensity = THREE.MathUtils.lerp(
        indoorBounceRef.current.intensity,
        isIndoors ? 9.5 : 0,
        indoorBlend
      );
    }

    const targetExposure = isIndoors
      ? Math.min(1.18, preset.exposure * 1.1)
      : preset.exposure - rainFactor * 0.05;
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

      {/* Vibrant clear blue Islamabad sky dome with slowly rotating sunlit white cumulus clouds */}
      <mesh ref={skyDomeRef} name="islamabad-sky-dome" renderOrder={-1000}>
        <sphereGeometry args={[1800, 32, 20]} />
        <meshBasicMaterial
          ref={skyMatRef}
          map={skyTexture}
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
          toneMapped={false}
        />
      </mesh>

      {/* Lightweight 128px procedural sky/sun/ground IBL for crisp glass reflections */}
      <Environment resolution={128} frames={1} environmentIntensity={0.42}>
        <Lightformer
          form="rect"
          intensity={1.8}
          color="#87c5ff"
          position={[0, 14, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[34, 34, 1]}
        />
        <Lightformer
          form="ring"
          intensity={1.35}
          color="#e8f3ff"
          position={[0, 4, -16]}
          scale={[28, 9, 1]}
        />
        <Lightformer
          form="circle"
          intensity={3.4}
          color="#fff4d8"
          position={[14, 10, 10]}
          scale={5.5}
        />
        <Lightformer
          form="rect"
          intensity={0.7}
          color="#c7b296"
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
        shadow-bias={-0.00035}
        shadow-normalBias={0.035}
        shadow-camera-left={-SHADOW_FRUSTUM_HALF}
        shadow-camera-right={SHADOW_FRUSTUM_HALF}
        shadow-camera-top={SHADOW_FRUSTUM_HALF}
        shadow-camera-bottom={-SHADOW_FRUSTUM_HALF}
        shadow-camera-near={1}
        shadow-camera-far={300}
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
