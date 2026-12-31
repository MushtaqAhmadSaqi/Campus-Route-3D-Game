import type { CampusOsmData } from '../data/osmTypes';
import { useGameStore } from '../stores/useGameStore';
import {
  skipSoloHideCountdown,
  startBikeGrandPrix,
  startHideAndSeek,
  startScavengerHunt,
  switchToFreeRoam,
} from './gameActions';

interface MiniGameHUDProps {
  data: CampusOsmData;
}

function formatTime(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((totalSec % 1) * 10);
  return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}

export function MiniGameHUD({ data }: MiniGameHUDProps) {
  const activeMiniGame = useGameStore((s) => s.activeMiniGame);
  const bikeRace = useGameStore((s) => s.bikeRace);
  const hideAndSeek = useGameStore((s) => s.hideAndSeek);
  const scavengerHunt = useGameStore((s) => s.scavengerHunt);
  const isHostOrSolo = useGameStore(
    (s) => s.multiplayer.status !== 'connected' || s.multiplayer.isHost
  );

  if (activeMiniGame === 'scavenger-hunt') {
    const collected = scavengerHunt.items.filter((i) => i.collected).length;
    const total = scavengerHunt.items.length || 10;
    return (
      <>
        <div className="pointer-events-auto fixed left-1/2 top-4 z-30 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-amber-400/50 bg-slate-950/85 px-4 py-2 text-white shadow-xl backdrop-blur-md">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
            Scavenger Hunt
          </span>
          <span className="font-mono text-sm font-bold text-white">
            {formatTime(scavengerHunt.elapsedMs)}
          </span>
          <span className="rounded-md bg-amber-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-amber-200">
            {collected}/{total}
          </span>
          {isHostOrSolo && (
            <button
              type="button"
              onClick={() => switchToFreeRoam(true)}
              className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-white/20"
            >
              Exit
            </button>
          )}
        </div>

        {scavengerHunt.phase === 'finished' && (
          <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border border-amber-400/40 bg-slate-900/95 p-6 text-center text-white shadow-2xl">
              <div className="text-xs font-bold uppercase tracking-widest text-amber-300">
                All Collectibles Found!
              </div>
              <h3 className="mt-1 text-2xl font-black">Campus Scavenger Master</h3>
              <div className="mt-2 font-mono text-3xl font-black text-emerald-300">
                {formatTime(scavengerHunt.elapsedMs)}
              </div>
              <p className="mt-2 text-xs text-slate-300">
                Collected all {total}/{total} Golden COMSATS Badges & Coffee Cups!
              </p>
              <div className="mt-5 flex gap-2">
                {isHostOrSolo && (
                  <button
                    type="button"
                    onClick={() => startScavengerHunt(data)}
                    className="flex-1 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
                  >
                    Play Again
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => switchToFreeRoam(true)}
                  className="flex-1 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
                >
                  Free Roam
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  if (activeMiniGame === 'bike-race') {
    const total = bikeRace.checkpoints.length || 10;
    return (
      <>
        {/* Top-center race bar */}
        <div className="pointer-events-auto fixed left-1/2 top-4 z-30 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-sky-400/40 bg-slate-950/80 px-4 py-2 text-white shadow-xl backdrop-blur-md">
          <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
            Bike Grand Prix
          </span>
          <span className="font-mono text-sm font-bold text-white">
            {formatTime(bikeRace.elapsedMs)}
          </span>
          <span className="rounded-md bg-sky-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-sky-200">
            {Math.min(bikeRace.currentCheckpoint, total)}/{total}
          </span>
          {isHostOrSolo && (
            <button
              type="button"
              onClick={() => switchToFreeRoam(true)}
              className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-white/20"
            >
              Exit
            </button>
          )}
        </div>

        {/* 3-2-1 Countdown Overlay */}
        {bikeRace.phase === 'countdown' && (
          <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center">
            <div className="rounded-3xl border border-amber-300/60 bg-slate-950/75 px-12 py-8 text-center shadow-2xl backdrop-blur-md">
              <div className="text-xs font-semibold uppercase tracking-widest text-amber-300">
                Get Ready to Race!
              </div>
              <div className="mt-1 font-mono text-7xl font-black text-white">
                {bikeRace.countdownValue > 0 ? bikeRace.countdownValue : 'GO!'}
              </div>
            </div>
          </div>
        )}

        {/* Finish Leaderboard */}
        {bikeRace.phase === 'finished' && (
          <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-900/95 p-6 text-white shadow-2xl">
              <div className="text-center">
                <div className="text-xs font-bold uppercase tracking-widest text-emerald-400">
                  Race Complete
                </div>
                <h3 className="mt-1 text-xl font-bold">COMSATS Bike Grand Prix</h3>
                <div className="mt-1 font-mono text-3xl font-black text-sky-300">
                  {formatTime(bikeRace.elapsedMs)}
                </div>
              </div>

              <div className="mt-4 space-y-1.5">
                {bikeRace.leaderboard.map((entry, idx) => (
                  <div
                    key={entry.playerId}
                    className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-amber-300">
                        #{idx + 1}
                      </span>
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: entry.avatarColor }}
                      />
                      <span className="font-medium">{entry.displayName}</span>
                    </div>
                    <span className="font-mono text-slate-200">
                      {entry.finishedTimeMs !== null
                        ? formatTime(entry.finishedTimeMs)
                        : `${entry.checkpointIndex}/${total}`}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-5 flex gap-2">
                {isHostOrSolo && (
                  <button
                    type="button"
                    onClick={() => startBikeGrandPrix(data)}
                    className="flex-1 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
                  >
                    Race Again
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => switchToFreeRoam(true)}
                  className="flex-1 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
                >
                  Free Roam
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  if (activeMiniGame === 'hide-and-seek') {
    const remainingHiders =
      hideAndSeek.hiderIds.filter((id) => !hideAndSeek.taggedIds.includes(id)).length +
      hideAndSeek.botHiders.filter((b) => !b.tagged).length;
    const isSeekerFrozen =
      hideAndSeek.phase === 'hiding' && hideAndSeek.localRole === 'seeker';

    return (
      <>
        {/* Top-center Hide & Seek status bar */}
        <div className="pointer-events-auto fixed left-1/2 top-4 z-30 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-violet-400/40 bg-slate-950/80 px-4 py-2 text-white shadow-xl backdrop-blur-md">
          <span
            className={`rounded-md px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${
              hideAndSeek.localRole === 'seeker'
                ? 'bg-rose-500/30 text-rose-200'
                : 'bg-emerald-500/30 text-emerald-200'
            }`}
          >
            {hideAndSeek.localRole}
          </span>
          <span className="font-mono text-sm font-bold">
            {hideAndSeek.phase === 'hiding' ? 'Hiding ' : 'Seeking '}
            {formatClock(hideAndSeek.phaseTimeRemainingSec)}
          </span>
          <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold text-amber-200">
            Hiders Left: {remainingHiders}
          </span>
          {isHostOrSolo && (
            <button
              type="button"
              onClick={() => switchToFreeRoam(true)}
              className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-slate-200 hover:bg-white/20"
            >
              Exit
            </button>
          )}
        </div>

        {/* Seeker dimmed blindfold screen during 30s hide phase */}
        {isSeekerFrozen && (
          <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/82 backdrop-blur-sm">
            <div className="rounded-3xl border border-rose-400/50 bg-slate-900/95 px-10 py-8 text-center text-white shadow-2xl">
              <div className="text-xs font-bold uppercase tracking-widest text-rose-300">
                You Are The Seeker
              </div>
              <div className="mt-2 font-mono text-6xl font-black text-white">
                {hideAndSeek.phaseTimeRemainingSec}s
              </div>
              <p className="mt-2 text-xs text-slate-300">
                Hiders are scattering across campus and inside buildings...
              </p>
              {hideAndSeek.soloMode && (
                <button
                  type="button"
                  onClick={skipSoloHideCountdown}
                  className="mt-4 rounded-xl bg-amber-400 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
                >
                  Skip Wait (Solo)
                </button>
              )}
            </div>
          </div>
        )}

        {/* Round-over scoreboard */}
        {hideAndSeek.phase === 'finished' && (
          <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-900/95 p-6 text-center text-white shadow-2xl">
              <div className="text-xs font-bold uppercase tracking-widest text-violet-300">
                Round Over
              </div>
              <h3 className="mt-1 text-2xl font-black">
                {hideAndSeek.winner === 'seekers' ? 'Seekers Win!' : 'Hiders Win!'}
              </h3>
              <p className="mt-1 text-xs text-slate-300">{hideAndSeek.endReason}</p>
              <div className="mt-4 rounded-xl bg-white/5 p-3 text-xs text-slate-200">
                Tagged: <span className="font-mono font-bold">{hideAndSeek.taggedIds.length}</span> ·
                Remaining Hiders: <span className="font-mono font-bold">{remainingHiders}</span>
              </div>
              <div className="mt-5 flex gap-2">
                {isHostOrSolo && (
                  <button
                    type="button"
                    onClick={() => startHideAndSeek(data)}
                    className="flex-1 rounded-xl bg-violet-500 px-4 py-2 text-xs font-bold text-white hover:bg-violet-400"
                  >
                    Play Again
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => switchToFreeRoam(true)}
                  className="flex-1 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
                >
                  Free Roam
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
