import { HALF_TILE_H, HALF_TILE_W } from '../game-rules/iso';

/**
 * Pure camera math (DT-104). Phaser projects world -> screen as (world - mid) * zoom + size / 2,
 * where `mid` is the world point at the viewport center; every helper here uses that convention.
 */
export const ZOOM_MIN = 0.72;
export const ZOOM_MAX = 2.2;

export interface Viewport {
  width: number;
  height: number;
}

export interface WorldPoint {
  x: number;
  y: number;
}

export const clampZoom = (z: number): number => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

export function worldAtScreen(mid: WorldPoint, zoom: number, view: Viewport, sx: number, sy: number): WorldPoint {
  return { x: mid.x + (sx - view.width / 2) / zoom, y: mid.y + (sy - view.height / 2) / zoom };
}

/** New mid so the world point currently under screen (sx, sy) stays under it after changing zoom. */
export function midForZoomAt(
  mid: WorldPoint,
  zoom: number,
  nextZoom: number,
  view: Viewport,
  sx: number,
  sy: number,
): WorldPoint {
  const anchor = worldAtScreen(mid, zoom, view, sx, sy);
  return { x: anchor.x - (sx - view.width / 2) / nextZoom, y: anchor.y - (sy - view.height / 2) / nextZoom };
}

export interface MapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** World-space bounding box of the whole island diamond, grown by `pad` px so edge tiles can reach screen center. */
export function getMapBounds(gridSize: number, originX: number, originY: number, pad = 96): MapBounds {
  return {
    minX: originX - gridSize * HALF_TILE_W - pad,
    maxX: originX + gridSize * HALF_TILE_W + pad,
    minY: originY - pad,
    maxY: originY + gridSize * 2 * HALF_TILE_H + pad,
  };
}

/** Keeps the viewport center inside the map box, at any zoom or viewport size. */
export function clampMid(mid: WorldPoint, b: MapBounds): WorldPoint {
  return { x: Math.min(b.maxX, Math.max(b.minX, mid.x)), y: Math.min(b.maxY, Math.max(b.minY, mid.y)) };
}

export function pinchZoom(startZoom: number, startDistance: number, distance: number): number {
  return clampZoom(startZoom * (startDistance > 0 ? distance / startDistance : 1));
}
