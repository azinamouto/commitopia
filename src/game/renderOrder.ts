/**
 * Painter's-algorithm depths for the isometric scene (DT-103). Pure so the ordering is unit tested.
 * Bands never interleave: ground < roads/bridges < objects (decor, buildings, citizens) < overlays.
 * Within the object band depth follows the footprint's front (south) corner, d = (x + w - 1) + (y + h - 1).
 */
export const GROUND_BAND = 0;
export const ROAD_BAND = 100;
export const OBJECT_BAND = 1000;
export const OVERLAY_BAND = 5000;

export const groundDepth = (gx: number, gy: number): number => GROUND_BAND + gx + gy;

/** Flat road and bridge decks sit above ground and below every upright object. */
export const roadDepth = (gx: number, gy: number): number => ROAD_BAND + gx + gy;

export const decorDepth = (gx: number, gy: number): number => OBJECT_BAND + (gx + gy) * 10 + 2;

export function buildingDepth(gx: number, gy: number, footprintW: number, footprintH: number): number {
  return OBJECT_BAND + (gx + footprintW - 1 + gy + footprintH - 1) * 10 + 5;
}

/** `cx`, `cy` are continuous tile coordinates of the citizen's feet (tile origin + progress). */
export const citizenDepth = (cx: number, cy: number): number => OBJECT_BAND + (cx + cy) * 10 + 6;

/** Ground overlays (shore, bank, blend) draw just above their own ground tile. */
export const groundOverlayDepth = (gx: number, gy: number): number => GROUND_BAND + gx + gy + 0.1;

/** Building shadows sit above roads and below every upright object. */
export const SHADOW_BAND = 500;
export const shadowDepth = (gx: number, gy: number, footprintW: number, footprintH: number): number =>
  SHADOW_BAND + (gx + footprintW - 1 + gy + footprintH - 1);
