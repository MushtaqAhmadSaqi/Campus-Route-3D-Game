import {
  QUALITY_PRESETS,
  TIME_OF_DAY_ORDER,
  TIME_OF_DAY_PRESETS,
  WEATHER_ORDER,
  WEATHER_PRESETS,
  type GraphicsQuality,
} from '../data/campusConfig';
import { playerRigState } from '../player/playerRigState';
import {
  useGameStore,
  type TouchControlsMode,
} from '../stores/useGameStore';

interface SettingsModalProps {
  spawnPosition: [number, number, number];
  spawnYaw: number;
}

const QUALITY_ORDER: GraphicsQuality[] = ['low', 'medium', 'high'];
const TOUCH_MODES: { id: TouchControlsMode; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'on', label: 'On' },
  { id: 'off', label: 'Off' },
];

export function SettingsModal({ spawnPosition, spawnYaw }: SettingsModalProps) {
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const setSettingsOpen = useGameStore((s) => s.setSettingsOpen);
  const graphicsQuality = useGameStore((s) => s.graphicsQuality);
  const setGraphicsQuality = useGameStore((s) => s.setGraphicsQuality);
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const setTimeOfDay = useGameStore((s) => s.setTimeOfDay);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const setCameraMode = useGameStore((s) => s.setCameraMode);
  const labelsVisible = useGameStore((s) => s.labelsVisible);
  const toggleLabels = useGameStore((s) => s.toggleLabels);
  const weather = useGameStore((s) => s.weather);
  const setWeather = useGameStore((s) => s.setWeather);
  const soundMuted = useGameStore((s) => s.soundMuted);
  const toggleSoundMuted = useGameStore((s) => s.toggleSoundMuted);
  const mouseSensitivity = useGameStore((s) => s.mouseSensitivity);
  const setMouseSensitivity = useGameStore((s) => s.setMouseSensitivity);
  const touchControlsMode = useGameStore((s) => s.touchControlsMode);
  const setTouchControlsMode = useGameStore((s) => s.setTouchControlsMode);

  if (!settingsOpen) return null;

  const handleRespawn = () => {
    const store = useGameStore.getState();
    playerRigState.frozen = false;
    playerRigState.bike.mounted = false;
    playerRigState.bike.speed = 0;
    playerRigState.pendingTeleport = {
      position: [spawnPosition[0], spawnPosition[1] + 0.5, spawnPosition[2]],
      yaw: spawnYaw,
    };
    playerRigState.cameraSnapNeeded = true;
    store.setBikeState({ mounted: false, speedKmh: 0 });
    store.exitPortalInterior();
    store.setIndoorStatus(false, null);
    store.setSettingsOpen(false);
    store.showToast('Respawned at COMSATS Main Gate', 'info');
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4 text-white backdrop-blur-md">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-900/95 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="text-base font-bold tracking-wide">Settings</h2>
            <p className="text-xs text-slate-400">
              Performance, lighting, camera, weather & audio preferences
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20"
          >
            Close
          </button>
        </div>

        <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5 text-xs">
          {/* Graphics Quality */}
          <div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Graphics Quality</span>
              <span className="text-[11px] text-sky-300">
                {QUALITY_PRESETS[graphicsQuality].label}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {QUALITY_ORDER.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setGraphicsQuality(q)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    graphicsQuality === q
                      ? 'border-sky-400/70 bg-sky-500/25 text-sky-100'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {QUALITY_PRESETS[q].label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] text-slate-400">
              Uses native ACES Filmic tone mapping, capped DPR (≤1.5), 1024/2048 soft follow-shadows, and adaptive foliage density.
            </p>
          </div>

          {/* Time of Day */}
          <div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Time of Day [T]</span>
              <span className="text-[11px] text-amber-300">
                {TIME_OF_DAY_PRESETS[timeOfDay].label}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {TIME_OF_DAY_ORDER.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTimeOfDay(t)}
                  className={`rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition ${
                    timeOfDay === t
                      ? 'border-amber-400/70 bg-amber-500/25 text-amber-100'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {TIME_OF_DAY_PRESETS[t].label}
                </button>
              ))}
            </div>
          </div>

          {/* Camera & Building Labels */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1.5 font-semibold text-slate-200">Camera View [V]</div>
              <div className="grid grid-cols-2 gap-1">
                {(['first', 'third'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setCameraMode(mode)}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                      cameraMode === mode
                        ? 'border-sky-400/70 bg-sky-500/25 text-sky-100'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {mode === 'first' ? '1st' : '3rd'}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 font-semibold text-slate-200">Building Labels [L]</div>
              <button
                type="button"
                onClick={toggleLabels}
                className={`w-full rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                  labelsVisible
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {labelsVisible ? 'Shown' : 'Hidden'}
              </button>
            </div>
          </div>

          {/* Weather */}
          <div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Campus Weather [G]</span>
              <span className="text-[11px] text-cyan-300">
                {WEATHER_PRESETS[weather].label}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {WEATHER_ORDER.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWeather(w)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    weather === w
                      ? 'border-cyan-400/70 bg-cyan-500/25 text-cyan-100'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {WEATHER_PRESETS[w].label}
                </button>
              ))}
            </div>
          </div>

          {/* Audio Mute */}
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-2.5">
            <div>
              <div className="font-semibold text-slate-200">Audio / SFX Mute</div>
              <div className="text-[10px] text-slate-400">
                Mute chimes, countdown beeps & pickups
              </div>
            </div>
            <button
              type="button"
              onClick={toggleSoundMuted}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                soundMuted
                  ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/50'
                  : 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/50'
              }`}
            >
              {soundMuted ? 'Muted' : 'Enabled'}
            </button>
          </div>

          {/* Mouse / Look Sensitivity */}
          <div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Look Sensitivity</span>
              <span className="font-mono text-[11px] text-sky-300">
                {mouseSensitivity.toFixed(1)}×
              </span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.5}
              step={0.1}
              value={mouseSensitivity}
              onChange={(e) => setMouseSensitivity(Number(e.target.value))}
              className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/15 accent-sky-400"
            />
          </div>

          {/* Touch Controls */}
          <div>
            <div className="font-semibold text-slate-200">Mobile Touch Controls</div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {TOUCH_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTouchControlsMode(m.id)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    touchControlsMode === m.id
                      ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Respawn Button */}
          <div className="border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={handleRespawn}
              className="w-full rounded-xl border border-amber-400/40 bg-amber-500/20 px-4 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/30"
            >
              Respawn / Reset Position
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
