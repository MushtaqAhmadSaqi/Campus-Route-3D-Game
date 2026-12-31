const HINTS: { key: string; label: string }[] = [
  { key: 'WASD', label: 'Move' },
  { key: 'Shift', label: 'Sprint' },
  { key: 'Space', label: 'Jump' },
  { key: 'R', label: 'Bike' },
  { key: 'E', label: 'Ride/Interact' },
  { key: 'T', label: 'Time' },
  { key: 'G', label: 'Weather' },
  { key: 'M', label: 'Map' },
  { key: 'P', label: 'Multiplayer' },
  { key: 'N', label: 'Mic' },
  { key: 'V', label: 'Cam' },
  { key: 'Scroll', label: 'Zoom' },
  { key: 'L', label: 'Labels' },
  { key: 'H', label: 'HUD' },
  { key: 'ESC', label: 'Cursor' },
];

export function ControlsHint() {
  return (
    <div className="pointer-events-none hidden flex-wrap items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/65 px-3 py-2 text-[11px] text-slate-200 shadow-lg backdrop-blur-md sm:flex">
      {HINTS.map((h) => (
        <span key={h.key} className="flex items-center gap-1 whitespace-nowrap">
          <kbd className="rounded border border-white/25 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
            {h.key}
          </kbd>
          <span className="text-slate-300">{h.label}</span>
        </span>
      ))}
    </div>
  );
}
