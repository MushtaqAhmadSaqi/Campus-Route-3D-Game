import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_PATH = path.resolve(__dirname, '../src/data/comsats-osm.json');

const CENTER_LAT = 33.6518;
const CENTER_LON = 73.1566;
const RADIUS_METERS = 650;
const DEFAULT_FLOOR_HEIGHT = 3.0;

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const OVERPASS_QUERY = `[out:json][timeout:45];
(
  way["building"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  relation["building"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  way["highway"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  node["natural"="tree"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  way["leisure"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  nwr["amenity"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  nwr["indoor"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  nwr["level"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  node["door"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  node["entrance"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  nwr["stairs"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  nwr["highway"="elevator"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
);
out body;
>;
out skel qt;`;

const COS_LAT = Math.cos((CENTER_LAT * Math.PI) / 180);

function toMeters(lat, lon) {
  return [
    (lon - CENTER_LON) * 111320 * COS_LAT,
    -(lat - CENTER_LAT) * 110574,
  ];
}

function toLatLon(x, z) {
  return [
    CENTER_LAT - z / 110574,
    CENTER_LON + x / (111320 * COS_LAT),
  ];
}

function distMeters(a, b) {
  const [ax, az] = toMeters(a[0], a[1]);
  const [bx, bz] = toMeters(b[0], b[1]);
  return Math.hypot(bx - ax, bz - az);
}

function polygonCentroid(poly) {
  if (poly.length === 0) return [CENTER_LAT, CENTER_LON];
  let lat = 0;
  let lon = 0;
  const n = poly.length > 1 && poly[0][0] === poly[poly.length - 1][0] && poly[0][1] === poly[poly.length - 1][1]
    ? poly.length - 1
    : poly.length;
  for (let i = 0; i < n; i++) {
    lat += poly[i][0];
    lon += poly[i][1];
  }
  return [lat / n, lon / n];
}

function polygonAreaM2(poly) {
  const pts = poly.map(([lat, lon]) => toMeters(lat, lon));
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    area += x1 * z2 - x2 * z1;
  }
  return Math.abs(area) * 0.5;
}

function pointInPolygon(pt, poly) {
  if (poly.length < 3) return false;
  const [px, pz] = toMeters(pt[0], pt[1]);
  const pts = poly.map(([lat, lon]) => toMeters(lat, lon));
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function closestPointOnSegmentMeters(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-9) return { x: ax, z: az, dist: Math.hypot(px - ax, pz - az), nx: 0, nz: 1 };
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const cx = ax + t * abx;
  const cz = az + t * abz;
  const len = Math.sqrt(lenSq);
  return {
    x: cx,
    z: cz,
    dist: Math.hypot(px - cx, pz - cz),
    nx: -abz / len,
    nz: abx / len,
  };
}

function distanceToPolygonEdge(pt, poly) {
  const [px, pz] = toMeters(pt[0], pt[1]);
  const pts = poly.map(([lat, lon]) => toMeters(lat, lon));
  let best = { dist: Infinity, x: px, z: pz, nx: 0, nz: 1 };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const cand = closestPointOnSegmentMeters(px, pz, a[0], a[1], b[0], b[1]);
    if (cand.dist < best.dist) best = cand;
  }
  return best;
}

function parseNumber(val) {
  if (val === undefined || val === null) return undefined;
  const m = String(val).trim().match(/-?\d+(\.\d+)?/);
  if (!m) return undefined;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : undefined;
}

function parseLevelsTag(val) {
  if (!val) return undefined;
  const s = String(val).trim().toLowerCase();
  if (s === 'ground' || s === 'g') return 1;
  const n = parseNumber(s);
  if (n === undefined || n <= 0 || n > 40) return undefined;
  return n;
}

function parseMultiLevelList(val) {
  if (!val) return [];
  const raw = String(val).split(/[;,]/);
  const out = [];
  for (const part of raw) {
    const s = part.trim().toLowerCase();
    if (s === 'ground' || s === 'g') {
      out.push(0);
      continue;
    }
    const range = s.match(/^(-?\d+)\s*-\s*(-?\d+)$/);
    if (range) {
      const lo = Number(range[1]);
      const hi = Number(range[2]);
      if (Number.isFinite(lo) && Number.isFinite(hi) && hi >= lo && hi - lo < 20) {
        for (let k = lo; k <= hi; k++) out.push(k);
        continue;
      }
    }
    const n = parseNumber(s);
    if (n !== undefined && Number.isInteger(n) && n >= -2 && n <= 20) {
      out.push(n);
    }
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

function roadWidthFor(highway) {
  switch (highway) {
    case 'primary':
    case 'primary_link':
      return 11.0;
    case 'secondary':
    case 'secondary_link':
      return 8.5;
    case 'tertiary':
    case 'unclassified':
    case 'residential':
      return 6.0;
    case 'service':
      return 4.2;
    case 'track':
    case 'cycleway':
      return 3.0;
    case 'pedestrian':
      return 3.6;
    case 'footway':
      return 2.4;
    case 'path':
      return 1.8;
    case 'steps':
      return 2.2;
    default:
      return 3.0;
  }
}

function dedupeRing(coords) {
  if (coords.length < 2) return coords;
  const out = [];
  for (const pt of coords) {
    const prev = out[out.length - 1];
    if (!prev || Math.abs(prev[0] - pt[0]) > 1e-8 || Math.abs(prev[1] - pt[1]) > 1e-8) {
      out.push(pt);
    }
  }
  if (
    out.length > 2 &&
    Math.abs(out[0][0] - out[out.length - 1][0]) < 1e-8 &&
    Math.abs(out[0][1] - out[out.length - 1][1]) < 1e-8
  ) {
    out.pop();
  }
  return out;
}

function buildSimpleOuterRing(memberWays, wayMap, nodeMap) {
  const segments = [];
  for (const mw of memberWays) {
    const w = wayMap.get(mw.ref);
    if (!w || !w.nodes || w.nodes.length < 2) continue;
    const pts = w.nodes
      .map((id) => nodeMap.get(id))
      .filter(Boolean)
      .map((n) => [n.lat, n.lon]);
    if (pts.length >= 2) segments.push(pts);
  }
  if (segments.length === 0) return [];
  if (segments.length === 1) return dedupeRing(segments[0]);

  const ring = [...segments.shift()];
  let guard = 0;
  while (segments.length > 0 && guard++ < 50) {
    const tail = ring[ring.length - 1];
    let matched = false;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const dStart = distMeters(tail, seg[0]);
      const dEnd = distMeters(tail, seg[seg.length - 1]);
      if (dStart < 1.0) {
        ring.push(...seg.slice(1));
        segments.splice(i, 1);
        matched = true;
        break;
      }
      if (dEnd < 1.0) {
        ring.push(...seg.slice(0, -1).reverse());
        segments.splice(i, 1);
        matched = true;
        break;
      }
    }
    if (!matched) break;
  }
  return dedupeRing(ring);
}

async function fetchFromOverpass() {
  let lastErr;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      console.log(`Querying Overpass endpoint: ${endpoint}`);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'CampusRoute3DGame/0.1 (COMSATS-Islamabad)',
          Accept: 'application/json',
        },
        body: new URLSearchParams({ data: OVERPASS_QUERY }).toString(),
        signal: AbortSignal.timeout(55000),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status} ${res.statusText}: ${text.slice(0, 180)}`);
      }
      const json = await res.json();
      if (!json || !Array.isArray(json.elements)) {
        throw new Error('Malformed Overpass response (missing elements array)');
      }
      console.log(`Received ${json.elements.length} raw OSM elements from ${endpoint}`);
      return { json, endpoint };
    } catch (err) {
      lastErr = err;
      console.warn(`Endpoint failed (${endpoint}): ${err.message}`);
    }
  }
  throw lastErr ?? new Error('All Overpass endpoints failed');
}

function defaultHeightForBuilding(tags, levels) {
  const h = parseNumber(tags.height);
  if (h && h >= 2 && h <= 80) return h;
  if (levels) return Math.max(3, levels * 3.2);
  const bt = (tags.building || 'yes').toLowerCase();
  if (bt === 'university' || bt === 'faculty_sitting') return 12;
  if (bt === 'commercial' || bt === 'retail') return 7;
  if (bt === 'laboratory' || bt === 'office') return 6;
  if (bt === 'shed' || bt === 'cabin' || bt === 'greenhouse' || bt === 'garages') return 3.5;
  if (bt === 'mosque') return 9;
  return 8;
}

function isClosedWay(way) {
  return (
    Array.isArray(way.nodes) &&
    way.nodes.length >= 4 &&
    way.nodes[0] === way.nodes[way.nodes.length - 1]
  );
}

function coordsForWay(way, nodeMap) {
  const coords = [];
  for (const nid of way.nodes || []) {
    const n = nodeMap.get(nid);
    if (n && typeof n.lat === 'number' && typeof n.lon === 'number') {
      coords.push([n.lat, n.lon]);
    }
  }
  return coords;
}

async function main() {
  const { json, endpoint } = await fetchFromOverpass();

  // Merge nodes carefully so `out skel qt` never overwrites tags from `out body`
  const nodeMap = new Map();
  const wayMap = new Map();
  const relations = [];

  for (const el of json.elements) {
    if (el.type === 'node') {
      const prev = nodeMap.get(el.id);
      if (prev) {
        nodeMap.set(el.id, {
          ...prev,
          ...el,
          tags: { ...(prev.tags || {}), ...(el.tags || {}) },
        });
      } else {
        nodeMap.set(el.id, el);
      }
    } else if (el.type === 'way') {
      const prev = wayMap.get(el.id);
      if (prev) {
        wayMap.set(el.id, {
          ...prev,
          ...el,
          tags: { ...(prev.tags || {}), ...(el.tags || {}) },
        });
      } else {
        wayMap.set(el.id, el);
      }
    } else if (el.type === 'relation') {
      relations.push(el);
    }
  }

  // 1. Collect doors & entrances
  const doors = [];
  for (const node of nodeMap.values()) {
    const t = node.tags || {};
    if (t.door || t.entrance) {
      const levels = parseMultiLevelList(t.level);
      doors.push({
        id: node.id,
        kind: t.door ? 'door' : 'entrance',
        lat: node.lat,
        lon: node.lon,
        level: levels.length > 0 ? levels[0] : 0,
        name: t['addr:door'] || t.name || undefined,
        tags: t,
      });
    }
  }

  // 2. Collect buildings (ways + simple multipolygon relations)
  const buildings = [];
  const seenBuildingIds = new Set();

  for (const way of wayMap.values()) {
    const t = way.tags || {};
    if (!t.building || t.building === 'no') continue;
    const raw = coordsForWay(way, nodeMap);
    const poly = dedupeRing(raw);
    if (poly.length < 3 || polygonAreaM2(poly) < 4) continue;
    const levels = parseLevelsTag(t['building:levels']);
    const height = defaultHeightForBuilding(t, levels);
    const minHeight = parseNumber(t.min_height) ?? 0;
    const selfIndoorRoom = t.indoor === 'room' || t.indoor === 'corridor';
    buildings.push({
      id: way.id,
      name: t.name || undefined,
      buildingType: t.building || 'yes',
      levels,
      height,
      minHeight,
      polygon: poly,
      hasOsmIndoor: selfIndoorRoom,
      selfIndoorRoom: selfIndoorRoom || undefined,
      tags: t,
    });
    seenBuildingIds.add(way.id);
  }

  for (const rel of relations) {
    const t = rel.tags || {};
    if (!t.building || t.building === 'no') continue;
    const outers = (rel.members || []).filter(
      (m) => m.type === 'way' && (m.role === 'outer' || m.role === '')
    );
    const poly = buildSimpleOuterRing(outers, wayMap, nodeMap);
    if (poly.length < 3 || polygonAreaM2(poly) < 4) continue;
    if (seenBuildingIds.has(rel.id)) continue;
    const levels = parseLevelsTag(t['building:levels']);
    const height = defaultHeightForBuilding(t, levels);
    buildings.push({
      id: rel.id,
      name: t.name || undefined,
      buildingType: t.building || 'yes',
      levels,
      height,
      minHeight: parseNumber(t.min_height) ?? 0,
      polygon: poly,
      hasOsmIndoor: false,
      tags: t,
    });
  }

  // 3. Collect indoor spaces (room, corridor, area, wall)
  const indoorSpaces = [];
  for (const way of wayMap.values()) {
    const t = way.tags || {};
    const indoorKind = t.indoor;
    if (!['room', 'corridor', 'area', 'wall'].includes(indoorKind)) continue;
    const raw = coordsForWay(way, nodeMap);
    const closed = isClosedWay(way) && indoorKind !== 'wall';
    const poly = closed ? dedupeRing(raw) : raw;
    if (poly.length < (closed ? 3 : 2)) continue;

    const multiLevels = parseMultiLevelList(t.level);
    const minHTag = parseNumber(t.min_height);
    const hTag = parseNumber(t.height);

    let level = 0;
    if (multiLevels.length > 0) {
      level = multiLevels[0];
    } else if (minHTag !== undefined && minHTag > 0) {
      level = Math.round(minHTag / DEFAULT_FLOOR_HEIGHT);
    }

    const minHeight = minHTag !== undefined ? minHTag : Math.max(0, level * DEFAULT_FLOOR_HEIGHT);
    let height = hTag !== undefined ? hTag : minHeight + DEFAULT_FLOOR_HEIGHT;
    if (height <= minHeight + 0.5) height = minHeight + DEFAULT_FLOOR_HEIGHT;

    indoorSpaces.push({
      id: way.id,
      kind: indoorKind,
      name: t.name || undefined,
      roomType: t.room || t.craft || t.shop || undefined,
      amenity: t.amenity || undefined,
      level,
      levels: multiLevels.length > 1 ? multiLevels : undefined,
      minHeight,
      height,
      polygon: poly,
      isClosed: closed,
      tags: t,
    });
  }

  // Assign indoor spaces to parent buildings & flag hasOsmIndoor
  for (const space of indoorSpaces) {
    const centroid = polygonCentroid(space.polygon);
    // Find smallest enclosing building that isn't literally the exact same way
    let bestBuilding = null;
    let bestArea = Infinity;
    for (const b of buildings) {
      if (b.id === space.id) {
        bestBuilding = b;
        bestArea = polygonAreaM2(b.polygon);
        break;
      }
      if (pointInPolygon(centroid, b.polygon)) {
        const area = polygonAreaM2(b.polygon);
        if (area < bestArea) {
          bestArea = area;
          bestBuilding = b;
        }
      }
    }
    if (bestBuilding) {
      space.buildingId = bestBuilding.id;
      if (space.kind === 'room' || space.kind === 'corridor') {
        bestBuilding.hasOsmIndoor = true;
      }
    }
  }

  // Ensure buildings flagged as selfIndoorRoom have their room space linked
  const spaceById = new Set(indoorSpaces.map((s) => s.id));
  for (const b of buildings) {
    if (b.selfIndoorRoom && !spaceById.has(b.id)) {
      indoorSpaces.push({
        id: b.id,
        kind: 'room',
        name: b.name,
        roomType: b.tags.room || b.tags.craft || undefined,
        amenity: b.tags.amenity || undefined,
        level: 0,
        minHeight: 0,
        height: Math.min(Math.max(b.height ?? 3.5, 3.0), 4.5),
        polygon: b.polygon,
        isClosed: true,
        buildingId: b.id,
        tags: b.tags,
      });
    }
  }

  // 4. Collect roads, footways, paths, and separate indoor stairs
  const roads = [];
  const indoorStairs = [];

  for (const way of wayMap.values()) {
    const t = way.tags || {};
    const isStairTag = t.highway === 'steps' || Boolean(t.stairs);
    if (!t.highway && !isStairTag) continue;
    const pts = coordsForWay(way, nodeMap);
    if (pts.length < 2) continue;

    const centroid = polygonCentroid(pts);
    let containingIndoorBuilding = null;
    for (const b of buildings) {
      if (b.hasOsmIndoor && !b.selfIndoorRoom && pointInPolygon(centroid, b.polygon)) {
        containingIndoorBuilding = b;
        break;
      }
    }

    const hasIndoorMeta =
      t.indoor === 'yes' ||
      Boolean(t.stairs) ||
      (t.level !== undefined && (parseNumber(t.level) ?? 0) > 0) ||
      (t.min_height !== undefined && (parseNumber(t.min_height) ?? 0) >= 0 && containingIndoorBuilding !== null);

    if (isStairTag && (hasIndoorMeta || containingIndoorBuilding)) {
      const levels = parseMultiLevelList(t.level);
      const minH = parseNumber(t.min_height) ?? Math.max(0, (levels[0] ?? 1) - 1) * DEFAULT_FLOOR_HEIGHT;
      const maxH = parseNumber(t.height) ?? minH + DEFAULT_FLOOR_HEIGHT;
      indoorStairs.push({
        id: way.id,
        name: t.name || undefined,
        points: pts,
        level: levels[0] ?? Math.round(minH / DEFAULT_FLOOR_HEIGHT),
        minHeight: minH,
        height: maxH > minH + 0.4 ? maxH : minH + DEFAULT_FLOOR_HEIGHT,
        incline: t.incline === 'down' ? 'down' : 'up',
        buildingId: containingIndoorBuilding?.id,
        tags: t,
      });
      continue;
    }

    // Skip indoor walkways marked inside mapped buildings from outdoor road layer
    if (t.indoor === 'yes' && containingIndoorBuilding) continue;

    roads.push({
      id: way.id,
      highway: t.highway || 'steps',
      name: t.name || undefined,
      points: pts,
      width: roadWidthFor(t.highway || 'steps'),
      isSteps: isStairTag || undefined,
      level: t.level || undefined,
      minHeight: parseNumber(t.min_height),
      height: parseNumber(t.height),
      incline: t.incline || undefined,
      tags: t,
    });
  }

  // 5. Collect outdoor leisure/parking areas
  const areas = [];
  for (const way of wayMap.values()) {
    const t = way.tags || {};
    if (t.building || t.indoor) continue;
    let kind = null;
    if (t.leisure === 'pitch') kind = 'pitch';
    else if (t.leisure === 'park' || t.leisure === 'schoolyard') kind = 'park';
    else if (t.leisure === 'garden') kind = 'garden';
    else if (t.leisure === 'playground' || t.leisure === 'fitness_station') kind = 'playground';
    else if (t.amenity === 'parking' || t.amenity === 'motorcycle_parking') kind = 'parking';
    else if (t.leisure) kind = 'other';

    if (!kind) continue;
    const poly = dedupeRing(coordsForWay(way, nodeMap));
    if (poly.length < 3 || polygonAreaM2(poly) < 10) continue;
    areas.push({
      id: way.id,
      kind,
      name: t.name || undefined,
      polygon: poly,
      tags: t,
    });
  }

  // 6. Collect props (trees, benches, water coolers, other point amenities)
  const props = [];
  let treeCount = 0;
  let benchCount = 0;
  let waterCoolerCount = 0;
  let otherAmenityCount = 0;

  for (const node of nodeMap.values()) {
    const t = node.tags || {};
    if (t.natural === 'tree') {
      treeCount++;
      props.push({
        id: node.id,
        kind: 'tree',
        lat: node.lat,
        lon: node.lon,
        tags: t,
      });
    } else if (t.amenity === 'bench') {
      benchCount++;
      props.push({
        id: node.id,
        kind: 'bench',
        lat: node.lat,
        lon: node.lon,
        tags: t,
      });
    } else if (t.amenity === 'drinking_water') {
      waterCoolerCount++;
      const levels = parseMultiLevelList(t.level);
      props.push({
        id: node.id,
        kind: 'water_cooler',
        lat: node.lat,
        lon: node.lon,
        name: t.name || undefined,
        amenity: t.amenity,
        level: levels.length > 0 ? levels[0] : 0,
        tags: t,
      });
    } else if (t.amenity && !['fixme', 'waste_basket', 'parking_space', 'highway'].includes(t.amenity)) {
      otherAmenityCount++;
      props.push({
        id: node.id,
        kind: 'amenity',
        lat: node.lat,
        lon: node.lon,
        name: t.name || undefined,
        amenity: t.amenity,
        tags: t,
      });
    }
  }

  // 7. Cluster elevator nodes into vertical shafts (4m radius)
  const rawElevators = [];
  for (const node of nodeMap.values()) {
    const t = node.tags || {};
    if (t.highway !== 'elevator') continue;
    rawElevators.push(node);
  }

  const elevatorClusters = [];
  for (const node of rawElevators) {
    const levelsFromTag = parseMultiLevelList(node.tags?.level);
    const refText = `${node.tags?.ref || ''} ${node.tags?.name || ''}`;
    const refFloorMatch = refText.match(/(\d)\s*floor/i);
    if (refFloorMatch) {
      const f = Number(refFloorMatch[1]);
      if (Number.isInteger(f) && !levelsFromTag.includes(f)) levelsFromTag.push(f);
    }

    let matched = null;
    for (const cluster of elevatorClusters) {
      if (distMeters([node.lat, node.lon], [cluster.lat, cluster.lon]) <= 4.5) {
        matched = cluster;
        break;
      }
    }
    if (matched) {
      matched.nodes.push(node);
      matched.lat = matched.nodes.reduce((s, n) => s + n.lat, 0) / matched.nodes.length;
      matched.lon = matched.nodes.reduce((s, n) => s + n.lon, 0) / matched.nodes.length;
      for (const lv of levelsFromTag) matched.levels.add(lv);
      if (!matched.name && (node.tags?.name || node.tags?.ref)) {
        matched.name = node.tags?.name || node.tags?.ref;
      }
    } else {
      elevatorClusters.push({
        id: node.id,
        name: node.tags?.name || node.tags?.ref || undefined,
        lat: node.lat,
        lon: node.lon,
        levels: new Set(levelsFromTag),
        nodes: [node],
        tags: node.tags || {},
      });
    }
  }

  const elevators = elevatorClusters.map((c) => {
    const pt = [c.lat, c.lon];
    let containing = null;
    let bestArea = Infinity;
    for (const b of buildings) {
      if (pointInPolygon(pt, b.polygon)) {
        const a = polygonAreaM2(b.polygon);
        if (a < bestArea) {
          bestArea = a;
          containing = b;
        }
      }
    }
    if (containing) containing.hasOsmIndoor = containing.hasOsmIndoor || false;
    const maxLevels = containing?.levels ? Math.min(containing.levels, 6) : 4;
    const levelList = [...c.levels].sort((a, b) => a - b);
    const finalLevels =
      levelList.length >= 2
        ? levelList
        : Array.from({ length: Math.max(2, maxLevels) }, (_, i) => i);
    return {
      id: c.id,
      name: c.name || (containing?.name ? `${containing.name} Elevator` : 'Elevator'),
      lat: c.lat,
      lon: c.lon,
      levels: finalLevels,
      buildingId: containing?.id,
      tags: c.tags,
    };
  });

  // 8. Assign closest entrance point (or road-facing edge midpoint) to each building
  const roadSamplePoints = [];
  for (const r of roads) {
    if (r.isSteps) continue;
    for (const pt of r.points) roadSamplePoints.push(pt);
  }

  for (const b of buildings) {
    let bestDoor = null;
    let bestDoorDist = Infinity;
    for (const d of doors) {
      if (d.kind !== 'entrance') continue;
      const edge = distanceToPolygonEdge([d.lat, d.lon], b.polygon);
      if (edge.dist < 8 && edge.dist < bestDoorDist) {
        bestDoorDist = edge.dist;
        bestDoor = [d.lat, d.lon];
      }
    }
    if (bestDoor) {
      b.entrancePoint = bestDoor;
      continue;
    }

    // Fallback: midpoint of polygon edge closest to any outdoor road/footway point
    const polyM = b.polygon.map(([lat, lon]) => toMeters(lat, lon));
    let bestMid = null;
    let bestRoadDist = Infinity;
    for (let i = 0; i < polyM.length; i++) {
      const a = polyM[i];
      const c = polyM[(i + 1) % polyM.length];
      const segLen = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (segLen < 2.2) continue;
      const mx = (a[0] + c[0]) * 0.5;
      const mz = (a[1] + c[1]) * 0.5;
      for (const rpt of roadSamplePoints) {
        const [rx, rz] = toMeters(rpt[0], rpt[1]);
        const d = Math.hypot(rx - mx, rz - mz);
        if (d < bestRoadDist) {
          bestRoadDist = d;
          bestMid = toLatLon(mx, mz);
        }
      }
    }
    if (bestMid) b.entrancePoint = bestMid;
  }

  // 9. Choose a clear outdoor spawn point right outside the largest OSM-indoor building
  const indoorCandidates = buildings
    .filter((b) => b.hasOsmIndoor && !b.selfIndoorRoom && polygonAreaM2(b.polygon) > 150)
    .sort((a, b) => polygonAreaM2(b.polygon) - polygonAreaM2(a.polygon));

  let spawnLat = CENTER_LAT;
  let spawnLon = CENTER_LON;
  let spawnYaw = 0;
  let spawnLabel = 'COMSATS Campus Center';

  const primaryBuilding = indoorCandidates[0] || buildings[0];
  if (primaryBuilding) {
    const centroid = polygonCentroid(primaryBuilding.polygon);
    const ent = primaryBuilding.entrancePoint || centroid;
    const [ex, ez] = toMeters(ent[0], ent[1]);
    const [cx, cz] = toMeters(centroid[0], centroid[1]);
    let dirX = ex - cx;
    let dirZ = ez - cz;
    const dLen = Math.hypot(dirX, dirZ) || 1;
    dirX /= dLen;
    dirZ /= dLen;

    // Try nudging outward from entrance until clear of all building polygons and trees
    let chosenX = ex + dirX * 9;
    let chosenZ = ez + dirZ * 9;
    const treeCoords = props
      .filter((p) => p.kind === 'tree')
      .map((p) => toMeters(p.lat, p.lon));
    const lateralOffsets = [0, 5, -5, 10, -10];
    let foundClear = false;
    for (const dist of [10, 14, 18, 22, 26]) {
      for (const lat of lateralOffsets) {
        const tx = ex + dirX * dist - dirZ * lat;
        const tz = ez + dirZ * dist + dirX * lat;
        const tLatLon = toLatLon(tx, tz);
        const insideAny = buildings.some((b) => pointInPolygon(tLatLon, b.polygon));
        if (insideAny) continue;
        const nearTree = treeCoords.some(([trx, trz]) => Math.hypot(trx - tx, trz - tz) < 5.0);
        if (nearTree) continue;
        chosenX = tx;
        chosenZ = tz;
        foundClear = true;
        break;
      }
      if (foundClear) break;
    }

    const [sLat, sLon] = toLatLon(chosenX, chosenZ);
    spawnLat = sLat;
    spawnLon = sLon;
    // Look back toward the building entrance
    spawnYaw = Math.atan2(ex - chosenX, ez - chosenZ) + Math.PI;
    spawnLabel = `Outside ${primaryBuilding.name || 'Academic Block'}`;
  }

  const osmIndoorBuildingsCount = buildings.filter((b) => b.hasOsmIndoor).length;

  const output = {
    meta: {
      source: endpoint,
      fetchedAt: new Date().toISOString(),
      center: { lat: CENTER_LAT, lon: CENTER_LON },
      radiusMeters: RADIUS_METERS,
      counts: {
        buildings: buildings.length,
        osmIndoorBuildings: osmIndoorBuildingsCount,
        roads: roads.length,
        areas: areas.length,
        trees: treeCount,
        benches: benchCount,
        waterCoolers: waterCoolerCount,
        otherAmenities: otherAmenityCount,
        indoorSpaces: indoorSpaces.length,
        indoorStairs: indoorStairs.length,
        elevators: elevators.length,
        doors: doors.length,
      },
    },
    spawnPoint: {
      lat: spawnLat,
      lon: spawnLon,
      yaw: spawnYaw,
      label: spawnLabel,
    },
    buildings,
    roads,
    areas,
    props,
    indoor: {
      spaces: indoorSpaces,
      stairs: indoorStairs,
      elevators,
      doors,
    },
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(output, null, 2), 'utf8');

  console.log('\nSaved COMSATS OSM dataset to:', OUTPUT_PATH);
  console.table(output.meta.counts);
  console.log(
    'OSM indoor-mapped buildings:',
    buildings
      .filter((b) => b.hasOsmIndoor)
      .map((b) => `${b.name || 'Unnamed'} (id=${b.id}, selfRoom=${Boolean(b.selfIndoorRoom)}, area=${Math.round(polygonAreaM2(b.polygon))}m²)`)
  );
  console.log('Spawn point:', output.spawnPoint);
}

main().catch((err) => {
  console.error('OSM fetch failed:', err);
  process.exit(1);
});
