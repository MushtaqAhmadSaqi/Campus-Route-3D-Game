import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OSM_PATH = path.resolve(__dirname, '../src/data/comsats-osm.json');
const OUTPUT_IMAGE = path.resolve(__dirname, '../public/textures/comsats-satellite.jpg');
const OUTPUT_BOUNDS = path.resolve(__dirname, '../src/data/campusBounds.json');

const ZOOM = 18;
const TILE_SIZE = 256;
const MARGIN_DEG = 0.00035; // ~35m buffer outside campus polygon
const CONCURRENCY = 6;
const RETRIES = 3;

const TILE_URL = (z, y, x) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

function lonToTileX(lon, z) {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

function latToTileY(lat, z) {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z);
}

function tileXToLon(x, z) {
  return (x / 2 ** z) * 360 - 180;
}

function tileYToLat(y, z) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

async function downloadTile(z, y, x, outPath) {
  const url = TILE_URL(z, y, x);
  let lastErr;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'CampusRoute3DGame/0.2 (COMSATS-Islamabad)',
        },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 500) throw new Error(`Tile too small (${buf.length} bytes)`);
      await fs.writeFile(outPath, buf);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < RETRIES) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }
  throw new Error(`Failed tile ${z}/${y}/${x}: ${lastErr?.message}`);
}

async function main() {
  const raw = JSON.parse(await fs.readFile(OSM_PATH, 'utf8'));
  const boundary = raw.campusBoundary;
  if (!Array.isArray(boundary) || boundary.length < 3) {
    throw new Error('comsats-osm.json is missing campusBoundary. Run `npm run fetch:osm` first.');
  }

  const centerLat = raw.meta.center.lat;
  const centerLon = raw.meta.center.lon;
  const cosLat = Math.cos((centerLat * Math.PI) / 180);
  const toMeters = (lat, lon) => [
    (lon - centerLon) * 111320 * cosLat,
    -(lat - centerLat) * 110574,
  ];

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const [lat, lon] of boundary) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }

  const xMin = lonToTileX(minLon - MARGIN_DEG, ZOOM);
  const xMax = lonToTileX(maxLon + MARGIN_DEG, ZOOM);
  const yMin = latToTileY(maxLat + MARGIN_DEG, ZOOM);
  const yMax = latToTileY(minLat - MARGIN_DEG, ZOOM);
  const cols = xMax - xMin + 1;
  const rows = yMax - yMin + 1;
  const width = cols * TILE_SIZE;
  const height = rows * TILE_SIZE;

  console.log(`Downloading ${cols}×${rows} = ${cols * rows} Esri World Imagery zoom-${ZOOM} tiles (${width}×${height} px)...`);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'comsats-sat-'));
  try {
    const tasks = [];
    for (let y = yMin; y <= yMax; y++) {
      for (let x = xMin; x <= xMax; x++) {
        tasks.push({ x, y, file: path.join(tmpDir, `${x}_${y}.jpg`) });
      }
    }

    let cursor = 0;
    const workers = Array.from({ length: Math.min(CONCURRENCY, tasks.length) }, async () => {
      while (cursor < tasks.length) {
        const idx = cursor++;
        const t = tasks[idx];
        await downloadTile(ZOOM, t.y, t.x, t.file);
      }
    });
    await Promise.all(workers);

    await fs.mkdir(path.dirname(OUTPUT_IMAGE), { recursive: true });

    // Stitch tiles losslessly with Python Pillow and export optimized JPEG
    const pyScript = `
import os, sys
from PIL import Image
tmp_dir, out_path = sys.argv[1], sys.argv[2]
x_min, x_max, y_min, y_max, tile = map(int, sys.argv[3:8])
cols = x_max - x_min + 1
rows = y_max - y_min + 1
mosaic = Image.new("RGB", (cols * tile, rows * tile))
for y in range(y_min, y_max + 1):
    for x in range(x_min, x_max + 1):
        fp = os.path.join(tmp_dir, f"{x}_{y}.jpg")
        with Image.open(fp) as im:
            mosaic.paste(im.convert("RGB"), ((x - x_min) * tile, (y - y_min) * tile))
mosaic.save(out_path, format="JPEG", quality=88, optimize=True, progressive=True)
print(f"Saved {mosaic.size[0]}x{mosaic.size[1]} ({os.path.getsize(out_path)} bytes)")
`;
    const { stdout } = await execFileAsync('python3', [
      '-c',
      pyScript,
      tmpDir,
      OUTPUT_IMAGE,
      String(xMin),
      String(xMax),
      String(yMin),
      String(yMax),
      String(TILE_SIZE),
    ]);
    console.log(stdout.trim());

    const west = tileXToLon(xMin, ZOOM);
    const east = tileXToLon(xMax + 1, ZOOM);
    const north = tileYToLat(yMin, ZOOM);
    const south = tileYToLat(yMax + 1, ZOOM);

    const [minX, minZ] = toMeters(north, west);
    const [maxX, maxZ] = toMeters(south, east);

    const boundsMeta = {
      source: 'Esri World Imagery',
      zoom: ZOOM,
      width,
      height,
      tileRange: { xMin, xMax, yMin, yMax, cols, rows },
      bounds: { north, south, west, east },
      worldBounds: { minX, maxX, minZ, maxZ },
    };

    await fs.mkdir(path.dirname(OUTPUT_BOUNDS), { recursive: true });
    await fs.writeFile(OUTPUT_BOUNDS, JSON.stringify(boundsMeta, null, 2), 'utf8');
    console.log('Saved bounds metadata to:', OUTPUT_BOUNDS);
    console.log('World bounds (m):', boundsMeta.worldBounds);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Satellite fetch failed:', err);
  process.exit(1);
});
