import { useEffect, useState } from 'react';
import { BIKE_CONFIG } from '../data/campusConfig';
import type { CampusOsmData } from '../data/osmTypes';
import { MiniGameHUD } from '../games/MiniGameHUD';
import { useGameStore, type HudToast } from '../stores/useGameStore';
import { ControlsHint } from './ControlsHint';
import { MiniMap } from './MiniMap';

interface HUDProps {
  data: CampusOsmData;
}

const TOAST_STYLES: Record<HudToast['tone'], string> = {
  info: 'border-white/50 bg-slate-900/75 text-white',
  success: 'border-emerald-300/60 bg-emerald-900/80 text-emerald-50',
  warning: 'border-amber-300/60 bg-amber-900/80 text-amber-50',
};

const MAX_BIKE_KMH = Math.round(BIKE_CONFIG.topSpeed * 3.6);

function FpsReadout() {
  const [fps, setFps] = useState(60);

  useEffect(() => {
    let frames = 0;
    let lastTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      frames++;
      const elapsed = now - lastTime;
      if (elapsed >= 400) {
        setFps(Math.round((frames * 1000) / elapsed));
        frames = 0;
        lastTime = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const tone =
    fps >= 48 ? 'text-emerald-300' : fps >= 30 ? 'text-amber-200' : 'text-rose-300';

  return (
    <span className={`rounded-lg border border-white/30 bg-slate-900/45 px-2.5 py-1 font-mono text-[11px] font-semibold shadow-sm backdrop-blur-md ${tone}`}>
      {fps} FPS
    </span>
  );
}

export function HUD({ data }: HUDProps) {
  const isIndoors = useGameStore((s) => s.isIndoors);
  const currentIndoorLabel = useGameStore((s) => s.currentIndoorLabel);
  const hudVisible = useGameStore((s) => s.hudVisible);
  const isPointerLocked = useGameStore((s) => s.isPointerLocked);
  const hasInteracted = useGameStore((s) => s.hasInteracted);
  const portalFadeOpacity = useGameStore((s) => s.portalFadeOpacity);
  const nearbyInteraction = useGameStore((s) => s.nearbyInteraction);
  const bikeState = useGameStore((s) => s.bikeState);
  const navRoute = useGameStore((s) => s.navRoute);
  const clearNavRoute = useGameStore((s) => s.clearNavRoute);
  const toast = useGameStore((s) => s.toast);
  const clearToast = useGameStore((s) => s.clearToast);
  const mapOpen = useGameStore((s) => s.mapOpen);
  const toggleMap = useGameStore((s) => s.toggleMap);
  const lobbyOpen = useGameStore((s) => s.lobbyOpen);
  const toggleLobby = useGameStore((s) => s.toggleLobby);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const activeNpcId = useGameStore((s) => s.activeNpcId);
  const mp = useGameStore((s) => s.multiplayer);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      if (useGameStore.getState().toast?.id === toast.id) {
        clearToast();
      }
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  const speedPct = Math.min(100, Math.round((bikeState.speedKmh / MAX_BIKE_KMH) * 100));
  const overlayOpen = mapOpen || lobbyOpen || settingsOpen || activeNpcId !== null;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4">
      {/* Portal transition fade */}
      <div
        className="pointer-events-none fixed inset-0 z-50 bg-slate-950 transition-opacity duration-200"
        style={{ opacity: portalFadeOpacity }}
      />

      {/* Active Mini-Game HUD overlays */}
      <MiniGameHUD data={data} />

      {/* Minimal top bar */}
      <div className="flex items-start justify-between gap-4">
        {hudVisible ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 rounded-xl border border-white/30 bg-slate-900/45 px-3 py-1.5 text-white shadow-sm backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <div className="leading-tight">
                <div className="text-xs font-semibold tracking-wide drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]">
                  COMSATS Islamabad
                </div>
                {isIndoors && currentIndoorLabel && (
                  <div className="text-[10px] text-white/85">
                    Indoors · {currentIndoorLabel}
                  </div>
                )}
              </div>
            </div>

            {navRoute && (
              <div className="pointer-events-auto flex w-fit items-center gap-2 rounded-xl border border-sky-200/50 bg-slate-900/60 px-3 py-1 text-xs text-white shadow-md backdrop-blur-md">
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                <span className="max-w-[200px] truncate font-medium">
                  {navRoute.destination.name}
                </span>
                <span className="font-mono text-sky-200">
                  {Math.round(navRoute.remainingDistance)}m
                </span>
                <button
                  type="button"
                  onClick={clearNavRoute}
                  className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold hover:bg-white/25"
                >
                  Clear
                </button>
              </div>
            )}
          </div>
        ) : (
          <div />
        )}

        {hudVisible && (
          <div className="flex items-center gap-1.5">
            <FpsReadout />
            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMap}
                className="rounded-lg border border-white/30 bg-slate-900/45 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm backdrop-blur-md transition hover:bg-slate-900/65"
              >
                Map
              </button>
              <button
                type="button"
                onClick={toggleLobby}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-md transition ${
                  mp.status === 'connected'
                    ? 'border-emerald-300/60 bg-emerald-600/75 text-white hover:bg-emerald-600/90'
                    : 'border-white/30 bg-slate-900/45 text-white hover:bg-slate-900/65'
                }`}
              >
                {mp.status === 'connected'
                  ? `Room ${mp.roomId} · ${mp.peerCount + 1}`
                  : 'Friends'}
              </button>
              <button
                type="button"
                onClick={toggleSettings}
                aria-label="Open settings"
                className="rounded-lg border border-white/30 bg-slate-900/45 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm backdrop-blur-md transition hover:bg-slate-900/65"
              >
                Settings
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Transient toast banner */}
      {toast && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2">
          <div
            className={`rounded-full border px-4 py-1.5 text-xs font-semibold shadow-lg backdrop-blur-md ${TOAST_STYLES[toast.tone]}`}
          >
            {toast.message}
          </div>
        </div>
      )}

      {/* Center crosshair dot (pointer-locked) or one-time click hint before first click */}
      {!overlayOpen && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          {isPointerLocked ? (
            <div className="h-1.5 w-1.5 rounded-full bg-white/85 shadow-[0_0_6px_rgba(0,0,0,0.85)]" />
          ) : (
            !hasInteracted &&
            hudVisible && (
              <div className="rounded-full border border-white/40 bg-slate-900/45 px-4 py-1.5 text-xs font-medium text-white shadow-md backdrop-blur-md">
                Click to look around · Drag to orbit
              </div>
            )
          )}
        </div>
      )}

      {/* Bottom row: live MiniMap (left), interaction prompt (center), minimal keybinds (right) */}
      <div className="flex flex-col gap-2">
        {nearbyInteraction && !overlayOpen && (
          <div className="self-center rounded-xl border border-white/45 bg-slate-900/65 px-4 py-2 text-center text-white shadow-lg backdrop-blur-md">
            <div className="flex items-center justify-center gap-2 text-sm font-semibold">
              <kbd className="rounded border border-sky-200/70 bg-sky-500/35 px-2 py-0.5 font-mono text-xs text-white">
                E
              </kbd>
              <span>{nearbyInteraction.label}</span>
            </div>
            {nearbyInteraction.detail && (
              <div className="mt-0.5 text-[11px] text-white/80">
                {nearbyInteraction.detail}
              </div>
            )}
          </div>
        )}

        <div className="flex w-full items-end justify-between gap-4">
          <MiniMap data={data} />

          <div className="flex flex-col items-end gap-2">
            {hudVisible && bikeState.mounted && (
              <div className="flex min-w-[144px] flex-col gap-1 rounded-xl border border-white/35 bg-slate-900/55 px-3.5 py-2 text-white shadow-lg backdrop-blur-md">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-mono text-2xl font-bold leading-none text-sky-200">
                    {bikeState.speedKmh}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-white/80">
                    km/h
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-sky-400 to-amber-300 transition-[width] duration-100"
                    style={{ width: `${speedPct}%` }}
                  />
                </div>
              </div>
            )}
            {hudVisible && <ControlsHint />}
          </div>
        </div>
      </div>
    </div>
  );
}
