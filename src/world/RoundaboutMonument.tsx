import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CylinderCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import {
  getStoneRetainingWallPBR,
  getSunlitLawnPBR,
} from './ProceduralTextures';
import {
  computeRoundaboutElevation,
  ROUNDABOUT_CX,
  ROUNDABOUT_CZ,
  ROUNDABOUT_ISLAND_RADIUS,
} from './roundaboutLayout';
import { sampleGroundHeight, useTerrainReadyVersion } from './terrainHeight';

const CURB_COUNT = 48;

function buildComsatsRingTextTexture(): THREE.CanvasTexture {
  const w = 2048;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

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
 * 1.4m east-west terrain slope with 48 black-and-white curbs, sandstone planter
 * ring, royal-blue & silver globe emblem, and rotating text band.
 * Palms, purple flower bushes, and flower clumps are populated by `CampusProps.tsx`
 * using the real Quaternius GLB assets in `public/models/`.
 */
export function RoundaboutMonument() {
  const terrainVersion = useTerrainReadyVersion();
  const { gl } = useThree();
  const maxAniso = Math.min(8, gl.capabilities.getMaxAnisotropy());

  const curbsRef = useRef<THREE.InstancedMesh>(null);
  const globeGroupRef = useRef<THREE.Group>(null);
  const textRingRef = useRef<THREE.Mesh>(null);

  const layout = useMemo(() => {
    if (terrainVersion <= 0) return null;
    const elev = computeRoundaboutElevation();

    const curbs = Array.from({ length: CURB_COUNT }, (_, i) => {
      const a = (i / CURB_COUNT) * Math.PI * 2;
      const x = ROUNDABOUT_CX + Math.cos(a) * (ROUNDABOUT_ISLAND_RADIUS + 0.08);
      const z = ROUNDABOUT_CZ + Math.sin(a) * (ROUNDABOUT_ISLAND_RADIUS + 0.08);
      const gy = sampleGroundHeight(x, z, elev.centerY);
      return {
        x,
        y: gy + 0.15,
        z,
        yaw: -a + Math.PI * 0.5,
        isWhite: i % 2 === 0,
      };
    });

    return { ...elev, curbs };
  }, [terrainVersion]);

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
    const curbGeo = new THREE.BoxGeometry(1.48, 0.36, 0.36);
    const lawnGeo = new THREE.CylinderGeometry(
      ROUNDABOUT_ISLAND_RADIUS,
      ROUNDABOUT_ISLAND_RADIUS,
      0.24,
      48,
      1
    );

    return {
      lawnMap,
      lawnBump,
      stoneMap,
      ringTextTex,
      globeTex,
      curbGeo,
      lawnGeo,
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
      assets.lawnGeo.dispose();
    };
  }, [assets]);

  useEffect(() => {
    if (!layout || !curbsRef.current) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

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
        <cylinderGeometry
          args={[ROUNDABOUT_ISLAND_RADIUS, ROUNDABOUT_ISLAND_RADIUS + 0.18, skirtHeight, 48, 1, true]}
        />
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

      {/* Lightweight single cylinder collider around the central monument pedestal */}
      <RigidBody type="fixed" colliders={false} friction={0.4}>
        <CylinderCollider args={[2.2, 3.65]} position={[ROUNDABOUT_CX, terraceY + 2.0, ROUNDABOUT_CZ]} />
      </RigidBody>
    </group>
  );
}
