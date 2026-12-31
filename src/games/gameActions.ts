import { campusMetadata } from '../data/campusMetadata';
import type { CampusOsmData } from '../data/osmTypes';
import { multiplayerRig } from '../multiplayer/multiplayerRig';
import { playerRigState } from '../player/playerRigState';
import { useGameStore, type ScavengerItem } from '../stores/useGameStore';
import { sampleGroundHeight } from '../world/terrainHeight';
import { buildBikeRaceCheckpoints, buildScavengerItems, buildSoloHideBots } from './raceCourse';

function isAllowedToControlMode(): boolean {
  const s = useGameStore.getState();
  return s.multiplayer.status !== 'connected' || s.multiplayer.isHost;
}

export function switchToFreeRoam(broadcast = true) {
  const store = useGameStore.getState();
  playerRigState.frozen = false;
  store.resetBikeRace();
  store.resetHideAndSeek();
  store.resetScavengerHunt();
  store.setActiveMiniGame('none');
  store.setLobbyOpen(false);
  if (broadcast && store.multiplayer.status === 'connected') {
    multiplayerRig.adapter.sendGameEvent({ type: 'mode-change', mode: 'none' });
  }
  store.showToast('Free Roam mode active', 'info');
}

export function startBikeGrandPrix(data: CampusOsmData) {
  const store = useGameStore.getState();
  if (!isAllowedToControlMode()) {
    store.showToast('Only the room host can start mini-games', 'warning');
    return;
  }

  const checkpoints = buildBikeRaceCheckpoints(data, 10);
  const startTimeMs = Date.now() + 3400; // 3-2-1 countdown + GO

  applyBikeRaceStart(checkpoints, startTimeMs);

  if (store.multiplayer.status === 'connected') {
    multiplayerRig.adapter.sendGameEvent({
      type: 'race-start',
      checkpoints,
      startTimeMs,
    });
  }
}

export function applyBikeRaceStart(
  checkpoints: [number, number][],
  startTimeMs: number
) {
  const store = useGameStore.getState();
  store.resetHideAndSeek();
  store.resetScavengerHunt();
  store.setActiveMiniGame('bike-race');
  store.setLobbyOpen(false);
  store.setMapOpen(false);

  const selfId = store.multiplayer.selfId ?? 'local';
  store.setBikeRaceState({
    phase: 'countdown',
    checkpoints,
    countdownValue: 3,
    startTimeMs,
    elapsedMs: 0,
    currentCheckpoint: 0,
    leaderboard: [
      {
        playerId: selfId,
        displayName: store.displayName,
        avatarColor: store.avatarColor,
        checkpointIndex: 0,
        finishedTimeMs: null,
      },
    ],
  });

  // Auto-position player & mount bike at start line facing Checkpoint 1
  if (checkpoints.length >= 2) {
    const [sx, sz] = checkpoints[0];
    const [nx, nz] = checkpoints[1];
    const headingYaw = Math.atan2(nx - sx, nz - sz);
    const groundY = sampleGroundHeight(sx, sz, campusMetadata.main_gate.position[1]);

    playerRigState.bike.spawned = true;
    playerRigState.bike.mounted = true;
    playerRigState.bike.speed = 0;
    playerRigState.bike.steerAngle = 0;
    playerRigState.bike.leanAngle = 0;
    playerRigState.bike.position.set(sx, groundY, sz);
    playerRigState.bike.yaw = headingYaw;

    playerRigState.pendingTeleport = {
      position: [sx, groundY + 1.15, sz],
      yaw: headingYaw + Math.PI,
    };
    playerRigState.cameraSnapNeeded = true;
    playerRigState.frozen = true;

    store.setBikeState({
      spawned: true,
      mounted: true,
      position: [sx, groundY, sz],
      yaw: headingYaw,
      speedKmh: 0,
    });
    store.setIndoorStatus(false, null);
    store.exitPortalInterior();
  }
}

export function startHideAndSeek(data: CampusOsmData) {
  const store = useGameStore.getState();
  if (!isAllowedToControlMode()) {
    store.showToast('Only the room host can start mini-games', 'warning');
    return;
  }

  const selfId = store.multiplayer.selfId ?? 'local';
  const peerIds = store.multiplayer.peers.map((p) => p.id);
  const allIds = [selfId, ...peerIds];
  const isSolo = peerIds.length === 0;

  // Assign 1 random Seeker (always local in solo so user can test seeking & tagging immediately)
  const seekerId = isSolo ? selfId : allIds[Math.floor(Math.random() * allIds.length)];
  const hiderIds = isSolo ? [] : allIds.filter((id) => id !== seekerId);
  const bots = isSolo ? buildSoloHideBots(data) : [];

  const hideEndsAtMs = Date.now() + 30_000;
  const seekEndsAtMs = hideEndsAtMs + 180_000;

  applyHideAndSeekStart([seekerId], hiderIds, hideEndsAtMs, seekEndsAtMs, bots);

  if (store.multiplayer.status === 'connected') {
    multiplayerRig.adapter.sendGameEvent({
      type: 'hns-start',
      seekerIds: [seekerId],
      hiderIds,
      hideEndsAtMs,
      seekEndsAtMs,
      botHiders: bots,
    });
  }
}

export function applyHideAndSeekStart(
  seekerIds: string[],
  hiderIds: string[],
  hideEndsAtMs: number,
  seekEndsAtMs: number,
  botHiders: ReturnType<typeof buildSoloHideBots>
) {
  const store = useGameStore.getState();
  store.resetBikeRace();
  store.resetScavengerHunt();
  store.setActiveMiniGame('hide-and-seek');
  store.setLobbyOpen(false);
  store.setMapOpen(false);

  // Dismount bike if riding
  if (playerRigState.bike.mounted) {
    playerRigState.bike.mounted = false;
    playerRigState.bike.speed = 0;
    store.setBikeState({ mounted: false, speedKmh: 0 });
  }

  const selfId = store.multiplayer.selfId ?? 'local';
  const isSeeker = seekerIds.includes(selfId);
  const soloMode = botHiders.length > 0 && hiderIds.length === 0;

  // Store timestamps cleanly on window module ref via state calculation
  hnsTimers.hideEndsAtMs = hideEndsAtMs;
  hnsTimers.seekEndsAtMs = seekEndsAtMs;

  playerRigState.frozen = isSeeker;

  store.setHideAndSeekState({
    phase: 'hiding',
    seekerIds,
    hiderIds,
    taggedIds: [],
    localRole: isSeeker ? 'seeker' : 'hider',
    phaseTimeRemainingSec: Math.max(1, Math.ceil((hideEndsAtMs - Date.now()) / 1000)),
    winner: null,
    endReason: null,
    botHiders,
    soloMode,
  });

  store.showToast(
    isSeeker
      ? soloMode
        ? 'Hide & Seek! You are the Seeker (3 practice Hiders hidden)'
        : 'Hide & Seek! Wait 30s while Hiders scatter'
      : 'Hide & Seek! You are a Hider — find a spot fast!',
    'info'
  );
}

export const hnsTimers = {
  hideEndsAtMs: 0,
  seekEndsAtMs: 0,
};

export function skipSoloHideCountdown() {
  const store = useGameStore.getState();
  if (store.activeMiniGame !== 'hide-and-seek' || !store.hideAndSeek.soloMode) return;
  const now = Date.now();
  hnsTimers.hideEndsAtMs = now;
  hnsTimers.seekEndsAtMs = now + 180_000;
  playerRigState.frozen = false;
  store.setHideAndSeekState({
    phase: 'seeking',
    phaseTimeRemainingSec: 180,
  });
  store.showToast('Ready or not, here you come! Find the Hiders!', 'success');
}

export function startScavengerHunt(data: CampusOsmData) {
  const store = useGameStore.getState();
  if (!isAllowedToControlMode()) {
    store.showToast('Only the room host can start mini-games', 'warning');
    return;
  }

  const items = buildScavengerItems(data);
  const startTimeMs = Date.now();

  applyScavengerHuntStart(items, startTimeMs);

  if (store.multiplayer.status === 'connected') {
    multiplayerRig.adapter.sendGameEvent({
      type: 'scavenger-start',
      items,
      startTimeMs,
    });
  }
}

export function applyScavengerHuntStart(
  items: ScavengerItem[],
  startTimeMs: number
) {
  const store = useGameStore.getState();
  store.resetBikeRace();
  store.resetHideAndSeek();
  playerRigState.frozen = false;
  store.setActiveMiniGame('scavenger-hunt');
  store.setLobbyOpen(false);
  store.setMapOpen(false);

  store.setScavengerHuntState({
    phase: 'active',
    items,
    startTimeMs,
    elapsedMs: 0,
  });

  store.showToast(
    `Scavenger Hunt started! Find all ${items.length} golden items!`,
    'info'
  );
}
