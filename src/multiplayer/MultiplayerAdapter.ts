/**
 * Backwards-compatible re-export of the swappable multiplayer contract.
 */
import type { PlayerAnimationState } from '../player/playerRigState';
export type {
  GameNetworkEvent,
  INetworkAdapter,
  PlayerSyncPacket,
  RemotePeerSnapshot,
} from './NetworkAdapter';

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
