import { useMemo, useRef, useState } from 'react';
import { playerRigState } from '../player/playerRigState';
import { useGameStore } from '../stores/useGameStore';

const STICK_RADIUS = 44;
const TOUCH_LOOK_SENS = 0.0042;
const PITCH_MIN = -Math.PI * 0.42;
const PITCH_MAX = Math.PI * 0.38;

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia?.('(pointer: coarse)').matches === true
  );
}

export function MobileControls() {
  const touchControlsMode = useGameStore((s) => s.touchControlsMode);
  const mapOpen = useGameStore((s) => s.mapOpen);
  const lobbyOpen = useGameStore((s) => s.lobbyOpen);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const activeNpcId = useGameStore((s) => s.activeNpcId);
  const toggleMap = useGameStore((s) => s.toggleMap);
  const toggleCameraMode = useGameStore((s) => s.toggleCameraMode);

  const isTouchHardware = useMemo(() => detectTouchDevice(), []);
  const shouldShow =
    (touchControlsMode === 'on' || (touchControlsMode === 'auto' && isTouchHardware)) &&
    !mapOpen &&
    !lobbyOpen &&
    !settingsOpen &&
    activeNpcId === null;

  const [knobOffset, setKnobOffset] = useState<[number, number]>([0, 0]);
  const stickPointerId = useRef<number | null>(null);
  const stickCenterRef = useRef<[number, number]>([0, 0]);
  const lookPointerId = useRef<number | null>(null);
  const lastLookPos = useRef<[number, number]>([0, 0]);

  if (!shouldShow) return null;

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    stickCenterRef.current = [rect.left + rect.width * 0.5, rect.top + rect.height * 0.5];
    stickPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
  };

  const updateStick = (clientX: number, clientY: number) => {
    const dx = clientX - stickCenterRef.current[0];
    const dy = clientY - stickCenterRef.current[1];
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, STICK_RADIUS);
    const nx = dist > 0.01 ? (dx / dist) * clamped : 0;
    const ny = dist > 0.01 ? (dy / dist) * clamped : 0;

    setKnobOffset([nx, ny]);
    playerRigState.touchInput.moveX = nx / STICK_RADIUS;
    playerRigState.touchInput.moveY = -ny / STICK_RADIUS; // +1 forward
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handleStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    stickPointerId.current = null;
    setKnobOffset([0, 0]);
    playerRigState.touchInput.moveX = 0;
    playerRigState.touchInput.moveY = 0;
  };

  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    lookPointerId.current = e.pointerId;
    lastLookPos.current = [e.clientX, e.clientY];
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    const dx = e.clientX - lastLookPos.current[0];
    const dy = e.clientY - lastLookPos.current[1];
    lastLookPos.current = [e.clientX, e.clientY];
    const sens = useGameStore.getState().mouseSensitivity;
    playerRigState.yaw -= dx * TOUCH_LOOK_SENS * sens;
    playerRigState.pitch = Math.max(
      PITCH_MIN,
      Math.min(PITCH_MAX, playerRigState.pitch - dy * TOUCH_LOOK_SENS * sens)
    );
  };

  const handleLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current === e.pointerId) {
      lookPointerId.current = null;
    }
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-30 select-none">
      {/* Right-side invisible touch-drag camera look pad */}
      <div
        className="pointer-events-auto absolute bottom-28 right-0 top-20 w-1/2 touch-none"
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookUp}
        onPointerCancel={handleLookUp}
      />

      {/* Left virtual thumbstick */}
      <div
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickUp}
        onPointerCancel={handleStickUp}
        className="pointer-events-auto absolute bottom-6 left-6 flex h-28 w-28 touch-none items-center justify-center rounded-full border border-white/25 bg-slate-950/45 shadow-xl backdrop-blur-md"
      >
        <div
          className="h-12 w-12 rounded-full border border-sky-300/70 bg-sky-400/35 shadow-md"
          style={{
            transform: `translate(${knobOffset[0]}px, ${knobOffset[1]}px)`,
          }}
        />
      </div>

      {/* Right floating touch action buttons */}
      <div className="pointer-events-auto absolute bottom-6 right-5 flex flex-col items-end gap-2">
        <div className="flex gap-2">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              toggleCameraMode();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-slate-950/65 text-[11px] font-bold text-white shadow-lg backdrop-blur-md active:scale-95"
          >
            Cam
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              toggleMap();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-slate-950/65 text-[11px] font-bold text-white shadow-lg backdrop-blur-md active:scale-95"
          >
            Map
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              playerRigState.bike.pendingAction = 'summon';
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-amber-300/40 bg-slate-950/65 text-[11px] font-bold text-amber-200 shadow-lg backdrop-blur-md active:scale-95"
          >
            Bike
          </button>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              playerRigState.pendingInteract = true;
            }}
            className="flex h-14 w-14 items-center justify-center rounded-full border border-emerald-300/60 bg-emerald-600/45 text-xs font-extrabold text-white shadow-lg backdrop-blur-md active:scale-95"
          >
            Use [E]
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              playerRigState.touchInput.jumpQueued = true;
            }}
            className="flex h-14 w-14 items-center justify-center rounded-full border border-sky-300/60 bg-sky-600/45 text-xs font-extrabold text-white shadow-lg backdrop-blur-md active:scale-95"
          >
            Jump
          </button>
        </div>
      </div>
    </div>
  );
}
