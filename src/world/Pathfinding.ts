import { campusMetadata, numericOsmId } from '../data/campusMetadata';
import type { CampusOsmData } from '../data/osmTypes';
import type { NavigationDestination } from '../stores/useGameStore';
import {
  latLonToWorldMeters,
  pointToSegmentProjection,
  polygonCentroidXZ,
  polygonToXZ,
  type XZ,
} from './osmProjection';

interface Edge {
  to: number;
  weight: number;
}

export interface CampusNavGraph {
  nodes: XZ[];
  adj: Edge[][];
}

export interface RouteResult {
  waypoints: XZ[];
  totalDistance: number;
}

function roadCostMultiplier(highway: string, isSteps?: boolean): number {
  if (isSteps) return 1.15;
  if (highway === 'secondary' || highway === 'secondary_link') return 1.1;
  return 1.0;
}

/**
 * Builds a connected walkable/bikeable navigation graph from OSM highway ways,
 * merging overlapping vertices (0.5m grid), stitching nearby endpoints (<= 8m),
 * and bridging residual isolated components (<= 35m).
 */
export function buildCampusNavGraph(data: CampusOsmData): CampusNavGraph {
  const nodes: XZ[] = [];
  const adj: Edge[][] = [];
  const edgeKeys = new Set<string>();
  const keyMap = new Map<string, number>();

  const getOrAddNode = (x: number, z: number): number => {
    const key = `${Math.round(x * 2)},${Math.round(z * 2)}`;
    const existing = keyMap.get(key);
    if (existing !== undefined) return existing;
    const id = nodes.length;
    nodes.push([x, z]);
    adj.push([]);
    keyMap.set(key, id);
    return id;
  };

  const addUndirectedEdge = (a: number, b: number, weight: number) => {
    if (a === b) return;
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = `${lo}:${hi}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    adj[a].push({ to: b, weight });
    adj[b].push({ to: a, weight });
  };

  for (const road of data.roads) {
    if (
      road.isIndoor ||
      road.highway === 'ladder' ||
      road.highway === 'construction' ||
      road.points.length < 2
    ) {
      continue;
    }
    const mult = roadCostMultiplier(road.highway, road.isSteps);
    let prev = -1;
    for (const [lat, lon] of road.points) {
      const [x, z] = latLonToWorldMeters(lat, lon);
      const id = getOrAddNode(x, z);
      if (prev !== -1 && prev !== id) {
        const dist = Math.hypot(
          nodes[id][0] - nodes[prev][0],
          nodes[id][1] - nodes[prev][1]
        );
        if (dist > 0.05) {
          addUndirectedEdge(prev, id, dist * mult);
        }
      }
      prev = id;
    }
  }

  // Stitch nearby endpoints / low-degree nodes within 8m
  const endpointIds: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (adj[i].length <= 2) endpointIds.push(i);
  }
  for (let idx = 0; idx < endpointIds.length; idx++) {
    const i = endpointIds[idx];
    const [ix, iz] = nodes[i];
    for (let j = 0; j < nodes.length; j++) {
      if (i === j) continue;
      const dist = Math.hypot(ix - nodes[j][0], iz - nodes[j][1]);
      if (dist <= 8.0) {
        addUndirectedEdge(i, j, dist * 1.15);
      }
    }
  }

  // Bridge residual disconnected components to the largest main component (<= 35m)
  const visited = new Uint8Array(nodes.length);
  const components: number[][] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (visited[i] || adj[i].length === 0) continue;
    const comp: number[] = [i];
    visited[i] = 1;
    for (let q = 0; q < comp.length; q++) {
      const u = comp[q];
      for (const e of adj[u]) {
        if (!visited[e.to]) {
          visited[e.to] = 1;
          comp.push(e.to);
        }
      }
    }
    components.push(comp);
  }

  components.sort((a, b) => b.length - a.length);
  if (components.length > 1) {
    const main = components[0];
    for (let c = 1; c < components.length; c++) {
      const comp = components[c];
      let bestA = -1;
      let bestB = -1;
      let bestDist = Infinity;
      for (const a of comp) {
        const [ax, az] = nodes[a];
        for (const b of main) {
          const d = Math.hypot(ax - nodes[b][0], az - nodes[b][1]);
          if (d < bestDist) {
            bestDist = d;
            bestA = a;
            bestB = b;
          }
        }
      }
      if (bestA !== -1 && bestB !== -1 && bestDist <= 35) {
        addUndirectedEdge(bestA, bestB, bestDist * 1.35);
      }
    }
  }

  return { nodes, adj };
}

class MinHeap {
  private items: { node: number; f: number }[] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: number, f: number) {
    this.items.push({ node, f });
    this.bubbleUp(this.items.length - 1);
  }

  pop(): number | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0].node;
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(i: number) {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].f <= this.items[i].f) break;
      const tmp = this.items[p];
      this.items[p] = this.items[i];
      this.items[i] = tmp;
      i = p;
    }
  }

  private sinkDown(i: number) {
    const n = this.items.length;
    while (true) {
      let smallest = i;
      const l = i * 2 + 1;
      const r = i * 2 + 2;
      if (l < n && this.items[l].f < this.items[smallest].f) smallest = l;
      if (r < n && this.items[r].f < this.items[smallest].f) smallest = r;
      if (smallest === i) break;
      const tmp = this.items[i];
      this.items[i] = this.items[smallest];
      this.items[smallest] = tmp;
      i = smallest;
    }
  }
}

function findNearestNode(graph: CampusNavGraph, pt: XZ): number {
  let best = -1;
  let bestDistSq = Infinity;
  const [px, pz] = pt;
  for (let i = 0; i < graph.nodes.length; i++) {
    if (graph.adj[i].length === 0) continue;
    const dx = graph.nodes[i][0] - px;
    const dz = graph.nodes[i][1] - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = i;
    }
  }
  return best;
}

export function findShortestPath(
  graph: CampusNavGraph,
  startXZ: XZ,
  goalXZ: XZ
): RouteResult {
  const directDist = Math.hypot(goalXZ[0] - startXZ[0], goalXZ[1] - startXZ[1]);
  if (directDist < 12 || graph.nodes.length === 0) {
    return { waypoints: [startXZ, goalXZ], totalDistance: directDist };
  }

  const startId = findNearestNode(graph, startXZ);
  const goalId = findNearestNode(graph, goalXZ);
  if (startId === -1 || goalId === -1) {
    return { waypoints: [startXZ, goalXZ], totalDistance: directDist };
  }

  if (startId === goalId) {
    return { waypoints: [startXZ, goalXZ], totalDistance: directDist };
  }

  const n = graph.nodes.length;
  const gScore = new Float64Array(n);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(n);
  cameFrom.fill(-1);
  const closed = new Uint8Array(n);

  const [gx, gz] = graph.nodes[goalId];
  gScore[startId] = 0;

  const open = new MinHeap();
  open.push(startId, Math.hypot(graph.nodes[startId][0] - gx, graph.nodes[startId][1] - gz));

  let found = false;
  while (open.size > 0) {
    const current = open.pop()!;
    if (current === goalId) {
      found = true;
      break;
    }
    if (closed[current]) continue;
    closed[current] = 1;

    const baseG = gScore[current];
    for (const edge of graph.adj[current]) {
      if (closed[edge.to]) continue;
      const tentative = baseG + edge.weight;
      if (tentative < gScore[edge.to]) {
        cameFrom[edge.to] = current;
        gScore[edge.to] = tentative;
        const h = Math.hypot(graph.nodes[edge.to][0] - gx, graph.nodes[edge.to][1] - gz);
        open.push(edge.to, tentative + h);
      }
    }
  }

  if (!found) {
    return { waypoints: [startXZ, goalXZ], totalDistance: directDist };
  }

  const raw: XZ[] = [];
  let cur = goalId;
  while (cur !== -1) {
    raw.push(graph.nodes[cur]);
    cur = cameFrom[cur];
  }
  raw.reverse();

  // Prepend player position & append exact target when not right on top of snapped nodes
  const waypoints: XZ[] = [];
  if (Math.hypot(startXZ[0] - raw[0][0], startXZ[1] - raw[0][1]) > 1.5) {
    waypoints.push(startXZ);
  }
  for (const pt of raw) {
    const prev = waypoints[waypoints.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.8) {
      waypoints.push(pt);
    }
  }
  const last = waypoints[waypoints.length - 1];
  if (!last || Math.hypot(goalXZ[0] - last[0], goalXZ[1] - last[1]) > 1.5) {
    waypoints.push(goalXZ);
  }

  let totalDistance = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    totalDistance += Math.hypot(
      waypoints[i + 1][0] - waypoints[i][0],
      waypoints[i + 1][1] - waypoints[i][1]
    );
  }
  return { waypoints, totalDistance };
}

export function computeRemainingRouteDistance(playerXZ: XZ, waypoints: XZ[]): number {
  if (waypoints.length === 0) return 0;
  if (waypoints.length === 1) {
    return Math.hypot(waypoints[0][0] - playerXZ[0], waypoints[0][1] - playerXZ[1]);
  }

  let bestSeg = 0;
  let bestDist = Infinity;
  let bestClosest: XZ = waypoints[0];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const proj = pointToSegmentProjection(playerXZ, waypoints[i], waypoints[i + 1]);
    if (proj.dist < bestDist) {
      bestDist = proj.dist;
      bestSeg = i;
      bestClosest = proj.closest;
    }
  }

  let remaining = Math.hypot(
    waypoints[bestSeg + 1][0] - bestClosest[0],
    waypoints[bestSeg + 1][1] - bestClosest[1]
  );
  for (let i = bestSeg + 1; i < waypoints.length - 1; i++) {
    remaining += Math.hypot(
      waypoints[i + 1][0] - waypoints[i][0],
      waypoints[i + 1][1] - waypoints[i][1]
    );
  }
  return remaining;
}

const SKIP_POI_WORDS = ['ablution', 'bus wash', 'securitas', 'store', 'power house', 'suggestion box'];

export function buildCampusPois(data: CampusOsmData): NavigationDestination[] {
  const pois: NavigationDestination[] = [];
  const seen = new Set<string>();

  // COMSATS Main Gate (Gate 1) from campus_metadata.json
  pois.push({
    id: 'main-gate',
    name: 'COMSATS Main Gate (Gate 1)',
    category: 'amenity',
    subtitle: 'Main Entrance',
    position: [
      campusMetadata.main_gate.position[0],
      campusMetadata.main_gate.position[2],
    ],
  });
  seen.add('a:comsats main gate (gate 1)');

  const osmById = new Map(data.buildings.map((b) => [b.id, b]));
  for (const mb of campusMetadata.buildings) {
    if (!mb.name) continue;
    const lower = mb.name.toLowerCase().trim();
    if (SKIP_POI_WORDS.some((k) => lower.includes(k))) continue;
    if (seen.has(`b:${lower}`)) continue;
    seen.add(`b:${lower}`);

    const nid = numericOsmId(mb.osm_id);
    const osmB = nid !== null ? osmById.get(nid) : undefined;
    const targetXZ: XZ = osmB?.entrancePoint
      ? latLonToWorldMeters(osmB.entrancePoint[0], osmB.entrancePoint[1])
      : [mb.position[0], mb.position[2]];

    pois.push({
      id: `building-${nid ?? mb.osm_id}`,
      name: mb.name,
      category: 'building',
      subtitle: mb.is_mosque
        ? 'Campus Mosque'
        : mb.building_type !== 'yes'
          ? mb.building_type.replace(/_/g, ' ')
          : 'Campus building',
      position: targetXZ,
      buildingId: nid ?? undefined,
    });
  }

  for (const prop of data.props) {
    if (prop.kind !== 'amenity' || !prop.name) continue;
    const lower = prop.name.toLowerCase().trim();
    if (SKIP_POI_WORDS.some((k) => lower.includes(k))) continue;
    if (seen.has(`a:${lower}`)) continue;
    seen.add(`a:${lower}`);

    pois.push({
      id: `amenity-${prop.id}`,
      name: prop.name,
      category: 'amenity',
      subtitle: (prop.amenity || 'Amenity').replace(/_/g, ' '),
      position: latLonToWorldMeters(prop.lat, prop.lon),
    });
  }

  for (const area of data.areas) {
    if (!area.name) continue;
    const lower = area.name.toLowerCase().trim();
    if (seen.has(`r:${lower}`)) continue;
    seen.add(`r:${lower}`);

    const poly = polygonToXZ(area.polygon);
    if (poly.length < 3) continue;
    pois.push({
      id: `area-${area.id}`,
      name: area.name,
      category: 'area',
      subtitle: area.kind,
      position: polygonCentroidXZ(poly),
    });
  }

  pois.sort((a, b) => a.name.localeCompare(b.name));
  return pois;
}
