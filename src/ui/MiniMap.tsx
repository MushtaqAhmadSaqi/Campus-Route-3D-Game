import { useEffect, useMemo, useRef } from 'react';
import { campusMetadata, numericOsmId } from '../data/campusMetadata';
import type { CampusOsmData } from '../data/osmTypes';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';
import { latLonToWorldMeters, polygonToXZ, type XZ } from '../world/osmProjection';

interface MiniMapProps {
  data: CampusOsmData;
}

const ROUNDABOUT_CX = 48.42;
const ROUNDABOUT_CZ = -210.48;
const VIEW_RADIUS_M = 115; // Shows ~230m × 230m neighborhood around player
const DRAW_INTERVAL_MS = 50; // ~20 Hz crisp live update with zero React re-renders

function detectTouchHardware(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia?.('(pointer: coarse)').matches === true
  );
}

/**
 * Crisp rounded-square live 2D campus mini-map in the bottom-left corner
 * matching the clean campus.mohdabd.dev aesthetic: light green lawns, cream
 * roads & roundabout, terracotta buildings, teal mosque, active route line,
 * red directional player arrow, and compass `N` badge.
 */
export function MiniMap({ data }: MiniMapProps) {
  const hudVisible = useGameStore((s) => s.hudVisible);
  const mapOpen = useGameStore((s) => s.mapOpen);
  const lobbyOpen = useGameStore((s) => s.lobbyOpen);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const activeNpcId = useGameStore((s) => s.activeNpcId);
  const touchControlsMode = useGameStore((s) => s.touchControlsMode);
  const setMapOpen = useGameStore((s) => s.setMapOpen);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isTouch = useMemo(() => detectTouchHardware(), []);
  const touchActive =
    touchControlsMode === 'on' || (touchControlsMode === 'auto' && isTouch);

  const geo = useMemo(() => {
    const boundary = polygonToXZ(data.campusBoundary);

    const lawns: XZ[][] = [];
    for (const a of data.areas) {
      if (a.kind === 'park' || a.kind === 'garden' || a.kind === 'playground' || a.kind === 'pitch') {
        const poly = polygonToXZ(a.polygon);
        if (poly.length >= 3) lawns.push(poly);
      }
    }

    const parking: XZ[][] = [];
    for (const a of data.areas) {
      if (a.kind === 'parking') {
        const poly = polygonToXZ(a.polygon);
        if (poly.length >= 3) parking.push(poly);
      }
    }

    const roads = data.roads
      .filter((r) => !r.isIndoor && r.highway !== 'ladder' && r.points.length >= 2)
      .map((r) => ({
        isService: r.highway === 'service',
        width: r.width,
        pts: r.points.map(([lat, lon]) => latLonToWorldMeters(lat, lon)),
      }));

    const metaById = new Map<number, (typeof campusMetadata.buildings)[number]>();
    for (const mb of campusMetadata.buildings) {
      const nid = numericOsmId(mb.osm_id);
      if (nid !== null) metaById.set(nid, mb);
    }

    const buildings = data.buildings
      .filter((b) => !b.selfIndoorRoom)
      .map((b) => {
        const mb = metaById.get(b.id);
        return {
          poly: polygonToXZ(b.polygon),
          isMosque: Boolean(mb?.is_mosque || b.name?.toLowerCase().includes('mosque')),
        };
      })
      .filter((b) => b.poly.length >= 3);

    return { boundary, lawns, parking, roads, buildings };
  }, [data]);

  const hidden =
    !hudVisible ||
    mapOpen ||
    lobbyOpen ||
    settingsOpen ||
    activeNpcId !== null ||
    touchActive;

  useEffect(() => {
    if (hidden) return;
    let rafId = 0;
    let lastDraw = 0;

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (now - lastDraw < DRAW_INTERVAL_MS) return;
      lastDraw = now;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.round(rect.width);
      const ch = Math.round(rect.height);
      const targetW = Math.round(cw * dpr);
      const targetH = Math.round(ch * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      const px = playerRigState.position.x;
      const pz = playerRigState.position.z;
      const yaw = playerRigState.yaw;
      const scale = Math.min(cw, ch) / (VIEW_RADIUS_M * 2);

      const toSX = (wx: number) => cw * 0.5 + (wx - px) * scale;
      const toSY = (wz: number) => ch * 0.5 + (wz - pz) * scale;

      // Soft warm daylight outer canvas backdrop
      ctx.fillStyle = '#e5f0d8';
      ctx.fillRect(0, 0, cw, ch);

      const tracePoly = (pts: XZ[]) => {
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const sx = toSX(pts[i][0]);
          const sy = toSY(pts[i][1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
      };

      // Campus ground base
      if (geo.boundary.length >= 3) {
        tracePoly(geo.boundary);
        ctx.fillStyle = '#cfe8b8';
        ctx.fill();
        ctx.strokeStyle = '#9ec481';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Lush park & sports lawns
      ctx.fillStyle = '#b4dc94';
      for (const poly of geo.lawns) {
        tracePoly(poly);
        ctx.fill();
      }

      // Paved parking pads
      ctx.fillStyle = '#d6d4cf';
      for (const poly of geo.parking) {
        tracePoly(poly);
        ctx.fill();
      }

      // Cream roads & walkways (casing pass, then fill pass)
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.strokeStyle = '#d8ccb4';
      for (const r of geo.roads) {
        ctx.lineWidth = Math.max(r.isService ? 4.4 : 2.1, r.width * scale + 1.4);
        ctx.beginPath();
        for (let i = 0; i < r.pts.length; i++) {
          const sx = toSX(r.pts[i][0]);
          const sy = toSY(r.pts[i][1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      ctx.strokeStyle = '#fbf6ea';
      for (const r of geo.roads) {
        ctx.lineWidth = Math.max(r.isService ? 3.2 : 1.3, r.width * scale);
        ctx.beginPath();
        for (let i = 0; i < r.pts.length; i++) {
          const sx = toSX(r.pts[i][0]);
          const sy = toSY(r.pts[i][1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }

      // Iconic Main Roundabout island + globe monument dot
      const rbx = toSX(ROUNDABOUT_CX);
      const rby = toSY(ROUNDABOUT_CZ);
      ctx.beginPath();
      ctx.arc(rbx, rby, Math.max(5.5, 11.15 * scale), 0, Math.PI * 2);
      ctx.fillStyle = '#9fd07e';
      ctx.fill();
      ctx.strokeStyle = '#2d3238';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rbx, rby, Math.max(2.2, 2.8 * scale), 0, Math.PI * 2);
      ctx.fillStyle = '#1d5bbf';
      ctx.fill();

      // Terracotta campus buildings & teal Mosque
      for (const b of geo.buildings) {
        tracePoly(b.poly);
        ctx.fillStyle = b.isMosque ? '#2c8c7a' : '#cf7255';
        ctx.fill();
        ctx.strokeStyle = b.isMosque ? '#1d6154' : '#a14d35';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Active navigation route polyline (if any)
      const navRoute = useGameStore.getState().navRoute;
      if (navRoute && navRoute.waypoints.length >= 2) {
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        navRoute.waypoints.forEach(([wx, wz], i) => {
          if (i === 0) ctx.moveTo(toSX(wx), toSY(wz));
          else ctx.lineTo(toSX(wx), toSY(wz));
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Crisp red player directional arrow at center, pointing along camera yaw
      ctx.save();
      ctx.translate(cw * 0.5, ch * 0.5);
      // Forward vector in XZ is (-sin(yaw), -cos(yaw)); rotating (0,-1) by -yaw matches exactly
      ctx.rotate(-yaw);
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -8.5);
      ctx.lineTo(6.2, 6.5);
      ctx.lineTo(0, 3.2);
      ctx.lineTo(-6.2, 6.5);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.restore();

      ctx.restore();
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [geo, hidden]);

  if (hidden) return null;

  return (
    <button
      type="button"
      onClick={() => setMapOpen(true)}
      title="Open full campus map [M]"
      aria-label="Open full campus map"
      className="pointer-events-auto group relative h-[136px] w-[136px] shrink-0 overflow-hidden rounded-2xl border-2 border-white/90 bg-[#e5f0d8] shadow-[0_6px_22px_rgba(15,23,42,0.24)] transition hover:scale-[1.02] hover:border-white sm:h-[172px] sm:w-[172px]"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
      {/* Compass North badge */}
      <span className="pointer-events-none absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-white/95 text-[10px] font-extrabold text-slate-800 shadow-sm ring-1 ring-slate-900/10">
        N
      </span>
      <span className="pointer-events-none absolute bottom-1.5 left-2 rounded bg-white/80 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-slate-700 opacity-0 backdrop-blur-[2px] transition group-hover:opacity-100">
        [M] Map
      </span>
    </button>
  );
}
