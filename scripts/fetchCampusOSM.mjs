import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_PATH = path.resolve(__dirname, '../src/data/comsats-osm.json');

const CENTER_LAT = 33.6518;
const CENTER_LON = 73.1566;
const RADIUS_METERS = 780;
const DEFAULT_FLOOR_HEIGHT = 3.0;

const OVERPASS_ENDPOINTS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const OVERPASS_QUERY = `[out:json][timeout:60];
(
  nwr["amenity"="university"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
  nwr["barrier"="gate"](around:${RADIUS_METERS},${CENTER_LAT},${CENTER_LON});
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

function segmentIntersectParam(ax, az, bx, bz, cx, cz, dx, dz) {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-10) return null;
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = (qpx * sz - qpz * sx) / denom;
  const u = (qpx * rz - qpz * rx) / denom;
  if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
    return t;
  }
  return null;
}

/**
 * Clips a LatLon polyline strictly against the polygon boundary, returning
 * an array of inside sub-polylines and every boundary crossing coordinate.
 */
function clipPolylineToPolygon(points, poly) {
  const polyM = poly.map(([lat, lon]) => toMeters(lat, lon));
  const segments = [];
  const crossings = [];
  let currentRun = null;

  const pushPt = (run, pt) => {
    const prev = run[run.length - 1];
    if (!prev || distMeters(prev, pt) > 0.08) run.push(pt);
  };

  for (let i = 0; i < points.length - 1; i++) {
    const pA = points[i];
    const pB = points[i + 1];
    const [ax, az] = toMeters(pA[0], pA[1]);
    const [bx, bz] = toMeters(pB[0], pB[1]);

    const ts = [0, 1];
    for (let e = 0; e < polyM.length; e++) {
      const c = polyM[e];
      const d = polyM[(e + 1) % polyM.length];
      const t = segmentIntersectParam(ax, az, bx, bz, c[0], c[1], d[0], d[1]);
      if (t !== null) {
        ts.push(t);
        const ix = ax + (bx - ax) * t;
        const iz = az + (bz - az) * t;
        crossings.push(toLatLon(ix, iz));
      }
    }
    ts.sort((a, b) => a - b);

    for (let k = 0; k < ts.length - 1; k++) {
      const t0 = ts[k];
      const t1 = ts[k + 1];
      if (t1 - t0 < 1e-5) continue;
      const tm = (t0 + t1) * 0.5;
      const midLL = toLatLon(ax + (bx - ax) * tm, az + (bz - az) * tm);
      const inside = pointInPolygon(midLL, poly);
      if (inside) {
        const sLL = toLatLon(ax + (bx - ax) * t0, az + (bz - az) * t0);
        const eLL = toLatLon(ax + (bx - ax) * t1, az + (bz - az) * t1);
        if (!currentRun) currentRun = [];
        pushPt(currentRun, sLL);
        pushPt(currentRun, eLL);
      } else if (currentRun) {
        if (currentRun.length >= 2) segments.push(currentRun);
        currentRun = null;
      }
    }
  }
  if (currentRun && currentRun.length >= 2) segments.push(currentRun);
  return { segments, crossings };
}

function clusterOpenings(rawPoints, radiusM = 14) {
  const clusters = [];
  for (const item of rawPoints) {
    const [ix, iz] = toMeters(item.center[0], item.center[1]);
    let matched = null;
    for (const c of clusters) {
      const [cx, cz] = toMeters(c.center[0], c.center[1]);
      if (Math.hypot(ix - cx, iz - cz) <= radiusM) {
        matched = c;
        break;
      }
    }
    if (matched) {
      matched.pts.push([ix, iz]);
      matched.width = Math.max(matched.width, item.width || 10);
      if (!matched.label && item.label) matched.label = item.label;
      const avgX = matched.pts.reduce((s, p) => s + p[0], 0) / matched.pts.length;
      const avgZ = matched.pts.reduce((s, p) => s + p[1], 0) / matched.pts.length;
      matched.center = toLatLon(avgX, avgZ);
    } else {
      clusters.push({
        pts: [[ix, iz]],
        center: item.center,
        width: item.width || 10,
        label: item.label,
      });
    }
  }
  return clusters.map((c) => {
    let maxSpan = 0;
    for (let i = 0; i < c.pts.length; i++) {
      for (let j = i + 1; j < c.pts.length; j++) {
        maxSpan = Math.max(maxSpan, Math.hypot(c.pts[i][0] - c.pts[j][0], c.pts[i][1] - c.pts[j][1]));
      }
    }
    return {
      center: c.center,
      width: Math.max(c.width, maxSpan + 6),
      label: c.label,
    };
  });
}

async function fetchFromOverpass() {
  let lastErr;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        console.log(`Querying Overpass endpoint (attempt ${attempt}): ${endpoint}`);
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': 'CampusRoute3DGame/0.2 (COMSATS-Islamabad)',
            Accept: 'application/json',
          },
          body: new URLSearchParams({ data: OVERPASS_QUERY }).toString(),
          signal: AbortSignal.timeout(65000),
        });
        const text = await res.text();
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}: ${text.slice(0, 160)}`);
        }
        const trimmed = text.trim();
        if (!trimmed.startsWith('{')) {
          throw new Error(`Non-JSON Overpass response: ${trimmed.slice(0, 140)}`);
        }
        const json = JSON.parse(trimmed);
        if (!json || !Array.isArray(json.elements)) {
          throw new Error('Malformed Overpass response (missing elements array)');
        }
        console.log(`Received ${json.elements.length} raw OSM elements from ${endpoint}`);
        return { json, endpoint };
      } catch (err) {
        lastErr = err;
        console.warn(`Endpoint failed (${endpoint}): ${err.message}`);
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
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

  // 0. Locate exact COMSATS University Islamabad boundary polygon (amenity=university)
  let campusBoundary = [];
  let bestBoundaryScore = -1;
  const considerBoundary = (poly, tags) => {
    if (!poly || poly.length < 4) return;
    if (tags.amenity !== 'university') return;
    const area = polygonAreaM2(poly);
    if (area < 50000) return;
    let score = area;
    if (tags.wikidata === 'Q5013372') score += 1e9;
    if (/comsats/i.test(tags.name || '') || /comsats/i.test(tags.alt_name || '')) score += 1e8;
    if (pointInPolygon([CENTER_LAT, CENTER_LON], poly)) score += 1e7;
    if (score > bestBoundaryScore) {
      bestBoundaryScore = score;
      campusBoundary = poly;
    }
  };

  for (const way of wayMap.values()) {
    const t = way.tags || {};
    if (t.amenity === 'university') {
      considerBoundary(dedupeRing(coordsForWay(way, nodeMap)), t);
    }
  }
  for (const rel of relations) {
    const t = rel.tags || {};
    if (t.amenity === 'university') {
      const outers = (rel.members || []).filter(
        (m) => m.type === 'way' && (m.role === 'outer' || m.role === '')
      );
      considerBoundary(buildSimpleOuterRing(outers, wayMap, nodeMap), t);
    }
  }

  if (campusBoundary.length < 3) {
    throw new Error('Could not locate COMSATS University Islamabad amenity=university boundary polygon in OSM');
  }
  const campusCentroid = polygonCentroid(campusBoundary);
  const isInsideCampus = (lat, lon) => pointInPolygon([lat, lon], campusBoundary);
  console.log(
    `COMSATS campus boundary extracted: ${campusBoundary.length} vertices, area=${Math.round(polygonAreaM2(campusBoundary))}m²`
  );

  // 1. Collect doors & entrances (strictly inside campus boundary)
  const doors = [];
  for (const node of nodeMap.values()) {
    const t = node.tags || {};
    if (t.door || t.entrance) {
      if (!isInsideCampus(node.lat, node.lon)) continue;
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

  // 2. Collect buildings (ways + simple multipolygon relations, strictly inside campus boundary)
  const buildings = [];
  const seenBuildingIds = new Set();

  for (const way of wayMap.values()) {
    const t = way.tags || {};
    if (!t.building || t.building === 'no') continue;
    const raw = coordsForWay(way, nodeMap);
    const poly = dedupeRing(raw);
    if (poly.length < 3 || polygonAreaM2(poly) < 4) continue;
    const centroid = polygonCentroid(poly);
    if (!isInsideCampus(centroid[0], centroid[1])) continue;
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
    const centroid = polygonCentroid(poly);
    if (!isInsideCampus(centroid[0], centroid[1])) continue;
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

  // 3. Collect indoor spaces (room, corridor, area, wall) strictly inside campus
  const indoorSpaces = [];
  for (const way of wayMap.values()) {
    const t = way.tags || {};
    const indoorKind = t.indoor;
    if (!['room', 'corridor', 'area', 'wall'].includes(indoorKind)) continue;
    const raw = coordsForWay(way, nodeMap);
    const closed = isClosedWay(way) && indoorKind !== 'wall';
    const poly = closed ? dedupeRing(raw) : raw;
    if (poly.length < (closed ? 3 : 2)) continue;
    const centroid = polygonCentroid(poly);
    if (!isInsideCampus(centroid[0], centroid[1])) continue;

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

  // 4. Collect roads, footways, paths, and separate indoor stairs (strictly clipped to campusBoundary)
  const roads = [];
  const indoorStairs = [];
  const boundaryCrossings = [];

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
      if (!containingIndoorBuilding && !isInsideCampus(centroid[0], centroid[1])) continue;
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

    // Strictly clip outdoor road geometry against campusBoundary
    const clipped = clipPolylineToPolygon(pts, campusBoundary);
    if (clipped.segments.length === 0) continue;

    for (const cr of clipped.crossings) {
      boundaryCrossings.push({
        center: cr,
        width: Math.max(9, roadWidthFor(t.highway || 'steps') + 5),
        label: t.name || t.highway,
      });
    }

    clipped.segments.forEach((segPts, segIdx) => {
      roads.push({
        id: clipped.segments.length === 1 ? way.id : way.id * 100 + segIdx,
        highway: t.highway || 'steps',
        name: t.name || undefined,
        points: segPts,
        width: roadWidthFor(t.highway || 'steps'),
        isSteps: isStairTag || undefined,
        level: t.level || undefined,
        minHeight: parseNumber(t.min_height),
        height: parseNumber(t.height),
        incline: t.incline || undefined,
        tags: t,
      });
    });
  }

  // 5. Collect outdoor leisure/parking areas (strictly inside campusBoundary)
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
    const centroid = polygonCentroid(poly);
    if (!isInsideCampus(centroid[0], centroid[1])) continue;
    areas.push({
      id: way.id,
      kind,
      name: t.name || undefined,
      polygon: poly,
      tags: t,
    });
  }

  // 6. Detect COMSATS Campus Gates (Gate 1 = Main Gate, Gate 2, Gate 3)
  const [campCX, campCZ] = toMeters(campusCentroid[0], campusCentroid[1]);
  const gateGroups = new Map();
  for (const way of wayMap.values()) {
    const t = way.tags || {};
    if (t.barrier !== 'gate') continue;
    const rawPts = coordsForWay(way, nodeMap);
    if (rawPts.length < 2) continue;
    const mid = polygonCentroid(rawPts);
    const edgeDist = distanceToPolygonEdge(mid, campusBoundary).dist;
    if (!isInsideCampus(mid[0], mid[1]) && edgeDist > 30) continue;

    const rawName = (t.name || '').trim();
    if (!rawName) continue;
    const key = rawName.toLowerCase().replace(/\s+/g, ' ');
    if (!gateGroups.has(key)) {
      gateGroups.set(key, { id: way.id, name: rawName, pts: [] });
    }
    const g = gateGroups.get(key);
    for (const p of rawPts) g.pts.push(p);
  }

  const gates = [];
  for (const [key, g] of gateGroups.entries()) {
    const ptsM = g.pts.map(([lat, lon]) => toMeters(lat, lon));
    let bestA = ptsM[0];
    let bestB = ptsM[ptsM.length - 1];
    let maxDist = 0;
    for (let i = 0; i < ptsM.length; i++) {
      for (let j = i + 1; j < ptsM.length; j++) {
        const d = Math.hypot(ptsM[j][0] - ptsM[i][0], ptsM[j][1] - ptsM[i][1]);
        if (d > maxDist) {
          maxDist = d;
          bestA = ptsM[i];
          bestB = ptsM[j];
        }
      }
    }
    const midX = (bestA[0] + bestB[0]) * 0.5;
    const midZ = (bestA[1] + bestB[1]) * 0.5;
    const len = maxDist || 1;
    const tx = (bestB[0] - bestA[0]) / len;
    const tz = (bestB[1] - bestA[1]) / len;
    // Candidate perpendicular normals; pick the one pointing into the campus centroid
    let inX = -tz;
    let inZ = tx;
    const toCampX = campCX - midX;
    const toCampZ = campCZ - midZ;
    if (inX * toCampX + inZ * toCampZ < 0) {
      inX = tz;
      inZ = -tx;
    }
    const inwardYaw = Math.atan2(inX, inZ);
    const isMainGate = /gate\s*1\b/.test(key);
    gates.push({
      id: g.id,
      name: g.name,
      center: toLatLon(midX, midZ),
      endpoints: [toLatLon(bestA[0], bestA[1]), toLatLon(bestB[0], bestB[1])],
      width: Math.max(8, Math.round(maxDist * 10) / 10),
      axisYaw: inwardYaw,
      inwardYaw,
      isMainGate,
    });
  }

  let mainGate = gates.find((g) => g.isMainGate) || gates[0];
  if (!mainGate) {
    // Safety fallback anchored on Gate 1 coordinates along Park Road entrance
    const fallbackC = [33.652408, 73.156936];
    const [gx, gz] = toMeters(fallbackC[0], fallbackC[1]);
    const inX = -0.54;
    const inZ = 0.84;
    const inwardYaw = Math.atan2(inX, inZ);
    mainGate = {
      id: 0,
      name: 'Gate 1',
      center: fallbackC,
      endpoints: [
        toLatLon(gx - inZ * 12, gz + inX * 12),
        toLatLon(gx + inZ * 12, gz - inX * 12),
      ],
      width: 24,
      axisYaw: inwardYaw,
      inwardYaw,
      isMainGate: true,
    };
    gates.push(mainGate);
  }

  const [mgX, mgZ] = toMeters(mainGate.center[0], mainGate.center[1]);
  const mgInX = Math.sin(mainGate.inwardYaw);
  const mgInZ = Math.cos(mainGate.inwardYaw);
  const mgRightX = Math.cos(mainGate.inwardYaw);
  const mgRightZ = -Math.sin(mainGate.inwardYaw);

  const isInsideMainGateFootprint = (lat, lon) => {
    const [px, pz] = toMeters(lat, lon);
    const dx = px - mgX;
    const dz = pz - mgZ;
    const localX = dx * mgRightX + dz * mgRightZ;
    const localZ = dx * mgInX + dz * mgInZ;
    return Math.abs(localX) < mainGate.width * 0.5 + 5.5 && Math.abs(localZ) < 6.5;
  };

  // Remove unnamed guardhouses/small sheds sitting inside the custom Main Gate arch footprint
  for (let i = buildings.length - 1; i >= 0; i--) {
    const b = buildings[i];
    if (b.name) continue;
    if (b.buildingType === 'guardhouse' || polygonAreaM2(b.polygon) < 90) {
      const c = polygonCentroid(b.polygon);
      if (isInsideMainGateFootprint(c[0], c[1])) {
        buildings.splice(i, 1);
      }
    }
  }

  // Cluster wall openings from gates + road boundary crossings
  const gateOpenings = gates.map((g) => ({
    center: g.center,
    width: Math.max(12, g.width + 6),
    label: g.name,
  }));
  const boundaryOpenings = clusterOpenings([...gateOpenings, ...boundaryCrossings], 15);

  // 7. Collect props (strictly inside campusBoundary & clear of Main Gate structure)
  const props = [];
  let treeCount = 0;
  let benchCount = 0;
  let waterCoolerCount = 0;
  let otherAmenityCount = 0;

  for (const node of nodeMap.values()) {
    const t = node.tags || {};
    if (!isInsideCampus(node.lat, node.lon)) continue;
    if (t.natural === 'tree') {
      if (isInsideMainGateFootprint(node.lat, node.lon)) continue;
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

  // 8. Cluster elevator nodes into vertical shafts (4.5m radius, strictly inside campus)
  const rawElevators = [];
  for (const node of nodeMap.values()) {
    const t = node.tags || {};
    if (t.highway !== 'elevator') continue;
    if (!isInsideCampus(node.lat, node.lon)) continue;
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

  // 9. Assign closest entrance point (or road-facing edge midpoint) to each building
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

  // 10. Spawn squarely on the open entrance road lane 18.5m in front of COMSATS Main Gate (Gate 1)
  let spawnX = mgX + mgRightX * -6.8 + mgInX * -18.5;
  let spawnZ = mgZ + mgRightZ * -6.8 + mgInZ * -18.5;
  const candidateOffsets = [
    [-6.8, -18.5],
    [-7.2, -16.0],
    [6.8, -18.5],
    [-6.8, -12.0],
    [-6.8, 6.0],
  ];
  for (const [lx, lz] of candidateOffsets) {
    const tx = mgX + mgRightX * lx + mgInX * lz;
    const tz = mgZ + mgRightZ * lx + mgInZ * lz;
    const tLL = toLatLon(tx, tz);
    if (!isInsideCampus(tLL[0], tLL[1])) continue;
    if (buildings.some((b) => pointInPolygon(tLL, b.polygon))) continue;
    spawnX = tx;
    spawnZ = tz;
    break;
  }
  const [spawnLat, spawnLon] = toLatLon(spawnX, spawnZ);
  // PlayerController uses facingYaw = initialYaw + PI, CameraRig looks along (-sin(yaw), -cos(yaw)).
  // Therefore spawnYaw = inwardYaw + PI points both avatar and camera straight through Gate 1 into campus.
  const spawnYaw = mainGate.inwardYaw + Math.PI;
  const spawnLabel = `COMSATS Main Gate (${mainGate.name})`;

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
    campusBoundary,
    gates,
    mainGate,
    boundaryOpenings,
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

  console.log('\nSaved campus-only COMSATS OSM dataset to:', OUTPUT_PATH);
  console.table(output.meta.counts);
  console.log('Gates:', gates.map((g) => `${g.name} (width=${g.width}m, main=${g.isMainGate}, XZ=${toMeters(g.center[0], g.center[1]).map((v) => v.toFixed(1))})`));
  console.log('Boundary openings:', boundaryOpenings.length);
  console.log(
    'OSM indoor-mapped buildings:',
    buildings
      .filter((b) => b.hasOsmIndoor)
      .map((b) => `${b.name || 'Unnamed'} (id=${b.id}, selfRoom=${Boolean(b.selfIndoorRoom)}, area=${Math.round(polygonAreaM2(b.polygon))}m²)`)
  );
  console.log('Spawn point:', output.spawnPoint, 'XZ:', toMeters(spawnLat, spawnLon).map((v) => v.toFixed(1)));
}

main().catch((err) => {
  console.error('OSM fetch failed:', err);
  process.exit(1);
});
