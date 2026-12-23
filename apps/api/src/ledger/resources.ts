import type { ResourceType as DbResource } from '@prisma/client';
import type { ResourceBundle, ResourceType } from '../shared/domain-types';

export const RESOURCE_ORDER: readonly ResourceType[] = ['materials', 'coins', 'research', 'xp'];

export function toDbResource(r: ResourceType): DbResource {
  return r.toUpperCase() as DbResource;
}

export function fromDbResource(r: DbResource): ResourceType {
  return r.toLowerCase() as ResourceType;
}

export function emptyBundle(): ResourceBundle {
  return { materials: 0, coins: 0, research: 0, xp: 0 };
}

export function bundleFromRows(rows: ReadonlyArray<{ resource: DbResource; amount: number }>): ResourceBundle {
  const out = emptyBundle();
  for (const r of rows) out[fromDbResource(r.resource)] = r.amount;
  return out;
}
