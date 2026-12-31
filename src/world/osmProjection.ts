import { CAMPUS_ORIGIN } from '../data/campusConfig';
import type { LatLon, OsmBuilding } from '../data/osmTypes';

export type XZ = [number, number];

const COS_ORIGIN_LAT = Math.cos((CAMPUS_ORIGIN.lat * Math.PI) / 180);
const METERS_PER_DEG_LAT = 110574;
const METERS_PER_DEG_LON = 111320 * COS_ORIGIN_LAT;

/**
 * Equirectangular local-tangent projection centered on COMSATS Islamabad.
 * +X = East, -Z = North, 1 unit = 1 meter.
 */
export function latLonToWorldMeters(lat: number, lon: number): XZ {
  const x = (lon - CAMPUS_ORIGIN.lon) * METERS_PER_DEG_LON;
  const z = -(lat - CAMPUS_ORIGIN.lat) * METERS_PER_DEG_LAT;
  return [x, z];
}

export function dedupePolygonXZ(points: XZ[]): XZ[] {
  const out: XZ[] = [];
  for (const pt of points) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.05) {
      out.push(pt);
    }
  }
  if (
    out.length > 2 &&
    Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 0.05
  ) {
    out.pop();
  }
  return out;
}

export function polygonToXZ(polygon: LatLon[]): XZ[] {
  return dedupePolygonXZ(polygon.map(([lat, lon]) => latLonToWorldMeters(lat, lon)));
}

export function polygonCentroidXZ(points: XZ[]): XZ {
  if (points.length === 0) return [0, 0];
  let sx = 0;
  let sz = 0;
  for (const [x, z] of points) {
    sx += x;
    sz += z;
  }
  return [sx / points.length, sz / points.length];
}

export function polygonSignedAreaXZ(points: XZ[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, z1] = points[i];
    const [x2, z2] = points[(i + 1) % points.length];
    sum += x1 * z2 - x2 * z1;
  }
  return sum * 0.5;
}

export function polygonAreaXZ(points: XZ[]): number {
  return Math.abs(polygonSignedAreaXZ(points));
}

export function polygonBoundsXZ(points: XZ[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

export function pointInPolygonXZ(pt: XZ, poly: XZ[]): boolean {
  if (poly.length < 3) return false;
  const [px, pz] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface SegmentProjection {
  /** Parameter along segment in [0, segLen] */
  along: number;
  /** Perpendicular distance from point to clamped closest point */
  dist: number;
  /** Segment length */
  segLen: number;
  /** Closest point on segment */
  closest: XZ;
}

export function pointToSegmentProjection(
  p: XZ,
  a: XZ,
  b: XZ
): SegmentProjection {
  const abx = b[0] - a[0];
  const abz = b[1] - a[1];
  const segLenSq = abx * abx + abz * abz;
  const segLen = Math.sqrt(segLenSq);
  if (segLen < 1e-5) {
    return {
      along: 0,
      dist: Math.hypot(p[0] - a[0], p[1] - a[1]),
      segLen: 0,
      closest: [a[0], a[1]],
    };
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * abz) / segLenSq));
  const cx = a[0] + t * abx;
  const cz = a[1] + t * abz;
  return {
    along: t * segLen,
    dist: Math.hypot(p[0] - cx, p[1] - cz),
    segLen,
    closest: [cx, cz],
  };
}

export function parseBuildingHeight(building: OsmBuilding): number {
  if (building.height && building.height >= 2 && building.height <= 80) {
    return building.height;
  }
  if (building.levels && building.levels > 0 && building.levels <= 40) {
    return Math.max(3, building.levels * 3.2);
  }
  const bt = (building.buildingType || 'yes').toLowerCase();
  if (bt === 'university' || bt === 'faculty_sitting') return 12;
  if (bt === 'commercial' || bt === 'retail') return 7;
  if (bt === 'laboratory' || bt === 'office') return 6;
  if (bt === 'shed' || bt === 'cabin' || bt === 'greenhouse' || bt === 'garages') {
    return 3.5;
  }
  if (bt === 'mosque') return 9;
  return 8;
}

/** Deterministic hash in [0, 1) for visual variation without Math.random flicker. */
export function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
