import { useSyncExternalStore } from 'react';
import * as THREE from 'three';

let terrainMeshes: THREE.Object3D[] = [];
let version = 0;
const listeners = new Set<() => void>();

const raycaster = new THREE.Raycaster();
const originVec = new THREE.Vector3();
const downDir = new THREE.Vector3(0, -1, 0);

function emitChange() {
  version += 1;
  for (const listener of listeners) {
    listener();
  }
}

export function setCampusTerrainMeshes(meshes: THREE.Object3D[]) {
  terrainMeshes = meshes;
  emitChange();
}

export function getTerrainReadyVersion(): number {
  return version;
}

export function subscribeTerrainReady(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

/**
 * Re-renders a component once the real sloped `terrain_satellite` mesh from
 * `comsats_campus.glb` is registered for height raycasting.
 */
export function useTerrainReadyVersion(): number {
  return useSyncExternalStore(
    subscribeTerrainReady,
    getTerrainReadyVersion,
    getTerrainReadyVersion
  );
}

/**
 * Casts a vertical ray exclusively against `terrain_satellite` so props,
 * portals, NPCs, route ribbons, and bikes snap cleanly to the real 22.4m SRTM
 * sloped ground without ever hitting building roofs, trees, or the Main Gate arch.
 */
export function sampleGroundHeight(x: number, z: number, fallbackY = 0): number {
  if (terrainMeshes.length === 0) return fallbackY;
  originVec.set(x, 60, z);
  raycaster.set(originVec, downDir);
  raycaster.near = 0;
  raycaster.far = 120;
  const hits = raycaster.intersectObjects(terrainMeshes, false);
  if (hits.length > 0) {
    return hits[0].point.y;
  }
  return fallbackY;
}

export function sampleGroundPointWithNormal(
  x: number,
  z: number,
  fallbackY = 0
): { y: number; normal: THREE.Vector3 } {
  if (terrainMeshes.length === 0) {
    return { y: fallbackY, normal: new THREE.Vector3(0, 1, 0) };
  }
  originVec.set(x, 60, z);
  raycaster.set(originVec, downDir);
  raycaster.near = 0;
  raycaster.far = 120;
  const hits = raycaster.intersectObjects(terrainMeshes, false);
  if (hits.length > 0) {
    const h = hits[0];
    const normal = h.face ? h.face.normal.clone() : new THREE.Vector3(0, 1, 0);
    if (h.object) {
      normal.transformDirection(h.object.matrixWorld);
    }
    return { y: h.point.y, normal };
  }
  return { y: fallbackY, normal: new THREE.Vector3(0, 1, 0) };
}
