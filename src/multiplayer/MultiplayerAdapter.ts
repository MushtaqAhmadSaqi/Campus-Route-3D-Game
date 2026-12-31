/**
 * Phase 4 Multiplayer Adapter Contract
 *
 * Designed so Trystero (WebRTC, $0 serverless) can be implemented first
 * and swapped later for Supabase Realtime (or another transport) without
 * changing world, player, or mini-game code.
 */

import type { PlayerAnimationState } from '../player/playerRigState';

export interface RemotePlayerState {
  id: string;
  displayName: string;
  position: [number, number, number];
  yaw: number;
  animationState: PlayerAnimationState;
  ridingBike: boolean;
  hasCustomAvatar?: boolean;
  activeInterior: string | null;
  updatedAt: number;
}

export interface MultiplayerEvent {
  type: string;
  senderId: string;
  payload: unknown;
  sentAt: number;
}

export interface IMultiplayerAdapter {
  connect(roomId: string, displayName?: string): Promise<void>;
  disconnect(): Promise<void>;
  broadcastPlayerState(state: Omit<RemotePlayerState, 'id' | 'updatedAt'>): void;
  onPeerState(cb: (peer: RemotePlayerState) => void): () => void;
  onPeerLeave(cb: (peerId: string) => void): () => void;
  sendEvent(type: string, payload: unknown): void;
  onEvent(cb: (event: MultiplayerEvent) => void): () => void;
}

export class NoopMultiplayerAdapter implements IMultiplayerAdapter {
  async connect(_roomId: string, _displayName?: string): Promise<void> {
    // Phase 4 placeholder: no network connection performed.
  }

  async disconnect(): Promise<void> {
    // Phase 4 placeholder.
  }

  broadcastPlayerState(_state: Omit<RemotePlayerState, 'id' | 'updatedAt'>): void {
    // Phase 4 placeholder.
  }

  onPeerState(_cb: (peer: RemotePlayerState) => void): () => void {
    return () => {};
  }

  onPeerLeave(_cb: (peerId: string) => void): () => void {
    return () => {};
  }

  sendEvent(_type: string, _payload: unknown): void {
    // Phase 4 placeholder.
  }

  onEvent(_cb: (event: MultiplayerEvent) => void): () => void {
    return () => {};
  }
}
