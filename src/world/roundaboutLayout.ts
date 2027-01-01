import { sampleGroundHeight } from './terrainHeight';

export const ROUNDABOUT_CX = 48.42;
export const ROUNDABOUT_CZ = -210.48;
export const ROUNDABOUT_ISLAND_RADIUS = 11.15;

export interface RoundaboutElevation {
  centerY: number;
  minRimY: number;
  maxRimY: number;
  terraceY: number;
  skirtBottomY: number;
  skirtHeight: number;
}

/**
 * Samples the real SRTM sloped terrain around the COMSATS Main Roundabout
 * perimeter so the retaining skirt, B&W curbs, monument terrace, palms, and
 * flowerbed bushes all sit flush with zero floating edges.
 */
export function computeRoundaboutElevation(): RoundaboutElevation {
  const centerY = sampleGroundHeight(ROUNDABOUT_CX, ROUNDABOUT_CZ, -2.39);
  let minRimY = Infinity;
  let maxRimY = -Infinity;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const y = sampleGroundHeight(
      ROUNDABOUT_CX + Math.cos(a) * ROUNDABOUT_ISLAND_RADIUS,
      ROUNDABOUT_CZ + Math.sin(a) * ROUNDABOUT_ISLAND_RADIUS,
      centerY
    );
    if (y < minRimY) minRimY = y;
    if (y > maxRimY) maxRimY = y;
  }
  const terraceY = Math.max(centerY + 0.72, maxRimY + 0.16);
  const skirtBottomY = minRimY - 1.9;
  const skirtHeight = terraceY - skirtBottomY;
  return { centerY, minRimY, maxRimY, terraceY, skirtBottomY, skirtHeight };
}
