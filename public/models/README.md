# 3D Models Directory

Place runtime `.glb` assets in this directory so Vite serves them statically under `/models/<name>.glb`.

## Custom Player Avatar (`player.glb`) — Phase 2

`src/player/PlayerAvatar.tsx` automatically detects `public/models/player.glb` at build and dev time via the `virtual:campus-models` Vite plugin:

- **When absent**: No HTTP request is made (zero `404` console errors on Vite preview or Vercel). The articulated low-poly humanoid student avatar is used automatically.
- **When added during `npm run dev`**: The dev server detects the file and reloads automatically.
- **When deploying**: Commit `public/models/player.glb` to the repository and push so Vercel includes it in the build.
- **Safety fallback**: If a corrupt or invalid file is present, a React ErrorBoundary + GLB magic-header check gracefully fall back to the procedural humanoid avatar.

### Export Specifications

| Property | Requirement |
| --- | --- |
| **File Path** | `public/models/player.glb` (binary glTF 2.0 `.glb` preferred) |
| **Target Height** | Auto-scaled to **`1.75m`** using the skeleton-updated `THREE.Box3` bounds (authoring near `1.7m–1.8m` gives the best proportions) |
| **Orientation** | Right-handed **Y-up**, facing **`+Z`** forward |
| **Origin / Pivot** | Centered on `X = 0, Z = 0`, feet resting at **`Y = 0`** (automatically aligned to the bottom of the Rapier capsule collider) |
| **Shadows** | `castShadow` and `receiveShadow` are enabled automatically on every mesh; `frustumCulled` is disabled on `SkinnedMesh`es |
| **File Size Limit** | **`< 5 MB`** max (recommended **`< 2 MB`** for fast mobile/web loads) |
| **Triangle Budget** | Recommended **`< 20,000` triangles** with compressed textures (`1024×1024` or smaller) |

### Supported Animation Clips

`GltfAvatar` binds clips using scored, case-insensitive fuzzy matching (compound names like `Jump_Idle` or `Falling_Idle` correctly bind to `jump` instead of `idle`):

| State | Match Keywords | Playback Mode | Notes |
| --- | --- | --- | --- |
| `idle` | `idle`, `stand`, `breath`, `wait` | `LoopRepeat` | Falls back to the first clip if no idle match exists |
| `walk` | `walk`, `walking`, `stroll`, `jog` | `LoopRepeat` | Playback `timeScale` scales dynamically with horizontal speed |
| `run` | `run`, `running`, `sprint`, `sprinting`, `fast` | `LoopRepeat` | Playback `timeScale` scales dynamically with sprint speed |
| `jump` | `jump`, `jumping`, `fall`, `falling`, `air`, `leap` | `LoopOnce` (`clampWhenFinished`) | Smooth `0.2s` crossfade in/out |
| `sit` | `sit`, `sitting`, `bike`, `ride`, `riding`, `cycle`, `drive` | `LoopRepeat` | Used in Phase 3 bicycle riding mode |

### Quick Blender / Mixamo Tips

1. **Mixamo**: Download each animation clip as *FBX Binary*, import into Blender, bake into NLA tracks named `Idle`, `Walk`, `Run`, `Jump`, and `Sit`, apply scale (`Ctrl+A → Scale`), face `+Z` (or export with Blender glTF `+Y Up` enabled), and export as **glTF Binary (`.glb`)** with *Animation → NLA Strips* enabled.
2. **Ready Player Me / Avaturn**: Download the `.glb`, verify height/orientation in Blender, attach humanoid animations, and save directly as `public/models/player.glb`.
3. **Optimization**: Before committing, consider compressing meshes/textures with `npx @gltf-transform/cli optimize input.glb public/models/player.glb`.

## Custom Campus Bicycle (`bike.glb`) — Phase 3

`src/world/BikeModel.tsx` automatically detects `public/models/bike.glb` at build and dev time via the `virtual:campus-models` Vite plugin:

- **When absent**: Zero network requests and zero `404` console errors. A procedural low-poly campus bicycle (frame, fork, handlebars, saddle, pedals, spokes, dusk LED headlight/taillight) is rendered automatically.
- **When present**: Validated via GLB magic header inside `BikeErrorBoundary` + `Suspense`, auto-scaled to **`1.05m`** height, bottom wheels aligned to `y = 0`, and shadows enabled on all meshes.
- **Orientation**: Right-handed **Y-up**, facing **`+Z`** forward, centered on `X = 0, Z = 0`.
- **File Size Limit**: Recommended **`< 3 MB`** (`< 15,000` triangles).

## Custom Campus Landmarks (Optional `.glb` — Phase 5)

Drop any `.glb` registered in `src/data/customLandmarks.ts` into `public/models/` to automatically mount and ground it in the campus (zero `404` requests when absent):

- `main_gate.glb` — COMSATS Main Gate
- `library.glb` — Junaid Zaidi Library
- `mosque_dome.glb` — COMSATS Mosque Dome
