import type { AtlasKey } from '../../assets/next/types';
import nature from '../../assets/next/atlases/nature.json?url';
import naturePng from '../../assets/next/atlases/nature.png?url';
import terrain from '../../assets/next/atlases/terrain.json?url';
import terrainPng from '../../assets/next/atlases/terrain.png?url';
import buildings from '../../assets/next/atlases/buildings.json?url';
import buildingsPng from '../../assets/next/atlases/buildings.png?url';

/** Bundler URLs of the generated atlases (assets/next, built by tools/asset-pipeline). */
export const ATLAS_URLS: Readonly<Record<AtlasKey, { image: string; data: string }>> = {
  terrain: { image: terrainPng, data: terrain },
  nature: { image: naturePng, data: nature },
  buildings: { image: buildingsPng, data: buildings },
};
