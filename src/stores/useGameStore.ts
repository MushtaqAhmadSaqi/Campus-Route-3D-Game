import { create } from 'zustand';
import { TIME_OF_DAY_ORDER, type TimeOfDay } from '../data/campusConfig';
import type { PlayerAnimationState } from '../player/playerRigState';

export type CameraMode = 'third' | 'first';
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
  kind: 'portal-enter' | 'portal-exit' | 'elevator' | 'bike-mount';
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
  spawned: boolean;
  mounted: boolean;
  position: [number, number, number] | null;
  yaw: number;
  speedKmh: number;
  hasCustomModel: boolean;
}

export type NavigationCategory = 'building' | 'amenity' | 'area' | 'point';

export interface NavigationDestination {
  id: string;
  name: string;
  category: NavigationCategory;
  subtitle?: string;
  position: [number, number]; // [x, z] meters
  buildingId?: number;
  isWalkIn?: boolean;
}

export interface ActiveNavRoute {
  destination: NavigationDestination;
  waypoints: [number, number][]; // [x, z] meters
  totalDistance: number;
  remainingDistance: number;
}

export interface HudToast {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warning';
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
  setBikeState: (partial: Partial<BikeState>) => void;
  setBikeMounted: (mounted: boolean) => void;
  setBikePosition: (position: [number, number, number] | null) => void;

  hudVisible: boolean;
  toggleHud: () => void;
  labelsVisible: boolean;
  toggleLabels: () => void;
  mapOpen: boolean;
  setMapOpen: (open: boolean) => void;
  toggleMap: () => void;

  isPointerLocked: boolean;
  setPointerLocked: (locked: boolean) => void;

  portalFadeOpacity: number;
  setPortalFadeOpacity: (opacity: number) => void;

  nearbyInteraction: InteractionPrompt | null;
  setNearbyInteraction: (prompt: InteractionPrompt | null) => void;

  navRoute: ActiveNavRoute | null;
  setNavRoute: (route: ActiveNavRoute | null) => void;
  updateNavRemainingDistance: (meters: number) => void;
  clearNavRoute: () => void;

  toast: HudToast | null;
  showToast: (message: string, tone?: 'info' | 'success' | 'warning') => void;
  clearToast: () => void;

  multiplayer: MultiplayerState;
  setMultiplayerState: (partial: Partial<MultiplayerState>) => void;

  activeMiniGame: MiniGameMode;
  setActiveMiniGame: (mode: MiniGameMode) => void;

  playerAnimState: PlayerAnimationState;
  setPlayerAnimState: (state: PlayerAnimationState) => void;
  playerPosition: [number, number, number];
  setPlayerPosition: (position: [number, number, number]) => void;
  playerYaw: number;
  setPlayerYaw: (yaw: number) => void;
  setPlayerTransform: (position: [number, number, number], yaw: number) => void;
  hasCustomAvatar: boolean;
  setHasCustomAvatar: (hasCustom: boolean) => void;
}

let toastSeq = 1;

export const useGameStore = create<GameStore>((set) => ({
  cameraMode: 'third',
  setCameraMode: (cameraMode) => set({ cameraMode }),
  toggleCameraMode: () =>
    set((s) => ({
      cameraMode: s.cameraMode === 'third' ? 'first' : 'third',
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

  bikeState: {
    spawned: false,
    mounted: false,
    position: null,
    yaw: 0,
    speedKmh: 0,
    hasCustomModel: false,
  },
  setBikeState: (partial) =>
    set((s) => ({ bikeState: { ...s.bikeState, ...partial } })),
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
  toggleMap: () => set((s) => ({ mapOpen: !s.mapOpen })),

  isPointerLocked: false,
  setPointerLocked: (isPointerLocked) => set({ isPointerLocked }),

  portalFadeOpacity: 0,
  setPortalFadeOpacity: (portalFadeOpacity) => set({ portalFadeOpacity }),

  nearbyInteraction: null,
  setNearbyInteraction: (nearbyInteraction) => set({ nearbyInteraction }),

  navRoute: null,
  setNavRoute: (navRoute) => set({ navRoute }),
  updateNavRemainingDistance: (meters) =>
    set((s) => {
      if (!s.navRoute) return s;
      const rounded = Math.max(0, Math.round(meters));
      if (Math.round(s.navRoute.remainingDistance) === rounded) return s;
      return {
        navRoute: { ...s.navRoute, remainingDistance: rounded },
      };
    }),
  clearNavRoute: () => set({ navRoute: null }),

  toast: null,
  showToast: (message, tone = 'info') =>
    set({ toast: { id: toastSeq++, message, tone } }),
  clearToast: () => set({ toast: null }),

  multiplayer: { status: 'disconnected', roomId: null, peerCount: 0 },
  setMultiplayerState: (partial) =>
    set((s) => ({ multiplayer: { ...s.multiplayer, ...partial } })),

  activeMiniGame: 'none',
  setActiveMiniGame: (activeMiniGame) => set({ activeMiniGame }),

  playerAnimState: 'idle',
  setPlayerAnimState: (playerAnimState) =>
    set((s) => (s.playerAnimState === playerAnimState ? s : { playerAnimState })),
  playerPosition: [0, 0, 0],
  setPlayerPosition: (playerPosition) => set({ playerPosition }),
  playerYaw: 0,
  setPlayerYaw: (playerYaw) =>
    set((s) => (s.playerYaw === playerYaw ? s : { playerYaw })),
  setPlayerTransform: (playerPosition, playerYaw) =>
    set({ playerPosition, playerYaw }),
  hasCustomAvatar: false,
  setHasCustomAvatar: (hasCustomAvatar) =>
    set((s) => (s.hasCustomAvatar === hasCustomAvatar ? s : { hasCustomAvatar })),
}));
