import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CylinderCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  getDryPalmFrondAlphaTexture,
  getPalmBarkTexture,
  getPalmFrondAlphaTexture,
  getStoneRetainingWallPBR,
  getSunlitLawnPBR,
} from './ProceduralTextures';
import { sampleGroundHeight, useTerrainReadyVersion } from './terrainHeight';
import { windUniforms } from './windUniforms';

const ROUNDABOUT_CX = 48.42;
const ROUNDABOUT_CZ = -210.48;
const ISLAND_RADIUS = 11.15;
const CURB_COUNT = 48;
const FLOWER_COUNT = 180;
const PALM_COUNT = 8;

function makeSeededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function normalizeGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

function buildMonumentPalmTrunk(): THREE.BufferGeometry {
  const h = 7.8;
  const g = new THREE.CylinderGeometry(0.16, 0.29, h, 8, 8, false);
  g.translate(0, h * 0.5, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, y / h);
    const flare = t < 0.14 ? 1 + (1 - t / 0.14) * 0.22 : 1;
    pos.setX(i, pos.getX(i) * flare + Math.sin(t * Math.PI * 0.7) * 0.2);
    pos.setZ(i, pos.getZ(i) * flare + t * t * 0.12);
  }
  g.computeVertexNormals();
  return g;
}

function buildArchedCard(
  length: number,
  width: number,
  pitch: number,
  droop: number,
  yaw: number,
  cy: number
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, length, 2, 3);
  g.translate(0, length * 0.5, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const t = py / length;
    const cup = Math.abs(px / (width * 0.5)) * 0.15 * Math.sin(t * Math.PI);
    pos.setXYZ(i, px, py * Math.sin(pitch) - t * t * droop - cup, py * Math.cos(pitch) + t * t * droop * 0.35);
  }
  g.rotateY(yaw);
  g.translate(Math.sin(Math.PI * 0.7) * 0.2, cy, 0.12);
  g.computeVertexNormals();
  return normalizeGeo(g);
}

function buildMonumentPalmCrown(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    parts.push(buildArchedCard(2.55, 2.0, 1.05, 0.9, (i / 4) * Math.PI * 2 + 0.3, 7.82));
  }
  for (let i = 0; i < 7; i++) {
    parts.push(buildArchedCard(2.95, 2.35, 0.55, 1.45, (i / 7) * Math.PI * 2 + 0.1, 7.72));
  }
  for (let i = 0; i < 6; i++) {
    parts.push(buildArchedCard(3.05, 2.25, 0.16, 1.9, (i / 6) * Math.PI * 2 + 0.5, 7.56));
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildMonumentDrySkirt(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    parts.push(buildArchedCard(1.75, 1.25, -0.78, 0.95, (i / 5) * Math.PI * 2 + 0.4, 7.35));
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildComsatsRingTextTexture(): THREE.CanvasTexture {
  const w = 2048;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Deep royal navy brushed band with silver trim rails
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#0f2854');
  grad.addColorStop(0.5, '#173d7c');
  grad.addColorStop(1, '#0d2248');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#dce4ee';
  ctx.fillRect(0, 0, w, 14);
  ctx.fillRect(0, h - 14, w, 14);
  ctx.fillStyle = '#9db2cc';
  ctx.fillRect(0, 14, w, 4);
  ctx.fillRect(0, h - 18, w, 4);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 58px "Inter", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★   COMSATS UNIVERSITY ISLAMABAD   ★', w * 0.25, h * 0.51);
  ctx.fillText('★   COMSATS UNIVERSITY ISLAMABAD   ★', w * 0.75, h * 0.51);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function buildGlobeTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const ocean = ctx.createLinearGradient(0, 0, 0, h);
  ocean.addColorStop(0, '#1e63cf');
  ocean.addColorStop(0.5, '#154ba8');
  ocean.addColorStop(1, '#103b87');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed silver latitude/longitude grid
  ctx.strokeStyle = 'rgba(218, 232, 248, 0.52)';
  ctx.lineWidth = 2;
  for (let y = 32; y < h; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let x = 0; x < w; x += 42.66) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Stylized silver continents
  ctx.fillStyle = '#dce4ef';
  const drawBlob = (cx: number, cy: number, rx: number, ry: number, rot: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawBlob(110, 95, 42, 28, -0.3);
  drawBlob(148, 165, 22, 34, 0.25);
  drawBlob(270, 86, 48, 24, 0.1);
  drawBlob(268, 146, 30, 38, -0.1);
  drawBlob(375, 96, 56, 30, -0.12);
  drawBlob(425, 174, 24, 16, 0.15);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Iconic COMSATS University Islamabad Main Roundabout Monument anchored at the
 * real OSM roundabout center `(48.42, y, -210.48)`, adapting cleanly to the
 * 1.4m east-west terrain slope with 48 black-and-white curbs, purple/magenta
 * flowerbed ring, royal-blue & silver globe emblem, rotating text ring, and
 * 8 tall alpha-cutout Islamabad fan palms.
 */
export function RoundaboutMonument() {
  const terrainVersion = useTerrainReadyVersion();
  const { gl } = useThree();
  const maxAniso = Math.min(8, gl.capabilities.getMaxAnisotropy());

  const curbsRef = useRef<THREE.InstancedMesh>(null);
  const flowersRef = useRef<THREE.InstancedMesh>(null);
  const palmTrunkRef = useRef<THREE.InstancedMesh>(null);
  const palmCrownRef = useRef<THREE.InstancedMesh>(null);
  const palmDryRef = useRef<THREE.InstancedMesh>(null);
  const globeGroupRef = useRef<THREE.Group>(null);
  const textRingRef = useRef<THREE.Mesh>(null);

  const layout = useMemo(() => {
    if (terrainVersion <= 0) return null;
    const centerY = sampleGroundHeight(ROUNDABOUT_CX, ROUNDABOUT_CZ, -2.39);
    let minRimY = Infinity;
    let maxRimY = -Infinity;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const y = sampleGroundHeight(
        ROUNDABOUT_CX + Math.cos(a) * ISLAND_RADIUS,
        ROUNDABOUT_CZ + Math.sin(a) * ISLAND_RADIUS,
        centerY
      );
      if (y < minRimY) minRimY = y;
      if (y > maxRimY) maxRimY = y;
    }
    const terraceY = Math.max(centerY + 0.72, maxRimY + 0.16);
    const skirtBottomY = minRimY - 1.9;
    const skirtHeight = terraceY - skirtBottomY;

    // 48 alternating black-and-white perimeter curbs seated directly onto local slope
    const curbs = Array.from({ length: CURB_COUNT }, (_, i) => {
      const a = (i / CURB_COUNT) * Math.PI * 2;
      const x = ROUNDABOUT_CX + Math.cos(a) * (ISLAND_RADIUS + 0.08);
      const z = ROUNDABOUT_CZ + Math.sin(a) * (ISLAND_RADIUS + 0.08);
      const gy = sampleGroundHeight(x, z, centerY);
      return {
        x,
        y: gy + 0.15,
        z,
        yaw: -a + Math.PI * 0.5,
        isWhite: i % 2 === 0,
      };
    });

    // 8 tall Islamabad fan palms positioned on the elevated lawn ring (R = 8.4m)
    const palms = Array.from({ length: PALM_COUNT }, (_, i) => {
      const a = (i / PALM_COUNT) * Math.PI * 2 + 0.35;
      const px = ROUNDABOUT_CX + Math.cos(a) * 8.4;
      const pz = ROUNDABOUT_CZ + Math.sin(a) * 8.4;
      const frac = 1 - Math.pow(8.4 / ISLAND_RADIUS, 2);
      const py = THREE.MathUtils.lerp(centerY + 0.08, terraceY, Math.min(1, frac * 1.1));
      return {
        x: px,
        y: Math.max(py, sampleGroundHeight(px, pz, centerY) + 0.15) - 0.12,
        z: pz,
        yaw: a + Math.PI * 0.4,
        scale: 0.94 + (i % 3) * 0.11,
      };
    });

    // ~180 purple, magenta, and pink floral clusters ringing the monument base
    const rand = makeSeededRand(33652);
    const flowerColors = ['#8b3fa8', '#a33aa3', '#c9368e', '#e458a8', '#7a3196'];
    const flowers = Array.from({ length: FLOWER_COUNT }, () => {
      const a = rand() * Math.PI * 2;
      const r = 3.85 + rand() * 1.45;
      return {
        x: ROUNDABOUT_CX + Math.cos(a) * r,
        y: terraceY + 0.28 + rand() * 0.18,
        z: ROUNDABOUT_CZ + Math.sin(a) * r,
        sx: 0.26 + rand() * 0.16,
        sy: 0.2 + rand() * 0.14,
        color: flowerColors[Math.floor(rand() * flowerColors.length)],
      };
    });

    return { centerY, terraceY, skirtBottomY, skirtHeight, curbs, palms, flowers };
  }, [terrainVersion]);

  // Geometries & textures
  const assets = useMemo(() => {
    const lawnPbr = getSunlitLawnPBR();
    const lawnMap = lawnPbr.map.clone();
    lawnMap.needsUpdate = true;
    lawnMap.repeat.set(4, 4);
    lawnMap.anisotropy = maxAniso;
    const lawnBump = lawnPbr.bumpMap.clone();
    lawnBump.needsUpdate = true;
    lawnBump.repeat.set(4, 4);

    const stonePbr = getStoneRetainingWallPBR();
    const stoneMap = stonePbr.map.clone();
    stoneMap.needsUpdate = true;
    stoneMap.repeat.set(16, 1);
    stoneMap.anisotropy = maxAniso;

    const ringTextTex = buildComsatsRingTextTexture();
    const globeTex = buildGlobeTexture();

    const palmBarkTex = getPalmBarkTexture();
    const palmFrondTex = getPalmFrondAlphaTexture();
    const dryFrondTex = getDryPalmFrondAlphaTexture();
    palmBarkTex.anisotropy = maxAniso;
    palmFrondTex.anisotropy = maxAniso;
    dryFrondTex.anisotropy = maxAniso;

    const curbGeo = new THREE.BoxGeometry(1.48, 0.36, 0.36);
    const flowerGeo = new THREE.DodecahedronGeometry(1, 0);
    const palmTrunkGeo = buildMonumentPalmTrunk();
    const palmCrownGeo = buildMonumentPalmCrown();
    const palmDryGeo = buildMonumentDrySkirt();

    // Gently crowned circular lawn mound (y=0 at center -> y=-0.38 at rim)
    const lawnGeo = new THREE.CylinderGeometry(ISLAND_RADIUS, ISLAND_RADIUS, 0.24, 48, 1);
    const palmTrunkMat = new THREE.MeshStandardMaterial({
      map: palmBarkTex,
      roughness: 0.92,
      metalness: 0.0,
    });
    const palmCrownMat = new THREE.MeshStandardMaterial({
      map: palmFrondTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
    });
    palmCrownMat.customProgramCacheKey = () => 'comsats-monument-palm-wind-v1';
    palmCrownMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.uniforms.uWindStrength = windUniforms.uWindStrength;
      shader.uniforms.uWindDir = windUniforms.uWindDir;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWindStrength;
uniform vec2 uWindDir;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float mpH = max(0.0, position.y - 6.0);
float mpW = sin(uTime * 1.5 + position.x * 0.4 + instanceMatrix[3][0] * 0.2) * 0.22 * uWindStrength * min(1.0, mpH * 0.45);
transformed.x += uWindDir.x * mpW;
transformed.z += uWindDir.y * mpW;`
      );
    };

    const palmDryMat = new THREE.MeshStandardMaterial({
      map: dryFrondTex,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.0,
    });

    const palmDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: palmFrondTex,
      alphaTest: 0.45,
    });
    const dryPalmDepthMat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: dryFrondTex,
      alphaTest: 0.45,
    });

    return {
      lawnMap,
      lawnBump,
      stoneMap,
      ringTextTex,
      globeTex,
      curbGeo,
      flowerGeo,
      palmTrunkGeo,
      palmCrownGeo,
      palmDryGeo,
      lawnGeo,
      palmTrunkMat,
      palmCrownMat,
      palmDryMat,
      palmDepthMat,
      dryPalmDepthMat,
    };
  }, [maxAniso]);

  useEffect(() => {
    return () => {
      assets.lawnMap.dispose();
      assets.lawnBump.dispose();
      assets.stoneMap.dispose();
      assets.ringTextTex.dispose();
      assets.globeTex.dispose();
      assets.curbGeo.dispose();
      assets.flowerGeo.dispose();
      assets.palmTrunkGeo.dispose();
      assets.palmCrownGeo.dispose();
      assets.palmDryGeo.dispose();
      assets.lawnGeo.dispose();
      assets.palmTrunkMat.dispose();
      assets.palmCrownMat.dispose();
      assets.palmDryMat.dispose();
      assets.palmDepthMat.dispose();
      assets.dryPalmDepthMat.dispose();
    };
  }, [assets]);

  useEffect(() => {
    if (!layout) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    if (curbsRef.current) {
      layout.curbs.forEach((c, i) => {
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, c.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        curbsRef.current!.setMatrixAt(i, dummy.matrix);
        color.set(c.isWhite ? '#f5f4f0' : '#1e2228');
        curbsRef.current!.setColorAt(i, color);
      });
      curbsRef.current.instanceMatrix.needsUpdate = true;
      if (curbsRef.current.instanceColor) curbsRef.current.instanceColor.needsUpdate = true;
    }

    if (flowersRef.current) {
      layout.flowers.forEach((f, i) => {
        dummy.position.set(f.x, f.y, f.z);
        dummy.rotation.set(0, i * 1.1, 0);
        dummy.scale.set(f.sx, f.sy, f.sx);
        dummy.updateMatrix();
        flowersRef.current!.setMatrixAt(i, dummy.matrix);
        color.set(f.color);
        flowersRef.current!.setColorAt(i, color);
      });
      flowersRef.current.instanceMatrix.needsUpdate = true;
      if (flowersRef.current.instanceColor) flowersRef.current.instanceColor.needsUpdate = true;
    }

    const uploadPalms = (mesh: THREE.InstancedMesh | null) => {
      if (!mesh) return;
      layout.palms.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(p.scale, p.scale, p.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    uploadPalms(palmTrunkRef.current);
    uploadPalms(palmCrownRef.current);
    uploadPalms(palmDryRef.current);
  }, [layout]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    if (textRingRef.current) {
      textRingRef.current.rotation.y += dt * 0.14;
    }
    if (globeGroupRef.current) {
      globeGroupRef.current.rotation.y -= dt * 0.06;
    }
  });

  if (!layout) return null;
  const { terraceY, skirtBottomY, skirtHeight } = layout;

  return (
    <group name="comsats-main-roundabout-monument">
      {/* Deep stone retaining skirt covering the 1.4m east-west terrain slope */}
      <mesh
        position={[ROUNDABOUT_CX, skirtBottomY + skirtHeight * 0.5, ROUNDABOUT_CZ]}
        receiveShadow
        castShadow
      >
        <cylinderGeometry args={[ISLAND_RADIUS, ISLAND_RADIUS + 0.18, skirtHeight, 48, 1, true]} />
        <meshStandardMaterial map={assets.stoneMap} roughness={0.9} metalness={0.0} />
      </mesh>

      {/* Elevated bright sunlit green circular lawn */}
      <mesh
        geometry={assets.lawnGeo}
        position={[ROUNDABOUT_CX, terraceY - 0.12, ROUNDABOUT_CZ]}
        receiveShadow
      >
        <meshStandardMaterial
          map={assets.lawnMap}
          bumpMap={assets.lawnBump}
          bumpScale={0.03}
          roughness={0.92}
          metalness={0.0}
        />
      </mesh>

      {/* 48 raised alternating black-and-white perimeter curbs */}
      <instancedMesh
        ref={curbsRef}
        name="roundabout-bw-curbs"
        args={[assets.curbGeo, undefined, CURB_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
      >
        <meshStandardMaterial roughness={0.8} metalness={0.0} />
      </instancedMesh>

      {/* Cream sandstone flowerbed curb ring */}
      <mesh position={[ROUNDABOUT_CX, terraceY + 0.14, ROUNDABOUT_CZ]} castShadow receiveShadow>
        <cylinderGeometry args={[5.55, 5.68, 0.3, 36]} />
        <meshStandardMaterial color="#f0e4cf" roughness={0.82} metalness={0.0} />
      </mesh>
      {/* Rich soil + dark foliage flowerbed base */}
      <mesh position={[ROUNDABOUT_CX, terraceY + 0.21, ROUNDABOUT_CZ]} receiveShadow>
        <cylinderGeometry args={[5.25, 5.25, 0.22, 32]} />
        <meshStandardMaterial color="#2e5928" roughness={0.94} metalness={0.0} />
      </mesh>

      {/* Purple & magenta flowerbed clusters */}
      <instancedMesh
        ref={flowersRef}
        name="roundabout-flowerbed"
        args={[assets.flowerGeo, undefined, FLOWER_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
      >
        <meshStandardMaterial roughness={0.78} metalness={0.0} />
      </instancedMesh>

      {/* Multi-tiered sandstone & dark granite monument pedestal */}
      <group position={[ROUNDABOUT_CX, terraceY, ROUNDABOUT_CZ]}>
        <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[3.45, 3.65, 0.9, 12]} />
          <meshStandardMaterial color="#efe3cf" roughness={0.78} metalness={0.02} />
        </mesh>
        <mesh position={[0, 1.15, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[2.35, 2.65, 0.55, 16]} />
          <meshStandardMaterial color="#1f2d42" roughness={0.42} metalness={0.28} />
        </mesh>
        <mesh position={[0, 1.48, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[2.0, 2.08, 0.14, 24]} />
          <meshStandardMaterial color="#d4b15f" roughness={0.32} metalness={0.78} />
        </mesh>
        <mesh position={[0, 2.15, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[1.15, 1.55, 1.25, 16]} />
          <meshStandardMaterial color="#f5ede0" roughness={0.68} metalness={0.04} />
        </mesh>
        <mesh position={[0, 2.86, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[1.38, 1.18, 0.22, 24]} />
          <meshStandardMaterial color="#1c2a3e" roughness={0.38} metalness={0.35} />
        </mesh>

        {/* Royal-blue & silver globe emblem */}
        <group position={[0, 4.78, 0]}>
          <group ref={globeGroupRef}>
            <mesh castShadow receiveShadow>
              <sphereGeometry args={[1.65, 32, 24]} />
              <meshStandardMaterial
                map={assets.globeTex}
                metalness={0.42}
                roughness={0.22}
                envMapIntensity={1.25}
              />
            </mesh>
            {/* Raised metallic silver meridian arcs */}
            <mesh castShadow>
              <torusGeometry args={[1.69, 0.048, 10, 40]} />
              <meshStandardMaterial color="#dce4ee" metalness={0.86} roughness={0.2} />
            </mesh>
            <mesh rotation={[0, Math.PI * 0.5, 0]} castShadow>
              <torusGeometry args={[1.69, 0.048, 10, 40]} />
              <meshStandardMaterial color="#dce4ee" metalness={0.86} roughness={0.2} />
            </mesh>
            <mesh rotation={[Math.PI * 0.5, 0, 0]}>
              <torusGeometry args={[1.69, 0.04, 8, 40]} />
              <meshStandardMaterial color="#dce4ee" metalness={0.86} roughness={0.2} />
            </mesh>
          </group>

          {/* Tilted slowly rotating circular "COMSATS UNIVERSITY ISLAMABAD" band */}
          <group rotation={[0.24, 0, -0.1]}>
            <mesh ref={textRingRef} castShadow>
              <cylinderGeometry args={[2.48, 2.48, 0.48, 48, 1, true]} />
              <meshStandardMaterial
                map={assets.ringTextTex}
                side={THREE.DoubleSide}
                metalness={0.35}
                roughness={0.28}
                envMapIntensity={1.0}
              />
            </mesh>
          </group>
        </group>
      </group>

      {/* 8 tall alpha-cutout Islamabad fan palms framing the globe monument */}
      <instancedMesh
        ref={palmTrunkRef}
        name="roundabout-palm-trunks"
        args={[assets.palmTrunkGeo, assets.palmTrunkMat, PALM_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={palmCrownRef}
        name="roundabout-palm-crowns"
        args={[assets.palmCrownGeo, assets.palmCrownMat, PALM_COUNT]}
        customDepthMaterial={assets.palmDepthMat}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={palmDryRef}
        name="roundabout-palm-dry-fronds"
        args={[assets.palmDryGeo, assets.palmDryMat, PALM_COUNT]}
        customDepthMaterial={assets.dryPalmDepthMat}
        castShadow
        receiveShadow
        frustumCulled={false}
      />

      {/* Lightweight single cylinder collider around the central monument pedestal */}
      <RigidBody type="fixed" colliders={false} friction={0.4}>
        <CylinderCollider args={[2.2, 3.65]} position={[ROUNDABOUT_CX, terraceY + 2.0, ROUNDABOUT_CZ]} />
      </RigidBody>
    </group>
  );
}
