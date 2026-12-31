import * as THREE from 'three';

/**
 * Shared mutable GLSL shader uniforms updated once per frame in `WindTrees`
 * so 3D grass blades, tree canopies, and ambient particles sway in phase
 * across the campus with zero React re-renders.
 */
export const windUniforms = {
  uTime: { value: 0 },
  uWindStrength: { value: 0.55 },
  uWindDir: { value: new THREE.Vector2(0.78, 0.625) },
  uPlayerPos: { value: new THREE.Vector3(86.9, 1.4, -284.1) },
  uRainFactor: { value: 0 },
};

/**
 * Clones a merged tree canopy geometry and runs a fast Union-Find pass over
 * spatially welded triangles so each individual tree crown gets its own
 * normalized height sway weight (`aSwayWeight`) and wind phase (`aTreePhase`).
 */
export function prepareWindFoliageGeometry(srcGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = srcGeo.clone();
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return geo;

  const count = posAttr.count;
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;

  const find = (a: number): number => {
    let r = a;
    while (parent[r] !== r) r = parent[r];
    let cur = a;
    while (parent[cur] !== r) {
      const next = parent[cur];
      parent[cur] = r;
      cur = next;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  // Weld coincident vertices first so flat-shaded crowns stay unified per tree
  const weldMap = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(posAttr.getX(i) * 20)}:${Math.round(posAttr.getY(i) * 20)}:${Math.round(posAttr.getZ(i) * 20)}`;
    const prev = weldMap.get(key);
    if (prev === undefined) {
      weldMap.set(key, i);
    } else {
      union(prev, i);
    }
  }

  // Union vertices connected by triangles
  const idx = geo.getIndex();
  if (idx) {
    const arr = idx.array;
    for (let i = 0; i < arr.length; i += 3) {
      union(arr[i], arr[i + 1]);
      union(arr[i + 1], arr[i + 2]);
    }
  } else {
    for (let i = 0; i + 2 < count; i += 3) {
      union(i, i + 1);
      union(i + 1, i + 2);
    }
  }

  const minYMap = new Map<number, number>();
  const maxYMap = new Map<number, number>();
  const sumXMap = new Map<number, number>();
  const sumZMap = new Map<number, number>();
  const cntMap = new Map<number, number>();

  for (let i = 0; i < count; i++) {
    const r = find(i);
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const curMin = minYMap.get(r);
    if (curMin === undefined || y < curMin) minYMap.set(r, y);
    const curMax = maxYMap.get(r);
    if (curMax === undefined || y > curMax) maxYMap.set(r, y);
    sumXMap.set(r, (sumXMap.get(r) ?? 0) + x);
    sumZMap.set(r, (sumZMap.get(r) ?? 0) + z);
    cntMap.set(r, (cntMap.get(r) ?? 0) + 1);
  }

  const swayWeights = new Float32Array(count);
  const treePhases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const r = find(i);
    const y = posAttr.getY(i);
    const minY = minYMap.get(r) ?? y;
    const maxY = maxYMap.get(r) ?? y + 1;
    const span = Math.max(1.2, maxY - minY);
    swayWeights[i] = THREE.MathUtils.clamp((y - minY) / span, 0.1, 1.0);

    const n = cntMap.get(r) ?? 1;
    const cx = (sumXMap.get(r) ?? 0) / n;
    const cz = (sumZMap.get(r) ?? 0) / n;
    const s = Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453;
    treePhases[i] = (s - Math.floor(s)) * Math.PI * 2;
  }

  geo.setAttribute('aSwayWeight', new THREE.BufferAttribute(swayWeights, 1));
  geo.setAttribute('aTreePhase', new THREE.BufferAttribute(treePhases, 1));
  return geo;
}

/**
 * Injects synchronized vertex wind sway onto tree foliage `MeshStandardMaterial`s
 * while keeping real sun shadows, fog, and PBR lighting intact.
 */
export function applyTreeWindShader(material: THREE.MeshStandardMaterial): void {
  material.customProgramCacheKey = () => 'comsats-wind-tree-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.uniforms.uWindDir = windUniforms.uWindDir;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
attribute float aSwayWeight;
attribute float aTreePhase;
uniform float uTime;
uniform float uWindStrength;
uniform vec2 uWindDir;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
float windWave = sin(uTime * 1.45 + aTreePhase + position.x * 0.08 + position.z * 0.06);
float leafFlutter = sin(uTime * 3.8 + aTreePhase * 2.1 + position.y * 1.7 + position.x * 0.9) * 0.25;
float swayAmt = (windWave * 0.19 + leafFlutter * 0.08) * uWindStrength * aSwayWeight;
transformed.x += uWindDir.x * swayAmt;
transformed.z += uWindDir.y * swayAmt;
transformed.y -= abs(swayAmt) * 0.12;`
    );
  };
}
