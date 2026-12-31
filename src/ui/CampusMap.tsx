import { useEffect, useMemo, useRef, useState } from 'react';
import campusBounds from '../data/campusBounds.json';
import { campusMetadata, numericOsmId } from '../data/campusMetadata';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import {
  useGameStore,
  type NavigationCategory,
  type NavigationDestination,
} from '../stores/useGameStore';
import {
  latLonToWorldMeters,
  pointInPolygonXZ,
  polygonBoundsXZ,
  polygonCentroidXZ,
  polygonToXZ,
  type XZ,
} from '../world/osmProjection';
import { buildCampusNavGraph, buildCampusPois, findShortestPath } from '../world/Pathfinding';

interface CampusMapProps {
  data: CampusOsmData;
}

type FilterTab = 'all' | Exclude<NavigationCategory, 'point'>;

interface PreparedBuilding {
  id: number;
  name?: string;
  isMosque: boolean;
  poly: XZ[];
  centroid: XZ;
}

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'building', label: 'Buildings' },
  { id: 'amenity', label: 'Amenities' },
  { id: 'area', label: 'Areas' },
];

export function CampusMap({ data }: CampusMapProps) {
  const mapOpen = useGameStore((s) => s.mapOpen);
  const setMapOpen = useGameStore((s) => s.setMapOpen);
  const navRoute = useGameStore((s) => s.navRoute);
  const clearNavRoute = useGameStore((s) => s.clearNavRoute);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const satImgRef = useRef<HTMLImageElement | null>(null);
  const viewRef = useRef({ cx: 0, cz: 0, zoom: 0.95 });
  const dragRef = useRef<{ active: boolean; moved: boolean; lastX: number; lastY: number }>({
    active: false,
    moved: false,
    lastX: 0,
    lastY: 0,
  });

  const navGraph = useMemo(() => buildCampusNavGraph(data), [data]);
  const pois = useMemo(() => buildCampusPois(data), [data]);

  const mapGeometry = useMemo(() => {
    const boundary = polygonToXZ(data.campusBoundary);
    const bounds = polygonBoundsXZ(boundary);
    const mainGateXZ: XZ = [
      campusMetadata.main_gate.position[0],
      campusMetadata.main_gate.position[2],
    ];
    // Dynamically project satellite mosaic geographic edges into calibrated GLB XZ space
    const satNW = latLonToWorldMeters(campusBounds.bounds.north, campusBounds.bounds.west);
    const satSE = latLonToWorldMeters(campusBounds.bounds.south, campusBounds.bounds.east);
    const satBounds = {
      minX: satNW[0],
      minZ: satNW[1],
      maxX: satSE[0],
      maxZ: satSE[1],
    };

    const metaById = new Map<number, (typeof campusMetadata.buildings)[number]>();
    for (const mb of campusMetadata.buildings) {
      const nid = numericOsmId(mb.osm_id);
      if (nid !== null) metaById.set(nid, mb);
    }

    const roads = data.roads
      .filter((r) => !r.isIndoor && r.highway !== 'ladder' && r.points.length >= 2)
      .map((r) => ({
        highway: r.highway,
        width: r.width,
        isSteps: Boolean(r.isSteps),
        pts: r.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon)),
      }));

    const buildings: PreparedBuilding[] = data.buildings
      .filter((b) => !b.selfIndoorRoom)
      .map((b) => {
        const poly = polygonToXZ(b.polygon);
        const mb = metaById.get(b.id);
        return {
          id: b.id,
          name: mb?.name ?? b.name,
          isMosque: Boolean(mb?.is_mosque),
          poly,
          centroid: mb ? ([mb.position[0], mb.position[2]] as XZ) : polygonCentroidXZ(poly),
        };
      })
      .filter((b) => b.poly.length >= 3);

    return { boundary, bounds, mainGateXZ, satBounds, roads, buildings };
  }, [data]);

  const filteredPois = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pois.filter((p) => {
      if (filter !== 'all' && p.category !== filter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.subtitle || '').toLowerCase().includes(q)
      );
    });
  }, [pois, query, filter]);

  const clampView = () => {
    const b = mapGeometry.bounds;
    const pad = 45;
    viewRef.current.cx = Math.max(b.minX - pad, Math.min(b.maxX + pad, viewRef.current.cx));
    viewRef.current.cz = Math.max(b.minZ - pad, Math.min(b.maxZ + pad, viewRef.current.cz));
  };

  const fitCampusToViewport = () => {
    const b = mapGeometry.bounds;
    viewRef.current.cx = (b.minX + b.maxX) * 0.5;
    viewRef.current.cz = (b.minZ + b.maxZ) * 0.5;
    const container = containerRef.current;
    if (container) {
      const rect = container.getBoundingClientRect();
      const zx = (rect.width * 0.86) / Math.max(1, b.maxX - b.minX);
      const zz = (rect.height * 0.86) / Math.max(1, b.maxZ - b.minZ);
      viewRef.current.zoom = Math.max(0.55, Math.min(2.6, Math.min(zx, zz)));
    } else {
      viewRef.current.zoom = 0.88;
    }
  };

  const routeToDestination = (dest: NavigationDestination) => {
    const startXZ: XZ = [playerRigState.position.x, playerRigState.position.z];
    const result = findShortestPath(navGraph, startXZ, dest.position);
    useGameStore.getState().setNavRoute({
      destination: dest,
      waypoints: result.waypoints,
      totalDistance: result.totalDistance,
      remainingDistance: result.totalDistance,
    });
    viewRef.current.cx = (startXZ[0] + dest.position[0]) * 0.5;
    viewRef.current.cz = (startXZ[1] + dest.position[1]) * 0.5;
    clampView();
  };

  const centerOnPlayer = () => {
    viewRef.current.cx = playerRigState.position.x;
    viewRef.current.cz = playerRigState.position.z;
    viewRef.current.zoom = Math.max(1.5, viewRef.current.zoom);
    clampView();
  };

  const adjustZoom = (factor: number) => {
    viewRef.current.zoom = Math.max(0.5, Math.min(5.2, viewRef.current.zoom * factor));
  };

  useEffect(() => {
    const img = new Image();
    img.src = '/textures/comsats-satellite.jpg';
    img.onload = () => {
      satImgRef.current = img;
    };
  }, []);

  useEffect(() => {
    if (!mapOpen) return;
    fitCampusToViewport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapOpen]);

  useEffect(() => {
    if (!mapOpen) return;
    let rafId = 0;

    const draw = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(1, Math.floor(rect.width));
      const ch = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== Math.floor(cw * dpr) || canvas.height !== Math.floor(ch * dpr)) {
        canvas.width = Math.floor(cw * dpr);
        canvas.height = Math.floor(ch * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      const { cx, cz, zoom } = viewRef.current;
      const toSX = (wx: number) => cw * 0.5 + (wx - cx) * zoom;
      const toSY = (wz: number) => ch * 0.5 + (wz - cz) * zoom;

      ctx.fillStyle = '#0d131a';
      ctx.fillRect(0, 0, cw, ch);

      const traceBoundary = () => {
        ctx.beginPath();
        mapGeometry.boundary.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toSX(x), toSY(z));
          else ctx.lineTo(toSX(x), toSY(z));
        });
        ctx.closePath();
      };

      ctx.save();
      traceBoundary();
      ctx.clip();

      ctx.fillStyle = '#1f2b22';
      ctx.fill();

      const img = satImgRef.current;
      if (img && img.complete && img.naturalWidth > 0) {
        const sb = mapGeometry.satBounds;
        const sx = toSX(sb.minX);
        const sy = toSY(sb.minZ);
        const sw = (sb.maxX - sb.minX) * zoom;
        const sh = (sb.maxZ - sb.minZ) * zoom;
        ctx.drawImage(img, sx, sy, sw, sh);
        ctx.fillStyle = 'rgba(10, 16, 22, 0.2)';
        ctx.fillRect(sx, sy, sw, sh);
      }

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const road of mapGeometry.roads) {
        ctx.beginPath();
        road.pts.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toSX(x), toSY(z));
          else ctx.lineTo(toSX(x), toSY(z));
        });
        if (road.highway === 'service' || road.highway === 'tertiary' || road.highway === 'residential') {
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
          ctx.lineWidth = Math.max(1.5, road.width * zoom * 0.55);
        } else {
          ctx.strokeStyle = road.isSteps ? 'rgba(245, 238, 220, 0.45)' : 'rgba(245, 238, 220, 0.22)';
          ctx.lineWidth = Math.max(0.9, road.width * zoom * 0.4);
        }
        ctx.stroke();
      }

      const activeDest = useGameStore.getState().navRoute?.destination;
      for (const b of mapGeometry.buildings) {
        const isTarget = activeDest?.buildingId === b.id;
        ctx.beginPath();
        b.poly.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toSX(x), toSY(z));
          else ctx.lineTo(toSX(x), toSY(z));
        });
        ctx.closePath();
        if (isTarget) {
          ctx.fillStyle = 'rgba(217, 119, 6, 0.45)';
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 2.2;
        } else if (b.isMosque) {
          ctx.fillStyle = 'rgba(15, 118, 110, 0.36)';
          ctx.strokeStyle = 'rgba(94, 234, 212, 0.9)';
          ctx.lineWidth = 1.4;
        } else {
          ctx.fillStyle = 'rgba(241, 235, 224, 0.16)';
          ctx.strokeStyle = 'rgba(245, 238, 220, 0.55)';
          ctx.lineWidth = 1;
        }
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();

      traceBoundary();
      ctx.strokeStyle = 'rgba(212, 177, 95, 0.85)';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      const activeRoute = useGameStore.getState().navRoute;
      if (activeRoute && activeRoute.waypoints.length >= 2) {
        ctx.save();
        ctx.beginPath();
        activeRoute.waypoints.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toSX(x), toSY(z));
          else ctx.lineTo(toSX(x), toSY(z));
        });
        ctx.strokeStyle = 'rgba(15, 118, 110, 0.45)';
        ctx.lineWidth = 8;
        ctx.stroke();

        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 6]);
        ctx.lineDashOffset = -(performance.now() * 0.04);
        ctx.stroke();
        ctx.restore();

        const [dx, dz] = activeRoute.destination.position;
        const psx = toSX(dx);
        const psy = toSY(dz);
        ctx.beginPath();
        ctx.arc(psx, psy, 9, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(217, 119, 6, 0.35)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(psx, psy, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#d97706';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.fill();
        ctx.stroke();
      }

      // Main Gate marker from campus_metadata.json
      const mgSX = toSX(mapGeometry.mainGateXZ[0]);
      const mgSY = toSY(mapGeometry.mainGateXZ[1]);
      ctx.fillStyle = 'rgba(20, 28, 38, 0.9)';
      ctx.strokeStyle = '#d4b15f';
      ctx.lineWidth = 1.4;
      const gLabel = 'MAIN GATE';
      ctx.font = '700 9px Inter, system-ui, sans-serif';
      const gw = ctx.measureText(gLabel).width + 10;
      ctx.fillRect(mgSX - gw * 0.5, mgSY - 8, gw, 16);
      ctx.strokeRect(mgSX - gw * 0.5, mgSY - 8, gw, 16);
      ctx.fillStyle = '#f5eedc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gLabel, mgSX, mgSY + 0.5);

      // Landmark labels from campus_metadata.json
      if (zoom >= 0.85) {
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const seenLabel = new Set<string>();
        for (const mb of campusMetadata.buildings) {
          if (!mb.name || (mb.area_sqm < 260 && !mb.is_mosque && zoom < 1.35)) continue;
          const lower = mb.name.toLowerCase();
          if (seenLabel.has(lower)) continue;
          seenLabel.add(lower);
          const lx = toSX(mb.position[0]);
          const ly = toSY(mb.position[2]);
          if (lx < -80 || lx > cw + 80 || ly < -20 || ly > ch + 20) continue;
          const label = mb.name.length > 22 ? `${mb.name.slice(0, 20)}…` : mb.name;
          ctx.fillStyle = 'rgba(13, 19, 26, 0.82)';
          const tw = ctx.measureText(label).width + 8;
          ctx.fillRect(lx - tw * 0.5, ly - 8, tw, 16);
          ctx.fillStyle = mb.is_mosque ? '#5eead4' : '#f5eedc';
          ctx.fillText(label, lx, ly + 0.5);
        }
      }

      const bike = playerRigState.bike;
      if (bike.spawned && !bike.mounted) {
        const bx = toSX(bike.position.x);
        const by = toSY(bike.position.z);
        ctx.beginPath();
        ctx.arc(bx, by, 7, 0, Math.PI * 2);
        ctx.fillStyle = '#d97706';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.font = '700 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('B', bx, by + 0.5);
      }

      const px = toSX(playerRigState.position.x);
      const py = toSY(playerRigState.position.z);
      const heading = playerRigState.facingYaw;
      const fwdX = Math.sin(heading);
      const fwdY = Math.cos(heading);
      const perpX = -fwdY;
      const perpY = fwdX;

      ctx.beginPath();
      ctx.arc(px, py, 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(45, 212, 191, 0.28)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(px + fwdX * 10, py + fwdY * 10);
      ctx.lineTo(px - fwdX * 7 + perpX * 6.5, py - fwdY * 7 + perpY * 6.5);
      ctx.lineTo(px - fwdX * 3.5, py - fwdY * 3.5);
      ctx.lineTo(px - fwdX * 7 - perpX * 6.5, py - fwdY * 7 - perpY * 6.5);
      ctx.closePath();
      ctx.fillStyle = '#2dd4bf';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.fill();
      ctx.stroke();

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [mapOpen, mapGeometry]);

  if (!mapOpen) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { active: true, moved: false, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    if (Math.hypot(dx, dy) > 3) dragRef.current.moved = true;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    viewRef.current.cx -= dx / viewRef.current.zoom;
    viewRef.current.cz -= dy / viewRef.current.zoom;
    clampView();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { cx, cz, zoom } = viewRef.current;
    const wx = cx + (sx - rect.width * 0.5) / zoom;
    const wz = cz + (sy - rect.height * 0.5) / zoom;

    if (!pointInPolygonXZ([wx, wz], mapGeometry.boundary)) return;

    const hitBuilding = mapGeometry.buildings.find((b) =>
      pointInPolygonXZ([wx, wz], b.poly)
    );
    if (hitBuilding && hitBuilding.name) {
      const matched = pois.find((p) => p.buildingId === hitBuilding.id);
      if (matched) {
        routeToDestination(matched);
        return;
      }
      routeToDestination({
        id: `building-${hitBuilding.id}`,
        name: hitBuilding.name,
        category: 'building',
        subtitle: 'Campus building',
        position: [wx, wz],
        buildingId: hitBuilding.id,
      });
      return;
    }

    routeToDestination({
      id: `pin-${Math.round(wx)}-${Math.round(wz)}`,
      name: `Pinned Point (${Math.round(wx)}, ${Math.round(wz)})`,
      category: 'point',
      subtitle: 'Custom campus waypoint',
      position: [wx, wz],
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const oldZoom = viewRef.current.zoom;
    const wxBefore = viewRef.current.cx + (sx - rect.width * 0.5) / oldZoom;
    const wzBefore = viewRef.current.cz + (sy - rect.height * 0.5) / oldZoom;

    const nextZoom = Math.max(
      0.5,
      Math.min(5.2, oldZoom * (e.deltaY < 0 ? 1.15 : 0.87))
    );
    viewRef.current.zoom = nextZoom;
    viewRef.current.cx = wxBefore - (sx - rect.width * 0.5) / nextZoom;
    viewRef.current.cz = wzBefore - (sy - rect.height * 0.5) / nextZoom;
    clampView();
  };

  return (
    <div className="fixed inset-0 z-40 flex bg-slate-950/90 text-white backdrop-blur-md">
      <aside className="flex w-80 shrink-0 flex-col border-r border-white/10 bg-slate-900/95">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold tracking-wide">COMSATS Campus Map</h2>
            <p className="text-[11px] text-slate-400">
              Satellite view cropped to campus boundary
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMapOpen(false)}
            className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/20"
          >
            Close [M]
          </button>
        </div>

        <div className="space-y-2 border-b border-white/10 p-3">
          <input
            id="campus-map-search"
            name="campus-map-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search buildings, cafes, mosque..."
            className="w-full rounded-lg border border-white/15 bg-slate-950/80 px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:border-teal-400 focus:outline-none"
          />
          <div className="flex gap-1">
            {FILTER_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`flex-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  filter === t.id
                    ? 'bg-teal-600/30 text-teal-200 ring-1 ring-teal-400/50'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {navRoute && (
          <div className="border-b border-teal-400/30 bg-teal-950/40 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-teal-300">
                  Active Route
                </div>
                <div className="truncate text-xs font-semibold text-white">
                  {navRoute.destination.name}
                </div>
                <div className="mt-0.5 text-[11px] text-teal-200">
                  {Math.round(navRoute.remainingDistance)}m remaining
                </div>
              </div>
              <button
                type="button"
                onClick={clearNavRoute}
                className="shrink-0 rounded-md border border-amber-400/40 bg-amber-500/20 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/30"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-2">
          {filteredPois.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-400">
              No matching campus locations.
            </div>
          ) : (
            <div className="space-y-1">
              {filteredPois.map((poi) => {
                const isSelected = navRoute?.destination.id === poi.id;
                return (
                  <button
                    key={poi.id}
                    type="button"
                    onClick={() => routeToDestination(poi)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                      isSelected
                        ? 'bg-teal-600/25 ring-1 ring-teal-400/60'
                        : 'hover:bg-white/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-white">
                        {poi.name}
                      </div>
                      <div className="truncate text-[10px] capitalize text-slate-400">
                        {poi.subtitle || poi.category}
                      </div>
                    </div>
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        poi.category === 'amenity'
                          ? 'bg-amber-400'
                          : poi.category === 'area'
                            ? 'bg-lime-400'
                            : 'bg-teal-300'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-white/10 px-3 py-2 text-[10px] text-slate-400">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-teal-300" /> Building
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> Gate / Amenity
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-lime-400" /> Grounds
          </span>
        </div>
      </aside>

      <div ref={containerRef} className="relative flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
          className="h-full w-full cursor-crosshair touch-none"
        />

        <div className="pointer-events-auto absolute bottom-4 right-4 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => adjustZoom(1.25)}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-slate-950/80 text-base font-semibold text-white shadow-lg backdrop-blur-md hover:bg-slate-800"
            title="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => adjustZoom(0.8)}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-slate-950/80 text-base font-semibold text-white shadow-lg backdrop-blur-md hover:bg-slate-800"
            title="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            onClick={fitCampusToViewport}
            className="mt-1 rounded-lg border border-white/15 bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 shadow-lg backdrop-blur-md hover:bg-slate-800"
            title="Fit full COMSATS campus"
          >
            Fit
          </button>
          <button
            type="button"
            onClick={centerOnPlayer}
            className="rounded-lg border border-white/15 bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-medium text-teal-200 shadow-lg backdrop-blur-md hover:bg-slate-800"
            title="Center on player"
          >
            Me
          </button>
        </div>

        <div className="pointer-events-none absolute left-4 top-4 rounded-lg border border-white/15 bg-slate-950/75 px-3 py-1.5 text-[11px] text-slate-200 backdrop-blur-md">
          Drag to pan · Scroll to zoom · Click inside campus to route · ESC / M to close
        </div>
      </div>
    </div>
  );
}
