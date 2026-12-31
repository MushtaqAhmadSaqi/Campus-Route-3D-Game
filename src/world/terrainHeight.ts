import { useSyncExternalStore } from 'react';
import * as THREE from 'three';

let terrainMeshes: THREE.Object3D[] = [];
let streetlampPositions: [number, number, number][] = [];
let version = 0;
let lampsVersion = 0;
const listeners = new Set<() => void>();
const lampListeners = new Set<() => void>();

const raycaster = new THREE.Raycaster();
const originVec = new THREE.Vector3();
const downDir = new THREE.Vector3(0, -1, 0);

function emitChange() {
  version += 1;
  for (const listener of listeners) {
    listener();
  }
}

function emitLampsChange() {
  lampsVersion += 1;
  for (const listener of lampListeners) {
    listener();
  }
}

export function setCampusTerrainMeshes(meshes: THREE.Object3D[]) {
  terrainMeshes = meshes;
  emitChange();
}

export function setGlbStreetlampPositions(positions: [number, number, number][]) {
  streetlampPositions = positions;
  emitLampsChange();
}

export function getGlbStreetlampPositions(): [number, number, number][] {
  return streetlampPositions;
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

export function subscribeStreetlampsReady(callback: () => void): () => void {
  lampListeners.add(callback);
  return () => {
    lampListeners.delete(callback);
  };
}

/**
 * Re-renders a component once the walkable surface meshes from
 * `comsats_campus.glb` (terrain, roads, footpaths, sports courts) are ready.
 */
export function useTerrainReadyVersion(): number {
  return useSyncExternalStore(
    subscribeTerrainReady,
    getTerrainReadyVersion,
    getTerrainReadyVersion
  );
}

/**
 * Returns the 56 exact LED streetlamp bulb centroids extracted from
 * `campus_streetlamps_glow` in the new 6.49 MB `comsats_campus.glb`.
 */
export function useStreetlampPositions(): [number, number, number][] {
  const v = useSyncExternalStore(
    subscribeStreetlampsReady,
    () => lampsVersion,
    () => lampsVersion
  );
  return v >= 0 ? streetlampPositions : streetlampPositions;
}

/**
 * Casts a vertical ray against walkable ground meshes (`terrain_satellite`,
 * `campus_roads_asphalt`, `campus_footpaths_pavers`, `campus_sports_courts`)
 * so bikes, portals, NPCs, route ribbons, and players snap to the real
 * 22.4m SRTM sloped surface without hitting roofs, trees, or Gate 1 signage.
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

/**
 * Returns the lawn elevation ONLY when the top walkable hit is raw
 * `terrain_satellite` — returns `null` if an asphalt road, paver footpath,
 * or sports court covers `(x, z)` so 3D grass never pokes through hardscape.
 */
export function sampleLawnGroundHeight(x: number, z: number): number | null {
  if (terrainMeshes.length === 0) return null;
  originVec.set(x, 60, z);
  raycaster.set(originVec, downDir);
  raycaster.near = 0;
  raycaster.far = 120;
  const hits = raycaster.intersectObjects(terrainMeshes, false);
  if (hits.length === 0) return null;
  if (hits[0].object.name !== 'terrain_satellite') return null;
  return hits[0].point.y;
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
