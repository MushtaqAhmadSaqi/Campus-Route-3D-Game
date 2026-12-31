import { create } from 'zustand';
import { TIME_OF_DAY_ORDER, type TimeOfDay } from '../data/campusConfig';
import type { AvatarSource, PlayerAnimationState } from '../player/playerRigState';

export type CameraMode = 'third-person' | 'first-person';
export type PortalTemplate =
  | 'cs-lab'
  | 'lecture-hall'
  | 'library'
  | 'cafe'
  | 'mosque';
export type MiniGameMode =
  | 'none'
  | 'bike-race'
  | 'hide-and-seek'
  | 'scavenger-hunt';

export interface ActivePortalInterior {
  buildingId: number;
  buildingName: string;
  template: PortalTemplate;
  returnPosition: [number, number, number];
  returnYaw: number;
}

export interface InteractionPrompt {
  kind: 'portal-enter' | 'portal-exit' | 'elevator';
  label: string;
  detail?: string;
  payload?: unknown;
}

export interface MultiplayerState {
  status: 'disconnected' | 'connecting' | 'connected';
  roomId: string | null;
  peerCount: number;
}

export interface BikeState {
  mounted: boolean;
  position: [number, number, number] | null;
}

interface GameStore {
  cameraMode: CameraMode;
  setCameraMode: (mode: CameraMode) => void;
  toggleCameraMode: () => void;

  timeOfDay: TimeOfDay;
  setTimeOfDay: (time: TimeOfDay) => void;
  cycleTimeOfDay: () => void;

  activeInterior: ActivePortalInterior | null;
  enterPortalInterior: (interior: ActivePortalInterior) => void;
  exitPortalInterior: () => void;

  isIndoors: boolean;
  currentIndoorLabel: string | null;
  setIndoorStatus: (isIndoors: boolean, label: string | null) => void;

  bikeState: BikeState;
  setBikeMounted: (mounted: boolean) => void;
  setBikePosition: (position: [number, number, number] | null) => void;

  hudVisible: boolean;
  toggleHud: () => void;
  labelsVisible: boolean;
  toggleLabels: () => void;
  mapOpen: boolean;
  setMapOpen: (open: boolean) => void;

  isPointerLocked: boolean;
  setPointerLocked: (locked: boolean) => void;

  portalFadeOpacity: number;
  setPortalFadeOpacity: (opacity: number) => void;

  nearbyInteraction: InteractionPrompt | null;
  setNearbyInteraction: (prompt: InteractionPrompt | null) => void;

  multiplayer: MultiplayerState;
  setMultiplayerState: (partial: Partial<MultiplayerState>) => void;

  activeMiniGame: MiniGameMode;
  setActiveMiniGame: (mode: MiniGameMode) => void;

  animationState: PlayerAnimationState;
  setAnimationState: (state: PlayerAnimationState) => void;
  avatarSource: AvatarSource;
  setAvatarSource: (source: AvatarSource) => void;
}

export const useGameStore = create<GameStore>((set) => ({
  cameraMode: 'third-person',
  setCameraMode: (cameraMode) => set({ cameraMode }),
  toggleCameraMode: () =>
    set((s) => ({
      cameraMode:
        s.cameraMode === 'third-person' ? 'first-person' : 'third-person',
    })),

  timeOfDay: 'morning',
  setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
  cycleTimeOfDay: () =>
    set((s) => {
      const idx = TIME_OF_DAY_ORDER.indexOf(s.timeOfDay);
      const next = TIME_OF_DAY_ORDER[(idx + 1) % TIME_OF_DAY_ORDER.length];
      return { timeOfDay: next };
    }),

  activeInterior: null,
  enterPortalInterior: (activeInterior) => set({ activeInterior }),
  exitPortalInterior: () => set({ activeInterior: null }),

  isIndoors: false,
  currentIndoorLabel: null,
  setIndoorStatus: (isIndoors, currentIndoorLabel) =>
    set((s) =>
      s.isIndoors === isIndoors && s.currentIndoorLabel === currentIndoorLabel
        ? s
        : { isIndoors, currentIndoorLabel }
    ),

  bikeState: { mounted: false, position: null },
  setBikeMounted: (mounted) =>
    set((s) => ({ bikeState: { ...s.bikeState, mounted } })),
  setBikePosition: (position) =>
    set((s) => ({ bikeState: { ...s.bikeState, position } })),

  hudVisible: true,
  toggleHud: () => set((s) => ({ hudVisible: !s.hudVisible })),
  labelsVisible: true,
  toggleLabels: () => set((s) => ({ labelsVisible: !s.labelsVisible })),
  mapOpen: false,
  setMapOpen: (mapOpen) => set({ mapOpen }),

  isPointerLocked: false,
  setPointerLocked: (isPointerLocked) => set({ isPointerLocked }),

  portalFadeOpacity: 0,
  setPortalFadeOpacity: (portalFadeOpacity) => set({ portalFadeOpacity }),

  nearbyInteraction: null,
  setNearbyInteraction: (nearbyInteraction) => set({ nearbyInteraction }),

  multiplayer: { status: 'disconnected', roomId: null, peerCount: 0 },
  setMultiplayerState: (partial) =>
    set((s) => ({ multiplayer: { ...s.multiplayer, ...partial } })),

  activeMiniGame: 'none',
  setActiveMiniGame: (activeMiniGame) => set({ activeMiniGame }),

  animationState: 'idle',
  setAnimationState: (animationState) =>
    set((s) => (s.animationState === animationState ? s : { animationState })),
  avatarSource: 'procedural',
  setAvatarSource: (avatarSource) =>
    set((s) => (s.avatarSource === avatarSource ? s : { avatarSource })),
}));
