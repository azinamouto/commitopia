import type {
  BuildingDefinition,
  CityState,
  CityTile,
  PlacedBuilding,
} from '../contracts';
import { BUILDING_DEFINITIONS } from './definitions';
import { isTileInUnlockedBounds } from './iso';

export interface PlacementCheck {
  valid: boolean;
  code?:
    | 'INVALID_TILE'
    | 'LOCKED_TERRITORY'
    | 'INVALID_TERRAIN'
    | 'OCCUPIED';
  message?: string;
}

export function getTileAt(state: CityState, x: number, y: number): CityTile | undefined {
  if (x < 0 || y < 0 || x >= state.gridSize || y >= state.gridSize) return undefined;
  return state.tiles[y * state.gridSize + x];
}

export function getOccupiedTiles(
  buildings: PlacedBuilding[],
  ignoreBuildingId?: string,
): Set<string> {
  const occupied = new Set<string>();
  for (const b of buildings) {
    if (ignoreBuildingId && b.id === ignoreBuildingId) continue;
    const def = BUILDING_DEFINITIONS[b.definitionId];
    for (let dx = 0; dx < def.footprint.width; dx++) {
      for (let dy = 0; dy < def.footprint.height; dy++) {
        occupied.add(`${b.x + dx},${b.y + dy}`);
      }
    }
  }
  return occupied;
}

export function validateFootprintPlacement(
  state: CityState,
  def: BuildingDefinition,
  x: number,
  y: number,
  ignoreBuildingId?: string,
): PlacementCheck {
  const occupied = getOccupiedTiles(state.buildings, ignoreBuildingId);

  for (let dx = 0; dx < def.footprint.width; dx++) {
    for (let dy = 0; dy < def.footprint.height; dy++) {
      const tx = x + dx;
      const ty = y + dy;
      const tile = getTileAt(state, tx, ty);
      if (!tile) {
        return { valid: false, code: 'INVALID_TILE', message: 'Outside map boundaries.' };
      }
      if (!isTileInUnlockedBounds(tx, ty, state.gridSize, state.unlockedGridSize)) {
        return {
          valid: false,
          code: 'LOCKED_TERRITORY',
          message: 'Expand town territory to build here.',
        };
      }
      if (occupied.has(`${tx},${ty}`)) {
        return {
          valid: false,
          code: 'OCCUPIED',
          message: 'Another structure occupies this space.',
        };
      }
      if (!def.allowedTerrain.includes(tile.terrain)) {
        const expected =
          def.id === 'bridge' ? 'river water tiles' : 'land tiles';
        return {
          valid: false,
          code: 'INVALID_TERRAIN',
          message: `${def.name} can only be placed on ${expected}.`,
        };
      }
    }
  }

  return { valid: true };
}

export function getBuildingAtTile(
  state: CityState,
  x: number,
  y: number,
): PlacedBuilding | undefined {
  for (let i = state.buildings.length - 1; i >= 0; i--) {
    const b = state.buildings[i];
    const def = BUILDING_DEFINITIONS[b.definitionId];
    if (
      x >= b.x &&
      x < b.x + def.footprint.width &&
      y >= b.y &&
      y < b.y + def.footprint.height
    ) {
      return b;
    }
  }
  return undefined;
}

export function getPathTileCoords(state: CityState): Set<string> {
  const paths = new Set<string>();
  for (const b of state.buildings) {
    const def = BUILDING_DEFINITIONS[b.definitionId];
    if (def.isPath && b.status === 'active') {
      paths.add(`${b.x},${b.y}`);
    }
    if (b.definitionId === 'town_hall') {
      // Allow citizens to stroll onto the front apron of Town Hall
      paths.add(`${b.x},${b.y + 2}`);
      paths.add(`${b.x + 1},${b.y + 2}`);
    }
  }
  return paths;
}
