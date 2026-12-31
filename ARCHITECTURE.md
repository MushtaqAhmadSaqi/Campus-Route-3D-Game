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
| **Visual Overhaul** | Strict OSM `amenity=university` boundary clipping (77 vertices, 79 buildings, 0 outside), brick & wrought-iron campus perimeter wall, rolling Islamabad valley + Margalla Hills northern silhouette, real OSM Gate 1 Main Gate landmark & spawn, stitched Esri World Imagery zoom-18 satellite ground (`public/textures/comsats-satellite.jpg`), COMSATS sandstone/terracotta PBR suites, recessed reflective glass windows, rooftop HVAC/water tanks/solar arrays, Mosque dome & minarets, multi-layered Islamabad trees, zero-network `<Environment>` IBL + texel-snapped `2048px` `PCFSoftShadowMap`, satellite-backed 2D map | Complete |
| **3D GLB Integration** | Replaced flat procedural outdoor world with real-world `public/models/comsats_campus.glb` (22.44m SRTM sloped terrain, 82 buildings, Mosque, Main Gate, perimeter wall, 676 trees) split into Rapier trimesh colliders & non-collider visuals, exact `src/data/campus_metadata.json` Main Gate spawn (`yaw_rad`), calibrated equirectangular projection, `terrainHeight.ts` vertical raycaster snapping portals/NPCs/bike/lamps/routes/mini-games onto sloped terrain | Complete |

## World Coordinate System

- **Right-handed Y-up**, metric scale: `1 unit = 1 meter`.
- **Origin `(0, 0, 0)`** anchored at COMSATS campus boundary centroid (`lat: 33.6498708, lon: 73.1559487`, `mean ASL: 493.13m`).
- **`+X`** points East, **`-Z`** points North, **`+Y`** points Up (`-7.1m .. +15.8m` SRTM sloped terrain).
- Projection helper: `latLonToWorldMeters(lat, lon)` calibrated to `comsats_campus.glb` (`110915.408 m/°lat`, `92762.413 m/°lon`) in `src/world/osmProjection.ts`.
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
│   ├── fetchCampusOSM.mjs           # Overpass API fetcher + strict campus clipping + Gate 1 extraction
│   └── fetchSatelliteMap.mjs        # Esri World Imagery zoom-18 tile downloader & Pillow stitcher
├── public/
│   ├── textures/
│   │   └── comsats-satellite.jpg    # Stitched zoom-18 satellite mosaic (1280×2048 px)
│   └── models/
│       ├── comsats_campus.glb       # Real-world 3D COMSATS campus GLB (SRTM terrain, 82 buildings, 676 trees)
│       └── README.md                # Placement & export specs for player.glb / bike.glb / landmarks
└── src/
    ├── App.tsx                      # R3F <Canvas shadows>, ACES 1.05, Main Gate metadata spawn, <Physics>
    ├── vite-env.d.ts                # Vite client & virtual:campus-models module declarations
    ├── index.css                    # Tailwind v4 import + full-viewport no-scroll canvas styles
    ├── data/
    │   ├── README.md                # Documentation for cached OSM dataset
    │   ├── campusBounds.json        # Geographic bounds of comsats-satellite.jpg (projected dynamically)
    │   ├── campusConfig.ts          # Centroid origin, player/bike physics, Time-of-Day & quality presets
    │   ├── campusMetadata.ts        # Strongly typed wrapper around campus_metadata.json
    │   ├── campus_metadata.json     # Real Main Gate spawn/yaw/look_at, SRTM elevation & 82 building coords
    │   ├── campusNpcs.ts            # Friendly campus NPC positions synced to campus_metadata.json
    │   ├── customLandmarks.ts       # Optional custom .glb landmark drop-in registry
    │   ├── osmTypes.ts              # TypeScript schema for comsats-osm.json (incl. boundary & gates)
    │   └── comsats-osm.json         # Cached campus-only COMSATS Islamabad OSM road/polygon dataset
    ├── stores/
    │   └── useGameStore.ts          # Global Zustand store (camera, player, time, interiors, bike, UI, MP, settings)
    ├── world/
    │   ├── osmProjection.ts         # Calibrated lat/lon -> (x, z) meters, polygon & height helpers
    │   ├── terrainHeight.ts         # Raycaster elevation sampler targeting terrain_satellite + React ready hook
    │   ├── CampusGlbWorld.tsx       # Primary GLB world loader (trimesh colliders vs decorative visual split)
    │   ├── CampusPortals.tsx        # Doorway E portals for named buildings snapped to sloped terrain
    │   ├── SurroundingTerrain.tsx   # Rolling Islamabad valley below GLB skirt + northern Margalla Hills
    │   ├── CampusWorld.tsx          # Orchestrates GLB world, horizon, portals, NPCs, lamps, bike & mini-games
    │   ├── CustomLandmarks.tsx      # Auto-mounted custom .glb landmarks from AVAILABLE_MODEL_FILES
    │   ├── CampusNPCs.tsx           # 4 stylized idle campus NPCs snapped to sloped terrain
    │   ├── LandmarkLabels.tsx       # Toggleable matte landmark pills from campus_metadata.json (L)
    │   ├── LightingSystem.tsx       # Sky, procedural <Environment> IBL, Y-tracking 2048px soft shadows
    │   ├── DuskAmbience.tsx         # Lightweight architectural streetlamps snapped to sloped roads
    │   ├── BikeModel.tsx            # Procedural campus bicycle + optional zero-404 bike.glb upgrade
    │   ├── BikeController.tsx       # Sloped bike summon (R), mount/dismount (E), arcade physics & wheel spin
    │   ├── Pathfinding.ts           # OSM road graph + binary-heap A* router & metadata-synced POIs
    │   ├── NavRoute3D.tsx           # Slope-following teal route ribbon, chevrons, gold beacon & arrival toast
    │   ├── InteriorManager.tsx      # Closest-interactable [E] prompts for bike, portals, NPCs & sloped exits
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
    │   ├── CampusMap.tsx            # Satellite-backed 2D Canvas map cropped to campus + A* route sidebar (M)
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
