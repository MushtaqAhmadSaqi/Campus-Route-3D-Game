import { joinRoom, type MessageAction, type Room, type Unsubscribe } from 'trystero';
import type {
  GameNetworkEvent,
  INetworkAdapter,
  PlayerSyncPacket,
} from './NetworkAdapter';

const APP_ID = 'comsats-islamabad-3d-campus-v4';

/**
 * Serverless $0 WebRTC P2P transport powered by Trystero (Nostr relays).
 * Note: Zero API keys or backend required. Strict university Wi-Fi / symmetric NATs
 * can swap in a Supabase Realtime adapter behind INetworkAdapter later.
 */
export class TrysteroAdapter implements INetworkAdapter {
  private room: Room | null = null;
  private selfId: string | null = null;
  private stateAction: MessageAction<PlayerSyncPacket> | null = null;
  private eventAction: MessageAction<GameNetworkEvent> | null = null;
  private activeLocalStream: MediaStream | null = null;
  private unsubscribers: Unsubscribe[] = [];

  private stateListeners = new Set<(peerId: string, packet: PlayerSyncPacket) => void>();
  private joinListeners = new Set<(peerId: string) => void>();
  private leaveListeners = new Set<(peerId: string) => void>();
  private eventListeners = new Set<(senderId: string, event: GameNetworkEvent) => void>();
  private streamListeners = new Set<(peerId: string, stream: MediaStream) => void>();

  async connect(roomCode: string): Promise<string> {
    await this.disconnect();

    const normalized = roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'CUI1';
    const room = joinRoom(
      {
        appId: APP_ID,
        identity: 'none', // Distinct peer IDs per tab so two local tabs can join together
        relayConfig: { warnOnRelayFailure: false },
      },
      normalized
    );

    this.room = room;
    this.stateAction = room.makeAction<PlayerSyncPacket>('state');
    this.eventAction = room.makeAction<GameNetworkEvent>('event');

    this.unsubscribers.push(
      room.onPeerJoin(({ peerId }) => {
        if (this.activeLocalStream) {
          void room.addStream(this.activeLocalStream, {
            target: peerId,
            metadata: { type: 'voice' },
          }).catch(() => {});
        }
        this.joinListeners.forEach((cb) => cb(peerId));
      }),
      room.onPeerLeave(({ peerId }) => {
        this.leaveListeners.forEach((cb) => cb(peerId));
      }),
      this.stateAction.onMessage((data, { peerId }) => {
        if (!data || typeof data !== 'object') return;
        this.stateListeners.forEach((cb) => cb(peerId, data));
      }),
      this.eventAction.onMessage((data, { peerId }) => {
        if (!data || typeof data !== 'object') return;
        this.eventListeners.forEach((cb) => cb(peerId, data));
      }),
      room.onPeerStream((stream, { peerId }) => {
        this.streamListeners.forEach((cb) => cb(peerId, stream));
      }),
      room.onError(() => {
        // Swallow transient relay/NAT errors gracefully so solo/room UI never crashes
      })
    );

    try {
      const selfInfo = await room.getSelf();
      this.selfId = selfInfo.peerId;
    } catch {
      this.selfId = `local-${Math.random().toString(36).slice(2, 10)}`;
    }
    return this.selfId;
  }

  async disconnect(): Promise<void> {
    for (const unsub of this.unsubscribers) {
      try {
        unsub();
      } catch {
        // ignore unsubscribe error
      }
    }
    this.unsubscribers = [];

    if (this.room && this.activeLocalStream) {
      try {
        this.room.removeStream(this.activeLocalStream);
      } catch {
        // ignore removeStream error
      }
    }
    this.activeLocalStream = null;

    if (this.room) {
      const r = this.room;
      this.room = null;
      this.stateAction = null;
      this.eventAction = null;
      this.selfId = null;
      try {
        await r.leave();
      } catch {
        // ignore leave error
      }
    }
  }

  getSelfId(): string | null {
    return this.selfId;
  }

  broadcastState(packet: PlayerSyncPacket): void {
    if (!this.stateAction || !this.room) return;
    if (Object.keys(this.room.getPeers()).length === 0) return;
    try {
      void this.stateAction.send(packet).catch(() => {});
    } catch {
      // ignore transient send error
    }
  }

  onPeerState(cb: (peerId: string, packet: PlayerSyncPacket) => void): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  onPeerJoin(cb: (peerId: string) => void): () => void {
    this.joinListeners.add(cb);
    return () => this.joinListeners.delete(cb);
  }

  onPeerLeave(cb: (peerId: string) => void): () => void {
    this.leaveListeners.add(cb);
    return () => this.leaveListeners.delete(cb);
  }

  sendGameEvent(event: GameNetworkEvent): void {
    if (!this.eventAction || !this.room) return;
    if (Object.keys(this.room.getPeers()).length === 0) return;
    try {
      void this.eventAction.send(event).catch(() => {});
    } catch {
      // ignore transient send error
    }
  }

  onGameEvent(cb: (senderId: string, event: GameNetworkEvent) => void): () => void {
    this.eventListeners.add(cb);
    return () => this.eventListeners.delete(cb);
  }

  async attachAudioStream(stream: MediaStream): Promise<void> {
    this.activeLocalStream = stream;
    if (!this.room) return;
    try {
      await this.room.addStream(stream, { metadata: { type: 'voice' } });
    } catch {
      // ignore if peers not yet connected
    }
  }

  detachAudioStream(stream: MediaStream): void {
    if (this.activeLocalStream === stream) {
      this.activeLocalStream = null;
    }
    if (!this.room) return;
    try {
      this.room.removeStream(stream);
    } catch {
      // ignore
    }
  }

  onPeerStream(cb: (peerId: string, stream: MediaStream) => void): () => void {
    this.streamListeners.add(cb);
    return () => this.streamListeners.delete(cb);
  }
}
