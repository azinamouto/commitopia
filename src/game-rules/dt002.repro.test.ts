// DT-002 repro. Each test asserts the CORRECT behaviour; a failure reproduces a defect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStarterCityState, validateCityState, ingestContributions, placeBuilding } from './index';
import type { ContributionEventInput } from '../contracts';

const clone = (): Record<string, any> => JSON.parse(JSON.stringify(createStarterCityState(1000)));

test('R10 same externalKey twice in one batch rewards once', () => {
  const ev: ContributionEventInput = { externalKey: 'k1', source: 'demo', type: 'commit', occurredAt: '2026-01-01T00:00:00Z', dayKey: '2026-01-01', repository: 'a/b', summary: 's' };
  const { summary } = ingestContributions(createStarterCityState(1000), [ev, ev], 'b', 1000);
  assert.equal(summary.ingested, 1);
});
test('R11 (design question) capped event keys are not burned (a capped event is not marked processed)', () => {
  let st = createStarterCityState(1000);
  const evs: ContributionEventInput[] = Array.from({ length: 60 }, (_, i) => ({ externalKey: `c${i}`, source: 'demo', type: 'commit', occurredAt: '2026-01-01T00:00:00Z', dayKey: '2026-01-01', repository: 'a/b', summary: 's' }));
  const r = ingestContributions(st, evs, 'b', 1000);
  assert.ok(r.summary.capped > 0, 'cap reached');
  assert.equal(r.state.processedEventKeys.length, r.summary.ingested, 'only rewarded keys recorded');
});
test('R12 placing on an out-of-range tile fails with a message, never throws', () => {
  const st = createStarterCityState(1000);
  assert.doesNotThrow(() => placeBuilding(st, 'cottage' as never, 1e9, -1e9, 1000));
});
