# Architecture — COMSATS University Islamabad 3D Web Game

A 3D interactive web game of **COMSATS University Islamabad** (Park Road, `33.6518° N, 73.1566° E`), inspired by `campus.mohdabd.dev`.

## Roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| **Phase 0** | Vite + React 19 + TypeScript + R3F v9 + Rapier v2 + Zustand + Tailwind v4 scaffold, modular folders, docs, physics sandbox contracts | Complete (folded into Phase 1) |
| **Phase 1** | Live Overpass OSM fetch (`src/data/comsats-osm.json`), 3D outdoor campus (buildings, roads, lawns, instanced trees/benches/water coolers, landmark labels), hybrid walkable interiors (interval-sweep OSM indoor buildings with doorways/stairs/elevators + `E` doorway portals for other buildings), spring-arm camera collision, indoor lighting adaptation | Complete |
| **Phase 2** | Articulated low-poly humanoid fallback + zero-404 auto-loaded rigged `public/models/player.glb` (`THREE.AnimationMixer` via `useAnimations` with scored fuzzy matching and `0.2s` crossfades), refined 1st/3rd-person spring-arm camera (5-ray wall/doorway/roof collision, `2m–9m` zoom, teleport snapping), slope-aware stair feel, aligned Zustand store | Complete |
| **Phase 3** | Bike riding mode (`R` summon, `E` mount/dismount, arcade physics, lean/wheel spin, optional `bike.glb`), smooth Time-of-Day lighting (`T`) with Dusk instanced windows & streetlamps, interactive 2D Canvas campus map with A* shortest-path routing (`M`) and 3D ground ribbon/chevron/beacon guide | Complete |
| **Phase 4** | $0 serverless WebRTC multiplayer via Trystero (room codes, `?room=` invite links, synced players/bikes, earliest-peer host election + migration, opt-in `PositionalAudio` voice chat behind swappable `INetworkAdapter`), host-controlled Bike Grand Prix (10 OSM checkpoints) & Campus Hide & Seek (solo practice bots + MP auto-tag), procedural Web Audio SFX | Complete |
| **Phase 5** | Cached procedural Canvas textures (brick/window facades with Dusk glow, lane-marked asphalt, paved walkways, grass, parapet rims), custom `.glb` landmark registry, mobile touch controls (thumbstick, drag-look, action buttons), Campus Scavenger Hunt (4th mini-game with 10 outdoor/indoor collectibles & sonar ping), 4 friendly NPCs with A* route dialogue, Settings modal (graphics quality, sensitivity, audio mute, touch mode, respawn) | Complete |

## World Coordinate System

- **Right-handed Y-up**, metric scale: `1 unit = 1 meter`.
- **Origin `(0, 0, 0)`** anchored at COMSATS Islamabad (`lat: 33.6518, lon: 73.1566`).
- **`+X`** points East, **`-Z`** points North, **`+Y`** points Up.
- Projection helper: `latLonToWorldMeters(lat, lon)` in `src/world/osmProjection.ts`.
- Default indoor floor height: `3.0m` per level (`level 0` at `y = 0`).
- Portal interior pocket: isolated at `y = -80m` so the outdoor campus remains mounted with zero reload jank.

## Performance Contract (Refs vs. Zustand)

- **`src/player/playerRigState.ts` (Mutable Ref)**: Holds 60fps per-frame transforms (`position`, `yaw`, `pitch`, `facingYaw`, `horizontalSpeed`, `verticalVelocity`, `isGrounded`, `isMoving`, `isSprinting`, `animationState`, `hasCustomAvatar`, `cameraSnapNeeded`, `rigidBody`, `pendingTeleport`, `touchInput`, `pendingInteract`). Read and written inside `useFrame` with **zero React re-renders**.
- **`src/stores/useGameStore.ts` (Zustand)**: Holds **discrete** and throttled state (`cameraMode`, `timeOfDay`, `activeInterior`, `isIndoors`, `currentIndoorLabel`, `bikeState`, `hudVisible`, `labelsVisible`, `mapOpen`, `settingsOpen`, `activeNpcId`, `graphicsQuality`, `mouseSensitivity`, `touchControlsMode`, `isPointerLocked`, `portalFadeOpacity`, `nearbyInteraction`, `multiplayer`, `activeMiniGame`, `scavengerHunt`, `playerAnimState`, `playerPosition`, `playerYaw`, `hasCustomAvatar`).
- Repeated outdoor props (trees, benches, water coolers) and indoor furniture use `THREE.InstancedMesh` to keep draw calls minimal.

## Directory & File Responsibilities

```text
Campus-Route-3D-Game/
├── ARCHITECTURE.md                  # Cross-phase roadmap, coordinate & performance contracts
├── scripts/
│   └── fetchCampusOSM.mjs           # Overpass API fetcher -> src/data/comsats-osm.json
├── public/
│   └── models/
│       └── README.md                # Placement & export specs for player.glb / bike.glb / landmarks
└── src/
    ├── App.tsx                      # R3F <Canvas shadows>, <Physics>, world/player composition, <HUD />
    ├── vite-env.d.ts                # Vite client & virtual:campus-models module declarations
    ├── index.css                    # Tailwind v4 import + full-viewport no-scroll canvas styles
    ├── data/
    │   ├── README.md                # Documentation for cached OSM dataset
    │   ├── campusConfig.ts          # GPS origin, player physics constants, Time-of-Day & quality presets
    │   ├── campusNpcs.ts            # Friendly campus NPC positions, tips & A* route suggestions
    │   ├── customLandmarks.ts       # Optional custom .glb landmark drop-in registry
    │   ├── osmTypes.ts              # TypeScript schema for comsats-osm.json
    │   └── comsats-osm.json         # Cached real COMSATS Islamabad OSM outdoor + indoor data
    ├── stores/
    │   └── useGameStore.ts          # Global Zustand store (camera, player, time, interiors, bike, UI, MP, settings)
    ├── world/
    │   ├── osmProjection.ts         # lat/lon -> (x, z) meters, polygon & height helpers
    │   ├── indoorGeometry.ts        # Interval-sweep hollow walls, slabs, stair ramps, furniture planner
    │   ├── ProceduralTextures.ts    # Cached Canvas2D PBR/emissive textures (facades, roofs, asphalt, tiles, grass)
    │   ├── CampusWorld.tsx          # Orchestrates ground, buildings, OSM interiors, props, NPCs, indoor detection
    │   ├── CampusGround.tsx         # Fixed ground collider, textured lawns/pitches/parking, road/footway ribbons
    │   ├── OutdoorBuildings.tsx     # Textured extruded buildings, parapet rims, trimesh colliders & portal pads
    │   ├── CustomLandmarks.tsx      # Auto-mounted custom .glb landmarks from AVAILABLE_MODEL_FILES
    │   ├── OsmIndoorBuilder.tsx     # Seamless walk-in OSM indoor-mapped buildings, stairs, elevators, roof colliders
    │   ├── InstancedProps.tsx       # Quality-scaled InstancedMesh trees, benches, water coolers
    │   ├── CampusNPCs.tsx           # 4 stylized idle campus NPCs near major landmarks
    │   ├── LandmarkLabels.tsx       # Toggleable floating 3D landmark labels (L)
    │   ├── LightingSystem.tsx       # Smooth Sky, quality-scaled sun shadows, ToD (T), indoor lighting adaptation
    │   ├── DuskAmbience.tsx         # Lightweight instanced glowing building windows & campus streetlamps
    │   ├── BikeModel.tsx            # Procedural campus bicycle + optional zero-404 bike.glb upgrade
    │   ├── BikeController.tsx       # Bike summon (R), mount/dismount (E), arcade physics & wheel spin
    │   ├── Pathfinding.ts           # OSM road graph (8m endpoint stitch) + binary-heap A* router & POIs
    │   ├── NavRoute3D.tsx           # 3D ground ribbon, animated chevrons, destination beacon & arrival toast
    │   ├── InteriorManager.tsx      # Closest-interactable [E] prompts for bike, portals, elevators & NPCs
    │   └── PortalInteriorScene.tsx  # Furnished pocket interiors (CS lab, lecture hall, library, cafe, mosque)
    ├── audio/
    │   └── SoundEngine.ts           # Procedural Web Audio API SFX (beeps, chimes, ping, tag, fanfare)
    ├── player/
    │   ├── playerRigState.ts        # Shared 60fps mutable rig state (player, bike, lighting, frozen, touchInput)
    │   ├── StylizedAvatarMesh.tsx   # Reusable articulated humanoid mesh with customizable accent color
    │   ├── PlayerAvatar.tsx         # Local avatar (StylizedAvatarMesh fallback + safe GLTF AnimationMixer)
    │   ├── PlayerController.tsx     # Rapier capsule rigid body, slope-aware movement, touch blending, shortcuts
    │   └── CameraRig.tsx            # Pointer Lock, drag-look, 1st/3rd-person, 5-ray spring-arm wall/ceiling collision
    ├── games/
    │   ├── raceCourse.ts            # OSM road checkpoint generator, Hide & Seek bots & Scavenger Hunt items
    │   ├── gameActions.ts           # Host-synced mode switcher & mini-game start/skip actions
    │   ├── BikeGrandPrix.tsx        # 3-2-1 countdown, glowing checkpoint gates, arrow, leaderboard
    │   ├── HideAndSeek.tsx          # 30s hide countdown, 3m seek timer, 2.5m auto-tag & solo bots
    │   ├── ScavengerHunt.tsx        # 10 glowing outdoor/indoor collectibles, sonar ping & MP sync
    │   └── MiniGameHUD.tsx          # Countdown, timers, blindfold screen, leaderboards & scoreboards
    ├── ui/
    │   ├── HUD.tsx                  # Campus badge, status, speedometer, route, MP/Mic/SFX/Settings, toast
    │   ├── CampusMap.tsx            # Full-screen interactive 2D Canvas map + searchable A* route sidebar (M)
    │   ├── MultiplayerLobby.tsx     # Room code create/join, invite links, avatar picker, game switcher (P)
    │   ├── MobileControls.tsx       # Virtual thumbstick, touch-drag look & floating action buttons
    │   ├── NpcDialogueModal.tsx     # Campus NPC tip dialogue + one-click A* waypoint route
    │   ├── SettingsModal.tsx        # Graphics quality, audio mute, look sensitivity, touch mode & respawn
    │   └── ControlsHint.tsx         # Compact keycap legend (hidden on mobile widths)
    └── multiplayer/
        ├── NetworkAdapter.ts        # Swappable INetworkAdapter contract (Trystero / future Supabase)
        ├── MultiplayerAdapter.ts    # Legacy type re-export wrapper
        ├── TrysteroAdapter.ts       # $0 serverless WebRTC P2P adapter powered by Trystero
        ├── multiplayerRig.ts        # Singleton peer state, earliest-peer host election & migration
        ├── RemotePlayers.tsx        # Smoothly interpolated remote avatars/bikes + PositionalAudio
        ├── VoiceChat.tsx            # Opt-in camera AudioListener + WebRTC mic stream manager (N)
        └── MultiplayerManager.tsx   # URL ?room= auto-join & ~16.7 Hz local state broadcaster
```
