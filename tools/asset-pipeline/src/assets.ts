import type { Sprite } from './sprite.ts';

export type AtlasId = 'terrain' | 'nature' | 'buildings';
export type AssetLayer = 'ground' | 'ground-overlay' | 'object' | 'shadow';
export type AssetCategory = 'terrain' | 'transition' | 'infrastructure' | 'vegetation' | 'prop' | 'building';

export interface Asset {
  /** Unique frame key. Building keys keep the existing `bld_<id>_lv<n>` convention. */
  name: string;
  atlas: AtlasId;
  category: AssetCategory;
  layer: AssetLayer;
  spr: Sprite;
  /** South vertex of the footprint diamond in sprite pixels (may sit on the bottom edge). */
  anchor: { x: number; y: number };
  footprint: { w: number; h: number };
  /** Provenance group id from provenance.ts. */
  group: string;
  meta?: Record<string, string | number | boolean>;
}

export const groundAnchor = { x: 32, y: 32 } as const;
