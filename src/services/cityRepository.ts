import type { CityLoadResult, CityRepository, CitySaveResult, CityState } from '../contracts';
import { validateCityState } from '../game-rules';

export const STORAGE_KEY = 'commitopia.city_state.v1';
/** Pre-rename key (DevTown). Read once for migration; never deleted except by an explicit clear. */
export const LEGACY_STORAGE_KEY = 'devtown.city_state.v1';
export const CORRUPT_BACKUP_KEY_PREFIX = `${STORAGE_KEY}.corrupt_backup.`;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Browsers disagree on the quota error shape: name (Chrome/Safari), NS_ERROR_DOM_QUOTA_REACHED (Firefox), legacy codes 22/1014.
function isQuotaError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const { name, code } = err as { name?: unknown; code?: unknown };
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014
  );
}

function failure(err: unknown): CitySaveResult {
  if (isQuotaError(err)) {
    return {
      ok: false,
      reason: 'quota_exceeded',
      message: 'Browser storage is full. Export your save as JSON, then free up space.',
    };
  }
  return {
    ok: false,
    reason: 'write_failed',
    message: `Could not write to browser storage (${describeError(err)}). Export your save as JSON to keep your progress.`,
  };
}

/**
 * Browser localStorage persistence repository for preview/demo mode.
 * Validates schema and non-negative balances before returning state.
 * Invariants: a failed or corrupt read never writes to the primary key, and a failed write leaves the previous value intact.
 */
export class LocalCityRepository implements CityRepository {
  /** `getStorage` may throw: reading `window.localStorage` raises SecurityError when storage is blocked. */
  constructor(
    private readonly getStorage: () => StorageLike = () => window.localStorage,
    private readonly now: () => number = Date.now,
  ) {}

  load(): CityLoadResult {
    let storage: StorageLike;
    let raw: string | null;
    let migratedFromLegacy = false;
    try {
      storage = this.getStorage();
      raw = storage.getItem(STORAGE_KEY);
      if (raw === null) {
        raw = storage.getItem(LEGACY_STORAGE_KEY);
        migratedFromLegacy = raw !== null;
      }
    } catch (err) {
      return {
        kind: 'storage_unavailable',
        message: `Browser storage is unavailable (${describeError(err)}). Progress will not be saved.`,
      };
    }
    if (raw === null) return { kind: 'empty' };

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      return { kind: 'corrupt', reason: `Saved data is not valid JSON (${describeError(err)}).`, raw };
    }
    const state = validateCityState(parsed, this.now());
    if (!state) {
      return { kind: 'corrupt', reason: 'Saved data failed validation against the Commitopia save format.', raw };
    }
    if (migratedFromLegacy) {
      // Copy, don't move: the legacy value stays as a rollback copy. A failed copy is retried on the next load.
      try {
        storage.setItem(STORAGE_KEY, raw);
      } catch {
        // State is still returned; autosave reports write failures to the player.
      }
    }
    return { kind: 'ok', state };
  }

  save(state: CityState): CitySaveResult {
    try {
      this.getStorage().setItem(STORAGE_KEY, JSON.stringify(state));
      return { ok: true };
    } catch (err) {
      if (err instanceof Error && err.name === 'SecurityError') {
        return {
          ok: false,
          reason: 'unavailable',
          message: 'Browser storage is unavailable. Progress will not be saved; export your save as JSON.',
        };
      }
      return failure(err);
    }
  }

  backupCorrupt(raw: string): CitySaveResult {
    try {
      this.getStorage().setItem(`${CORRUPT_BACKUP_KEY_PREFIX}${this.now()}`, raw);
      return { ok: true };
    } catch (err) {
      return failure(err);
    }
  }

  clear(): CitySaveResult {
    try {
      const storage = this.getStorage();
      storage.removeItem(STORAGE_KEY);
      storage.removeItem(LEGACY_STORAGE_KEY);
      return { ok: true };
    } catch (err) {
      return failure(err);
    }
  }
}

export const localCityRepository = new LocalCityRepository();
