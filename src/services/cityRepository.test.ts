import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStarterCityState } from '../game-rules';
import {
  CORRUPT_BACKUP_KEY_PREFIX,
  LEGACY_STORAGE_KEY,
  LocalCityRepository,
  STORAGE_KEY,
} from './cityRepository';
import { FakeStorage, quotaError, securityError } from './testSupport/fakeStorage';

function makeRepo(storage: FakeStorage) {
  return new LocalCityRepository(() => storage, () => 1234);
}

describe('LocalCityRepository (DT-004 persistence)', () => {
  it('returns empty when nothing is stored', () => {
    assert.deepEqual(makeRepo(new FakeStorage()).load(), { kind: 'empty' });
  });

  it('round-trips a valid save', () => {
    const storage = new FakeStorage();
    const repo = makeRepo(storage);
    const city = createStarterCityState();
    assert.deepEqual(repo.save(city), { ok: true });
    const loaded = repo.load();
    assert.equal(loaded.kind, 'ok');
    if (loaded.kind === 'ok') assert.equal(loaded.state.id, city.id);
  });

  it('reports malformed JSON as corrupt, keeps the raw payload, and does not write', () => {
    const storage = new FakeStorage();
    storage.data.set(STORAGE_KEY, '{"name": "broken');
    const loaded = makeRepo(storage).load();
    assert.equal(loaded.kind, 'corrupt');
    if (loaded.kind === 'corrupt') assert.equal(loaded.raw, '{"name": "broken');
    assert.equal(storage.data.get(STORAGE_KEY), '{"name": "broken');
    assert.equal(storage.data.size, 1);
  });

  it('reports schema-invalid data as corrupt instead of returning a starter city', () => {
    const storage = new FakeStorage();
    const city = { ...createStarterCityState(), resources: { materials: -5, coins: 0, research: 0 } };
    storage.data.set(STORAGE_KEY, JSON.stringify(city));
    assert.equal(makeRepo(storage).load().kind, 'corrupt');
    assert.equal(storage.data.get(STORAGE_KEY), JSON.stringify(city));
  });

  it('backs up a corrupt payload under a separate key and leaves the primary key alone', () => {
    const storage = new FakeStorage();
    storage.data.set(STORAGE_KEY, 'garbage');
    assert.deepEqual(makeRepo(storage).backupCorrupt('garbage'), { ok: true });
    assert.equal(storage.data.get(`${CORRUPT_BACKUP_KEY_PREFIX}1234`), 'garbage');
    assert.equal(storage.data.get(STORAGE_KEY), 'garbage');
  });

  it('reports unavailable storage on load and on save', () => {
    const storage = new FakeStorage();
    storage.failAllAccessWith = securityError();
    const repo = makeRepo(storage);
    assert.equal(repo.load().kind, 'storage_unavailable');
    const res = repo.save(createStarterCityState());
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, 'unavailable');
  });

  it('reports quota errors and keeps the previous valid save', () => {
    const storage = new FakeStorage();
    const repo = makeRepo(storage);
    const original = createStarterCityState();
    repo.save(original);
    const before = storage.data.get(STORAGE_KEY);
    storage.failWritesWith = quotaError();
    const res = repo.save({ ...original, name: 'Changed' });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.reason, 'quota_exceeded');
      assert.match(res.message, /full/i);
    }
    assert.equal(storage.data.get(STORAGE_KEY), before);
  });

  it('reports other write failures with an actionable message', () => {
    const storage = new FakeStorage();
    storage.failWritesWith = new Error('disk on fire');
    const res = makeRepo(storage).save(createStarterCityState());
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.reason, 'write_failed');
      assert.match(res.message, /disk on fire/);
    }
  });
});

describe('LocalCityRepository legacy Commitopia key migration', () => {
  it('loads a legacy save, copies it to the new key and keeps the legacy copy', () => {
    const storage = new FakeStorage();
    const raw = JSON.stringify(createStarterCityState());
    storage.data.set(LEGACY_STORAGE_KEY, raw);
    const loaded = makeRepo(storage).load();
    assert.equal(loaded.kind, 'ok');
    assert.equal(storage.data.get(STORAGE_KEY), raw);
    assert.equal(storage.data.get(LEGACY_STORAGE_KEY), raw);
  });

  it('prefers the new key over the legacy key', () => {
    const storage = new FakeStorage();
    const legacy = { ...createStarterCityState(), name: 'Legacy' };
    const current = { ...createStarterCityState(), name: 'Current' };
    storage.data.set(LEGACY_STORAGE_KEY, JSON.stringify(legacy));
    storage.data.set(STORAGE_KEY, JSON.stringify(current));
    const loaded = makeRepo(storage).load();
    assert.equal(loaded.kind === 'ok' && loaded.state.name, 'Current');
  });

  it('reports a corrupt legacy save as corrupt and does not write the new key', () => {
    const storage = new FakeStorage();
    storage.data.set(LEGACY_STORAGE_KEY, '{broken');
    const loaded = makeRepo(storage).load();
    assert.equal(loaded.kind, 'corrupt');
    assert.equal(storage.data.has(STORAGE_KEY), false);
  });

  it('clear removes both keys so a reset cannot resurrect the legacy save', () => {
    const storage = new FakeStorage();
    storage.data.set(LEGACY_STORAGE_KEY, JSON.stringify(createStarterCityState()));
    storage.data.set(STORAGE_KEY, JSON.stringify(createStarterCityState()));
    assert.deepEqual(makeRepo(storage).clear(), { ok: true });
    assert.equal(storage.data.size, 0);
  });
});
