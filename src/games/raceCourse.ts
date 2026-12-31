import type { CampusOsmData } from '../data/osmTypes';
import type { BotHider } from '../stores/useGameStore';
import {
  latLonToWorldMeters,
  pointInPolygonXZ,
  polygonToXZ,
  type XZ,
} from '../world/osmProjection';

const ALLOWED_RACE_HIGHWAYS = new Set([
  'tertiary',
  'service',
  'residential',
  'footway',
  'pedestrian',
]);

/**
 * Generates a connected outdoor Bike Grand Prix checkpoint circuit along
 * valid OSM campus roads starting near the main spawn point.
 */
export function buildBikeRaceCheckpoints(
  data: CampusOsmData,
  targetCount = 10
): [number, number][] {
  const spawn = latLonToWorldMeters(data.spawnPoint.lat, data.spawnPoint.lon);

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

  // Stitch nearby endpoints within 10m for continuous loops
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
      [spawn[0], spawn[1]],
      [spawn[0] + 40, spawn[1]],
      [spawn[0] + 80, spawn[1] - 30],
      [spawn[0] + 60, spawn[1] - 75],
      [spawn[0] + 10, spawn[1] - 90],
      [spawn[0] - 35, spawn[1] - 60],
      [spawn[0] - 50, spawn[1] - 15],
      [spawn[0] - 25, spawn[1] + 25],
    ];
  }

  // BFS outward along connected campus roads to collect well-spaced ordered checkpoints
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
 * Generates 3 practice Hider bots for solo Hide & Seek testing (including one inside
 * Academic Block 1's verified corridor and two in nearby outdoor campus spots).
 */
export function buildSoloHideBots(data: CampusOsmData): BotHider[] {
  const solidPolys = data.buildings
    .filter((b) => !b.hasOsmIndoor && !b.selfIndoorRoom)
    .map((b) => polygonToXZ(b.polygon))
    .filter((p) => p.length >= 3);
  const boundaryPoly = polygonToXZ(data.campusBoundary);

  const spawn = latLonToWorldMeters(data.spawnPoint.lat, data.spawnPoint.lon);

  const isClear = (x: number, z: number) =>
    (boundaryPoly.length < 3 || pointInPolygonXZ([x, z], boundaryPoly)) &&
    !solidPolys.some((poly) => pointInPolygonXZ([x, z], poly));

  const pickSafe = (candidates: [number, number][], fallback: [number, number]): [number, number] => {
    for (const c of candidates) {
      if (isClear(c[0], c[1])) return c;
    }
    return fallback;
  };

  // Spot 1: inside Academic Block 1 ground-floor corridor (-25, 96)
  const spot1: [number, number] = [-25, 96];
  // Spot 2: nearby open plaza inside Main Gate boulevard
  const mg = latLonToWorldMeters(data.mainGate.center[0], data.mainGate.center[1]);
  const inX = Math.sin(data.mainGate.inwardYaw);
  const inZ = Math.cos(data.mainGate.inwardYaw);
  const spot2 = pickSafe(
    [
      [mg[0] + inX * 22, mg[1] + inZ * 22],
      [spawn[0] + 6, spawn[1] + 4],
      [mg[0] + inX * 14, mg[1] + inZ * 14],
    ],
    [mg[0] + inX * 16, mg[1] + inZ * 16]
  );
  // Spot 3: walkway near Mosque / northern lawn inside campus
  const spot3 = pickSafe(
    [
      [-32, -32],
      [mg[0] + inX * 36, mg[1] + inZ * 36],
      [-10, 0],
    ],
    [-25, 45]
  );

  return [
    {
      id: 'bot-ali',
      name: 'Ali (Bot)',
      avatarColor: '#34d399',
      position: [spot1[0], 0, spot1[1]],
      yaw: 0.6,
      tagged: false,
    },
    {
      id: 'bot-sara',
      name: 'Sara (Bot)',
      avatarColor: '#f59e0b',
      position: [spot2[0], 0, spot2[1]],
      yaw: -1.1,
      tagged: false,
    },
    {
      id: 'bot-hamza',
      name: 'Hamza (Bot)',
      avatarColor: '#a78bfa',
      position: [spot3[0], 0, spot3[1]],
      yaw: 2.3,
      tagged: false,
    },
  ];
}

export function buildScavengerItems(data: CampusOsmData) {
  const mg = latLonToWorldMeters(data.mainGate.center[0], data.mainGate.center[1]);
  const inX = Math.sin(data.mainGate.inwardYaw);
  const inZ = Math.cos(data.mainGate.inwardYaw);

  return [
    {
      id: 'scav-1',
      label: 'Main Gate Boulevard Badge',
      kind: 'badge' as const,
      position: [mg[0] + inX * 16, 1.0, mg[1] + inZ * 16] as [number, number, number],
      collected: false,
      isIndoor: false,
    },
    {
      id: 'scav-2',
      label: 'AB-1 Corridor Coffee',
      kind: 'coffee' as const,
      position: [-25, 1.0, 96] as [number, number, number],
      collected: false,
      isIndoor: true,
    },
    {
      id: 'scav-3',
      label: 'Classroom G06 Badge',
      kind: 'badge' as const,
      position: [-9.2, 1.0, 45.7] as [number, number, number],
      collected: false,
      isIndoor: true,
    },
    {
      id: 'scav-4',
      label: 'Physics Courtyard Cup',
      kind: 'coffee' as const,
      position: [-68.0, 1.0, 123.5] as [number, number, number],
      collected: false,
      isIndoor: false,
    },
    {
      id: 'scav-5',
      label: 'Sculpture Plaza Badge',
      kind: 'badge' as const,
      position: [4.5, 1.0, 178.0] as [number, number, number],
      collected: false,
      isIndoor: false,
    },
    {
      id: 'scav-6',
      label: 'AB-2 Entrance Cup',
      kind: 'coffee' as const,
      position: [-65.0, 1.0, 191.0] as [number, number, number],
      collected: false,
      isIndoor: false,
    },
    {
      id: 'scav-7',
      label: 'Library Steps Badge',
      kind: 'badge' as const,
      position: [-180.0, 1.0, 255.0] as [number, number, number],
      collected: false,
      isIndoor: false,
    },
    {
      id: 'scav-8',
      label: 'Cafe Mocha Cup',
      kind: 'coffee' as const,
      position: [-137.0, 1.0, 342.0] as [number, number, number],
      collected: false,
      isIndoor: false,
    },
    {
      id: 'scav-9',
      label: 'Faculty Walkway Badge',
      kind: 'badge' as const,
      position: [-112.0, 1.0, 240.0] as [number, number, number],
      collected: false,
      isIndoor: false,
    },
    {
      id: 'scav-10',
      label: 'Mosque Courtyard Badge',
      kind: 'badge' as const,
      position: [-50.0, 1.0, -49.0] as [number, number, number],
      collected: false,
      isIndoor: false,
    },
  ];
}
