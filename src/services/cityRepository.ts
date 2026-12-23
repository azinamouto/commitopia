import type { CityRepository, CityState } from '../contracts';
import { validateCityState } from '../game-rules';

const STORAGE_KEY = 'devtown.city_state.v1';

/**
 * Browser localStorage persistence repository for preview/demo mode.
 * Validates schema and non-negative balances before returning state.
 */
export class LocalCityRepository implements CityRepository {
  load(): CityState | null {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return validateCityState(parsed);
    } catch {
      return null;
    }
  }

  save(state: CityState): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage quota or private browsing restriction ignored; UI remains functional in-memory.
    }
  }

  clear(): void {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access errors.
    }
  }
}

export const localCityRepository = new LocalCityRepository();
