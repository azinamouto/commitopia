import type { BuildingStatus as DbStatus, Prisma } from '@prisma/client';
import type { BuildingDto, TileDto } from '../contracts';
import type { BuildingId, CityState, DecorType, PlacedBuilding, TerrainType } from '../shared/domain-types';
import { BUILDING_DEFINITIONS } from '../shared/game-rules';

export type CityRow = Prisma.CityGetPayload<{ include: { owner: true } }>;

export function fromDbBuilding(b: Prisma.PlacedBuildingGetPayload<object>, nowMs: number): PlacedBuilding {
  const endsAt = (b.buildEndsAt ?? b.buildStartedAt).getTime();
  // Lazy completion: a building past buildEndsAt counts as active for reads and rules, without a write.
  const status = b.status === 'CONSTRUCTING' && nowMs >= endsAt ? 'active' : (b.status.toLowerCase() as PlacedBuilding['status']);
  return {
    id: b.id,
    definitionId: b.definitionId as BuildingId,
    x: b.x,
    y: b.y,
    level: b.level,
    rotation: b.rotation as 0 | 1 | 2 | 3,
    status,
    buildStartedAt: b.buildStartedAt.getTime(),
    buildEndsAt: endsAt,
  };
}

export function toDbStatus(s: PlacedBuilding['status']): DbStatus {
  return s === 'active' ? 'ACTIVE' : 'CONSTRUCTING';
}

export function toBuildingDto(b: PlacedBuilding): BuildingDto {
  return {
    id: b.id,
    definitionId: b.definitionId,
    x: b.x,
    y: b.y,
    level: b.level,
    rotation: b.rotation,
    status: b.status,
    buildStartedAt: new Date(b.buildStartedAt).toISOString(),
    buildEndsAt: new Date(b.buildEndsAt).toISOString(),
  };
}

export function toTileDto(t: { x: number; y: number; terrain: string; decor: string | null }): TileDto {
  return { x: t.x, y: t.y, terrain: t.terrain as TerrainType, decor: t.decor as DecorType };
}

export function footprintCells(b: Pick<PlacedBuilding, 'definitionId' | 'x' | 'y'>): Array<{ x: number; y: number }> {
  const { width, height } = BUILDING_DEFINITIONS[b.definitionId].footprint;
  const cells: Array<{ x: number; y: number }> = [];
  for (let dx = 0; dx < width; dx += 1) for (let dy = 0; dy < height; dy += 1) cells.push({ x: b.x + dx, y: b.y + dy });
  return cells;
}

export function projectState(
  city: CityRow,
  tiles: ReadonlyArray<{ x: number; y: number; terrain: string; decor: string | null }>,
  buildings: PlacedBuilding[],
  resources: CityState['resources'],
  unlockedAchievements: string[],
  nowMs: number,
): CityState {
  const iso = new Date(nowMs).toISOString();
  return {
    id: city.id,
    slug: city.slug,
    name: city.name,
    ownerName: city.owner.displayName,
    rulesVersion: city.rulesVersion,
    gridSize: city.maxGridSize,
    unlockedGridSize: city.unlockedGridSize,
    tiles: tiles.map(toTileDto),
    buildings,
    resources,
    level: city.level,
    // Server-only data (ledger, event keys, caps, claimed days) lives in other tables; the rules get it empty.
    ledger: [],
    processedEventKeys: [],
    dailyEventCounts: {},
    dailyCappedCounts: {},
    calendarClaimedDays: [],
    unlockedAchievements,
    unlockedTechnologies: [],
    demoBatchIndex: 0,
    lastSyncedAt: null,
    createdAt: city.createdAt.toISOString(),
    updatedAt: iso,
  };
}
