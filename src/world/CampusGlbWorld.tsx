import { useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { playerRigState } from '../player/playerRigState';
import { setCampusTerrainMeshes } from './terrainHeight';

const CAMPUS_GLB_URL = '/models/comsats_campus.glb';
const activeDuskMaterials = new Set<THREE.MeshStandardMaterial>();

useGLTF.preload(CAMPUS_GLB_URL);

const VISUAL_ONLY_NAMES = new Set([
  'terrain_skirt',
  'buildings_parapets_trim',
  'mosque_domes_minarets',
  'mosque_teal_accents',
  'mosque_gold_finials',
  'campus_trees_trunks',
  'campus_trees_canopy_light',
  'campus_trees_canopy_dark',
]);

const DUSK_FACADE_MATERIAL_NAMES = new Set([
  'comsats_academic_facade',
  'comsats_terracotta_facade',
  'comsats_mosque_facade',
]);

const REFLECTIVE_MATERIAL_NAMES = new Set([
  'comsats_academic_facade',
  'comsats_terracotta_facade',
  'comsats_mosque_facade',
  'mosque_dome_ivory',
  'mosque_teal_accent',
  'mosque_gold_finial',
  'campus_main_gate',
]);

function isVisualOnlyMesh(name: string): boolean {
  if (VISUAL_ONLY_NAMES.has(name)) return true;
  const lower = name.toLowerCase();
  return lower.includes('tree') || lower.includes('canopy') || lower.includes('skirt');
}

/**
 * Loads the real-world COMSATS University Islamabad 3D diorama GLB
 * (`public/models/comsats_campus.glb`) with baked zoom-18 Esri satellite
 * terrain (22.44m SRTM elevation relief), 82 buildings, Mosque dome/minarets,
 * perimeter wall, Main Gate, and 676 trees.
 *
 * Splits geometry cleanly into:
 * - collidableGroup (Rapier trimesh): terrain, buildings, roofs, perimeter wall, Main Gate
 * - visualOnlyGroup (no collider): tree trunks/canopies, skirt, parapet trim, mosque finials
 */
export function CampusGlbWorld() {
  const { scene } = useGLTF(CAMPUS_GLB_URL);

  const {
    collidableGroup,
    visualOnlyGroup,
    terrainMeshes,
    clonedMaterials,
    duskMaterials,
  } = useMemo(() => {
    const colGroup = new THREE.Group();
    colGroup.name = 'comsats-glb-collidable';
    const visGroup = new THREE.Group();
    visGroup.name = 'comsats-glb-visual-only';

    const terrainList: THREE.Object3D[] = [];
    const matsToDispose: THREE.Material[] = [];
    const duskList: THREE.MeshStandardMaterial[] = [];

    scene.updateMatrixWorld(true);

    scene.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const srcMesh = obj as THREE.Mesh;
      const meshName = srcMesh.name || srcMesh.parent?.name || '';
      const clonedMesh = new THREE.Mesh(srcMesh.geometry);
      clonedMesh.name = meshName;

      // Apply exact world transform of source mesh relative to GLB root
      srcMesh.matrixWorld.decompose(
        clonedMesh.position,
        clonedMesh.quaternion,
        clonedMesh.scale
      );

      clonedMesh.receiveShadow = true;
      clonedMesh.castShadow = meshName !== 'terrain_satellite' && meshName !== 'terrain_skirt';

      // Clone material(s) so cached GLTF resources are never mutated
      const srcMats = Array.isArray(srcMesh.material)
        ? srcMesh.material
        : [srcMesh.material];

      const nextMats = srcMats.map((m) => {
        const cm = m.clone();
        matsToDispose.push(cm);
        if ((cm as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = cm as THREE.MeshStandardMaterial;
          if (std.map) {
            std.map.anisotropy = 8;
          }
          if (REFLECTIVE_MATERIAL_NAMES.has(std.name)) {
            std.envMapIntensity = 1.2;
          }
          if (DUSK_FACADE_MATERIAL_NAMES.has(std.name)) {
            std.emissive = new THREE.Color('#ffcf86');
            std.emissiveIntensity = 0;
            duskList.push(std);
          }
          // Make terrain matte so satellite colors read naturally without glare
          if (std.name === 'comsats_satellite_terrain') {
            std.roughness = 0.94;
            std.metalness = 0;
            std.envMapIntensity = 0.35;
          }
        }
        return cm;
      });

      clonedMesh.material = Array.isArray(srcMesh.material) ? nextMats : nextMats[0];

      if (meshName === 'terrain_satellite') {
        terrainList.push(clonedMesh);
      }

      if (isVisualOnlyMesh(meshName)) {
        visGroup.add(clonedMesh);
      } else {
        colGroup.add(clonedMesh);
      }
    });

    colGroup.updateMatrixWorld(true);
    visGroup.updateMatrixWorld(true);

    return {
      collidableGroup: colGroup,
      visualOnlyGroup: visGroup,
      terrainMeshes: terrainList,
      clonedMaterials: matsToDispose,
      duskMaterials: duskList,
    };
  }, [scene]);

  useEffect(() => {
    for (const mat of duskMaterials) {
      activeDuskMaterials.add(mat);
    }
    collidableGroup.updateMatrixWorld(true);
    setCampusTerrainMeshes(terrainMeshes);

    return () => {
      for (const mat of duskMaterials) {
        activeDuskMaterials.delete(mat);
      }
      setCampusTerrainMeshes([]);
    };
  }, [collidableGroup, terrainMeshes, duskMaterials]);

  useEffect(() => {
    return () => {
      clonedMaterials.forEach((m) => m.dispose());
    };
  }, [clonedMaterials]);

  // Subtle warm architectural facade glow during Dusk (zero extra point lights)
  useFrame(() => {
    const dusk = playerRigState.lighting.duskFactor;
    const glow = dusk * 0.28;
    for (const mat of activeDuskMaterials) {
      mat.emissiveIntensity = glow;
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
