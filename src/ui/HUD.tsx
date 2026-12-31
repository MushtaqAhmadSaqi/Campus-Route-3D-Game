import { useEffect, useState } from 'react';
import { TIME_OF_DAY_PRESETS } from '../data/campusConfig';
import { playerRigState, type PlayerAnimationState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';
import { ControlsHint } from './ControlsHint';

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

export function HUD() {
  const cameraMode = useGameStore((s) => s.cameraMode);
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const isIndoors = useGameStore((s) => s.isIndoors);
  const currentIndoorLabel = useGameStore((s) => s.currentIndoorLabel);
  const hudVisible = useGameStore((s) => s.hudVisible);
  const labelsVisible = useGameStore((s) => s.labelsVisible);
  const isPointerLocked = useGameStore((s) => s.isPointerLocked);
  const portalFadeOpacity = useGameStore((s) => s.portalFadeOpacity);
  const nearbyInteraction = useGameStore((s) => s.nearbyInteraction);
  const playerAnimState = useGameStore((s) => s.playerAnimState);
  const hasCustomAvatar = useGameStore((s) => s.hasCustomAvatar);

  const timeLabel = TIME_OF_DAY_PRESETS[timeOfDay].label;
  const animLabel =
    playerAnimState.charAt(0).toUpperCase() + playerAnimState.slice(1);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4">
      {/* Portal transition black fade */}
      <div
        className="pointer-events-none fixed inset-0 z-50 bg-slate-950 transition-opacity duration-200"
        style={{ opacity: portalFadeOpacity }}
      />

      {/* Top bar */}
      <div className="flex items-start justify-between gap-4">
        {hudVisible ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-slate-950/65 px-3.5 py-2 text-white shadow-lg backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <div>
                <div className="text-xs font-semibold tracking-wide">
                  COMSATS University Islamabad
                </div>
                <div className="text-[10px] text-slate-300">
                  {isIndoors && currentIndoorLabel
                    ? `Indoors · ${currentIndoorLabel}`
                    : 'Outdoors · COMSATS OSM Campus'}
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
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-amber-200">
                {timeLabel}
              </span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-sky-200">
                Labels {labelsVisible ? 'ON' : 'OFF'}
              </span>
            </div>
          </div>
        ) : (
          <div />
        )}

        {hudVisible && <FpsCounter />}
      </div>

      {/* Center crosshair / click-to-explore prompt */}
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

      {/* Bottom area: interaction prompt + controls hint */}
      <div className="flex flex-col items-start gap-2">
        {nearbyInteraction && (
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

        {hudVisible && <ControlsHint />}
      </div>
    </div>
  );
}
