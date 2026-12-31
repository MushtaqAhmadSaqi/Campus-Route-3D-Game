# Campus Data Directory

This folder holds static configuration constants, TypeScript OSM types, and the locally cached OpenStreetMap dataset for COMSATS University Islamabad (`33.6518° N, 73.1566° E`, radius ~`650m`).

- **`campusConfig.ts`**: Origin coordinates, player physics parameters, and Time-of-Day lighting presets.
- **`osmTypes.ts`**: Type definitions for the cached OSM JSON schema.
- **`comsats-osm.json`**: Cached outdoor + indoor OSM geometry fetched via Overpass API. Regenerate with:
  ```bash
  npm run fetch:osm
  ```
