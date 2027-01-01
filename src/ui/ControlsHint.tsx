const HINTS: { key: string; label: string }[] = [
  { key: 'WASD', label: 'Move' },
  { key: 'Shift', label: 'Sprint' },
  { key: 'Space', label: 'Jump' },
  { key: 'E', label: 'Interact' },
  { key: 'M', label: 'Map' },
  { key: 'P', label: 'Multiplayer' },
];

/**
 * Clean, minimal bottom-right keybind overlay with no heavy background box,
 * matching the lightweight campus.mohdabd.dev HUD aesthetic.
 */
export function ControlsHint() {
  return (
    <div className="pointer-events-none hidden flex-col items-end gap-1.5 text-[11px] font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.78)] sm:flex">
      {HINTS.map((h) => (
        <div key={h.key} className="flex items-center gap-2 whitespace-nowrap">
          <span className="text-white/90">{h.label}</span>
          <kbd className="min-w-[34px] rounded border border-white/40 bg-black/25 px-1.5 py-0.5 text-center font-mono text-[10px] font-semibold text-white backdrop-blur-[2px]">
            {h.key}
          </kbd>
        </div>
      ))}
    </div>
  );
}
