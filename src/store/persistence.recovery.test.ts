import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStarterCityState } from '../game-rules';
import { STORAGE_KEY } from '../services/cityRepository';
import { FakeStorage, installFakeWindow, quotaError } from '../services/testSupport/fakeStorage';

// Corrupt save AND a full disk: the backup copy cannot be stored.
const storage = new FakeStorage();
const CORRUPT = 'not json at all';
storage.data.set(STORAGE_KEY, CORRUPT);
storage.failWritesWith = quotaError();
installFakeWindow(storage);
const { useGameStore } = await import('./useGameStore');

describe('store recovery without a backup (DT-004)', () => {
  it('reports that the backup failed and keeps the corrupt payload in place', () => {
    const s = useGameStore.getState();
    assert.equal(s.recovery?.backup, 'failed');
    assert.match(s.storageIssue ?? '', /full/i);
    assert.equal(storage.data.get(STORAGE_KEY), CORRUPT);
  });

  it('refuses to start a new town until the damaged data was downloaded', () => {
    useGameStore.getState().recoverStartNew();
    assert.ok(useGameStore.getState().recovery);
    assert.equal(storage.data.get(STORAGE_KEY), CORRUPT);
    useGameStore.getState().exportCorruptSave();
    assert.equal(useGameStore.getState().recovery?.exported, true);
  });

  it('imports a valid save directly during recovery without a confirmation step', () => {
    storage.failWritesWith = null;
    const json = JSON.stringify({ ...createStarterCityState(), name: 'Rescued' });
    assert.equal(useGameStore.getState().requestImport(json), true);
    const s = useGameStore.getState();
    assert.equal(s.recovery, null);
    assert.equal(s.pendingImport, null);
    assert.equal(s.city.name, 'Rescued');
    assert.match(storage.data.get(STORAGE_KEY) ?? '', /Rescued/);
  });
});
