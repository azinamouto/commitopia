export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;
export const HALF_TILE_W = TILE_WIDTH / 2;
export const HALF_TILE_H = TILE_HEIGHT / 2;

export interface Point2D {
  x: number;
  y: number;
}

export interface GridCoord {
  x: number;
  y: number;
}

/**
 * Converts isometric grid coordinates (gx, gy) into world pixel coordinates
 * representing the center-top anchor of the diamond tile.
 */
export function gridToIso(gx: number, gy: number, originX = 0, originY = 0): Point2D {
  return {
    x: originX + (gx - gy) * HALF_TILE_W,
    y: originY + (gx + gy) * HALF_TILE_H,
  };
}

/**
 * Inverse projection from world pixel coordinates to continuous grid coordinates.
 */
export function isoToGridFloat(px: number, py: number, originX = 0, originY = 0): Point2D {
  const dx = px - originX;
  const dy = py - originY;
  return {
    x: (dx / HALF_TILE_W + dy / HALF_TILE_H) / 2,
    y: (dy / HALF_TILE_H - dx / HALF_TILE_W) / 2,
  };
}

/**
 * Converts world pixel coordinates to integer tile coordinates.
 */
export function isoToGrid(px: number, py: number, originX = 0, originY = 0): GridCoord {
  const g = isoToGridFloat(px, py, originX, originY);
  return {
    x: Math.floor(g.x),
    y: Math.floor(g.y),
  };
}

/**
 * Painter's algorithm sort depth for isometric rendering.
 * Larger values render in front of smaller values.
 */
export function getIsoDepth(gx: number, gy: number, footprintW = 1, footprintH = 1): number {
  return (gx + footprintW - 1) + (gy + footprintH - 1);
}

/**
 * Returns the unlocked square sub-region bounds centered inside the full map.
 */
export function getUnlockedBounds(
  gridSize: number,
  unlockedGridSize: number,
): { minX: number; maxX: number; minY: number; maxY: number } {
  const clamped = Math.max(4, Math.min(gridSize, unlockedGridSize));
  const margin = Math.floor((gridSize - clamped) / 2);
  return {
    minX: margin,
    minY: margin,
    maxX: margin + clamped - 1,
    maxY: margin + clamped - 1,
  };
}

export function isTileInUnlockedBounds(
  x: number,
  y: number,
  gridSize: number,
  unlockedGridSize: number,
): boolean {
  const b = getUnlockedBounds(gridSize, unlockedGridSize);
  return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
}
