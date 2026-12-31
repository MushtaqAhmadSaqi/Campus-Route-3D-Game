import { useEffect, useMemo, useRef, useState } from 'react';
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
  hasOsmIndoor: boolean;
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
  const viewRef = useRef({ cx: -10, cz: 70, zoom: 1.45 });
  const dragRef = useRef<{ active: boolean; moved: boolean; lastX: number; lastY: number }>({
    active: false,
    moved: false,
    lastX: 0,
    lastY: 0,
  });

  const navGraph = useMemo(() => buildCampusNavGraph(data), [data]);
  const pois = useMemo(() => buildCampusPois(data), [data]);

  const mapGeometry = useMemo(() => {
    const areas = data.areas
      .map((a) => ({ kind: a.kind, name: a.name, poly: polygonToXZ(a.polygon) }))
      .filter((a) => a.poly.length >= 3);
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
        return {
          id: b.id,
          name: b.name,
          hasOsmIndoor: b.hasOsmIndoor,
          poly,
          centroid: polygonCentroidXZ(poly),
        };
      })
      .filter((b) => b.poly.length >= 3);
    return { areas, roads, buildings };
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

  const routeToDestination = (dest: NavigationDestination) => {
    const startXZ: XZ = [playerRigState.position.x, playerRigState.position.z];
    const result = findShortestPath(navGraph, startXZ, dest.position);
    useGameStore.getState().setNavRoute({
      destination: dest,
      waypoints: result.waypoints,
      totalDistance: result.totalDistance,
      remainingDistance: result.totalDistance,
    });
    // Center softly toward midpoint between player and destination
    viewRef.current.cx = (startXZ[0] + dest.position[0]) * 0.5;
    viewRef.current.cz = (startXZ[1] + dest.position[1]) * 0.5;
  };

  const centerOnPlayer = () => {
    viewRef.current.cx = playerRigState.position.x;
    viewRef.current.cz = playerRigState.position.z;
    viewRef.current.zoom = Math.max(1.5, viewRef.current.zoom);
  };

  const adjustZoom = (factor: number) => {
    viewRef.current.zoom = Math.max(0.45, Math.min(5.2, viewRef.current.zoom * factor));
  };

  // Focus view onto player when opening map
  useEffect(() => {
    if (!mapOpen) return;
    viewRef.current.cx = playerRigState.position.x;
    viewRef.current.cz = playerRigState.position.z;
    viewRef.current.zoom = 1.55;
  }, [mapOpen]);

  // Live 60fps canvas rendering loop while map is open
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

      // Background
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, cw, ch);

      // Subtle coordinate grid
      const gridStep = zoom < 0.8 ? 100 : 50;
      const minWX = cx - cw / (2 * zoom);
      const maxWX = cx + cw / (2 * zoom);
      const minWZ = cz - ch / (2 * zoom);
      const maxWZ = cz + ch / (2 * zoom);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = Math.floor(minWX / gridStep) * gridStep; gx <= maxWX; gx += gridStep) {
        const sx = toSX(gx);
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, ch);
      }
      for (let gz = Math.floor(minWZ / gridStep) * gridStep; gz <= maxWZ; gz += gridStep) {
        const sy = toSY(gz);
        ctx.moveTo(0, sy);
        ctx.lineTo(cw, sy);
      }
      ctx.stroke();

      // Areas (parks, pitches, parking)
      for (const area of mapGeometry.areas) {
        ctx.beginPath();
        area.poly.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toSX(x), toSY(z));
          else ctx.lineTo(toSX(x), toSY(z));
        });
        ctx.closePath();
        if (area.kind === 'park' || area.kind === 'garden') {
          ctx.fillStyle = 'rgba(34, 139, 76, 0.34)';
        } else if (area.kind === 'pitch') {
          ctx.fillStyle = 'rgba(22, 163, 74, 0.42)';
        } else if (area.kind === 'parking') {
          ctx.fillStyle = 'rgba(71, 85, 105, 0.55)';
        } else {
          ctx.fillStyle = 'rgba(161, 138, 92, 0.35)';
        }
        ctx.fill();
      }

      // Roads & footways
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const road of mapGeometry.roads) {
        ctx.beginPath();
        road.pts.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toSX(x), toSY(z));
          else ctx.lineTo(toSX(x), toSY(z));
        });
        if (road.highway === 'secondary' || road.highway === 'secondary_link') {
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = Math.max(2.5, road.width * zoom * 0.8);
        } else if (road.highway === 'tertiary' || road.highway === 'service' || road.highway === 'residential') {
          ctx.strokeStyle = '#475569';
          ctx.lineWidth = Math.max(1.8, road.width * zoom * 0.72);
        } else {
          ctx.strokeStyle = road.isSteps ? '#94a3b8' : 'rgba(203, 213, 225, 0.5)';
          ctx.lineWidth = Math.max(1.1, road.width * zoom * 0.55);
        }
        ctx.stroke();
      }

      // Buildings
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
          ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 2.2;
        } else if (b.hasOsmIndoor) {
          ctx.fillStyle = 'rgba(16, 185, 129, 0.34)';
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
          ctx.lineWidth = 1.4;
        } else {
          ctx.fillStyle = 'rgba(203, 213, 225, 0.25)';
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
          ctx.lineWidth = 1;
        }
        ctx.fill();
        ctx.stroke();
      }

      // Active A* navigation route line
      const activeRoute = useGameStore.getState().navRoute;
      if (activeRoute && activeRoute.waypoints.length >= 2) {
        ctx.save();
        ctx.beginPath();
        activeRoute.waypoints.forEach(([x, z], i) => {
          if (i === 0) ctx.moveTo(toSX(x), toSY(z));
          else ctx.lineTo(toSX(x), toSY(z));
        });
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = 9;
        ctx.stroke();

        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 3.5;
        ctx.setLineDash([10, 6]);
        ctx.lineDashOffset = -(performance.now() * 0.04);
        ctx.stroke();
        ctx.restore();

        // Destination pin
        const [dx, dz] = activeRoute.destination.position;
        const psx = toSX(dx);
        const psy = toSY(dz);
        ctx.beginPath();
        ctx.arc(psx, psy, 9, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(244, 63, 94, 0.3)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(psx, psy, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#fb7185';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.fill();
        ctx.stroke();
      }

      // Landmark labels (decluttered by zoom)
      if (zoom >= 0.85) {
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const seenLabel = new Set<string>();
        for (const b of mapGeometry.buildings) {
          if (!b.name) continue;
          const lower = b.name.toLowerCase();
          if (seenLabel.has(lower)) continue;
          seenLabel.add(lower);
          const lx = toSX(b.centroid[0]);
          const ly = toSY(b.centroid[1]);
          if (lx < -80 || lx > cw + 80 || ly < -20 || ly > ch + 20) continue;
          if (!b.hasOsmIndoor && zoom < 1.25) continue;
          const label = b.name.length > 22 ? `${b.name.slice(0, 20)}…` : b.name;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
          const tw = ctx.measureText(label).width + 8;
          ctx.fillRect(lx - tw * 0.5, ly - 8, tw, 16);
          ctx.fillStyle = b.hasOsmIndoor ? '#6ee7b7' : '#e2e8f0';
          ctx.fillText(label, lx, ly + 0.5);
        }
      }

      // Parked / live bike pin
      const bike = playerRigState.bike;
      if (bike.spawned && !bike.mounted) {
        const bx = toSX(bike.position.x);
        const by = toSY(bike.position.z);
        ctx.beginPath();
        ctx.arc(bx, by, 7, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b';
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

      // Live player arrow (position + facingYaw)
      const px = toSX(playerRigState.position.x);
      const py = toSY(playerRigState.position.z);
      const heading = playerRigState.facingYaw;
      const fwdX = Math.sin(heading);
      const fwdY = Math.cos(heading);
      const perpX = -fwdY;
      const perpY = fwdX;

      ctx.beginPath();
      ctx.arc(px, py, 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(px + fwdX * 10, py + fwdY * 10);
      ctx.lineTo(px - fwdX * 7 + perpX * 6.5, py - fwdY * 7 + perpY * 6.5);
      ctx.lineTo(px - fwdX * 3.5, py - fwdY * 3.5);
      ctx.lineTo(px - fwdX * 7 - perpX * 6.5, py - fwdY * 7 - perpY * 6.5);
      ctx.closePath();
      ctx.fillStyle = '#38bdf8';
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
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved) return;

    // Click-to-route on any building or campus coordinate
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { cx, cz, zoom } = viewRef.current;
    const wx = cx + (sx - rect.width * 0.5) / zoom;
    const wz = cz + (sy - rect.height * 0.5) / zoom;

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
        subtitle: hitBuilding.hasOsmIndoor ? 'Walk-in interior' : 'Campus building',
        position: [wx, wz],
        buildingId: hitBuilding.id,
        isWalkIn: hitBuilding.hasOsmIndoor,
      });
      return;
    }

    routeToDestination({
      id: `pin-${Math.round(wx)}-${Math.round(wz)}`,
      name: `Pinned Point (${Math.round(wx)}, ${Math.round(wz)})`,
      category: 'point',
      subtitle: 'Custom map destination',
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
      0.45,
      Math.min(5.2, oldZoom * (e.deltaY < 0 ? 1.15 : 0.87))
    );
    viewRef.current.zoom = nextZoom;
    viewRef.current.cx = wxBefore - (sx - rect.width * 0.5) / nextZoom;
    viewRef.current.cz = wzBefore - (sy - rect.height * 0.5) / nextZoom;
  };

  return (
    <div className="fixed inset-0 z-40 flex bg-slate-950/90 text-white backdrop-blur-md">
      {/* Searchable Sidebar */}
      <aside className="flex w-80 shrink-0 flex-col border-r border-white/10 bg-slate-900/95">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold tracking-wide">COMSATS Campus Map</h2>
            <p className="text-[11px] text-slate-400">
              Click any building or path for A* routing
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
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search buildings, cafes, banks..."
            className="w-full rounded-lg border border-white/15 bg-slate-950/80 px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:border-sky-400 focus:outline-none"
          />
          <div className="flex gap-1">
            {FILTER_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`flex-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  filter === t.id
                    ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {navRoute && (
          <div className="border-b border-sky-400/30 bg-sky-950/40 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                  Active Route
                </div>
                <div className="truncate text-xs font-semibold text-white">
                  {navRoute.destination.name}
                </div>
                <div className="mt-0.5 text-[11px] text-sky-200">
                  {Math.round(navRoute.remainingDistance)}m remaining
                </div>
              </div>
              <button
                type="button"
                onClick={clearNavRoute}
                className="shrink-0 rounded-md border border-rose-400/40 bg-rose-500/20 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/30"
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
                        ? 'bg-sky-500/25 ring-1 ring-sky-400/60'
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
                        poi.isWalkIn
                          ? 'bg-emerald-400'
                          : poi.category === 'amenity'
                            ? 'bg-amber-400'
                            : poi.category === 'area'
                              ? 'bg-lime-400'
                              : 'bg-sky-400'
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
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Walk-in
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-sky-400" /> You / Route
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> Bike Pin
          </span>
        </div>
      </aside>

      {/* Interactive Canvas Map Viewport */}
      <div ref={containerRef} className="relative flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
          className="h-full w-full cursor-crosshair touch-none"
        />

        {/* Zoom & Center Controls */}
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
            onClick={centerOnPlayer}
            className="mt-1 rounded-lg border border-white/15 bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-medium text-sky-200 shadow-lg backdrop-blur-md hover:bg-slate-800"
            title="Center on player"
          >
            Me
          </button>
        </div>

        <div className="pointer-events-none absolute left-4 top-4 rounded-lg border border-white/15 bg-slate-950/75 px-3 py-1.5 text-[11px] text-slate-200 backdrop-blur-md">
          Drag to pan · Scroll to zoom · Click to route · ESC / M to close
        </div>
      </div>
    </div>
  );
}
