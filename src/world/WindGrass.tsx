import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { QUALITY_PRESETS } from '../data/campusConfig';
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
import { sampleLawnGroundHeight, useTerrainReadyVersion } from './terrainHeight';
import { windUniforms } from './windUniforms';

interface WindGrassProps {
  data: CampusOsmData;
}

interface LawnPoly {
  poly: XZ[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  area: number;
  cumArea: number;
}

function makeSeededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function polyArea(pts: XZ[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) * 0.5;
}

/**
 * Compact 3-crossed tapered curved grass clump geometry (18 tris/clump)
 * with explicit `aBladeY` vertex attribute (`0` root -> `1` tip).
 */
function buildGrassClumpGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const bladeYs: number[] = [];

  const angles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
  const heights = [0.46, 0.54, 0.42];
  const halfW = 0.085;

  for (let b = 0; b < 3; b++) {
    const ang = angles[b];
    const h = heights[b];
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const lean = 0.14;
    const rx = cosA;
    const rz = -sinA;
    const fx = sinA;
    const fz = cosA;

    const addVert = (w: number, y: number, f: number, by: number) => {
      positions.push(rx * w + fx * f, y, rz * w + fz * f);
      // Upward-biased normal for soft natural daylight & shadow reception
      normals.push(fx * 0.25, 0.94, fz * 0.25);
      bladeYs.push(by);
    };

    // Lower quad (2 triangles): root (0) -> mid (0.55)
    addVert(-halfW, 0, 0, 0);
    addVert(halfW, 0, 0, 0);
    addVert(halfW * 0.58, h * 0.55, lean * 0.35, 0.55);

    addVert(-halfW, 0, 0, 0);
    addVert(halfW * 0.58, h * 0.55, lean * 0.35, 0.55);
    addVert(-halfW * 0.58, h * 0.55, lean * 0.35, 0.55);

    // Upper tip triangle: mid (0.55) -> tip (1.0)
    addVert(-halfW * 0.58, h * 0.55, lean * 0.35, 0.55);
    addVert(halfW * 0.58, h * 0.55, lean * 0.35, 0.55);
    addVert(0, h, lean, 1.0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aBladeY', new THREE.Float32BufferAttribute(bladeYs, 1));
  return geo;
}

/**
 * Scatters real 3D wind-blown grass clumps across OSM campus parks, gardens,
 * playgrounds, and Cricket Ground using a single shadow-receiving InstancedMesh.
 * Uses `sampleLawnGroundHeight` so zero grass ever grows on roads, pavers, or courts.
 */
export function WindGrass({ data }: WindGrassProps) {
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const targetCount = QUALITY_PRESETS[graphicsQuality].grassCount;
  const terrainVersion = useTerrainReadyVersion();
  const meshRef = useRef<THREE.InstancedMesh>(null);

  const geometry = useMemo(() => buildGrassClumpGeometry(), []);

  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.84,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    mat.customProgramCacheKey = () => 'comsats-wind-grass-v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.uniforms.uWindStrength = windUniforms.uWindStrength;
      shader.uniforms.uWindDir = windUniforms.uWindDir;
      shader.uniforms.uPlayerPos = windUniforms.uPlayerPos;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
attribute float aBladeY;
uniform float uTime;
uniform float uWindStrength;
uniform vec2 uWindDir;
uniform vec3 uPlayerPos;
varying float vBladeY;`
      );

      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vBladeY = aBladeY;
vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
float distToPlayer = length(instOrigin.xz - uPlayerPos.xz);
float distFade = smoothstep(72.0, 46.0, distToPlayer);
transformed *= distFade;
float gust = sin(uTime * 1.65 + dot(instOrigin.xz, uWindDir) * 0.14);
float flutter = sin(uTime * 3.4 + instOrigin.x * 0.65 + instOrigin.z * 0.55) * 0.3;
float bend = (gust * 0.24 + flutter * 0.11 + 0.07) * uWindStrength * aBladeY * aBladeY * distFade;
transformed.x += uWindDir.x * bend;
transformed.z += uWindDir.y * bend;
transformed.y -= abs(bend) * 0.18;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
varying float vBladeY;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.rgb *= mix(vec3(0.46, 0.50, 0.42), vec3(1.16, 1.12, 0.96), vBladeY);`
      );
    };
    return mat;
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  // Precompute lawn polygons, building exclusion boxes, and road exclusion segments once
  const spatial = useMemo(() => {
    const lawns: LawnPoly[] = [];
    let total = 0;

    for (const a of data.areas) {
      const isGrassKind =
        a.kind === 'park' ||
        a.kind === 'garden' ||
        a.kind === 'playground' ||
        (a.kind === 'pitch' && (a.name?.toLowerCase().includes('cricket') ?? false));
      if (!isGrassKind) continue;
      const poly = polygonToXZ(a.polygon);
      if (poly.length < 3) continue;
      const area = polyArea(poly);
      if (area < 25) continue;
      total += area;
      lawns.push({
        poly,
        bounds: polygonBoundsXZ(poly),
        area,
        cumArea: total,
      });
    }

    const buildings = data.buildings
      .map((b) => {
        const poly = polygonToXZ(b.polygon);
        if (poly.length < 3) return null;
        return { poly, bounds: polygonBoundsXZ(poly) };
      })
      .filter((x): x is { poly: XZ[]; bounds: { minX: number; maxX: number; minZ: number; maxZ: number } } => x !== null);

    const roadSegs: { a: XZ; b: XZ; halfW: number; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
    for (const r of data.roads) {
      if (r.isIndoor || r.points.length < 2) continue;
      const pts = r.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
      const pad = r.width * 0.5 + 1.0;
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
      }
    }

    return { lawns, totalArea: total, buildings, roadSegs };
  }, [data]);

  const placements = useMemo(() => {
    if (terrainVersion <= 0 || spatial.lawns.length === 0 || spatial.totalArea <= 0) {
      return [];
    }
    const rand = makeSeededRand(20261231);
    const out: { x: number; y: number; z: number; yaw: number; scaleXZ: number; scaleY: number; r: number; g: number; b: number }[] = [];
    const maxAttempts = targetCount * 5;
    const cRoot = new THREE.Color('#3d592c');
    const cOlive = new THREE.Color('#4f6b33');
    const cSun = new THREE.Color('#668741');
    const tmp = new THREE.Color();

    for (let attempt = 0; attempt < maxAttempts && out.length < targetCount; attempt++) {
      const pick = rand() * spatial.totalArea;
      let chosen = spatial.lawns[spatial.lawns.length - 1];
      for (let i = 0; i < spatial.lawns.length; i++) {
        if (pick <= spatial.lawns[i].cumArea) {
          chosen = spatial.lawns[i];
          break;
        }
      }

      const x = chosen.bounds.minX + rand() * (chosen.bounds.maxX - chosen.bounds.minX);
      const z = chosen.bounds.minZ + rand() * (chosen.bounds.maxZ - chosen.bounds.minZ);
      if (!pointInPolygonXZ([x, z], chosen.poly)) continue;

      let blocked = false;
      for (let i = 0; i < spatial.buildings.length; i++) {
        const b = spatial.buildings[i];
        if (x < b.bounds.minX || x > b.bounds.maxX || z < b.bounds.minZ || z > b.bounds.maxZ) {
          continue;
        }
        if (pointInPolygonXZ([x, z], b.poly)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      for (let i = 0; i < spatial.roadSegs.length; i++) {
        const s = spatial.roadSegs[i];
        if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
        if (pointToSegmentProjection([x, z], s.a, s.b).dist < s.halfW) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const y = sampleLawnGroundHeight(x, z);
      if (y === null) continue;

      const patch =
        0.5 +
        0.3 * Math.sin(x * 0.08 + z * 0.06) +
        0.2 * Math.cos(x * 0.19 - z * 0.14);
      if (patch < 0.48) {
        tmp.copy(cRoot).lerp(cOlive, patch / 0.48);
      } else {
        tmp.copy(cOlive).lerp(cSun, Math.min(1, (patch - 0.48) / 0.52));
      }

      out.push({
        x,
        y: y - 0.02,
        z,
        yaw: rand() * Math.PI * 2,
        scaleXZ: 0.8 + rand() * 0.7,
        scaleY: 0.65 + rand() * 0.7,
        r: tmp.r,
        g: tmp.g,
        b: tmp.b,
      });
    }

    return out;
  }, [spatial, targetCount, terrainVersion]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || placements.length === 0) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(p.scaleXZ, p.scaleY, p.scaleXZ);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setRGB(p.r, p.g, p.b);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [placements]);

  if (placements.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      name="comsats-wind-grass"
      args={[geometry, material, placements.length]}
      receiveShadow
      frustumCulled={false}
    />
  );
}
