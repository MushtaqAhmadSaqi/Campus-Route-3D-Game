import type * as THREE from 'three';
import { playJoinChime } from '../audio/SoundEngine';
import { useGameStore, type PeerSummary } from '../stores/useGameStore';
import type {
  GameNetworkEvent,
  INetworkAdapter,
  RemotePeerSnapshot,
} from './NetworkAdapter';
import { TrysteroAdapter } from './TrysteroAdapter';

export interface MultiplayerRig {
  adapter: INetworkAdapter;
  peers: Map<string, RemotePeerSnapshot>;
  peerStreams: Map<string, MediaStream>;
  audioListener: THREE.AudioListener | null;
  localJoinedAt: number;
  eventListeners: Set<(senderId: string, event: GameNetworkEvent) => void>;
}

export const multiplayerRig: MultiplayerRig = {
  adapter: new TrysteroAdapter(),
  peers: new Map(),
  peerStreams: new Map(),
  audioListener: null,
  localJoinedAt: 0,
  eventListeners: new Set(),
};

let activeUnsubs: (() => void)[] = [];
let lastHostId: string | null = null;
let peerSummarySyncCounter = 0;

function cleanupSubscriptions() {
  for (const fn of activeUnsubs) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
  activeUnsubs = [];
}

function buildPeerSummaries(): PeerSummary[] {
  const summaries: PeerSummary[] = [];
  for (const peer of multiplayerRig.peers.values()) {
    summaries.push({
      id: peer.id,
      displayName: peer.displayName,
      avatarColor: peer.avatarColor,
      joinedAt: peer.joinedAt,
      isOnBike: peer.isOnBike,
      activeInterior: peer.activeInterior,
    });
  }
  summaries.sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
  return summaries;
}

export function recomputeHostAndSyncStore(announceMigration = true) {
  const store = useGameStore.getState();
  const selfId = store.multiplayer.selfId;
  if (!selfId) return;

  const candidates: { id: string; joinedAt: number; name: string }[] = [
    { id: selfId, joinedAt: multiplayerRig.localJoinedAt, name: store.displayName },
  ];
  for (const peer of multiplayerRig.peers.values()) {
    candidates.push({
      id: peer.id,
      joinedAt: peer.joinedAt,
      name: peer.displayName,
    });
  }
  candidates.sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));

  const nextHost = candidates[0];
  const hostChanged = lastHostId !== null && lastHostId !== nextHost.id;
  lastHostId = nextHost.id;

  const peers = buildPeerSummaries();
  store.setMultiplayerState({
    hostId: nextHost.id,
    isHost: nextHost.id === selfId,
    peerCount: peers.length,
    peers,
  });

  if (announceMigration && hostChanged) {
    store.showToast(
      nextHost.id === selfId ? 'You are now the room host' : `${nextHost.name} is now host`,
      'info'
    );
  }
}

export function maybeSyncPeerSummariesThrottled() {
  peerSummarySyncCounter++;
  if (peerSummarySyncCounter % 15 === 0) {
    useGameStore.getState().setMultiplayerState({
      peers: buildPeerSummaries(),
      peerCount: multiplayerRig.peers.size,
    });
  }
}

export function setUrlRoomParam(roomCode: string | null) {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (roomCode) {
      url.searchParams.set('room', roomCode);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // ignore history errors in sandboxed iframes
  }
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export async function joinCampusRoom(rawCode: string): Promise<void> {
  const roomCode = rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  if (!roomCode) return;

  cleanupSubscriptions();
  multiplayerRig.peers.clear();
  multiplayerRig.peerStreams.clear();
  multiplayerRig.localJoinedAt = Date.now();
  lastHostId = null;

  const store = useGameStore.getState();
  store.setMultiplayerState({
    status: 'connecting',
    roomId: roomCode,
    peerCount: 0,
    peers: [],
  });
  setUrlRoomParam(roomCode);

  const adapter = multiplayerRig.adapter;

  activeUnsubs.push(
    adapter.onPeerJoin((peerId) => {
      if (!multiplayerRig.peers.has(peerId)) {
        multiplayerRig.peers.set(peerId, {
          id: peerId,
          displayName: `Friend-${peerId.slice(0, 4)}`,
          avatarColor: '#a78bfa',
          position: [0, 0, 0],
          yaw: 0,
          animState: 'idle',
          isOnBike: false,
          bikeLean: 0,
          bikeWheelSpin: 0,
          bikePedalSpin: 0,
          activeInterior: null,
          joinedAt: Date.now() + 1000,
          updatedAt: Date.now(),
        });
      }
      recomputeHostAndSyncStore(false);
    }),
    adapter.onPeerState((peerId, packet) => {
      const existed = multiplayerRig.peers.get(peerId);
      const isFirstRealPacket =
        !existed || existed.displayName.startsWith('Friend-');

      multiplayerRig.peers.set(peerId, {
        ...packet,
        id: peerId,
        updatedAt: Date.now(),
      });

      if (isFirstRealPacket) {
        playJoinChime();
        useGameStore.getState().showToast(`${packet.displayName} joined the campus`, 'info');
        recomputeHostAndSyncStore(false);
      } else {
        const nameChanged = existed.displayName !== packet.displayName;
        const colorChanged = existed.avatarColor !== packet.avatarColor;
        const bikeChanged = existed.isOnBike !== packet.isOnBike;
        const joinedChanged = existed.joinedAt !== packet.joinedAt;
        if (nameChanged || colorChanged || bikeChanged || joinedChanged) {
          recomputeHostAndSyncStore(false);
        } else {
          maybeSyncPeerSummariesThrottled();
        }
      }
    }),
    adapter.onPeerLeave((peerId) => {
      const departing = multiplayerRig.peers.get(peerId);
      multiplayerRig.peers.delete(peerId);
      multiplayerRig.peerStreams.delete(peerId);
      if (departing) {
        useGameStore.getState().showToast(`${departing.displayName} left the campus`, 'info');
      }
      recomputeHostAndSyncStore(true);
    }),
    adapter.onGameEvent((senderId, event) => {
      multiplayerRig.eventListeners.forEach((cb) => cb(senderId, event));
    }),
    adapter.onPeerStream((peerId, stream) => {
      multiplayerRig.peerStreams.set(peerId, stream);
      recomputeHostAndSyncStore(false);
    })
  );

  try {
    const selfId = await adapter.connect(roomCode);
    lastHostId = selfId;
    useGameStore.getState().setMultiplayerState({
      status: 'connected',
      roomId: roomCode,
      selfId,
      hostId: selfId,
      isHost: true,
      peerCount: multiplayerRig.peers.size,
      peers: buildPeerSummaries(),
    });
    recomputeHostAndSyncStore(false);
    useGameStore.getState().showToast(`Connected to room ${roomCode}`, 'success');
  } catch {
    useGameStore.getState().setMultiplayerState({
      status: 'disconnected',
      roomId: null,
      selfId: null,
      hostId: null,
      isHost: false,
      peerCount: 0,
      peers: [],
    });
    useGameStore.getState().showToast('Could not connect to multiplayer room', 'warning');
  }
}

export async function leaveCampusRoom(): Promise<void> {
  cleanupSubscriptions();
  multiplayerRig.peers.clear();
  multiplayerRig.peerStreams.clear();
  lastHostId = null;
  setUrlRoomParam(null);

  const store = useGameStore.getState();
  store.setVoiceEnabled(false);
  store.setMultiplayerState({
    status: 'disconnected',
    roomId: null,
    selfId: null,
    hostId: null,
    isHost: false,
    peerCount: 0,
    peers: [],
  });

  await multiplayerRig.adapter.disconnect();
  store.showToast('Left multiplayer room', 'info');
}
