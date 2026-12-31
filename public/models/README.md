# 3D Models Directory

Place runtime `.glb` assets in this directory so Vite serves them statically under `/models/<name>.glb`.

## Planned Assets

- **`player.glb`** (Phase 2): Custom rigged 3D player avatar loaded via `useGLTF` and animated with `THREE.AnimationMixer`.
  - **Scale**: `1 unit = 1 meter` (~`1.7m–1.8m` tall).
  - **Orientation**: Y-up, facing `+Z` (or adjusted via rotation wrapper in `PlayerController.tsx`).
  - **Origin**: Feet resting at `y = 0`.
  - **Expected animation clips**: `Idle`, `Walk`, `Run`, `Jump` (case-insensitive matching will be supported).
- **`bike.glb`** (Phase 3): Campus bicycle model for bike riding mode (`E` mount/dismount, `R` summon).
