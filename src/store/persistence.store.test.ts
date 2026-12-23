import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStarterCityState } from '../game-rules';
import { CORRUPT_BACKUP_KEY_PREFIX, STORAGE_KEY } from '../services/cityRepository';
import { FakeStorage, installFakeWindow, quotaError } from '../services/testSupport/fakeStorage';

const storage = new FakeStorage();
const CORRUPT = '{"id": "half a sav';
storage.data.set(STORAGE_KEY, CORRUPT);
installFakeWindow(storage);
const { useGameStore } = await import('./useGameStore');

const backupKeys = () => [...storage.data.keys()].filter((k) => k.startsWith(CORRUPT_BACKUP_KEY_PREFIX));
const lastToast = () => useGameStore.getState().toasts.at(-1);

function savedJson(name: string): string {
  return JSON.stringify({ ...createStarterCityState(), name });
}

describe('store persistence flow (DT-004), sequential', () => {
  it('detects a corrupt save, enters recovery, backs it up, and does not overwrite it', () => {
    const s = useGameStore.getState();
    assert.ok(s.recovery);
    assert.equal(s.recovery?.backup, 'saved');
    assert.equal(s.recovery?.raw, CORRUPT);
    assert.equal(backupKeys().length, 1);
    assert.equal(storage.data.get(backupKeys()[0] ?? ''), CORRUPT);
    assert.equal(s.persistCity(s.city), false);
    assert.equal(storage.data.get(STORAGE_KEY), CORRUPT);
  });

  it('exports the damaged payload verbatim', () => {
    assert.equal(useGameStore.getState().exportCorruptSave(), CORRUPT);
    assert.equal(useGameStore.getState().recovery?.exported, true);
  });

  it('starts a new town on request and keeps the backup', () => {
    useGameStore.getState().recoverStartNew();
    const s = useGameStore.getState();
    assert.equal(s.recovery, null);
    assert.notEqual(storage.data.get(STORAGE_KEY), CORRUPT);
    assert.equal(backupKeys().length, 1);
    assert.equal(storage.data.get(backupKeys()[0] ?? ''), CORRUPT);
  });

  it('stages an import without replacing the current town', () => {
    const before = storage.data.get(STORAGE_KEY);
    const cityBefore = useGameStore.getState().city;
    assert.equal(useGameStore.getState().requestImport(savedJson('Imported Town')), true);
    const s = useGameStore.getState();
    assert.equal(s.pendingImport?.name, 'Imported Town');
    assert.equal(s.city, cityBefore);
    assert.equal(storage.data.get(STORAGE_KEY), before);
  });

  it('cancelling a staged import leaves the town and the save untouched', () => {
    const before = storage.data.get(STORAGE_KEY);
    const cityBefore = useGameStore.getState().city;
    useGameStore.getState().cancelImport();
    const s = useGameStore.getState();
    assert.equal(s.pendingImport, null);
    assert.equal(s.city, cityBefore);
    assert.equal(storage.data.get(STORAGE_KEY), before);
    assert.match(lastToast()?.text ?? '', /cancelled/i);
  });

  it('rejects malformed and invalid imports without staging anything', () => {
    const cityBefore = useGameStore.getState().city;
    assert.equal(useGameStore.getState().requestImport('not json'), false);
    assert.equal(useGameStore.getState().requestImport('{"hello": 1}'), false);
    assert.equal(useGameStore.getState().pendingImport, null);
    assert.equal(useGameStore.getState().city, cityBefore);
    assert.equal(lastToast()?.tone, 'error');
  });

  it('confirming a staged import replaces the town and saves it', () => {
    useGameStore.getState().requestImport(savedJson('Imported Town'));
    useGameStore.getState().confirmImport();
    const s = useGameStore.getState();
    assert.equal(s.pendingImport, null);
    assert.equal(s.city.name, 'Imported Town');
    assert.match(storage.data.get(STORAGE_KEY) ?? '', /Imported Town/);
  });

  it('surfaces quota failures, keeps playing in memory, and recovers on retry', () => {
    const savedBefore = storage.data.get(STORAGE_KEY);
    storage.failWritesWith = quotaError();
    useGameStore.getState().renameCity('Unsaved Name');
    let s = useGameStore.getState();
    assert.equal(s.city.name, 'Unsaved Name');
    assert.match(s.storageIssue ?? '', /full/i);
    assert.equal(s.toasts.some((t) => t.tone === 'error' && /full/i.test(t.text)), true);
    assert.equal(storage.data.get(STORAGE_KEY), savedBefore);

    storage.failWritesWith = null;
    useGameStore.getState().retrySave();
    s = useGameStore.getState();
    assert.equal(s.storageIssue, null);
    assert.match(storage.data.get(STORAGE_KEY) ?? '', /Unsaved Name/);
  });
});
