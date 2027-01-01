import { create } from 'zustand';
import { HAS_PLAYER_GLB } from 'virtual:campus-models';
import {
  TIME_OF_DAY_ORDER,
  WEATHER_ORDER,
  type GraphicsQuality,
  type TimeOfDay,
  type WeatherMode,
} from '../data/campusConfig';
import type { PlayerAnimationState } from '../player/playerRigState';

export type CameraMode = 'third' | 'first';
export type TouchControlsMode = 'auto' | 'on' | 'off';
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
  useOsmIndoor?: boolean;
}

export interface InteractionPrompt {
  kind: 'portal-enter' | 'portal-exit' | 'elevator' | 'bike-mount' | 'npc-talk';
  label: string;
  detail?: string;
  payload?: unknown;
}

export interface PeerSummary {
  id: string;
  displayName: string;
  avatarColor: string;
  joinedAt: number;
  isOnBike: boolean;
  activeInterior: string | null;
}

export interface MultiplayerState {
  status: 'disconnected' | 'connecting' | 'connected';
  roomId: string | null;
  selfId: string | null;
  hostId: string | null;
  isHost: boolean;
  peerCount: number;
  peers: PeerSummary[];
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

export interface RaceLeaderboardEntry {
  playerId: string;
  displayName: string;
  avatarColor: string;
  checkpointIndex: number;
  finishedTimeMs: number | null;
}

export interface BikeRaceState {
  phase: 'idle' | 'countdown' | 'racing' | 'finished';
  checkpoints: [number, number][];
  countdownValue: number;
  startTimeMs: number;
  elapsedMs: number;
  currentCheckpoint: number;
  leaderboard: RaceLeaderboardEntry[];
}

export type HideSeekRole = 'seeker' | 'hider' | 'spectator';

export interface BotHider {
  id: string;
  name: string;
  avatarColor: string;
  position: [number, number, number];
  yaw: number;
  tagged: boolean;
}

export interface HideAndSeekState {
  phase: 'idle' | 'hiding' | 'seeking' | 'finished';
  seekerIds: string[];
  hiderIds: string[];
  taggedIds: string[];
  localRole: HideSeekRole;
  phaseTimeRemainingSec: number;
  winner: 'seekers' | 'hiders' | null;
  endReason: string | null;
  botHiders: BotHider[];
  soloMode: boolean;
}

export interface ScavengerItem {
  id: string;
  label: string;
  kind: 'badge' | 'coffee';
  position: [number, number, number];
  collected: boolean;
  isIndoor?: boolean;
}

export interface ScavengerHuntState {
  phase: 'idle' | 'active' | 'finished';
  items: ScavengerItem[];
  startTimeMs: number;
  elapsedMs: number;
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

const DEFAULT_DISPLAY_NAME = (() => {
  const saved = readStorage('campus3d_displayName');
  if (saved && saved.trim().length > 0) return saved.trim().slice(0, 20);
  return `Student-${Math.floor(100 + Math.random() * 900)}`;
})();

const DEFAULT_AVATAR_COLOR = (() => {
  const saved = readStorage('campus3d_avatarColor');
  if (saved && /^#[0-9a-fA-F]{6}$/.test(saved)) return saved;
  return '#38bdf8';
})();

const DEFAULT_GRAPHICS_QUALITY: GraphicsQuality = (() => {
  const saved = readStorage('campus3d_graphicsQuality');
  if (saved === 'low' || saved === 'medium' || saved === 'high') return saved;
  if (typeof window !== 'undefined') {
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches;
    if (isCoarse) return 'low';
  }
  return 'medium';
})();

const DEFAULT_MOUSE_SENSITIVITY = (() => {
  const saved = Number(readStorage('campus3d_mouseSensitivity'));
  if (Number.isFinite(saved) && saved >= 0.4 && saved <= 2.5) return saved;
  return 1.0;
})();

const DEFAULT_TOUCH_MODE: TouchControlsMode = (() => {
  const saved = readStorage('campus3d_touchControlsMode');
  if (saved === 'auto' || saved === 'on' || saved === 'off') return saved;
  return 'auto';
})();

const INITIAL_BIKE_RACE: BikeRaceState = {
  phase: 'idle',
  checkpoints: [],
  countdownValue: 3,
  startTimeMs: 0,
  elapsedMs: 0,
  currentCheckpoint: 0,
  leaderboard: [],
};

const INITIAL_HIDE_AND_SEEK: HideAndSeekState = {
  phase: 'idle',
  seekerIds: [],
  hiderIds: [],
  taggedIds: [],
  localRole: 'seeker',
  phaseTimeRemainingSec: 30,
  winner: null,
  endReason: null,
  botHiders: [],
  soloMode: true,
};

const INITIAL_SCAVENGER_HUNT: ScavengerHuntState = {
  phase: 'idle',
  items: [],
  startTimeMs: 0,
  elapsedMs: 0,
};

interface GameStore {
  cameraMode: CameraMode;
  setCameraMode: (mode: CameraMode) => void;
  toggleCameraMode: () => void;

  timeOfDay: TimeOfDay;
  setTimeOfDay: (time: TimeOfDay) => void;
  cycleTimeOfDay: () => void;

  weather: WeatherMode;
  setWeather: (weather: WeatherMode) => void;
  cycleWeather: () => void;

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
  lobbyOpen: boolean;
  setLobbyOpen: (open: boolean) => void;
  toggleLobby: () => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  toggleSettings: () => void;

  activeNpcId: string | null;
  setActiveNpcId: (id: string | null) => void;

  graphicsQuality: GraphicsQuality;
  setGraphicsQuality: (q: GraphicsQuality) => void;
  mouseSensitivity: number;
  setMouseSensitivity: (val: number) => void;
  touchControlsMode: TouchControlsMode;
  setTouchControlsMode: (mode: TouchControlsMode) => void;

  displayName: string;
  setDisplayName: (name: string) => void;
  avatarColor: string;
  setAvatarColor: (color: string) => void;
  voiceEnabled: boolean;
  setVoiceEnabled: (enabled: boolean) => void;
  soundMuted: boolean;
  toggleSoundMuted: () => void;

  isPointerLocked: boolean;
  setPointerLocked: (locked: boolean) => void;
  hasInteracted: boolean;
  markInteracted: () => void;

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

  bikeRace: BikeRaceState;
  setBikeRaceState: (partial: Partial<BikeRaceState>) => void;
  resetBikeRace: () => void;

  hideAndSeek: HideAndSeekState;
  setHideAndSeekState: (partial: Partial<HideAndSeekState>) => void;
  resetHideAndSeek: () => void;

  scavengerHunt: ScavengerHuntState;
  setScavengerHuntState: (partial: Partial<ScavengerHuntState>) => void;
  resetScavengerHunt: () => void;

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
  cameraMode: HAS_PLAYER_GLB ? 'third' : 'first',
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

  weather: 'clear',
  setWeather: (weather) => set({ weather }),
  cycleWeather: () =>
    set((s) => {
      const idx = WEATHER_ORDER.indexOf(s.weather);
      const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
      return { weather: next };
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
  labelsVisible: false,
  toggleLabels: () => set((s) => ({ labelsVisible: !s.labelsVisible })),
  mapOpen: false,
  setMapOpen: (mapOpen) => set({ mapOpen }),
  toggleMap: () =>
    set((s) => ({ mapOpen: !s.mapOpen, lobbyOpen: false, settingsOpen: false })),
  lobbyOpen: false,
  setLobbyOpen: (lobbyOpen) => set({ lobbyOpen }),
  toggleLobby: () =>
    set((s) => ({ lobbyOpen: !s.lobbyOpen, mapOpen: false, settingsOpen: false })),
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  toggleSettings: () =>
    set((s) => ({ settingsOpen: !s.settingsOpen, mapOpen: false, lobbyOpen: false })),

  activeNpcId: null,
  setActiveNpcId: (activeNpcId) => set({ activeNpcId }),

  graphicsQuality: DEFAULT_GRAPHICS_QUALITY,
  setGraphicsQuality: (graphicsQuality) => {
    writeStorage('campus3d_graphicsQuality', graphicsQuality);
    set({ graphicsQuality });
  },
  mouseSensitivity: DEFAULT_MOUSE_SENSITIVITY,
  setMouseSensitivity: (raw) => {
    const mouseSensitivity = Math.max(0.4, Math.min(2.5, raw));
    writeStorage('campus3d_mouseSensitivity', String(mouseSensitivity));
    set({ mouseSensitivity });
  },
  touchControlsMode: DEFAULT_TOUCH_MODE,
  setTouchControlsMode: (touchControlsMode) => {
    writeStorage('campus3d_touchControlsMode', touchControlsMode);
    set({ touchControlsMode });
  },

  displayName: DEFAULT_DISPLAY_NAME,
  setDisplayName: (raw) => {
    const displayName = raw.slice(0, 20);
    writeStorage('campus3d_displayName', displayName);
    set({ displayName });
  },
  avatarColor: DEFAULT_AVATAR_COLOR,
  setAvatarColor: (avatarColor) => {
    writeStorage('campus3d_avatarColor', avatarColor);
    set({ avatarColor });
  },
  voiceEnabled: false,
  setVoiceEnabled: (voiceEnabled) => set({ voiceEnabled }),
  soundMuted: false,
  toggleSoundMuted: () => set((s) => ({ soundMuted: !s.soundMuted })),

  isPointerLocked: false,
  setPointerLocked: (isPointerLocked) => set({ isPointerLocked }),
  hasInteracted: false,
  markInteracted: () =>
    set((s) => (s.hasInteracted ? s : { hasInteracted: true })),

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

  multiplayer: {
    status: 'disconnected',
    roomId: null,
    selfId: null,
    hostId: null,
    isHost: false,
    peerCount: 0,
    peers: [],
  },
  setMultiplayerState: (partial) =>
    set((s) => ({ multiplayer: { ...s.multiplayer, ...partial } })),

  activeMiniGame: 'none',
  setActiveMiniGame: (activeMiniGame) => set({ activeMiniGame }),

  bikeRace: { ...INITIAL_BIKE_RACE },
  setBikeRaceState: (partial) =>
    set((s) => ({ bikeRace: { ...s.bikeRace, ...partial } })),
  resetBikeRace: () => set({ bikeRace: { ...INITIAL_BIKE_RACE } }),

  hideAndSeek: { ...INITIAL_HIDE_AND_SEEK },
  setHideAndSeekState: (partial) =>
    set((s) => ({ hideAndSeek: { ...s.hideAndSeek, ...partial } })),
  resetHideAndSeek: () => set({ hideAndSeek: { ...INITIAL_HIDE_AND_SEEK } }),

  scavengerHunt: { ...INITIAL_SCAVENGER_HUNT },
  setScavengerHuntState: (partial) =>
    set((s) => ({ scavengerHunt: { ...s.scavengerHunt, ...partial } })),
  resetScavengerHunt: () => set({ scavengerHunt: { ...INITIAL_SCAVENGER_HUNT } }),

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
