import { campusMetadata } from '../data/campusMetadata';
import type { CampusOsmData } from '../data/osmTypes';
import type { BotHider, ScavengerItem } from '../stores/useGameStore';
import {
  latLonToWorldMeters,
  pointInPolygonXZ,
  polygonToXZ,
  type XZ,
} from '../world/osmProjection';
import { sampleGroundHeight } from '../world/terrainHeight';

const ALLOWED_RACE_HIGHWAYS = new Set([
  'tertiary',
  'service',
  'residential',
  'footway',
  'pedestrian',
]);

/**
 * Generates a connected outdoor Bike Grand Prix checkpoint circuit along
 * valid OSM campus roads starting near the real COMSATS Main Gate.
 */
export function buildBikeRaceCheckpoints(
  data: CampusOsmData,
  targetCount = 10
): [number, number][] {
  const spawn: XZ = [
    campusMetadata.main_gate.position[0],
    campusMetadata.main_gate.position[2],
  ];

  const nodes: XZ[] = [];
  const adj: Set<number>[] = [];
  const keyMap = new Map<string, number>();

  const getOrAdd = (x: number, z: number): number => {
    const key = `${Math.round(x)},${Math.round(z)}`;
    const found = keyMap.get(key);
    if (found !== undefined) return found;
    const id = nodes.length;
    nodes.push([x, z]);
    adj.push(new Set());
    keyMap.set(key, id);
    return id;
  };

  for (const r of data.roads) {
    if (r.isIndoor || r.isSteps || !ALLOWED_RACE_HIGHWAYS.has(r.highway) || r.points.length < 2) {
      continue;
    }
    let prev = -1;
    for (const [lat, lon] of r.points) {
      const [x, z] = latLonToWorldMeters(lat, lon);
      const id = getOrAdd(x, z);
      if (prev !== -1 && prev !== id) {
        adj[prev].add(id);
        adj[id].add(prev);
      }
      prev = id;
    }
  }

  for (let i = 0; i < nodes.length; i++) {
    if (adj[i].size > 2) continue;
    for (let j = i + 1; j < nodes.length; j++) {
      if (Math.hypot(nodes[i][0] - nodes[j][0], nodes[i][1] - nodes[j][1]) <= 10) {
        adj[i].add(j);
        adj[j].add(i);
      }
    }
  }

  let startId = -1;
  let bestDist = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    if (adj[i].size === 0) continue;
    const d = Math.hypot(nodes[i][0] - spawn[0], nodes[i][1] - spawn[1]);
    if (d < bestDist) {
      bestDist = d;
      startId = i;
    }
  }

  if (startId === -1) {
    return [
      [80, -270],
      [48, -225],
      [16, -180],
      [26, -135],
      [14, -85],
      [-2, -25],
      [-30, 35],
      [-70, 95],
      [-92, 145],
      [-20, 215],
    ];
  }

  const visited = new Set<number>([startId]);
  const queue: number[] = [startId];
  const ordered: number[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    ordered.push(u);
    for (const v of adj[u]) {
      if (!visited.has(v)) {
        visited.add(v);
        queue.push(v);
      }
    }
  }

  const checkpoints: [number, number][] = [[nodes[startId][0], nodes[startId][1]]];
  for (const id of ordered) {
    const pt = nodes[id];
    const last = checkpoints[checkpoints.length - 1];
    const dLast = Math.hypot(pt[0] - last[0], pt[1] - last[1]);
    const farFromAll = checkpoints.every((c) => Math.hypot(pt[0] - c[0], pt[1] - c[1]) >= 34);
    if (dLast >= 34 && dLast <= 115 && farFromAll) {
      checkpoints.push([pt[0], pt[1]]);
      if (checkpoints.length >= targetCount) break;
    }
  }

  return checkpoints;
}

/**
 * Generates 3 practice Hider bots in real `campus_metadata.json` world space,
 * snapped cleanly to the sloped SRTM terrain.
 */
export function buildSoloHideBots(data: CampusOsmData): BotHider[] {
  const solidPolys = data.buildings
    .map((b) => polygonToXZ(b.polygon))
    .filter((p) => p.length >= 3);
  const boundaryPoly = polygonToXZ(data.campusBoundary);

  const isClear = (x: number, z: number) =>
    (boundaryPoly.length < 3 || pointInPolygonXZ([x, z], boundaryPoly)) &&
    !solidPolys.some((poly) => pointInPolygonXZ([x, z], poly));

  const pickSafe = (candidates: [number, number][], fallback: [number, number]): [number, number] => {
    for (const c of candidates) {
      if (isClear(c[0], c[1])) return c;
    }
    return fallback;
  };

  const spot1 = pickSafe(
    [
      [48, -225],
      [54, -232],
      [42, -218],
    ],
    [48, -225]
  );
  const spot2 = pickSafe(
    [
      [24, -142],
      [20, -138],
      [28, -148],
    ],
    [24, -142]
  );
  const spot3 = pickSafe(
    [
      [14, -235],
      [18, -228],
      [10, -226],
    ],
    [14, -235]
  );

  return [
    {
      id: 'bot-ali',
      name: 'Ali (Bot)',
      avatarColor: '#34d399',
      position: [spot1[0], sampleGroundHeight(spot1[0], spot1[1], 0), spot1[1]],
      yaw: 0.6,
      tagged: false,
    },
    {
      id: 'bot-sara',
      name: 'Sara (Bot)',
      avatarColor: '#f59e0b',
      position: [spot2[0], sampleGroundHeight(spot2[0], spot2[1], -1.5), spot2[1]],
      yaw: -1.1,
      tagged: false,
    },
    {
      id: 'bot-hamza',
      name: 'Hamza (Bot)',
      avatarColor: '#a78bfa',
      position: [spot3[0], sampleGroundHeight(spot3[0], spot3[1], -4.5), spot3[1]],
      yaw: 2.3,
      tagged: false,
    },
  ];
}

/**
 * Generates 10 Scavenger Hunt collectibles placed around real COMSATS landmarks
 * from `campus_metadata.json`, snapped cleanly onto the sloped terrain.
 */
export function buildScavengerItems(_data: CampusOsmData): ScavengerItem[] {
  const spots: {
    id: string;
    label: string;
    kind: 'badge' | 'coffee';
    xz: [number, number];
    fallbackY: number;
  }[] = [
    { id: 'scav-1', label: 'Main Gate Boulevard Badge', kind: 'badge', xz: [72, -262], fallbackY: 1.1 },
    { id: 'scav-2', label: 'Mosque Courtyard Badge', kind: 'badge', xz: [12, -235], fallbackY: -4.6 },
    { id: 'scav-3', label: 'Academic Block 1 Coffee', kind: 'coffee', xz: [26, -138], fallbackY: -1.4 },
    { id: 'scav-4', label: 'Physics Block Cup', kind: 'coffee', xz: [16, -98], fallbackY: -1.8 },
    { id: 'scav-5', label: 'Academic Block II Badge', kind: 'badge', xz: [8, -28], fallbackY: 1.2 },
    { id: 'scav-6', label: 'Faculty Block I Cup', kind: 'coffee', xz: [-18, 28], fallbackY: 0.7 },
    { id: 'scav-7', label: 'Library Steps Badge', kind: 'badge', xz: [-112, 54], fallbackY: -4.1 },
    { id: 'scav-8', label: 'Cafe Mocha Cup', kind: 'coffee', xz: [-80, 142], fallbackY: -4.0 },
    { id: 'scav-9', label: 'Chemistry Courtyard Badge', kind: 'badge', xz: [78, 218], fallbackY: 7.4 },
    { id: 'scav-10', label: 'Academic Block III Badge', kind: 'badge', xz: [-2, 212], fallbackY: 0.0 },
  ];

  return spots.map((s) => ({
    id: s.id,
    label: s.label,
    kind: s.kind,
    position: [s.xz[0], sampleGroundHeight(s.xz[0], s.xz[1], s.fallbackY) + 1.05, s.xz[1]],
    collected: false,
    isIndoor: false,
  }));
}
