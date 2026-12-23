export type AtlasKey = 'terrain' | 'nature' | 'buildings';
export type SpriteLayer = 'ground' | 'ground-overlay' | 'object' | 'shadow';
export type SpriteCategory = 'terrain' | 'transition' | 'infrastructure' | 'vegetation' | 'prop' | 'building';
export type EdgeName = 'NE' | 'SE' | 'SW' | 'NW';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * One atlas frame. `anchor` is the south vertex of the footprint diamond in untrimmed source pixels.
 * Place the anchor on gridToIso(gx + footprint.w, gy + footprint.h). `origin` is anchor / source size,
 * ready for Phaser setOrigin().
 */
export interface SpriteMeta {
  readonly key: string;
  readonly atlas: AtlasKey;
  readonly category: SpriteCategory;
  readonly layer: SpriteLayer;
  /** Rectangle inside the atlas image (trimmed). */
  readonly frame: Rect;
  /** Offset of the trimmed rectangle inside the untrimmed sprite. */
  readonly trim: Point;
  /** Untrimmed sprite size. */
  readonly source: { readonly w: number; readonly h: number };
  readonly anchor: Point;
  readonly origin: Point;
  readonly footprint: { readonly w: number; readonly h: number };
  /** Id in manifest.json `provenance`. */
  readonly provenance: string;
  readonly meta?: Readonly<Record<string, string | number | boolean>>;
}

export interface AtlasMeta {
  readonly key: AtlasKey;
  readonly image: string;
  readonly data: string;
  readonly width: number;
  readonly height: number;
  readonly frameCount: number;
}

export type TerrainKind = 'grass' | 'water' | 'sand' | 'stone';
export type BuildingKey =
  | 'town_hall' | 'cottage' | 'house' | 'apartment' | 'workshop' | 'studio'
  | 'research_lab' | 'tech_hq' | 'power_plant' | 'park' | 'library' | 'community_center';
