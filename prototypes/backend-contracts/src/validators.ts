// PROPOSED (Sprint 4). Dependency-free request validation for the command bodies.
// In NestJS these become DTO classes (class-validator); this file is the executable specification
// of what they must accept and reject.

import type {
  ExpandCityRequest,
  ImportLayoutRequest,
  MoveBuildingRequest,
  PlaceBuildingRequest,
  RotateBuildingRequest,
} from './api';
import type { BuildingId } from '../../../src/contracts/index';

export type Parsed<T> = { ok: true; value: T } | { ok: false; details: Array<{ path: string; issue: string }> };

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_COORD = 64;
const MAX_IMPORT_PLACEMENTS = 400;

export function isIdempotencyKey(v: unknown): v is string {
  return typeof v === 'string' && UUID_V4.test(v);
}

type Issues = Array<{ path: string; issue: string }>;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function int(v: unknown, path: string, issues: Issues, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    issues.push({ path, issue: `must be an integer in [${min}, ${max}]` });
    return 0;
  }
  return v;
}

function rotation(v: unknown, path: string, issues: Issues): 0 | 1 | 2 | 3 {
  if (v === 0 || v === 1 || v === 2 || v === 3) return v;
  issues.push({ path, issue: 'must be 0, 1, 2 or 3' });
  return 0;
}

/** `knownIds` comes from the active catalog; an unknown id is a validation error, not a rule error. */
function buildingId(v: unknown, path: string, issues: Issues, knownIds: ReadonlySet<string>): BuildingId {
  if (typeof v !== 'string' || !knownIds.has(v)) issues.push({ path, issue: 'unknown building definition' });
  return v as BuildingId;
}

function finish<T>(issues: Issues, value: T): Parsed<T> {
  return issues.length === 0 ? { ok: true, value } : { ok: false, details: issues };
}

function rejectUnknown(body: Record<string, unknown>, allowed: readonly string[], issues: Issues): void {
  for (const k of Object.keys(body)) {
    if (!allowed.includes(k)) issues.push({ path: k, issue: 'unknown field' });
  }
}

export function parsePlaceBuilding(body: unknown, knownIds: ReadonlySet<string>): Parsed<PlaceBuildingRequest> {
  const issues: Issues = [];
  if (!isRecord(body)) return { ok: false, details: [{ path: '', issue: 'body must be an object' }] };
  rejectUnknown(body, ['expectedRevision', 'definitionId', 'x', 'y', 'rotation'], issues);
  const value: PlaceBuildingRequest = {
    expectedRevision: int(body.expectedRevision, 'expectedRevision', issues, 0, 2_147_483_647),
    definitionId: buildingId(body.definitionId, 'definitionId', issues, knownIds),
    x: int(body.x, 'x', issues, 0, MAX_COORD),
    y: int(body.y, 'y', issues, 0, MAX_COORD),
    rotation: body.rotation === undefined ? 0 : rotation(body.rotation, 'rotation', issues),
  };
  return finish(issues, value);
}

export function parseMoveBuilding(body: unknown): Parsed<MoveBuildingRequest> {
  const issues: Issues = [];
  if (!isRecord(body)) return { ok: false, details: [{ path: '', issue: 'body must be an object' }] };
  rejectUnknown(body, ['expectedRevision', 'x', 'y'], issues);
  return finish(issues, {
    expectedRevision: int(body.expectedRevision, 'expectedRevision', issues, 0, 2_147_483_647),
    x: int(body.x, 'x', issues, 0, MAX_COORD),
    y: int(body.y, 'y', issues, 0, MAX_COORD),
  });
}

export function parseRotateBuilding(body: unknown): Parsed<RotateBuildingRequest> {
  const issues: Issues = [];
  if (!isRecord(body)) return { ok: false, details: [{ path: '', issue: 'body must be an object' }] };
  rejectUnknown(body, ['expectedRevision', 'rotation'], issues);
  return finish(issues, {
    expectedRevision: int(body.expectedRevision, 'expectedRevision', issues, 0, 2_147_483_647),
    rotation: rotation(body.rotation, 'rotation', issues),
  });
}

/** Shared by upgrade, demolish and expand: only the revision. */
export function parseRevisionOnly(body: unknown): Parsed<ExpandCityRequest> {
  const issues: Issues = [];
  if (!isRecord(body)) return { ok: false, details: [{ path: '', issue: 'body must be an object' }] };
  rejectUnknown(body, ['expectedRevision'], issues);
  return finish(issues, { expectedRevision: int(body.expectedRevision, 'expectedRevision', issues, 0, 2_147_483_647) });
}

export function parseImportLayout(body: unknown, knownIds: ReadonlySet<string>): Parsed<ImportLayoutRequest> {
  const issues: Issues = [];
  if (!isRecord(body)) return { ok: false, details: [{ path: '', issue: 'body must be an object' }] };
  // Anything that smells like trusted state is rejected loudly, not ignored.
  rejectUnknown(body, ['expectedRevision', 'placements'], issues);
  const revision = int(body.expectedRevision, 'expectedRevision', issues, 0, 2_147_483_647);
  const placements: ImportLayoutRequest['placements'] = [];
  if (!Array.isArray(body.placements) || body.placements.length > MAX_IMPORT_PLACEMENTS) {
    issues.push({ path: 'placements', issue: `must be an array of at most ${MAX_IMPORT_PLACEMENTS}` });
  } else {
    body.placements.forEach((p: unknown, i: number) => {
      if (!isRecord(p)) {
        issues.push({ path: `placements[${i}]`, issue: 'must be an object' });
        return;
      }
      rejectUnknown(p, ['definitionId', 'x', 'y', 'rotation'], issues);
      placements.push({
        definitionId: buildingId(p.definitionId, `placements[${i}].definitionId`, issues, knownIds),
        x: int(p.x, `placements[${i}].x`, issues, 0, MAX_COORD),
        y: int(p.y, `placements[${i}].y`, issues, 0, MAX_COORD),
        rotation: p.rotation === undefined ? 0 : rotation(p.rotation, `placements[${i}].rotation`, issues),
      });
    });
  }
  return finish(issues, { expectedRevision: revision, placements });
}
