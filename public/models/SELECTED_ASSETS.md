# `public/models/` Asset Audit & Selection Report

All 13 `.glb` files inside `public/models/` are self-contained binary glTF 2.0 files (zero external `.bin` or texture file references). The old low-poly cone/sphere tree meshes inside `comsats_campus.glb` remain stripped at runtime and replaced with real instanced GLB assets in `src/world/CampusProps.tsx`.

---

## Core Asset (Kept Intact)

| File | Size | Triangles | Notes |
| --- | ---: | ---: | --- |
| `comsats_campus.glb` | 6.21 MB | 96,238 | Core real OSM campus buildings, sloped SRTM terrain, roads, curbs, footpaths, sports courts, Mosque domes, Gate 1 sign, 56 LED streetlamps, and wooden benches. |

---

## Selected & Integrated Assets (`7.8 MB` total across 7 GLBs)

Loaded once via `useGLTF`, pivot-normalized via `Box3` (`minY = 0`, centered XZ), converted to crisp `alphaTest` + `DoubleSide` + `customDepthMaterial` speckled shadows where applicable, and rendered with `THREE.InstancedMesh` (plus 4-quadrant frustum culling on heavy trees):

| File | Size | Tris | Variants Used | Where Used |
| --- | ---: | ---: | --- | --- |
| `Palm Tree by Quaternius - nr1B5DbICA.glb` | 69.5 KB | 1,232 | `PalmTree_2` | 8 palms on the Main Roundabout island, Gate 1 entrance boulevard median & verges, outer roundabout plaza ring, and OSM `date_palms` / entrance positions |
| `Birch Trees.glb` | 4.00 MB | 27,158 (pack) | `BirchTree_4` (3,562t), `BirchTree_5` (4,520t), `BirchTree_1` (4,598t) | Primary broadleaf/courtyard trees across real OSM tree coordinates (autumn yellow leaf texture re-tinted to lush green luminance + olive/emerald/sunlit-green instance tinting) |
| `Pine by Quaternius - Zt62gceKXZ.glb` | 2.12 MB | 3,648 | `Pine_2` | Margalla Chir Pines at OSM `leaf_type: needleleaved` coordinates and campus perimeter lawns |
| `Bushes.glb` | 462 KB | 1,298 | `Bush` (400t), `Bush_Flowers` (478t), `Plant_1` (420t) | Walkway edges, building corners, retaining walls, and palm base landscaping |
| `Bush with Flowers by Quaternius - U1ymDy8tbY.glb` | 791 KB | 1,368 | `Bush_Common_Flowers` | Purple/lavender blooming bushes ringing the COMSATS Roundabout Monument base and Gate 1 entrance planters |
| `Flowers.glb` | 364 KB | 1,360 (pack) | `Flower_2_Clump`, `Flower_3_Clump`, `Flower_4_Clump` (136t each) | Roundabout flowerbed ring and subtle garden/mosque border accents |
| `Roof Exit.glb` | 19.1 KB | 216 | `RoofExit` | Rooftop stairwell bulkheads placed neatly on major flat academic block roofs from `campus_metadata.json` |

---

## Unused Assets (`6.27 MB` — NOT loaded at runtime)

**No files have been deleted yet.** Please review and confirm if you would like any or all of these removed from `public/models/` to shrink Vercel repository/deployment size:

| File | Size | Triangles | Reason Unused |
| --- | ---: | ---: | --- |
| `house interiors by Gabriele Romagnoli - 9UGOIbCy8C.glb` | 4.15 MB | 55,581 | Heavy residential house interior pack (414 untextured meshes); not suited for university lecture halls/labs and bloats bundle size. |
| `Animated Woman.glb` | 1.32 MB | 1,908 | Rigged character with 10 animations (`Idle`, `Walking`, `Running`, `Jump`, `Sitting`). Excluded from static foliage/props; can optionally be wired into female NPCs (`Ayesha` / `Zainab`) later if desired. |
| `Grass.glb` | 750 KB | 574 | Excluded to keep load lean and avoid grass-blade GPU overdraw; bright sunlit meadow lawn PBR + real instanced bushes/flowers look cleaner at 50–60 FPS. |
| `Bush by Jarlan Perez - d6STyhH76Qe.glb` | 29.2 KB | 368 | Untextured flat-color blob superseded by Quaternius alpha-textured `Bushes.glb`. |
| `Street Straight by Quaternius - UA4axT3nIQ.glb` | 18.0 KB | 228 | Stylized flat street tile; redundant with real sloped OSM asphalt roads and alternating black-and-white curbs in `comsats_campus.glb`. |

---

## Notes
- Optional assets not present in `public/models/`: no rock/boulder GLBs, bench GLBs, or lamp GLBs were found (`comsats_campus.glb` already contains 56 streetlamps and wooden benches).
- All model URLs with spaces are loaded using `encodeURI('/models/...')` to prevent 404s on Vercel and local dev servers.
