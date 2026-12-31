import { useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { playerRigState } from '../player/playerRigState';
import {
  setCampusTerrainMeshes,
  setGlbStreetlampPositions,
} from './terrainHeight';
import { applyTreeWindShader, prepareWindFoliageGeometry } from './windUniforms';

const CAMPUS_GLB_URL = '/models/comsats_campus.glb';

// Module-level sets avoid mutating React refs/memo objects inside useFrame (oxlint clean)
const activeDuskFacadeMaterials = new Set<THREE.MeshStandardMaterial>();
const activeWetRoadMaterials = new Set<THREE.MeshStandardMaterial>();
const activeLampGlowMaterials = new Set<THREE.MeshStandardMaterial>();
const activeGateSignMaterials = new Set<THREE.MeshStandardMaterial>();

useGLTF.preload(CAMPUS_GLB_URL);

const COLLIDABLE_NAMES = new Set([
  'terrain_satellite',
  'campus_roads_asphalt',
  'campus_footpaths_pavers',
  'campus_sports_courts',
  'buildings_academic_facades',
  'buildings_terracotta_facades',
  'buildings_mosque_facades',
  'buildings_utility_facades',
  'buildings_roofs',
  'campus_perimeter_wall',
]);

const WALKABLE_SURFACE_NAMES = new Set([
  'terrain_satellite',
  'campus_roads_asphalt',
  'campus_footpaths_pavers',
  'campus_sports_courts',
]);

const NO_CAST_SHADOW_NAMES = new Set([
  'terrain_satellite',
  'terrain_skirt',
  'campus_roads_asphalt',
  'campus_footpaths_pavers',
  'campus_sports_courts',
  'campus_streetlamps_glow',
  'greenhouse_glass_panels',
]);

const FOLIAGE_WIND_NAMES = new Set([
  'campus_trees_pine_deep',
  'campus_trees_broadleaf_olive',
  'campus_trees_sunlit_palm',
]);

const DUSK_FACADE_MATERIAL_NAMES = new Set([
  'comsats_academic_pbr',
  'comsats_terracotta_pbr',
  'comsats_mosque_pbr',
  'comsats_utility_facade',
  'comsats_academic_facade',
  'comsats_terracotta_facade',
  'comsats_mosque_facade',
]);

const WET_ROAD_MATERIAL_NAMES = new Set([
  'campus_roads_asphalt',
  'campus_footpaths_pavers',
]);

const REFLECTIVE_GLASS_MATERIAL_NAMES = new Set([
  'greenhouse_translucent_glass',
  'comsats_solar_panels',
]);

function applyMaxAnisotropy(mat: THREE.MeshStandardMaterial, anisotropy: number) {
  const slots: (THREE.Texture | null | undefined)[] = [
    mat.map,
    mat.normalMap,
    mat.roughnessMap,
    mat.metalnessMap,
    mat.emissiveMap,
    mat.aoMap,
  ];
  for (const tex of slots) {
    if (tex) {
      tex.anisotropy = anisotropy;
      tex.needsUpdate = true;
    }
  }
}

/** Cluster `campus_streetlamps_glow` vertices into the 56 unique LED fixture centroids. */
function extractStreetlampCentroids(
  geometry: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4
): [number, number, number][] {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return [];
  const clusters: { sx: number; sy: number; sz: number; n: number; cx: number; cy: number; cz: number }[] = [];
  const v = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(matrixWorld);
    let matched = false;
    for (const c of clusters) {
      if (
        Math.abs(c.cx - v.x) < 0.85 &&
        Math.abs(c.cy - v.y) < 0.85 &&
        Math.abs(c.cz - v.z) < 0.85
      ) {
        c.sx += v.x;
        c.sy += v.y;
        c.sz += v.z;
        c.n += 1;
        c.cx = c.sx / c.n;
        c.cy = c.sy / c.n;
        c.cz = c.sz / c.n;
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({ sx: v.x, sy: v.y, sz: v.z, n: 1, cx: v.x, cy: v.y, cz: v.z });
    }
  }

  return clusters.map((c) => [c.cx, c.cy, c.cz]);
}

/**
 * Loads the upgraded 6.49 MB COMSATS University Islamabad 3D diorama GLB
 * (30 PBR meshes/materials: zoom-19 satellite terrain, asphalt roads & curbs,
 * paver footpaths, sports courts, normal+MR mapped academic/terracotta/mosque
 * facades, solar panels, greenhouse glass, Gate 1 sign & boom barriers,
 * 56 LED streetlamps, benches, and 3 distinct wind-swaying tree species).
 */
export function CampusGlbWorld() {
  const { scene } = useGLTF(CAMPUS_GLB_URL);
  const { gl } = useThree();
  const maxAniso = Math.min(8, gl.capabilities.getMaxAnisotropy());

  const {
    collidableGroup,
    visualOnlyGroup,
    walkableMeshes,
    clonedMaterials,
    clonedGeometries,
    duskFacadeMats,
    wetRoadMats,
    lampGlowMats,
    gateSignMats,
    lampCentroids,
  } = useMemo(() => {
    const colGroup = new THREE.Group();
    colGroup.name = 'comsats-glb-collidable';
    const visGroup = new THREE.Group();
    visGroup.name = 'comsats-glb-visual-only';

    const walkableList: THREE.Object3D[] = [];
    const matsToDispose: THREE.Material[] = [];
    const geosToDispose: THREE.BufferGeometry[] = [];
    const duskList: THREE.MeshStandardMaterial[] = [];
    const roadList: THREE.MeshStandardMaterial[] = [];
    const lampList: THREE.MeshStandardMaterial[] = [];
    const gateList: THREE.MeshStandardMaterial[] = [];
    let lamps: [number, number, number][] = [];

    scene.updateMatrixWorld(true);

    scene.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const srcMesh = obj as THREE.Mesh;
      const meshName = srcMesh.name || srcMesh.parent?.name || '';

      let meshGeo = srcMesh.geometry;
      if (FOLIAGE_WIND_NAMES.has(meshName)) {
        meshGeo = prepareWindFoliageGeometry(srcMesh.geometry);
        geosToDispose.push(meshGeo);
      }

      const clonedMesh = new THREE.Mesh(meshGeo);
      clonedMesh.name = meshName;

      srcMesh.matrixWorld.decompose(
        clonedMesh.position,
        clonedMesh.quaternion,
        clonedMesh.scale
      );

      clonedMesh.receiveShadow = meshName !== 'campus_streetlamps_glow';
      clonedMesh.castShadow = !NO_CAST_SHADOW_NAMES.has(meshName);

      if (meshName === 'campus_streetlamps_glow') {
        lamps = extractStreetlampCentroids(srcMesh.geometry, srcMesh.matrixWorld);
      }

      const srcMats = Array.isArray(srcMesh.material)
        ? srcMesh.material
        : [srcMesh.material];

      const nextMats = srcMats.map((m) => {
        const cm = m.clone();
        matsToDispose.push(cm);

        if ((cm as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = cm as THREE.MeshStandardMaterial;
          applyMaxAnisotropy(std, maxAniso);

          if (FOLIAGE_WIND_NAMES.has(meshName)) {
            applyTreeWindShader(std);
            std.roughness = 0.85;
            std.envMapIntensity = 0.45;
          }

          if (std.name === 'comsats_satellite_terrain_z19' || std.name === 'comsats_satellite_terrain') {
            std.roughness = 0.94;
            std.metalness = 0;
            std.envMapIntensity = 0.35;
          } else if (WET_ROAD_MATERIAL_NAMES.has(std.name)) {
            std.roughness = 0.85;
            std.metalness = 0.02;
            std.envMapIntensity = 0.55;
            roadList.push(std);
          } else if (DUSK_FACADE_MATERIAL_NAMES.has(std.name)) {
            // Preserve roughness=1.0/metalness=1.0 on MR-mapped PBR facades so matte brick vs glass stays accurate
            if (std.name === 'comsats_utility_facade') {
              std.roughness = 0.82;
              std.metalness = 0.04;
            }
            std.envMapIntensity = 1.15;
            std.emissive = new THREE.Color('#ffd08a');
            std.emissiveIntensity = 0;
            duskList.push(std);
          } else if (REFLECTIVE_GLASS_MATERIAL_NAMES.has(std.name)) {
            std.envMapIntensity = 1.45;
          } else if (std.name === 'streetlamp_led_glow') {
            std.emissive = new THREE.Color('#ffdf9e');
            std.emissiveIntensity = 0.18;
            std.toneMapped = false;
            lampList.push(std);
          } else if (std.name === 'comsats_gate1_signage') {
            std.emissiveIntensity = 0.55;
            gateList.push(std);
          } else if (
            std.name === 'mosque_dome_ivory' ||
            std.name === 'mosque_teal_accent' ||
            std.name === 'mosque_gold_finial'
          ) {
            std.envMapIntensity = 1.25;
          }
        }
        return cm;
      });

      clonedMesh.material = Array.isArray(srcMesh.material) ? nextMats : nextMats[0];

      if (WALKABLE_SURFACE_NAMES.has(meshName)) {
        walkableList.push(clonedMesh);
      }

      if (COLLIDABLE_NAMES.has(meshName)) {
        colGroup.add(clonedMesh);
      } else {
        visGroup.add(clonedMesh);
      }
    });

    colGroup.updateMatrixWorld(true);
    visGroup.updateMatrixWorld(true);

    return {
      collidableGroup: colGroup,
      visualOnlyGroup: visGroup,
      walkableMeshes: walkableList,
      clonedMaterials: matsToDispose,
      clonedGeometries: geosToDispose,
      duskFacadeMats: duskList,
      wetRoadMats: roadList,
      lampGlowMats: lampList,
      gateSignMats: gateList,
      lampCentroids: lamps,
    };
  }, [scene, maxAniso]);

  useEffect(() => {
    for (const m of duskFacadeMats) activeDuskFacadeMaterials.add(m);
    for (const m of wetRoadMats) activeWetRoadMaterials.add(m);
    for (const m of lampGlowMats) activeLampGlowMaterials.add(m);
    for (const m of gateSignMats) activeGateSignMaterials.add(m);

    collidableGroup.updateMatrixWorld(true);
    setCampusTerrainMeshes(walkableMeshes);
    setGlbStreetlampPositions(lampCentroids);

    return () => {
      for (const m of duskFacadeMats) activeDuskFacadeMaterials.delete(m);
      for (const m of wetRoadMats) activeWetRoadMaterials.delete(m);
      for (const m of lampGlowMats) activeLampGlowMaterials.delete(m);
      for (const m of gateSignMats) activeGateSignMaterials.delete(m);
      setCampusTerrainMeshes([]);
      setGlbStreetlampPositions([]);
    };
  }, [
    collidableGroup,
    walkableMeshes,
    duskFacadeMats,
    wetRoadMats,
    lampGlowMats,
    gateSignMats,
    lampCentroids,
  ]);

  useEffect(() => {
    return () => {
      clonedMaterials.forEach((m) => m.dispose());
      clonedGeometries.forEach((g) => g.dispose());
    };
  }, [clonedMaterials, clonedGeometries]);

  useFrame(() => {
    const dusk = playerRigState.lighting.duskFactor;
    const rain = playerRigState.lighting.rainFactor;

    const facadeGlow = dusk * 0.34;
    for (const mat of activeDuskFacadeMaterials) {
      mat.emissiveIntensity = facadeGlow;
    }

    const roadRoughness = THREE.MathUtils.lerp(0.85, 0.34, rain);
    const roadMetal = THREE.MathUtils.lerp(0.02, 0.09, rain);
    const roadEnv = THREE.MathUtils.lerp(0.55, 1.35, rain);
    for (const mat of activeWetRoadMaterials) {
      mat.roughness = roadRoughness;
      mat.metalness = roadMetal;
      mat.envMapIntensity = roadEnv;
    }

    const lampGlow = 0.18 + Math.max(dusk, rain * 0.4) * 2.65;
    for (const mat of activeLampGlowMaterials) {
      mat.emissiveIntensity = lampGlow;
    }

    const signGlow = 0.55 + dusk * 1.25;
    for (const mat of activeGateSignMaterials) {
      mat.emissiveIntensity = signGlow;
    }
  });

  return (
    <group name="comsats-campus-glb-root">
      <RigidBody type="fixed" colliders="trimesh" friction={0.85}>
        <primitive object={collidableGroup} />
      </RigidBody>
      <primitive object={visualOnlyGroup} />
    </group>
  );
}
