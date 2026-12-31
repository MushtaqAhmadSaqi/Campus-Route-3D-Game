import { useState } from 'react';
import type { CampusOsmData } from '../data/osmTypes';
import {
  startBikeGrandPrix,
  startHideAndSeek,
  startScavengerHunt,
  switchToFreeRoam,
} from '../games/gameActions';
import {
  generateRoomCode,
  joinCampusRoom,
  leaveCampusRoom,
} from '../multiplayer/multiplayerRig';
import { useGameStore } from '../stores/useGameStore';

interface MultiplayerLobbyProps {
  data: CampusOsmData;
}

const AVATAR_COLORS = [
  '#38bdf8', // Sky
  '#34d399', // Emerald
  '#fbbf24', // Amber
  '#fb7185', // Rose
  '#a78bfa', // Violet
  '#f97316', // Orange
  '#e2e8f0', // Silver
];

export function MultiplayerLobby({ data }: MultiplayerLobbyProps) {
  const lobbyOpen = useGameStore((s) => s.lobbyOpen);
  const setLobbyOpen = useGameStore((s) => s.setLobbyOpen);
  const displayName = useGameStore((s) => s.displayName);
  const setDisplayName = useGameStore((s) => s.setDisplayName);
  const avatarColor = useGameStore((s) => s.avatarColor);
  const setAvatarColor = useGameStore((s) => s.setAvatarColor);
  const mp = useGameStore((s) => s.multiplayer);
  const voiceEnabled = useGameStore((s) => s.voiceEnabled);
  const setVoiceEnabled = useGameStore((s) => s.setVoiceEnabled);
  const activeMiniGame = useGameStore((s) => s.activeMiniGame);
  const showToast = useGameStore((s) => s.showToast);

  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copied, setCopied] = useState(false);

  if (!lobbyOpen) return null;

  const isConnected = mp.status === 'connected';
  const isHostOrSolo = !isConnected || mp.isHost;

  const handleCreateRoom = () => {
    const code = generateRoomCode();
    void joinCampusRoom(code);
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    void joinCampusRoom(cleaned);
    setJoinCodeInput('');
  };

  const handleCopyInvite = async () => {
    if (!mp.roomId) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', mp.roomId);
    const link = url.toString();
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      showToast('Invite link copied!', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast(`Share link: ${link}`, 'info');
    }
  };

  const handleToggleVoice = () => {
    if (!isConnected) {
      showToast('Create or join a room first for voice chat', 'info');
      return;
    }
    setVoiceEnabled(!voiceEnabled);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-4 text-white backdrop-blur-md">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-900/95 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="text-base font-bold tracking-wide">
              Multiplayer & Campus Games
            </h2>
            <p className="text-xs text-slate-400">
              $0 WebRTC peer-to-peer rooms · Share a link to explore together
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLobbyOpen(false)}
            className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20"
          >
            Close [P]
          </button>
        </div>

        <div className="grid gap-5 overflow-y-auto p-5 md:grid-cols-2">
          {/* Left column: Profile & Room */}
          <div className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                Your Student Avatar
              </div>
              <label className="mt-2 block text-[11px] text-slate-300">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                maxLength={20}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                placeholder="Enter name..."
              />
              <div className="mt-3 text-[11px] text-slate-300">Accent Color</div>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {AVATAR_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAvatarColor(hex)}
                    className={`h-6 w-6 rounded-full transition ${
                      avatarColor === hex
                        ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-950'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: hex }}
                    title={hex}
                  />
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-950/60 p-4">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  Multiplayer Room
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    isConnected
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : mp.status === 'connecting'
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {isConnected
                    ? `Live · ${mp.roomId}`
                    : mp.status === 'connecting'
                      ? 'Connecting...'
                      : 'Solo'}
                </span>
              </div>

              {!isConnected && mp.status !== 'connecting' ? (
                <div className="mt-3 space-y-2.5">
                  <button
                    type="button"
                    onClick={handleCreateRoom}
                    className="w-full rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
                  >
                    Create New Room
                  </button>
                  <form onSubmit={handleJoinRoom} className="flex gap-2">
                    <input
                      type="text"
                      value={joinCodeInput}
                      maxLength={8}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      placeholder="Code (e.g. CUI4)"
                      className="min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900 px-3 py-1.5 font-mono text-xs uppercase text-white focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20"
                    >
                      Join
                    </button>
                  </form>
                </div>
              ) : (
                <div className="mt-3 space-y-2.5">
                  <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                    <div>
                      <div className="text-[10px] text-slate-400">Room Code</div>
                      <div className="font-mono text-lg font-black tracking-widest text-white">
                        {mp.roomId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite()}
                      className="rounded-lg bg-sky-500/25 px-3 py-1.5 text-xs font-semibold text-sky-200 ring-1 ring-sky-400/40 hover:bg-sky-500/35"
                    >
                      {copied ? 'Copied!' : 'Copy Invite Link'}
                    </button>
                  </div>

                  {/* Connected players list */}
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center justify-between rounded-md bg-white/5 px-2.5 py-1.5">
                      <span className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: avatarColor }}
                        />
                        <span className="font-medium">{displayName} (You)</span>
                      </span>
                      {mp.isHost && (
                        <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          HOST
                        </span>
                      )}
                    </div>
                    {mp.peers.map((peer) => (
                      <div
                        key={peer.id}
                        className="flex items-center justify-between rounded-md bg-white/5 px-2.5 py-1.5"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: peer.avatarColor }}
                          />
                          <span>{peer.displayName}</span>
                        </span>
                        {mp.hostId === peer.id && (
                          <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            HOST
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleToggleVoice}
                      className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        voiceEnabled
                          ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/50'
                          : 'border border-white/15 bg-white/10 text-slate-200 hover:bg-white/20'
                      }`}
                    >
                      {voiceEnabled ? 'Mic Live [N]' : 'Enable Voice [N]'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void leaveCampusRoom()}
                      className="rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/30"
                    >
                      Leave
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right column: Mini-Game Switcher */}
          <div className="space-y-3 rounded-xl border border-white/10 bg-slate-950/60 p-4">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-bold uppercase tracking-wider text-violet-300">
                Mini-Game Switcher
              </div>
              {!isHostOrSolo && (
                <span className="text-[10px] text-amber-300">Host controls</span>
              )}
            </div>

            <button
              type="button"
              disabled={!isHostOrSolo}
              onClick={() => switchToFreeRoam(true)}
              className={`w-full rounded-xl border p-3 text-left transition disabled:opacity-50 ${
                activeMiniGame === 'none'
                  ? 'border-emerald-400/60 bg-emerald-500/15'
                  : 'border-white/10 bg-white/5 hover:bg-white/10'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Free Roam</span>
                {activeMiniGame === 'none' && (
                  <span className="text-[10px] font-semibold text-emerald-300">ACTIVE</span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-300">
                Explore the COMSATS campus, OSM interiors, bikes, and A* routing together.
              </p>
            </button>

            <button
              type="button"
              disabled={!isHostOrSolo}
              onClick={() => startBikeGrandPrix(data)}
              className={`w-full rounded-xl border p-3 text-left transition disabled:opacity-50 ${
                activeMiniGame === 'bike-race'
                  ? 'border-sky-400/60 bg-sky-500/15'
                  : 'border-white/10 bg-white/5 hover:bg-white/10'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">COMSATS Bike Grand Prix</span>
                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                  Race
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-300">
                3-2-1 countdown, auto-mounted bikes, 10 OSM road checkpoints & live leaderboard.
              </p>
            </button>

            <button
              type="button"
              disabled={!isHostOrSolo}
              onClick={() => startHideAndSeek(data)}
              className={`w-full rounded-xl border p-3 text-left transition disabled:opacity-50 ${
                activeMiniGame === 'hide-and-seek'
                  ? 'border-violet-400/60 bg-violet-500/15'
                  : 'border-white/10 bg-white/5 hover:bg-white/10'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Campus Hide & Seek</span>
                <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-violet-200">
                  Solo & MP
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-300">
                30s hide phase, hidden name tags, indoor hiding & 2.5m auto-tagging (practice bots solo).
              </p>
            </button>

            <button
              type="button"
              disabled={!isHostOrSolo}
              onClick={() => startScavengerHunt(data)}
              className={`w-full rounded-xl border p-3 text-left transition disabled:opacity-50 ${
                activeMiniGame === 'scavenger-hunt'
                  ? 'border-amber-400/60 bg-amber-500/15'
                  : 'border-white/10 bg-white/5 hover:bg-white/10'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Campus Scavenger Hunt</span>
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                  Solo & MP
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-300">
                Find 10 glowing golden badges & coffee cups outdoors and inside Academic Block 1.
              </p>
            </button>

            <p className="pt-1 text-[10px] leading-relaxed text-slate-400">
              Note: Uses serverless WebRTC (`trystero`). If strict campus Wi-Fi blocks P2P,
              the transport swaps cleanly behind <code>INetworkAdapter</code>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
