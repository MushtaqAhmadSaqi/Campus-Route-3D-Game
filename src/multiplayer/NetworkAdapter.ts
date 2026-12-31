import type { PlayerAnimationState } from '../player/playerRigState';
import type { BotHider, MiniGameMode, ScavengerItem } from '../stores/useGameStore';

/**
 * Swappable multiplayer transport contract (Phase 4).
 * Implemented with Trystero ($0 serverless WebRTC P2P) and cleanly swappable
 * to Supabase Realtime / WebSocket relay if strict NATs block P2P.
 */
export interface PlayerSyncPacket {
  position: [number, number, number];
  yaw: number;
  animState: PlayerAnimationState;
  isOnBike: boolean;
  bikeLean: number;
  bikeWheelSpin: number;
  bikePedalSpin: number;
  activeInterior: string | null;
  displayName: string;
  avatarColor: string;
  joinedAt: number;
}

export interface RemotePeerSnapshot extends PlayerSyncPacket {
  id: string;
  updatedAt: number;
}

export type GameNetworkEvent =
  | { type: 'mode-change'; mode: MiniGameMode }
  | {
      type: 'race-start';
      checkpoints: [number, number][];
      startTimeMs: number;
    }
  | {
      type: 'race-progress';
      playerId: string;
      displayName: string;
      avatarColor: string;
      checkpointIndex: number;
      finishedTimeMs: number | null;
    }
  | {
      type: 'hns-start';
      seekerIds: string[];
      hiderIds: string[];
      hideEndsAtMs: number;
      seekEndsAtMs: number;
      botHiders: BotHider[];
    }
  | {
      type: 'hns-tag';
      targetId: string;
      taggerName: string;
    }
  | {
      type: 'hns-end';
      winner: 'seekers' | 'hiders';
      reason: string;
    }
  | {
      type: 'scavenger-start';
      items: ScavengerItem[];
      startTimeMs: number;
    }
  | {
      type: 'scavenger-collect';
      itemId: string;
      collectorName: string;
    };

export interface INetworkAdapter {
  connect(roomCode: string): Promise<string>;
  disconnect(): Promise<void>;
  getSelfId(): string | null;
  broadcastState(packet: PlayerSyncPacket): void;
  onPeerState(cb: (peerId: string, packet: PlayerSyncPacket) => void): () => void;
  onPeerJoin(cb: (peerId: string) => void): () => void;
  onPeerLeave(cb: (peerId: string) => void): () => void;
  sendGameEvent(event: GameNetworkEvent): void;
  onGameEvent(cb: (senderId: string, event: GameNetworkEvent) => void): () => void;
  attachAudioStream(stream: MediaStream): Promise<void>;
  detachAudioStream(stream: MediaStream): void;
  onPeerStream(cb: (peerId: string, stream: MediaStream) => void): () => void;
}
