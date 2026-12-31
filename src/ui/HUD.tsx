import { useEffect, useState } from 'react';
import { BIKE_CONFIG, TIME_OF_DAY_PRESETS, WEATHER_PRESETS } from '../data/campusConfig';
import type { CampusOsmData } from '../data/osmTypes';
import { MiniGameHUD } from '../games/MiniGameHUD';
import { playerRigState, type PlayerAnimationState } from '../player/playerRigState';
import { useGameStore, type HudToast } from '../stores/useGameStore';
import { ControlsHint } from './ControlsHint';

interface HUDProps {
  data: CampusOsmData;
}

const ANIM_BADGE_STYLES: Record<PlayerAnimationState, string> = {
  idle: 'text-slate-200',
  walk: 'text-emerald-300',
  run: 'text-amber-300',
  jump: 'text-sky-300',
  sit: 'text-violet-300',
};

const ANIM_DOT_COLORS: Record<PlayerAnimationState, string> = {
  idle: 'bg-slate-300',
  walk: 'bg-emerald-400',
  run: 'bg-amber-400',
  jump: 'bg-sky-400',
  sit: 'bg-violet-400',
};

const TOAST_STYLES: Record<HudToast['tone'], string> = {
  info: 'border-sky-400/50 bg-slate-950/85 text-sky-100',
  success: 'border-emerald-400/60 bg-emerald-950/90 text-emerald-100',
  warning: 'border-amber-400/60 bg-amber-950/90 text-amber-100',
};

const MAX_BIKE_KMH = Math.round(BIKE_CONFIG.topSpeed * 3.6);

function FpsCounter() {
  const [fps, setFps] = useState(60);
  const [coords, setCoords] = useState('0, 0, 0');

  useEffect(() => {
    let frames = 0;
    let lastTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      frames++;
      const elapsed = now - lastTime;
      if (elapsed >= 250) {
        setFps(Math.round((frames * 1000) / elapsed));
        frames = 0;
        lastTime = now;
        const p = playerRigState.position;
        setCoords(`${Math.round(p.x)}, ${Math.round(p.y)}, ${Math.round(p.z)}`);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/65 px-3 py-1.5 font-mono text-xs text-white shadow-lg backdrop-blur-md">
      <span className="font-semibold text-emerald-400">{fps} FPS</span>
      <span className="text-white/30">|</span>
      <span className="text-[11px] text-slate-300">{coords}m</span>
    </div>
  );
}

export function HUD({ data }: HUDProps) {
  const cameraMode = useGameStore((s) => s.cameraMode);
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const cycleTimeOfDay = useGameStore((s) => s.cycleTimeOfDay);
  const weather = useGameStore((s) => s.weather);
  const cycleWeather = useGameStore((s) => s.cycleWeather);
  const isIndoors = useGameStore((s) => s.isIndoors);
  const currentIndoorLabel = useGameStore((s) => s.currentIndoorLabel);
  const hudVisible = useGameStore((s) => s.hudVisible);
  const labelsVisible = useGameStore((s) => s.labelsVisible);
  const isPointerLocked = useGameStore((s) => s.isPointerLocked);
  const portalFadeOpacity = useGameStore((s) => s.portalFadeOpacity);
  const nearbyInteraction = useGameStore((s) => s.nearbyInteraction);
  const playerAnimState = useGameStore((s) => s.playerAnimState);
  const hasCustomAvatar = useGameStore((s) => s.hasCustomAvatar);
  const bikeState = useGameStore((s) => s.bikeState);
  const navRoute = useGameStore((s) => s.navRoute);
  const clearNavRoute = useGameStore((s) => s.clearNavRoute);
  const toast = useGameStore((s) => s.toast);
  const clearToast = useGameStore((s) => s.clearToast);
  const mapOpen = useGameStore((s) => s.mapOpen);
  const lobbyOpen = useGameStore((s) => s.lobbyOpen);
  const toggleLobby = useGameStore((s) => s.toggleLobby);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const activeNpcId = useGameStore((s) => s.activeNpcId);
  const mp = useGameStore((s) => s.multiplayer);
  const voiceEnabled = useGameStore((s) => s.voiceEnabled);
  const setVoiceEnabled = useGameStore((s) => s.setVoiceEnabled);
  const soundMuted = useGameStore((s) => s.soundMuted);
  const toggleSoundMuted = useGameStore((s) => s.toggleSoundMuted);
  const showToast = useGameStore((s) => s.showToast);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      if (useGameStore.getState().toast?.id === toast.id) {
        clearToast();
      }
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  const timeLabel = TIME_OF_DAY_PRESETS[timeOfDay].label;
  const weatherLabel = WEATHER_PRESETS[weather].label;
  const animLabel =
    playerAnimState.charAt(0).toUpperCase() + playerAnimState.slice(1);
  const speedPct = Math.min(100, Math.round((bikeState.speedKmh / MAX_BIKE_KMH) * 100));
  const overlayOpen = mapOpen || lobbyOpen || settingsOpen || activeNpcId !== null;

  const handleMicClick = () => {
    if (mp.status !== 'connected') {
      showToast('Join a multiplayer room [P] for voice chat', 'info');
      return;
    }
    setVoiceEnabled(!voiceEnabled);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4">
      {/* Portal transition black fade */}
      <div
        className="pointer-events-none fixed inset-0 z-50 bg-slate-950 transition-opacity duration-200"
        style={{ opacity: portalFadeOpacity }}
      />

      {/* Active Mini-Game HUD overlays */}
      <MiniGameHUD data={data} />

      {/* Top bar */}
      <div className="flex items-start justify-between gap-4">
        {hudVisible ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/65 px-3.5 py-2 text-white shadow-lg backdrop-blur-md">
                <span className="h-2 w-2 rounded-full bg-teal-400" />
                <div>
                  <div className="text-xs font-semibold tracking-wide">
                    COMSATS University Islamabad
                  </div>
                  <div className="text-[10px] text-slate-300">
                    {isIndoors && currentIndoorLabel
                      ? `Indoors · ${currentIndoorLabel}`
                      : 'Park Road Campus · Islamabad'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/60 px-2.5 py-1.5 text-[11px] text-slate-200 backdrop-blur-md">
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-white">
                  [V] {cameraMode === 'third' ? '3rd Person' : '1st Person'}
                </span>
                <span
                  className={`flex items-center gap-1.5 rounded bg-white/10 px-1.5 py-0.5 font-medium ${ANIM_BADGE_STYLES[playerAnimState]}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${ANIM_DOT_COLORS[playerAnimState]}`}
                  />
                  {animLabel}
                </span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                  {hasCustomAvatar ? 'Custom GLB' : 'Humanoid'}
                </span>
                <button
                  type="button"
                  onClick={cycleTimeOfDay}
                  className="pointer-events-auto rounded bg-white/10 px-1.5 py-0.5 text-amber-200 transition hover:bg-white/20"
                  title="Cycle Time of Day [T]"
                >
                  [T] {timeLabel}
                </button>
                <button
                  type="button"
                  onClick={cycleWeather}
                  className="pointer-events-auto rounded bg-white/10 px-1.5 py-0.5 text-cyan-200 transition hover:bg-white/20"
                  title="Cycle Weather [G]"
                >
                  [G] {weatherLabel}
                </button>
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-sky-200">
                  Labels {labelsVisible ? 'ON' : 'OFF'}
                </span>
              </div>
            </div>

            {navRoute && (
              <div className="pointer-events-auto flex w-fit items-center gap-2.5 rounded-xl border border-sky-400/40 bg-slate-950/75 px-3 py-1.5 text-xs text-white shadow-lg backdrop-blur-md">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                <span className="max-w-[220px] truncate font-medium">
                  Route → {navRoute.destination.name}
                </span>
                <span className="font-mono text-sky-300">
                  {Math.round(navRoute.remainingDistance)}m
                </span>
                <button
                  type="button"
                  onClick={clearNavRoute}
                  className="rounded border border-white/20 bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-white/20"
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
          <div className="flex flex-col items-end gap-2">
            <FpsCounter />
            <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={toggleLobby}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold shadow-lg backdrop-blur-md transition ${
                  mp.status === 'connected'
                    ? 'border-emerald-400/50 bg-emerald-950/75 text-emerald-200 hover:bg-emerald-900/80'
                    : 'border-white/15 bg-slate-950/70 text-white hover:bg-slate-800/85'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    mp.status === 'connected' ? 'bg-emerald-400' : 'bg-sky-400'
                  }`}
                />
                {mp.status === 'connected'
                  ? `Room ${mp.roomId} · ${mp.peerCount + 1}`
                  : 'Play with Friends [P]'}
              </button>
              <button
                type="button"
                onClick={handleMicClick}
                className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold shadow-lg backdrop-blur-md transition ${
                  voiceEnabled
                    ? 'border-emerald-400/50 bg-emerald-950/75 text-emerald-200'
                    : 'border-white/15 bg-slate-950/70 text-slate-300 hover:bg-slate-800/85'
                }`}
                title="Toggle proximity voice chat [N]"
              >
                {voiceEnabled ? 'Mic Live [N]' : 'Mic Off [N]'}
              </button>
              <button
                type="button"
                onClick={toggleSoundMuted}
                className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold shadow-lg backdrop-blur-md transition ${
                  soundMuted
                    ? 'border-rose-400/40 bg-rose-950/60 text-rose-200'
                    : 'border-white/15 bg-slate-950/70 text-slate-200 hover:bg-slate-800/85'
                }`}
                title="Toggle sound effects"
              >
                {soundMuted ? 'SFX Off' : 'SFX On'}
              </button>
              <button
                type="button"
                onClick={toggleSettings}
                aria-label="Open settings"
                className="flex items-center justify-center rounded-xl border border-white/15 bg-slate-950/70 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 shadow-lg backdrop-blur-md transition hover:bg-slate-800/85"
                title="Settings (Graphics, Audio, Sensitivity, Respawn)"
              >
                Settings
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Transient toast banner */}
      {toast && (
        <div className="pointer-events-none fixed left-1/2 top-20 z-50 -translate-x-1/2">
          <div
            className={`rounded-full border px-4 py-1.5 text-xs font-semibold shadow-xl backdrop-blur-md ${TOAST_STYLES[toast.tone]}`}
          >
            {toast.message}
          </div>
        </div>
      )}

      {/* Center crosshair / click-to-explore prompt */}
      {!overlayOpen && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          {isPointerLocked ? (
            <div className="h-1.5 w-1.5 rounded-full bg-white/85 shadow-[0_0_6px_rgba(0,0,0,0.85)]" />
          ) : (
            hudVisible && (
              <div className="rounded-full border border-white/20 bg-slate-950/55 px-4 py-1.5 text-xs font-medium text-white/95 shadow-lg backdrop-blur-md">
                Click canvas to look around · Drag fallback · Scroll to zoom · ESC to unlock
              </div>
            )
          )}
        </div>
      )}

      {/* Bottom area: interaction prompt + bike speedometer + controls hint */}
      <div className="flex flex-col items-start gap-2">
        {nearbyInteraction && !overlayOpen && (
          <div className="self-center rounded-xl border border-sky-400/50 bg-slate-950/80 px-4 py-2.5 text-center text-white shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-center gap-2 text-sm font-semibold">
              <kbd className="rounded border border-sky-300/60 bg-sky-500/25 px-2 py-0.5 font-mono text-xs text-sky-200">
                E
              </kbd>
              <span>{nearbyInteraction.label}</span>
            </div>
            {nearbyInteraction.detail && (
              <div className="mt-0.5 text-[11px] text-slate-300">
                {nearbyInteraction.detail}
              </div>
            )}
          </div>
        )}

        <div className="flex w-full items-end justify-between gap-4">
          {hudVisible ? <ControlsHint /> : <div />}

          {hudVisible && bikeState.mounted && (
            <div className="flex min-w-[148px] flex-col gap-1 rounded-2xl border border-sky-400/35 bg-slate-950/75 px-4 py-2.5 text-white shadow-xl backdrop-blur-md">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-mono text-2xl font-bold leading-none text-sky-300">
                  {bikeState.speedKmh}
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                  km/h · Bike
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-sky-400 to-amber-400 transition-[width] duration-100"
                  style={{ width: `${speedPct}%` }}
                />
              </div>
              <div className="text-[10px] text-slate-400">
                [W/S] Drive · [A/D] Steer · [E] Dismount
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
