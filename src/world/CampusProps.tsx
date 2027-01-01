import { useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { QUALITY_PRESETS } from '../data/campusConfig';
import { campusMetadata } from '../data/campusMetadata';
import type { CampusOsmData } from '../data/osmTypes';
import { useGameStore } from '../stores/useGameStore';
import {
  latLonToWorldMeters,
  pointInPolygonXZ,
  pointToSegmentProjection,
  polygonBoundsXZ,
  polygonToXZ,
  type XZ,
} from './osmProjection';
import {
  computeRoundaboutElevation,
  ROUNDABOUT_CX,
  ROUNDABOUT_CZ,
} from './roundaboutLayout';
import { sampleGroundHeight, useTerrainReadyVersion } from './terrainHeight';
import { windUniforms } from './windUniforms';

const PALM_URL = encodeURI('/models/Palm Tree by Quaternius - nr1B5DbICA.glb');
const BIRCH_URL = encodeURI('/models/Birch Trees.glb');
const PINE_URL = encodeURI('/models/Pine by Quaternius - Zt62gceKXZ.glb');
const BUSHES_URL = encodeURI('/models/Bushes.glb');
const FLOWER_BUSH_URL = encodeURI('/models/Bush with Flowers by Quaternius - U1ymDy8tbY.glb');
const FLOWERS_URL = encodeURI('/models/Flowers.glb');
const ROOF_EXIT_URL = encodeURI('/models/Roof Exit.glb');

useGLTF.preload(PALM_URL);
useGLTF.preload(BIRCH_URL);
useGLTF.preload(PINE_URL);
useGLTF.preload(BUSHES_URL);
useGLTF.preload(FLOWER_BUSH_URL);
useGLTF.preload(FLOWERS_URL);
useGLTF.preload(ROOF_EXIT_URL);

const ROUNDABOUT_EXCLUSION_R = 16.5;

interface CampusPropsInput {
  data: CampusOsmData;
}

interface PropInstance {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scaleXZ: number;
  scaleY: number;
  colorHex?: string;
}

interface PreparedSubMesh {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  customDepthMaterial?: THREE.MeshDepthMaterial;
  tintable: boolean;
}

interface PreparedVariant {
  subMeshes: PreparedSubMesh[];
  dispose: () => void;
}

interface MaterialPrepResult {
  material: THREE.Material;
  customDepthMaterial?: THREE.MeshDepthMaterial;
  tintable: boolean;
  extraTextures?: THREE.Texture[];
}

function makeSeededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Re-colors Birch Trees.glb's yellow autumn leaf atlas into a neutral-bright
 * green foliage luminance map so instance tinting produces lush Islamabad
 * olive, emerald, and sunlit greens while preserving glTF `flipY = false` & alpha.
 */
function recolorYellowLeavesToGreen(
  srcTex: THREE.Texture,
  maxAniso: number
): THREE.CanvasTexture | null {
  const img = srcTex.image as (CanvasImageSource & { width?: number; height?: number }) | undefined;
  if (!img) return null;
  const w = Math.min(512, img.width || 512);
  const h = Math.min(512, img.height || 512);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, w, h);
  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(0, 0, w, h);
  } catch {
    return null;
  }
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a < 10) continue;
    const lum = (0.3 * d[i] + 0.6 * d[i + 1] + 0.1 * d[i + 2]) / 255;
    d[i] = Math.min(255, Math.round(lum * 168));
    d[i + 1] = Math.min(255, Math.round(lum * 232));
    d[i + 2] = Math.min(255, Math.round(lum * 108));
  }
  ctx.putImageData(imageData, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = srcTex.flipY;
  tex.wrapS = srcTex.wrapS;
  tex.wrapT = srcTex.wrapT;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

/** Lightweight vertex wind sway hooked to shared `windUniforms` for tree crowns. */
function applyFoliageWind(
  mat: THREE.MeshStandardMaterial,
  cacheKey: string,
  swayStart: number,
  amp: number
) {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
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
vec4 fwOrig = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float fwPhase = fwOrig.x * 0.17 + fwOrig.z * 0.21;
float fwHeight = max(0.0, position.y - ${swayStart.toFixed(2)});
float fwWave = sin(uTime * 1.45 + fwPhase) * 0.72 + sin(uTime * 3.0 + fwPhase * 1.8 + position.x * 0.75) * 0.28;
float fwAmt = fwWave * ${amp.toFixed(3)} * uWindStrength * min(1.0, fwHeight * 0.35);
transformed.x += uWindDir.x * fwAmt;
transformed.z += uWindDir.y * fwAmt;`
    );
  };
}

function setMatAnisotropy(mat: THREE.MeshStandardMaterial, maxAniso: number) {
  if (mat.map) {
    mat.map.anisotropy = maxAniso;
    mat.map.needsUpdate = true;
  }
  if (mat.normalMap) {
    mat.normalMap.anisotropy = maxAniso;
    mat.normalMap.needsUpdate = true;
  }
}

/** Converts a Quaternius `alphaMode: BLEND` foliage material to crisp alpha-cutout + speckled shadow depth material. */
function makeAlphaCutoutMaterial(
  std: THREE.MeshStandardMaterial,
  alphaTest: number,
  maxAniso: number,
  overrideMap?: THREE.Texture | null
): { depthMat: THREE.MeshDepthMaterial; mapUsed: THREE.Texture | null } {
  const mapUsed = overrideMap ?? std.map;
  if (overrideMap) {
    std.map = overrideMap;
  }
  setMatAnisotropy(std, maxAniso);
  std.transparent = false;
  std.depthWrite = true;
  std.alphaTest = alphaTest;
  std.side = THREE.DoubleSide;
  std.needsUpdate = true;

  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: mapUsed ?? undefined,
    alphaTest,
    side: THREE.DoubleSide,
  });
  return { depthMat, mapUsed };
}

/**
 * Gently straightens a steeply curving palm trunk (`Wood`) along an 8-slice
 * centerline while shifting crown meshes (`Green`/`DarkGreen`) rigidly with
 * the trunk top so fronds stay undistorted and properly attached.
 */
function straightenPalmGeometries(
  entries: { geo: THREE.BufferGeometry; mat: THREE.Material; matName: string }[],
  straightenFactor = 0.85
) {
  const wood = entries.find((e) => e.matName === 'Wood');
  if (!wood) return;
  const pos = wood.geo.getAttribute('position');
  if (!pos || pos.count === 0) return;

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(0.01, maxY - minY);
  const slices = 8;
  const sx = new Float64Array(slices);
  const sz = new Float64Array(slices);
  const cnt = new Int32Array(slices);

  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - minY) / span, 0, 1);
    const k = Math.min(slices - 1, Math.floor(t * slices));
    sx[k] += pos.getX(i);
    sz[k] += pos.getZ(i);
    cnt[k] += 1;
  }

  const cx = new Float64Array(slices);
  const cz = new Float64Array(slices);
  for (let k = 0; k < slices; k++) {
    if (cnt[k] > 0) {
      cx[k] = sx[k] / cnt[k];
      cz[k] = sz[k] / cnt[k];
    }
  }
  // Fill any empty slice via linear interpolation from nearest populated neighbors
  for (let k = 0; k < slices; k++) {
    if (cnt[k] > 0) continue;
    let prev = k - 1;
    while (prev >= 0 && cnt[prev] === 0) prev--;
    let next = k + 1;
    while (next < slices && cnt[next] === 0) next++;
    if (prev >= 0 && next < slices) {
      const f = (k - prev) / (next - prev);
      cx[k] = cx[prev] + (cx[next] - cx[prev]) * f;
      cz[k] = cz[prev] + (cz[next] - cz[prev]) * f;
    } else if (prev >= 0) {
      cx[k] = cx[prev];
      cz[k] = cz[prev];
    } else if (next < slices) {
      cx[k] = cx[next];
      cz[k] = cz[next];
    }
  }

  const baseX = cx[0];
  const baseZ = cz[0];
  const topShiftX = straightenFactor * (cx[slices - 1] - baseX);
  const topShiftZ = straightenFactor * (cz[slices - 1] - baseZ);

  const sampleCurve = (t: number): [number, number] => {
    const f = THREE.MathUtils.clamp(t, 0, 1) * (slices - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(slices - 1, i0 + 1);
    const alpha = f - i0;
    return [
      cx[i0] + (cx[i1] - cx[i0]) * alpha,
      cz[i0] + (cz[i1] - cz[i0]) * alpha,
    ];
  };

  for (const e of entries) {
    const p = e.geo.getAttribute('position');
    if (!p) continue;
    if (e.matName === 'Wood') {
      for (let i = 0; i < p.count; i++) {
        const t = THREE.MathUtils.clamp((p.getY(i) - minY) / span, 0, 1);
        const [kx, kz] = sampleCurve(t);
        p.setX(i, p.getX(i) - straightenFactor * (kx - baseX));
        p.setZ(i, p.getZ(i) - straightenFactor * (kz - baseZ));
      }
    } else {
      // Shift crown rigidly with trunk top so fronds stay intact & attached
      for (let i = 0; i < p.count; i++) {
        p.setX(i, p.getX(i) - topShiftX);
        p.setZ(i, p.getZ(i) - topShiftZ);
      }
    }
    p.needsUpdate = true;
    e.geo.computeVertexNormals();
  }
}

/**
 * Extracts a single named variant from a GLB (stripping pack world translation
 * offsets like `T.x = 153..169`, baking FBX `-90° X` rotation & `100×` scale),
 * shifts `Box3` so `minY = 0` centered at root base or bbox center, and scales
 * uniformly to `targetHeight` meters.
 */
function extractNormalizedVariant(
  scene: THREE.Object3D,
  variantName: string | null,
  targetHeight: number,
  prepareMat: (clonedMat: THREE.Material, matName: string) => MaterialPrepResult,
  options?: { pivotMode?: 'base' | 'center'; straightenPalm?: number }
): PreparedVariant {
  scene.updateMatrixWorld(true);
  const variantObj = variantName ? scene.getObjectByName(variantName) ?? scene : scene;
  const pivotMode = options?.pivotMode ?? 'center';

  const rootMat = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0, 0),
    variantObj.quaternion,
    variantObj.scale
  );
  const variantWorldInv = new THREE.Matrix4().copy(variantObj.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  const rawEntries: { geo: THREE.BufferGeometry; mat: THREE.Material; matName: string }[] = [];
  variantObj.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const geo = mesh.geometry.clone();
    relMat.multiplyMatrices(variantWorldInv, mesh.matrixWorld);
    relMat.premultiply(rootMat);
    geo.applyMatrix4(relMat);
    geo.computeVertexNormals();

    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const matName = srcMat?.name || '';
    rawEntries.push({ geo, mat: srcMat.clone(), matName });
  });

  if (rawEntries.length === 0) {
    return { subMeshes: [], dispose: () => {} };
  }

  if (options?.straightenPalm && options.straightenPalm > 0) {
    straightenPalmGeometries(rawEntries, options.straightenPalm);
  }

  const box = new THREE.Box3();
  const tmpBox = new THREE.Box3();
  for (const e of rawEntries) {
    e.geo.computeBoundingBox();
    if (e.geo.boundingBox) {
      tmpBox.copy(e.geo.boundingBox);
      box.union(tmpBox);
    }
  }

  const minY = box.min.y;
  const rawHeight = Math.max(0.05, box.max.y - box.min.y);
  let centerX = (box.min.x + box.max.x) * 0.5;
  let centerZ = (box.min.z + box.max.z) * 0.5;

  if (pivotMode === 'base') {
    const baseThresh = minY + rawHeight * 0.12;
    let sumX = 0;
    let sumZ = 0;
    let count = 0;
    for (const e of rawEntries) {
      const p = e.geo.getAttribute('position');
      if (!p) continue;
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) <= baseThresh) {
          sumX += p.getX(i);
          sumZ += p.getZ(i);
          count++;
        }
      }
    }
    if (count > 0) {
      centerX = sumX / count;
      centerZ = sumZ / count;
    }
  }

  const normScale = targetHeight / rawHeight;

  const subMeshes: PreparedSubMesh[] = [];
  const extraTextures: THREE.Texture[] = [];

  for (const e of rawEntries) {
    e.geo.translate(-centerX, -minY, -centerZ);
    e.geo.scale(normScale, normScale, normScale);
    e.geo.computeBoundingBox();
    e.geo.computeBoundingSphere();

    const prep = prepareMat(e.mat, e.matName);
    if (prep.extraTextures) {
      extraTextures.push(...prep.extraTextures);
    }
    subMeshes.push({
      geometry: e.geo,
      material: prep.material,
      customDepthMaterial: prep.customDepthMaterial,
      tintable: prep.tintable,
    });
  }

  return {
    subMeshes,
    dispose: () => {
      for (const sm of subMeshes) {
        sm.geometry.dispose();
        sm.material.dispose();
        sm.customDepthMaterial?.dispose();
      }
      for (const tex of extraTextures) {
        tex.dispose();
      }
    },
  };
}

interface InstancedVariantGroupProps {
  name: string;
  subMeshes: PreparedSubMesh[];
  instances: PropInstance[];
  useQuadrants?: boolean;
  castShadow?: boolean;
}

function InstancedBucket({
  name,
  subMeshes,
  instances,
  frustumCulled,
  castShadow,
}: {
  name: string;
  subMeshes: PreparedSubMesh[];
  instances: PropInstance[];
  frustumCulled: boolean;
  castShadow: boolean;
}) {
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);

  useEffect(() => {
    if (instances.length === 0) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let s = 0; s < subMeshes.length; s++) {
      const mesh = refs.current[s];
      if (!mesh) continue;
      const tintable = subMeshes[s].tintable;

      for (let i = 0; i < instances.length; i++) {
        const inst = instances[i];
        dummy.position.set(inst.x, inst.y, inst.z);
        dummy.rotation.set(0, inst.yaw, 0);
        dummy.scale.set(inst.scaleXZ, inst.scaleY, inst.scaleXZ);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        if (tintable && inst.colorHex) {
          color.set(inst.colorHex);
          mesh.setColorAt(i, color);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (tintable && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (frustumCulled) {
        mesh.computeBoundingSphere();
        if (mesh.boundingSphere) {
          mesh.boundingSphere.radius += 6;
        }
      }
    }
  }, [instances, subMeshes, frustumCulled]);

  if (instances.length === 0 || subMeshes.length === 0) return null;

  return (
    <>
      {subMeshes.map((sm, idx) => (
        <instancedMesh
          key={`${name}-s${idx}`}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          name={`${name}-s${idx}`}
          args={[sm.geometry, sm.material, instances.length]}
          customDepthMaterial={sm.customDepthMaterial}
          castShadow={castShadow}
          receiveShadow
          frustumCulled={frustumCulled}
        />
      ))}
    </>
  );
}

function InstancedVariantGroup({
  name,
  subMeshes,
  instances,
  useQuadrants = false,
  castShadow = true,
}: InstancedVariantGroupProps) {
  const buckets = useMemo(() => {
    if (!useQuadrants) return [{ key: 'all', list: instances }];
    const q: PropInstance[][] = [[], [], [], []];
    for (let i = 0; i < instances.length; i++) {
      const p = instances[i];
      const idx = (p.x >= 0 ? 1 : 0) + (p.z >= -20 ? 2 : 0);
      q[idx].push(p);
    }
    return q
      .map((list, idx) => ({ key: `q${idx}`, list }))
      .filter((b) => b.list.length > 0);
  }, [instances, useQuadrants]);

  if (instances.length === 0 || subMeshes.length === 0) return null;

  return (
    <>
      {buckets.map((b) => (
        <InstancedBucket
          key={`${name}-${b.key}`}
          name={`${name}-${b.key}`}
          subMeshes={subMeshes}
          instances={b.list}
          frustumCulled={useQuadrants}
          castShadow={castShadow}
        />
      ))}
    </>
  );
}

/**
 * Loads the curated lightweight GLB assets from `public/models/` once with
 * `useGLTF` and instances them across the COMSATS University Islamabad campus
 * snapped flush onto the sloped SRTM terrain with crisp alpha-cutout shadows
 * and 4-quadrant frustum culling for steady 50–60 FPS.
 */
export function CampusProps({ data }: CampusPropsInput) {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const propDensity = QUALITY_PRESETS[graphicsQuality].propDensity;
  const terrainVersion = useTerrainReadyVersion();
  const { gl } = useThree();
  const maxAniso = Math.min(8, gl.capabilities.getMaxAnisotropy());

  const palmGltf = useGLTF(PALM_URL);
  const birchGltf = useGLTF(BIRCH_URL);
  const pineGltf = useGLTF(PINE_URL);
  const bushesGltf = useGLTF(BUSHES_URL);
  const flowerBushGltf = useGLTF(FLOWER_BUSH_URL);
  const flowersGltf = useGLTF(FLOWERS_URL);
  const roofExitGltf = useGLTF(ROOF_EXIT_URL);

  // Extract, pivot-normalize, and upgrade materials once per loaded GLTF
  const variants = useMemo(() => {
    const palm = extractNormalizedVariant(
      palmGltf.scene,
      'PalmTree_2',
      7.8,
      (m, matName) => {
        const std = m as THREE.MeshStandardMaterial;
        if (matName === 'Wood') {
          std.color.set('#8f6a4b');
          std.roughness = 0.9;
          std.metalness = 0.0;
          std.envMapIntensity = 0.35;
          return { material: std, tintable: false };
        }
        if (matName === 'Green') {
          std.color.set('#58a33a');
          std.roughness = 0.78;
          std.metalness = 0.0;
          std.side = THREE.DoubleSide;
          std.envMapIntensity = 0.38;
          applyFoliageWind(std, 'comsats-glb-palm-green-v1', 5.2, 0.22);
          return { material: std, tintable: true };
        }
        std.color.set('#3d7a2b');
        std.roughness = 0.82;
        std.metalness = 0.0;
        std.side = THREE.DoubleSide;
        std.envMapIntensity = 0.36;
        applyFoliageWind(std, 'comsats-glb-palm-dark-v1', 5.2, 0.22);
        return { material: std, tintable: true };
      },
      { pivotMode: 'base', straightenPalm: 0.85 }
    );

    const prepBirchMat = (m: THREE.Material, matName: string): MaterialPrepResult => {
      const std = m as THREE.MeshStandardMaterial;
      if (matName.includes('Bark')) {
        setMatAnisotropy(std, maxAniso);
        std.color.set('#c4af98');
        std.roughness = 0.92;
        std.metalness = 0.0;
        std.envMapIntensity = 0.32;
        return { material: std, tintable: false };
      }
      const greenTex = std.map ? recolorYellowLeavesToGreen(std.map, maxAniso) : null;
      const { depthMat } = makeAlphaCutoutMaterial(std, 0.44, maxAniso, greenTex);
      std.color.set('#ffffff');
      std.roughness = 0.82;
      std.metalness = 0.0;
      std.envMapIntensity = 0.36;
      applyFoliageWind(std, 'comsats-glb-birch-wind-v1', 2.8, 0.16);
      return {
        material: std,
        customDepthMaterial: depthMat,
        tintable: true,
        extraTextures: greenTex ? [greenTex] : undefined,
      };
    };

    const birch4 = extractNormalizedVariant(birchGltf.scene, 'BirchTree_4', 6.8, prepBirchMat, { pivotMode: 'base' });
    const birch5 = extractNormalizedVariant(birchGltf.scene, 'BirchTree_5', 7.6, prepBirchMat, { pivotMode: 'base' });
    const birch1 = extractNormalizedVariant(birchGltf.scene, 'BirchTree_1', 7.2, prepBirchMat, { pivotMode: 'base' });

    const pine = extractNormalizedVariant(
      pineGltf.scene,
      'Pine_2',
      9.0,
      (m, matName) => {
        const std = m as THREE.MeshStandardMaterial;
        if (matName.includes('Bark')) {
          setMatAnisotropy(std, maxAniso);
          std.roughness = 0.92;
          std.metalness = 0.0;
          std.envMapIntensity = 0.32;
          return { material: std, tintable: false };
        }
        const { depthMat } = makeAlphaCutoutMaterial(std, 0.42, maxAniso);
        std.color.set('#d8f2b2');
        std.roughness = 0.82;
        std.metalness = 0.0;
        std.envMapIntensity = 0.34;
        applyFoliageWind(std, 'comsats-glb-pine-wind-v1', 2.4, 0.12);
        return { material: std, customDepthMaterial: depthMat, tintable: true };
      },
      { pivotMode: 'base' }
    );

    const prepBushMat = (m: THREE.Material, matName: string): MaterialPrepResult => {
      const std = m as THREE.MeshStandardMaterial;
      const { depthMat } = makeAlphaCutoutMaterial(std, 0.42, maxAniso);
      std.color.set('#ffffff');
      std.roughness = 0.84;
      std.metalness = 0.0;
      std.envMapIntensity = 0.34;
      const isLeaves = matName.includes('Leaves');
      return { material: std, customDepthMaterial: depthMat, tintable: isLeaves };
    };

    const bushPlain = extractNormalizedVariant(bushesGltf.scene, 'Bush', 1.05, prepBushMat);
    const bushFlowers = extractNormalizedVariant(bushesGltf.scene, 'Bush_Flowers', 1.1, prepBushMat);
    const plant1 = extractNormalizedVariant(bushesGltf.scene, 'Plant_1', 0.85, prepBushMat);

    const purpleBush = extractNormalizedVariant(
      flowerBushGltf.scene,
      'Bush_Common_Flowers',
      1.08,
      (m, matName) => {
        const std = m as THREE.MeshStandardMaterial;
        const { depthMat } = makeAlphaCutoutMaterial(std, 0.42, maxAniso);
        std.metalness = 0.0;
        std.envMapIntensity = 0.35;
        if (matName.includes('Leaves')) {
          std.color.set('#d4f29a');
          std.roughness = 0.84;
          return { material: std, customDepthMaterial: depthMat, tintable: false };
        }
        std.color.set('#ffffff');
        std.roughness = 0.78;
        return { material: std, customDepthMaterial: depthMat, tintable: true };
      }
    );

    const prepFlowerMat = (m: THREE.Material): MaterialPrepResult => {
      const std = m as THREE.MeshStandardMaterial;
      const { depthMat } = makeAlphaCutoutMaterial(std, 0.4, maxAniso);
      std.color.set('#ffffff');
      std.roughness = 0.8;
      std.metalness = 0.0;
      std.envMapIntensity = 0.36;
      return { material: std, customDepthMaterial: depthMat, tintable: true };
    };

    const flower2 = extractNormalizedVariant(flowersGltf.scene, 'Flower_2_Clump', 0.56, prepFlowerMat);
    const flower3 = extractNormalizedVariant(flowersGltf.scene, 'Flower_3_Clump', 0.56, prepFlowerMat);
    const flower4 = extractNormalizedVariant(flowersGltf.scene, 'Flower_4_Clump', 0.56, prepFlowerMat);

    const roofExit = extractNormalizedVariant(roofExitGltf.scene, 'RoofExit', 2.85, (m) => {
      const std = m as THREE.MeshStandardMaterial;
      std.roughness = 0.86;
      std.metalness = 0.04;
      std.envMapIntensity = 0.45;
      return { material: std, tintable: false };
    });

    return {
      palm,
      birch4,
      birch5,
      birch1,
      pine,
      bushPlain,
      bushFlowers,
      plant1,
      purpleBush,
      flower2,
      flower3,
      flower4,
      roofExit,
    };
  }, [
    palmGltf.scene,
    birchGltf.scene,
    pineGltf.scene,
    bushesGltf.scene,
    flowerBushGltf.scene,
    flowersGltf.scene,
    roofExitGltf.scene,
    maxAniso,
  ]);

  useEffect(() => {
    return () => {
      Object.values(variants).forEach((v) => v.dispose());
    };
  }, [variants]);

  // Spatial exclusion structures computed once from OSM data
  const spatial = useMemo(() => {
    const boundary = polygonToXZ(data.campusBoundary);
    const buildings = data.buildings
      .filter((b) => !b.selfIndoorRoom)
      .map((b) => {
        const poly = polygonToXZ(b.polygon);
        return poly.length >= 3 ? { poly, bounds: polygonBoundsXZ(poly) } : null;
      })
      .filter((x): x is { poly: XZ[]; bounds: { minX: number; maxX: number; minZ: number; maxZ: number } } => x !== null);

    const roadSegs: { a: XZ; b: XZ; halfW: number; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
    const footpathSegs: { a: XZ; b: XZ; width: number }[] = [];

    for (const r of data.roads) {
      if (r.isIndoor || r.points.length < 2) continue;
      const pts = r.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
      const isService = r.highway === 'service';
      const pad = r.width * 0.5 + (isService ? 1.4 : 0.75);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        roadSegs.push({
          a,
          b,
          halfW: pad,
          minX: Math.min(a[0], b[0]) - pad,
          maxX: Math.max(a[0], b[0]) + pad,
          minZ: Math.min(a[1], b[1]) - pad,
          maxZ: Math.max(a[1], b[1]) + pad,
        });
        if (!isService && r.highway !== 'steps' && r.highway !== 'ladder') {
          footpathSegs.push({ a, b, width: r.width });
        }
      }
    }

    const parkingPolys = data.areas
      .filter((a) => a.kind === 'parking')
      .map((a) => {
        const poly = polygonToXZ(a.polygon);
        return poly.length >= 3 ? { poly, bounds: polygonBoundsXZ(poly) } : null;
      })
      .filter((x): x is { poly: XZ[]; bounds: { minX: number; maxX: number; minZ: number; maxZ: number } } => x !== null);

    const isInParking = (x: number, z: number): boolean => {
      for (const p of parkingPolys) {
        if (x < p.bounds.minX || x > p.bounds.maxX || z < p.bounds.minZ || z > p.bounds.maxZ) continue;
        if (pointInPolygonXZ([x, z], p.poly)) return true;
      }
      return false;
    };

    const isBlocked = (x: number, z: number, extraRoadPad = 0): boolean => {
      if (!pointInPolygonXZ([x, z], boundary)) return true;
      if (Math.hypot(x - ROUNDABOUT_CX, z - ROUNDABOUT_CZ) < ROUNDABOUT_EXCLUSION_R) return true;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (x < b.bounds.minX - 0.8 || x > b.bounds.maxX + 0.8 || z < b.bounds.minZ - 0.8 || z > b.bounds.maxZ + 0.8) {
          continue;
        }
        if (pointInPolygonXZ([x, z], b.poly)) return true;
      }
      for (let i = 0; i < roadSegs.length; i++) {
        const s = roadSegs[i];
        const pad = s.halfW + extraRoadPad;
        if (x < s.minX - extraRoadPad || x > s.maxX + extraRoadPad || z < s.minZ - extraRoadPad || z > s.maxZ + extraRoadPad) {
          continue;
        }
        if (pointToSegmentProjection([x, z], s.a, s.b).dist < pad) return true;
      }
      return false;
    };

    return { boundary, footpathSegs, isBlocked, isInParking };
  }, [data]);

  // Compute cohesive campus-wide placements snapped flush to sloped SRTM terrain
  const placements = useMemo(() => {
    const empty: PropInstance[] = [];
    if (terrainVersion <= 0) {
      return {
        palms: empty,
        birch4: empty,
        birch5: empty,
        birch1: empty,
        pines: empty,
        bushPlain: empty,
        bushFlowers: empty,
        plant1: empty,
        purpleBush: empty,
        flower2: empty,
        flower3: empty,
        flower4: empty,
        roofExits: empty,
      };
    }

    const rand = makeSeededRand(20270202);
    const rbElev = computeRoundaboutElevation();

    const palms: PropInstance[] = [];
    const birch4: PropInstance[] = [];
    const birch5: PropInstance[] = [];
    const birch1: PropInstance[] = [];
    const pines: PropInstance[] = [];
    const bushPlain: PropInstance[] = [];
    const bushFlowers: PropInstance[] = [];
    const plant1: PropInstance[] = [];
    const purpleBush: PropInstance[] = [];
    const flower2: PropInstance[] = [];
    const flower3: PropInstance[] = [];
    const flower4: PropInstance[] = [];
    const roofExits: PropInstance[] = [];

    const palmTints = ['#ffffff', '#eafad6', '#d8f2be', '#f4ffdf'];
    const broadleafTints = ['#8fb050', '#5aa343', '#7ec452', '#488a3c', '#6fb34a'];
    const pineTints = ['#cce8a4', '#b3d98c', '#dff5be'];
    const bushTints = ['#9fd164', '#72b048', '#b4de7c', '#5b943a'];
    const purpleBloomTints = ['#e89cff', '#ff82d6', '#d48aff', '#ffa6e2'];
    const flowerClumpTints = ['#c978eb', '#e86ec2', '#a96de8', '#f59cd8'];

    const treePositions: XZ[] = [];
    const canPlaceTree = (x: number, z: number, minDist: number): boolean => {
      for (let i = 0; i < treePositions.length; i++) {
        if (Math.hypot(x - treePositions[i][0], z - treePositions[i][1]) < minDist) return false;
      }
      return true;
    };

    // 1a. 8 iconic palms standing flush on the elevated COMSATS Roundabout lawn
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.35;
      const px = ROUNDABOUT_CX + Math.cos(a) * 8.4;
      const pz = ROUNDABOUT_CZ + Math.sin(a) * 8.4;
      const py = Math.max(rbElev.terraceY - 0.14, sampleGroundHeight(px, pz, rbElev.centerY) + 0.12);
      const s = 0.92 + (i % 3) * 0.1;
      palms.push({
        x: px,
        y: py - 0.04,
        z: pz,
        yaw: a + Math.PI * 0.4,
        scaleXZ: s,
        scaleY: s * (0.96 + rand() * 0.1),
        colorHex: palmTints[i % palmTints.length],
      });
    }

    // 1b. Purple flower bushes & delicate flower clumps ringing the roundabout monument base
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + (rand() - 0.5) * 0.08;
      const r = 4.65 + (rand() - 0.5) * 0.45;
      const s = 0.86 + rand() * 0.22;
      purpleBush.push({
        x: ROUNDABOUT_CX + Math.cos(a) * r,
        y: rbElev.terraceY + 0.16,
        z: ROUNDABOUT_CZ + Math.sin(a) * r,
        yaw: rand() * Math.PI * 2,
        scaleXZ: s,
        scaleY: s * (0.9 + rand() * 0.16),
        colorHex: purpleBloomTints[Math.floor(rand() * purpleBloomTints.length)],
      });
    }
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + (rand() - 0.5) * 0.1;
      const r = 3.9 + rand() * 1.25;
      const s = 0.85 + rand() * 0.37;
      const item: PropInstance = {
        x: ROUNDABOUT_CX + Math.cos(a) * r,
        y: rbElev.terraceY + 0.2,
        z: ROUNDABOUT_CZ + Math.sin(a) * r,
        yaw: rand() * Math.PI * 2,
        scaleXZ: s,
        scaleY: s,
        colorHex: flowerClumpTints[Math.floor(rand() * flowerClumpTints.length)],
      };
      if (i % 3 === 0) flower2.push(item);
      else if (i % 3 === 1) flower3.push(item);
      else flower4.push(item);
    }

    const addBoulevardPalm = (x: number, z: number, allowCloseRoad = false) => {
      if (Math.hypot(x - ROUNDABOUT_CX, z - ROUNDABOUT_CZ) < 16.4) return;
      if (!allowCloseRoad && spatial.isBlocked(x, z, 0.35)) return;
      if (allowCloseRoad && !pointInPolygonXZ([x, z], spatial.boundary)) return;
      if (!canPlaceTree(x, z, 4.8)) return;
      const s = 0.85 + rand() * 0.35;
      palms.push({
        x,
        y: sampleGroundHeight(x, z, 0) - 0.08,
        z,
        yaw: rand() * Math.PI * 2,
        scaleXZ: s * (0.95 + rand() * 0.12),
        scaleY: s * (0.95 + rand() * 0.18),
        colorHex: palmTints[Math.floor(rand() * palmTints.length)],
      });
      treePositions.push([x, z]);
    };

    // 1c. Gate 1 Entrance Boulevard Palms (median + dual verges)
    const bx0 = 88.0;
    const bz0 = -280.0;
    const bx1 = 55.2;
    const bz1 = -224.2;
    const bdx = bx1 - bx0;
    const bdz = bz1 - bz0;
    const blen = Math.hypot(bdx, bdz);
    const bux = bdx / blen;
    const buz = bdz / blen;
    const bpx = -buz;
    const bpz = bux;
    const palmSteps = 6;
    for (let i = 0; i <= palmSteps; i++) {
      const dist = 4 + (i / palmSteps) * (blen - 6);
      const cx = bx0 + bux * dist;
      const cz = bz0 + buz * dist;
      addBoulevardPalm(cx + bpx * 11.4, cz + bpz * 11.4, false);
      addBoulevardPalm(cx - bpx * 11.4, cz - bpz * 11.4, false);
    }

    // 1d. Outer ring of majestic palms framing the Main Roundabout plaza
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      addBoulevardPalm(
        ROUNDABOUT_CX + Math.cos(a) * 19.6,
        ROUNDABOUT_CZ + Math.sin(a) * 19.6,
        false
      );
    }

    // 1e. Purple flower bushes flanking Gate 1 entrance planters
    const gateBushTarget = Math.round(16 * propDensity);
    for (let i = 0; i < palmSteps && purpleBush.length < 18 + gateBushTarget; i++) {
      const dist = 5 + (i / palmSteps) * (blen - 8);
      const cx = bx0 + bux * dist;
      const cz = bz0 + buz * dist;
      for (const side of [-1, 1]) {
        const fx = cx + bpx * side * 9.3;
        const fz = cz + bpz * side * 9.3;
        if (spatial.isBlocked(fx, fz, -0.2)) continue;
        const s = 0.85 + rand() * 0.28;
        purpleBush.push({
          x: fx,
          y: sampleGroundHeight(fx, fz, 0) - 0.04,
          z: fz,
          yaw: rand() * Math.PI * 2,
          scaleXZ: s,
          scaleY: s,
          colorHex: purpleBloomTints[Math.floor(rand() * purpleBloomTints.length)],
        });
      }
    }

    // 2. OSM Trees classified into Fan Palms, Margalla Pines, and Broadleaf (Birch re-tinted green)
    const osmTrees = data.props.filter((p) => p.kind === 'tree');
    const maxBroadleaf = Math.round(145 * propDensity);
    const maxPines = Math.round(62 * propDensity);
    const maxExtraPalms = Math.round(45 * propDensity);
    let extraPalms = 0;
    let broadleafCount = 0;

    for (let i = 0; i < osmTrees.length; i++) {
      const t = osmTrees[i];
      const [x, z] = latLonToWorldMeters(t.lat, t.lon);
      if (spatial.isBlocked(x, z, 0.2) || spatial.isInParking(x, z)) continue;

      const distToRb = Math.hypot(x - ROUNDABOUT_CX, z - ROUNDABOUT_CZ);
      const isDatePalm = t.tags?.trees === 'date_palms' || distToRb < 68;
      const isPine = t.tags?.leaf_type === 'needleleaved';

      if (isDatePalm && extraPalms < maxExtraPalms && rand() < 0.65) {
        if (!canPlaceTree(x, z, 4.8)) continue;
        const s = 0.85 + rand() * 0.35;
        palms.push({
          x,
          y: sampleGroundHeight(x, z, 0) - 0.08,
          z,
          yaw: rand() * Math.PI * 2,
          scaleXZ: s,
          scaleY: s * (0.96 + rand() * 0.16),
          colorHex: palmTints[Math.floor(rand() * palmTints.length)],
        });
        treePositions.push([x, z]);
        extraPalms++;
        continue;
      }

      if (isPine && pines.length < maxPines) {
        if (!canPlaceTree(x, z, 6.5)) continue;
        const s = 0.84 + rand() * 0.38;
        pines.push({
          x,
          y: sampleGroundHeight(x, z, 0) - 0.1,
          z,
          yaw: rand() * Math.PI * 2,
          scaleXZ: s * (0.92 + rand() * 0.16),
          scaleY: s,
          colorHex: pineTints[Math.floor(rand() * pineTints.length)],
        });
        treePositions.push([x, z]);
        continue;
      }

      if (broadleafCount >= maxBroadleaf) continue;
      if (!canPlaceTree(x, z, 6.8)) continue;

      const s = 0.82 + rand() * 0.4;
      const inst: PropInstance = {
        x,
        y: sampleGroundHeight(x, z, 0) - 0.1,
        z,
        yaw: rand() * Math.PI * 2,
        scaleXZ: s * (0.92 + rand() * 0.18),
        scaleY: s,
        colorHex: broadleafTints[Math.floor(rand() * broadleafTints.length)],
      };
      if (broadleafCount % 3 === 0) birch4.push(inst);
      else if (broadleafCount % 3 === 1) birch5.push(inst);
      else birch1.push(inst);
      treePositions.push([x, z]);
      broadleafCount++;
    }

    // 3. Bushes & Shrubs along footpaths, building corners, and palm bases
    const targetBushes = Math.round(175 * propDensity);
    const bushPositions: XZ[] = [];
    const addBushIfClear = (x: number, z: number, idx: number) => {
      if (bushPositions.length >= targetBushes) return;
      if (spatial.isBlocked(x, z, -0.2) || spatial.isInParking(x, z)) return;
      for (let i = 0; i < bushPositions.length; i++) {
        if (Math.hypot(x - bushPositions[i][0], z - bushPositions[i][1]) < 2.15) return;
      }
      const s = 0.82 + rand() * 0.4;
      const inst: PropInstance = {
        x,
        y: sampleGroundHeight(x, z, 0) - 0.05,
        z,
        yaw: rand() * Math.PI * 2,
        scaleXZ: s,
        scaleY: s * (0.9 + rand() * 0.2),
        colorHex: bushTints[Math.floor(rand() * bushTints.length)],
      };
      if (idx % 3 === 0) bushPlain.push(inst);
      else if (idx % 3 === 1) bushFlowers.push(inst);
      else plant1.push(inst);
      bushPositions.push([x, z]);
    };

    for (let i = 0; i < spatial.footpathSegs.length && bushPositions.length < targetBushes * 0.65; i += 2) {
      const seg = spatial.footpathSegs[i];
      const len = Math.hypot(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]);
      if (len < 3.4) continue;
      const dx = (seg.b[0] - seg.a[0]) / len;
      const dz = (seg.b[1] - seg.a[1]) / len;
      const nx = -dz;
      const nz = dx;
      const side = i % 4 === 0 ? 1 : -1;
      const off = seg.width * 0.5 + 1.15;
      addBushIfClear((seg.a[0] + seg.b[0]) * 0.5 + nx * off * side, (seg.a[1] + seg.b[1]) * 0.5 + nz * off * side, i);
    }

    for (let i = 0; i < palms.length && bushPositions.length < targetBushes; i++) {
      const p = palms[i];
      if (Math.hypot(p.x - ROUNDABOUT_CX, p.z - ROUNDABOUT_CZ) < 12) continue;
      const ang = rand() * Math.PI * 2;
      addBushIfClear(p.x + Math.cos(ang) * 1.55, p.z + Math.sin(ang) * 1.55, i + 1);
    }

    // 4. Subtle garden flower clumps near lawns & mosque gardens
    const extraFlowers = Math.round(50 * propDensity);
    for (let i = 0; i < extraFlowers && i < bushPositions.length; i++) {
      const bp = bushPositions[i];
      const a = rand() * Math.PI * 2;
      const fx = bp[0] + Math.cos(a) * 1.25;
      const fz = bp[1] + Math.sin(a) * 1.25;
      if (spatial.isBlocked(fx, fz, -0.3) || spatial.isInParking(fx, fz)) continue;
      const s = 0.85 + rand() * 0.35;
      const item: PropInstance = {
        x: fx,
        y: sampleGroundHeight(fx, fz, 0) - 0.02,
        z: fz,
        yaw: rand() * Math.PI * 2,
        scaleXZ: s,
        scaleY: s,
        colorHex: flowerClumpTints[Math.floor(rand() * flowerClumpTints.length)],
      };
      if (i % 3 === 0) flower2.push(item);
      else if (i % 3 === 1) flower3.push(item);
      else flower4.push(item);
    }

    // 5. Rooftop stairwell bulkheads on major flat academic roofs
    const skipRoofKeywords = ['carport', 'parking', 'bus stand', 'shed', 'greenhouse'];
    for (const b of campusMetadata.buildings) {
      if (roofExits.length >= 12) break;
      if (b.is_mosque || b.area_sqm < 450 || b.height_m < 8) continue;
      const hay = `${b.name ?? ''} ${b.building_type ?? ''}`.toLowerCase();
      if (skipRoofKeywords.some((k) => hay.includes(k))) continue;
      const cardYaw = ((roofExits.length % 4) * Math.PI) / 2;
      roofExits.push({
        x: b.position[0] + 4.5,
        y: b.roof_y - 0.05,
        z: b.position[2] + 3.0,
        yaw: cardYaw,
        scaleXZ: 1,
        scaleY: 1,
      });
    }

    return {
      palms,
      birch4,
      birch5,
      birch1,
      pines,
      bushPlain,
      bushFlowers,
      plant1,
      purpleBush,
      flower2,
      flower3,
      flower4,
      roofExits,
    };
  }, [data, propDensity, spatial, terrainVersion]);

  if (terrainVersion <= 0) return null;

  return (
    <group name="comsats-campus-props">
      <InstancedVariantGroup
        name="palm-tree"
        subMeshes={variants.palm.subMeshes}
        instances={placements.palms}
      />
      <InstancedVariantGroup
        name="birch-4"
        subMeshes={variants.birch4.subMeshes}
        instances={placements.birch4}
        useQuadrants
      />
      <InstancedVariantGroup
        name="birch-5"
        subMeshes={variants.birch5.subMeshes}
        instances={placements.birch5}
        useQuadrants
      />
      <InstancedVariantGroup
        name="birch-1"
        subMeshes={variants.birch1.subMeshes}
        instances={placements.birch1}
        useQuadrants
      />
      <InstancedVariantGroup
        name="margalla-pine"
        subMeshes={variants.pine.subMeshes}
        instances={placements.pines}
        useQuadrants
      />
      <InstancedVariantGroup
        name="bush-plain"
        subMeshes={variants.bushPlain.subMeshes}
        instances={placements.bushPlain}
      />
      <InstancedVariantGroup
        name="bush-flowers"
        subMeshes={variants.bushFlowers.subMeshes}
        instances={placements.bushFlowers}
      />
      <InstancedVariantGroup
        name="plant-1"
        subMeshes={variants.plant1.subMeshes}
        instances={placements.plant1}
      />
      <InstancedVariantGroup
        name="purple-flower-bush"
        subMeshes={variants.purpleBush.subMeshes}
        instances={placements.purpleBush}
      />
      <InstancedVariantGroup
        name="flower-2"
        subMeshes={variants.flower2.subMeshes}
        instances={placements.flower2}
        castShadow={false}
      />
      <InstancedVariantGroup
        name="flower-3"
        subMeshes={variants.flower3.subMeshes}
        instances={placements.flower3}
        castShadow={false}
      />
      <InstancedVariantGroup
        name="flower-4"
        subMeshes={variants.flower4.subMeshes}
        instances={placements.flower4}
        castShadow={false}
      />
      <InstancedVariantGroup
        name="roof-exit"
        subMeshes={variants.roofExit.subMeshes}
        instances={placements.roofExits}
      />
    </group>
  );
}
