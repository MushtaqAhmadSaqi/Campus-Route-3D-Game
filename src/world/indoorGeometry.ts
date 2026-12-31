import { PLAYER_CONFIG } from '../data/campusConfig';
import type {
  CampusOsmData,
  OsmBuilding,
  OsmIndoorSpace,
  OsmIndoorStair,
} from '../data/osmTypes';
import {
  latLonToWorldMeters,
  parseBuildingHeight,
  pointInPolygonXZ,
  pointToSegmentProjection,
  polygonBoundsXZ,
  polygonCentroidXZ,
  polygonToXZ,
  type XZ,
} from './osmProjection';

export interface WallBox {
  cx: number;
  cy: number;
  cz: number;
  length: number;
  height: number;
  thickness: number;
  yaw: number;
  isExterior: boolean;
}

export interface FloorSlab {
  buildingId: number;
  level: number;
  yTop: number;
  thickness: number;
  polygon: XZ[];
}

export interface StairRamp {
  id: number;
  name?: string;
  cx: number;
  cy: number;
  cz: number;
  run: number;
  rise: number;
  width: number;
  rampLen: number;
  pitch: number; // angle upward from horizontal
  yaw: number;   // rotation around Y so local +Z runs from bottom -> top
  start: [number, number, number];
  end: [number, number, number];
  stepCount: number;
}

export interface ElevatorMarker {
  id: number;
  name: string;
  x: number;
  z: number;
  levels: number[];
  minY: number;
  maxY: number;
}

export interface BoxInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
}

export interface IndoorVolume {
  buildingId: number;
  buildingName: string;
  polygon: XZ[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  minY: number;
  maxY: number;
}

export interface BuiltIndoorWorld {
  walls: WallBox[];
  slabs: FloorSlab[];
  roofs: FloorSlab[];
  stairs: StairRamp[];
  elevators: ElevatorMarker[];
  desks: BoxInstance[];
  chairs: BoxInstance[];
  monitors: BoxInstance[];
  whiteboards: BoxInstance[];
  ceilingLights: BoxInstance[];
  volumes: IndoorVolume[];
}

interface DoorXZ {
  x: number;
  z: number;
  level: number;
  kind: 'door' | 'entrance';
}

interface CutInterval {
  start: number;
  end: number;
}

const FLOOR_H = PLAYER_CONFIG.floorHeight;
const DOOR_HEIGHT = 2.45;
const SLAB_THICKNESS = 0.22;

function mergeIntervals(
  intervals: CutInterval[],
  segLen: number,
  allowEdgeFlush = false
): CutInterval[] {
  if (intervals.length === 0) return [];
  const margin = Math.min(0.2, segLen * 0.12);
  const clamped = intervals
    .map((iv) => ({
      start: allowEdgeFlush && iv.start <= 0.05 ? 0 : Math.max(margin, iv.start),
      end:
        allowEdgeFlush && iv.end >= segLen - 0.05
          ? segLen
          : Math.min(segLen - margin, iv.end),
    }))
    .filter((iv) => iv.end - iv.start > 0.45)
    .sort((a, b) => a.start - b.start);

  if (clamped.length === 0) return [];
  const merged: CutInterval[] = [clamped[0]];
  for (let i = 1; i < clamped.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = clamped[i];
    if (curr.start <= prev.end + 0.15) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push(curr);
    }
  }
  return merged;
}

/**
 * Interval-sweep hollow wall emitter:
 * Emits solid wall segments around doorway cutouts and adds lintel headers above openings.
 */
function emitWallWithDoorways(
  a: XZ,
  b: XZ,
  yBottom: number,
  yTop: number,
  thickness: number,
  isExterior: boolean,
  intervals: CutInterval[],
  out: WallBox[],
  allowEdgeFlush = false
) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const segLen = Math.hypot(dx, dz);
  if (segLen < 0.25 || yTop <= yBottom + 0.1) return;

  const wallHeight = yTop - yBottom;
  const yaw = Math.atan2(dx, dz); // local +Z aligns with A -> B? No, local +X along A->B:
  // If we place box with length along local X: rotationY = -atan2(dz, dx)
  const rotY = -Math.atan2(dz, dx);
  void yaw;

  const ux = dx / segLen;
  const uz = dz / segLen;
  const cuts = mergeIntervals(intervals, segLen, allowEdgeFlush);

  let cursor = 0;
  for (const cut of cuts) {
    const runLen = cut.start - cursor;
    if (runLen > 0.12) {
      const mid = cursor + runLen * 0.5;
      out.push({
        cx: a[0] + ux * mid,
        cy: yBottom + wallHeight * 0.5,
        cz: a[1] + uz * mid,
        length: runLen,
        height: wallHeight,
        thickness,
        yaw: rotY,
        isExterior,
      });
    }

    // Add lintel header above doorway opening
    const lintelBottom = yBottom + DOOR_HEIGHT;
    const lintelHeight = yTop - lintelBottom;
    const gapLen = cut.end - cut.start;
    if (lintelHeight > 0.18 && gapLen > 0.2) {
      const mid = cut.start + gapLen * 0.5;
      out.push({
        cx: a[0] + ux * mid,
        cy: lintelBottom + lintelHeight * 0.5,
        cz: a[1] + uz * mid,
        length: gapLen,
        height: lintelHeight,
        thickness,
        yaw: rotY,
        isExterior,
      });
    }
    cursor = cut.end;
  }

  const tailLen = segLen - cursor;
  if (tailLen > 0.12) {
    const mid = cursor + tailLen * 0.5;
    out.push({
      cx: a[0] + ux * mid,
      cy: yBottom + wallHeight * 0.5,
      cz: a[1] + uz * mid,
      length: tailLen,
      height: wallHeight,
      thickness,
      yaw: rotY,
      isExterior,
    });
  }
}

function makeEdgeDedupKey(a: XZ, b: XZ, floorBucket: number): string {
  const mx = Math.round(((a[0] + b[0]) * 0.5) / 0.45);
  const mz = Math.round(((a[1] + b[1]) * 0.5) / 0.45);
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const normAngle = ((angle % Math.PI) + Math.PI) % Math.PI;
  const aBucket = Math.round(normAngle / 0.2);
  return `${floorBucket}:${mx}:${mz}:${aBucket}`;
}

function classifyRoomFurniture(space: OsmIndoorSpace): 'classroom' | 'lab' | 'shop' | 'seating' | 'generic' {
  const hay = `${space.name || ''} ${space.roomType || ''} ${space.amenity || ''} ${space.tags?.description || ''}`.toLowerCase();
  if (hay.includes('tuck') || hay.includes('shop') || hay.includes('cafe') || hay.includes('canteen')) {
    return 'shop';
  }
  if (
    hay.includes('lab') ||
    hay.includes('computer') ||
    hay.includes('studio') ||
    hay.includes('data center') ||
    hay.includes('research') ||
    hay.includes('circuit')
  ) {
    return 'lab';
  }
  if (
    hay.includes('class') ||
    hay.includes('room ') ||
    hay.includes('lecture') ||
    hay.includes('hall') ||
    hay.includes('conference')
  ) {
    return 'classroom';
  }
  if (space.kind === 'corridor' || hay.includes('sit') || hay.includes('seat') || hay.includes('corridor')) {
    return 'seating';
  }
  return 'generic';
}

function populateSpaceFurniture(
  space: OsmIndoorSpace,
  polyXZ: XZ[],
  floorY: number,
  ceilingY: number,
  desks: BoxInstance[],
  chairs: BoxInstance[],
  monitors: BoxInstance[],
  whiteboards: BoxInstance[],
  ceilingLights: BoxInstance[]
) {
  const centroid = polygonCentroidXZ(polyXZ);
  const bounds = polygonBoundsXZ(polyXZ);
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  if (spanX < 2.2 || spanZ < 2.2) return;

  // Ceiling light panel in every room/corridor
  ceilingLights.push({
    x: centroid[0],
    y: Math.max(floorY + 2.4, ceilingY - 0.1),
    z: centroid[1],
    sx: Math.min(2.4, spanX * 0.45),
    sy: 0.08,
    sz: Math.min(0.45, spanZ * 0.35),
    yaw: spanX >= spanZ ? 0 : Math.PI * 0.5,
  });

  if (!pointInPolygonXZ(centroid, polyXZ)) return;
  const kind = classifyRoomFurniture(space);

  if (kind === 'seating') {
    if (spanX > 4 && spanZ > 2.6) {
      desks.push({
        x: centroid[0],
        y: floorY + 0.44,
        z: centroid[1],
        sx: Math.min(2.0, spanX * 0.35),
        sy: 0.1,
        sz: 0.5,
        yaw: spanX >= spanZ ? 0 : Math.PI * 0.5,
      });
    }
    return;
  }

  if (kind === 'shop') {
    desks.push({
      x: centroid[0],
      y: floorY + 0.52,
      z: centroid[1],
      sx: Math.min(2.8, spanX * 0.5),
      sy: 1.04,
      sz: 0.75,
      yaw: 0,
    });
    return;
  }

  // Compute principal axis using longest side for aligned rows
  const stepX = kind === 'lab' ? 2.6 : 2.3;
  const stepZ = kind === 'lab' ? 2.4 : 2.1;
  const pad = 1.6;
  let placed = 0;

  if (kind === 'classroom') {
    whiteboards.push({
      x: bounds.minX + spanX * 0.5,
      y: floorY + 1.45,
      z: bounds.minZ + 1.1,
      sx: Math.min(3.0, spanX * 0.45),
      sy: 1.1,
      sz: 0.08,
      yaw: 0,
    });
  }

  for (let x = bounds.minX + pad; x <= bounds.maxX - pad && placed < 12; x += stepX) {
    for (let z = bounds.minZ + pad + (kind === 'classroom' ? 1.4 : 0); z <= bounds.maxZ - pad && placed < 12; z += stepZ) {
      if (!pointInPolygonXZ([x, z], polyXZ)) continue;
      desks.push({
        x,
        y: floorY + 0.74,
        z,
        sx: kind === 'lab' ? 1.6 : 1.35,
        sy: 0.08,
        sz: 0.65,
        yaw: 0,
      });
      chairs.push({
        x,
        y: floorY + 0.42,
        z: z + 0.58,
        sx: 0.46,
        sy: 0.46,
        sz: 0.44,
        yaw: 0,
      });
      if (kind === 'lab') {
        monitors.push({
          x: x - 0.3,
          y: floorY + 1.02,
          z: z - 0.08,
          sx: 0.48,
          sy: 0.32,
          sz: 0.06,
          yaw: 0,
        });
      }
      placed++;
    }
  }
}

function buildStairRamps(stairs: OsmIndoorStair[]): StairRamp[] {
  const out: StairRamp[] = [];
  for (const s of stairs) {
    if (s.points.length < 2) continue;
    const pts = s.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon));
    const totalRise = Math.max(2.4, s.height - s.minHeight);

    // If multi-floor stair spans more than 1 floor, split into manageable flights
    const flights = Math.max(1, Math.min(4, Math.round(totalRise / FLOOR_H)));
    if (pts.length >= flights + 1 && flights > 1) {
      const flightRise = totalRise / flights;
      for (let f = 0; f < flights; f++) {
        const i0 = Math.floor((f / flights) * (pts.length - 1));
        const i1 = Math.max(i0 + 1, Math.floor(((f + 1) / flights) * (pts.length - 1)));
        const p0 = pts[Math.min(i0, pts.length - 1)];
        const p1 = pts[Math.min(i1, pts.length - 1)];
        const ramp = makeSingleRamp(
          s.id * 10 + f,
          s.name,
          p0,
          p1,
          s.minHeight + f * flightRise,
          s.minHeight + (f + 1) * flightRise,
          s.incline
        );
        if (ramp) out.push(ramp);
      }
    } else {
      const p0 = pts[0];
      const p1 = pts[pts.length - 1];
      const ramp = makeSingleRamp(
        s.id,
        s.name,
        p0,
        p1,
        s.minHeight,
        s.minHeight + Math.min(totalRise, FLOOR_H + 0.5),
        s.incline
      );
      if (ramp) out.push(ramp);
    }
  }
  return out;
}

function makeSingleRamp(
  id: number,
  name: string | undefined,
  rawA: XZ,
  rawB: XZ,
  yBottom: number,
  yTop: number,
  incline: 'up' | 'down'
): StairRamp | null {
  const a = incline === 'down' ? rawB : rawA;
  const b = incline === 'down' ? rawA : rawB;

  let dx = b[0] - a[0];
  let dz = b[1] - a[1];
  let run = Math.hypot(dx, dz);
  const rise = Math.max(1.5, yTop - yBottom);

  if (run < 0.3) {
    dx = 1;
    dz = 0;
    run = 1;
  }
  const ux = dx / run;
  const uz = dz / run;

  // Ensure walkable slope (<= ~38 degrees) even for short OSM stair lines
  const minRun = Math.max(3.6, rise * 1.35);
  const finalRun = Math.max(run, minRun);
  const endX = a[0] + ux * finalRun;
  const endZ = a[1] + uz * finalRun;

  const rampLen = Math.hypot(finalRun, rise);
  const pitch = Math.atan2(rise, finalRun);
  const yaw = Math.atan2(ux, uz);

  return {
    id,
    name,
    cx: (a[0] + endX) * 0.5,
    cy: (yBottom + yTop) * 0.5,
    cz: (a[1] + endZ) * 0.5,
    run: finalRun,
    rise,
    width: 1.9,
    rampLen,
    pitch,
    yaw,
    start: [a[0], yBottom, a[1]],
    end: [endX, yTop, endZ],
    stepCount: Math.max(8, Math.round(rise / 0.22)),
  };
}

export interface BuildOsmIndoorOptions {
  filterBuildingId?: number;
}

export function getOsmIndoorBuildingCounts(data: CampusOsmData): Map<number, number> {
  const counts = new Map<number, number>();
  for (const sp of data.indoor.spaces) {
    if (!sp.buildingId) continue;
    counts.set(sp.buildingId, (counts.get(sp.buildingId) ?? 0) + 1);
  }
  return counts;
}

export function buildOsmIndoorWorld(
  data: CampusOsmData,
  options?: BuildOsmIndoorOptions
): BuiltIndoorWorld {
  const walls: WallBox[] = [];
  const slabs: FloorSlab[] = [];
  const roofs: FloorSlab[] = [];
  const desks: BoxInstance[] = [];
  const chairs: BoxInstance[] = [];
  const monitors: BoxInstance[] = [];
  const whiteboards: BoxInstance[] = [];
  const ceilingLights: BoxInstance[] = [];
  const volumes: IndoorVolume[] = [];

  const doorsXZ: DoorXZ[] = data.indoor.doors.map((d) => {
    const [x, z] = latLonToWorldMeters(d.lat, d.lon);
    return { x, z, level: d.level ?? 0, kind: d.kind };
  });

  const roadPointsXZ: XZ[] = [];
  for (const r of data.roads) {
    if (r.isSteps) continue;
    for (const [lat, lon] of r.points) {
      roadPointsXZ.push(latLonToWorldMeters(lat, lon));
    }
  }

  const filterId = options?.filterBuildingId;
  const indoorBuildings = data.buildings.filter((b) =>
    filterId !== undefined ? b.id === filterId : b.hasOsmIndoor
  );
  const spacesByBuilding = new Map<number, OsmIndoorSpace[]>();
  for (const sp of data.indoor.spaces) {
    if (!sp.buildingId) continue;
    if (filterId !== undefined && sp.buildingId !== filterId) continue;
    const list = spacesByBuilding.get(sp.buildingId) ?? [];
    list.push(sp);
    spacesByBuilding.set(sp.buildingId, list);
  }

  const emittedEdges = new Set<string>();

  for (const b of indoorBuildings) {
    const polyXZ = polygonToXZ(b.polygon);
    if (polyXZ.length < 3) continue;

    const spaces = spacesByBuilding.get(b.id) ?? [];
    const maxSpaceH = spaces.reduce((m, s) => Math.max(m, s.height), 0);
    const totalHeight = Math.max(
      parseBuildingHeight(b),
      maxSpaceH > 0 ? maxSpaceH : FLOOR_H,
      b.selfIndoorRoom ? 3.8 : 6.0
    );

    const floorLevelsSet = new Set<number>([0]);
    const floorCount = Math.max(1, Math.min(6, Math.round(totalHeight / FLOOR_H)));
    if (!b.selfIndoorRoom) {
      for (let lv = 0; lv < floorCount; lv++) {
        floorLevelsSet.add(lv);
      }
    }
    for (const sp of spaces) {
      if (sp.level >= 0 && sp.level <= 6) floorLevelsSet.add(sp.level);
    }
    const floorLevels = [...floorLevelsSet].sort((a, b2) => a - b2);

    volumes.push({
      buildingId: b.id,
      buildingName: b.name || 'Campus Building',
      polygon: polyXZ,
      bounds: polygonBoundsXZ(polyXZ),
      minY: -0.2,
      maxY: totalHeight + 0.5,
    });

    // Multi-floor slabs (skip ground slab at y=0 for seamless outdoor walk-in? Keep thin 0.06m interior tile floor)
    for (const lv of floorLevels) {
      const yTop = lv === 0 ? 0.06 : lv * FLOOR_H;
      slabs.push({
        buildingId: b.id,
        level: lv,
        yTop,
        thickness: lv === 0 ? 0.12 : SLAB_THICKNESS,
        polygon: polyXZ,
      });
    }

    // Roof cap slab
    roofs.push({
      buildingId: b.id,
      level: floorLevels[floorLevels.length - 1] + 1,
      yTop: totalHeight,
      thickness: 0.25,
      polygon: polyXZ,
    });

    // Exterior shell walls with real doorway cutouts on ground floor (and OSM door nodes on upper floors)
    emitBuildingShell(b, polyXZ, totalHeight, floorLevels, doorsXZ, roadPointsXZ, walls);

    // Interior room / corridor / wall segments
    const corridorCenters: XZ[] = [];
    for (const sp of spaces) {
      if (sp.kind === 'corridor') {
        corridorCenters.push(polygonCentroidXZ(polygonToXZ(sp.polygon)));
      }
    }

    for (const sp of spaces) {
      // Skip duplicate walls if building itself IS the room (already emitted by exterior shell)
      const spPoly = polygonToXZ(sp.polygon);
      if (spPoly.length < (sp.isClosed ? 3 : 2)) continue;

      const yBottom = sp.level === 0 ? 0.04 : sp.minHeight;
      const yTop = Math.max(yBottom + 2.8, Math.min(sp.height, totalHeight));

      if (sp.kind === 'room' || sp.kind === 'corridor') {
        populateSpaceFurniture(
          sp,
          spPoly,
          sp.level === 0 ? 0.06 : yBottom,
          yTop,
          desks,
          chairs,
          monitors,
          whiteboards,
          ceilingLights
        );
      }

      if (b.selfIndoorRoom && sp.id === b.id) {
        continue;
      }

      // Skip corridor outer walls if they're already open sitting areas / full-building corridors
      if (sp.kind === 'corridor') {
        continue;
      }

      const edgeCount = sp.isClosed ? spPoly.length : spPoly.length - 1;
      const edgeIntervals: CutInterval[][] = Array.from({ length: edgeCount }, () => []);
      let totalDoorsMatched = 0;

      for (let i = 0; i < edgeCount; i++) {
        const a = spPoly[i];
        const c = spPoly[(i + 1) % spPoly.length];
        for (const d of doorsXZ) {
          if (Math.abs(d.level - sp.level) > 1 && d.kind !== 'entrance') continue;
          const proj = pointToSegmentProjection([d.x, d.z], a, c);
          if (proj.dist <= 1.25 && proj.segLen >= 1.2) {
            const halfW = d.kind === 'entrance' ? 1.05 : 0.72;
            edgeIntervals[i].push({
              start: proj.along - halfW,
              end: proj.along + halfW,
            });
            totalDoorsMatched++;
          }
        }
      }

      // Zero-sealed-rooms guarantee: synthesize one corridor-facing (or longest-edge) doorway
      if (totalDoorsMatched === 0 && sp.kind === 'room' && edgeCount > 0) {
        let bestEdge = 0;
        let bestScore = Infinity;
        for (let i = 0; i < edgeCount; i++) {
          const a = spPoly[i];
          const c = spPoly[(i + 1) % spPoly.length];
          const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
          if (len < 1.6) continue;
          const mx = (a[0] + c[0]) * 0.5;
          const mz = (a[1] + c[1]) * 0.5;
          if (corridorCenters.length > 0) {
            const dMin = Math.min(...corridorCenters.map(([cx, cz]) => Math.hypot(cx - mx, cz - mz)));
            if (dMin < bestScore) {
              bestScore = dMin;
              bestEdge = i;
            }
          } else if (-len < bestScore) {
            bestScore = -len;
            bestEdge = i;
          }
        }
        const a = spPoly[bestEdge];
        const c = spPoly[(bestEdge + 1) % spPoly.length];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len >= 1.4) {
          const halfW = Math.min(0.75, len * 0.28);
          edgeIntervals[bestEdge].push({
            start: len * 0.5 - halfW,
            end: len * 0.5 + halfW,
          });
        }
      }

      const floorBucket = Math.round(sp.level);
      for (let i = 0; i < edgeCount; i++) {
        const a = spPoly[i];
        const c = spPoly[(i + 1) % spPoly.length];
        const key = makeEdgeDedupKey(a, c, floorBucket);
        if (emittedEdges.has(key)) continue;
        emittedEdges.add(key);

        emitWallWithDoorways(
          a,
          c,
          yBottom,
          yTop,
          0.16,
          false,
          edgeIntervals[i],
          walls
        );
      }
    }
  }

  const filteredStairs =
    filterId !== undefined
      ? data.indoor.stairs.filter((s) => s.buildingId === filterId)
      : data.indoor.stairs;
  const stairRamps = buildStairRamps(filteredStairs);

  const filteredElevators =
    filterId !== undefined
      ? data.indoor.elevators.filter((el) => el.buildingId === filterId)
      : data.indoor.elevators;
  const elevators: ElevatorMarker[] = filteredElevators.map((el) => {
    const [x, z] = latLonToWorldMeters(el.lat, el.lon);
    const minLv = Math.min(...el.levels, 0);
    const maxLv = Math.max(...el.levels, 1);
    return {
      id: el.id,
      name: el.name || 'Elevator',
      x,
      z,
      levels: el.levels,
      minY: minLv * FLOOR_H,
      maxY: (maxLv + 1) * FLOOR_H,
    };
  });

  return {
    walls,
    slabs,
    roofs,
    stairs: stairRamps,
    elevators,
    desks,
    chairs,
    monitors,
    whiteboards,
    ceilingLights,
    volumes,
  };
}

function emitBuildingShell(
  b: OsmBuilding,
  polyXZ: XZ[],
  totalHeight: number,
  floorLevels: number[],
  doorsXZ: DoorXZ[],
  roadPointsXZ: XZ[],
  out: WallBox[]
) {
  const n = polyXZ.length;
  const edgeEntrances: CutInterval[][] = Array.from({ length: n }, () => []);
  let matched = 0;

  for (let i = 0; i < n; i++) {
    const a = polyXZ[i];
    const c = polyXZ[(i + 1) % n];
    for (const d of doorsXZ) {
      if (d.kind !== 'entrance' && d.kind !== 'door') continue;
      if ((d.level ?? 0) !== 0) continue;
      const proj = pointToSegmentProjection([d.x, d.z], a, c);
      if (proj.dist <= 1.2 && proj.segLen >= 0.8) {
        const halfW = 1.25;
        edgeEntrances[i].push({
          start: proj.along - halfW,
          end: proj.along + halfW,
        });
        matched++;
      }
    }
  }

  // Fallback: guarantee at least one generous ground-floor main entrance cutout
  if (matched === 0) {
    let targetEdge = 0;
    let targetAlong = 0;
    let found = false;

    if (b.entrancePoint) {
      const ep = latLonToWorldMeters(b.entrancePoint[0], b.entrancePoint[1]);
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        const proj = pointToSegmentProjection(ep, polyXZ[i], polyXZ[(i + 1) % n]);
        if (proj.segLen >= 2.2 && proj.dist < bestDist) {
          bestDist = proj.dist;
          targetEdge = i;
          targetAlong = proj.along;
          found = true;
        }
      }
    }

    if (!found && roadPointsXZ.length > 0) {
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        const a = polyXZ[i];
        const c = polyXZ[(i + 1) % n];
        const segLen = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (segLen < 2.2) continue;
        const mx = (a[0] + c[0]) * 0.5;
        const mz = (a[1] + c[1]) * 0.5;
        for (const rpt of roadPointsXZ) {
          const d = Math.hypot(rpt[0] - mx, rpt[1] - mz);
          if (d < bestDist) {
            bestDist = d;
            targetEdge = i;
            targetAlong = segLen * 0.5;
            found = true;
          }
        }
      }
    }

    if (!found) {
      let maxLen = 0;
      for (let i = 0; i < n; i++) {
        const len = Math.hypot(polyXZ[(i + 1) % n][0] - polyXZ[i][0], polyXZ[(i + 1) % n][1] - polyXZ[i][1]);
        if (len > maxLen) {
          maxLen = len;
          targetEdge = i;
          targetAlong = len * 0.5;
        }
      }
    }

    const segLen = Math.hypot(
      polyXZ[(targetEdge + 1) % n][0] - polyXZ[targetEdge][0],
      polyXZ[(targetEdge + 1) % n][1] - polyXZ[targetEdge][1]
    );
    const halfW = Math.min(1.3, Math.max(0.85, segLen * 0.28));
    edgeEntrances[targetEdge].push({
      start: targetAlong - halfW,
      end: targetAlong + halfW,
    });
  }

  // Emit ground floor wall with entrance cutouts
  const groundTop = floorLevels.length > 1 ? FLOOR_H : totalHeight;
  for (let i = 0; i < n; i++) {
    emitWallWithDoorways(
      polyXZ[i],
      polyXZ[(i + 1) % n],
      0,
      groundTop,
      0.24,
      true,
      edgeEntrances[i],
      out,
      true
    );
  }

  // Upper facade (solid band from floor 1 to roof height)
  if (totalHeight > groundTop + 0.3) {
    for (let i = 0; i < n; i++) {
      emitWallWithDoorways(
        polyXZ[i],
        polyXZ[(i + 1) % n],
        groundTop,
        totalHeight,
        0.24,
        true,
        [],
        out
      );
    }
  }
}
