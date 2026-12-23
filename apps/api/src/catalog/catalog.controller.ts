import { createHash } from 'node:crypto';
import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../auth/auth.guard';
import type { CatalogDto } from '../contracts';
import { BUILDING_DEFINITIONS, GAME_RULES_VERSION } from '../shared/game-rules';

export function buildCatalog(): CatalogDto {
  return {
    rulesVersion: GAME_RULES_VERSION,
    buildings: Object.values(BUILDING_DEFINITIONS).map((d) => ({
      id: d.id,
      name: d.name,
      width: d.footprint.width,
      height: d.footprint.height,
      maxLevel: d.maxLevel,
      unlockLevel: d.unlockLevel,
      cost: d.cost,
      buildDurationMs: d.buildDurationMs,
      effects: d.effects,
    })),
  };
}

const CATALOG = buildCatalog();
export const CATALOG_ETAG = `"${createHash('sha256').update(JSON.stringify(CATALOG)).digest('hex').slice(0, 32)}"`;

/** Served straight from the shared rule definitions, so the catalog cannot drift from the rules the server enforces. */
@Controller('catalog')
export class CatalogController {
  @Public()
  @Get()
  @Header('Cache-Control', 'public, max-age=300')
  @Header('ETag', CATALOG_ETAG)
  get(): CatalogDto {
    return CATALOG;
  }
}
