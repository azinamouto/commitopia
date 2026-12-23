import type { StorageLike } from '../cityRepository';

export class FakeStorage implements StorageLike {
  readonly data = new Map<string, string>();
  /** When set, the next and all following writes throw this error. */
  failWritesWith: Error | null = null;
  failAllAccessWith: Error | null = null;

  getItem(key: string): string | null {
    if (this.failAllAccessWith) throw this.failAllAccessWith;
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failAllAccessWith) throw this.failAllAccessWith;
    if (this.failWritesWith) throw this.failWritesWith;
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    if (this.failAllAccessWith) throw this.failAllAccessWith;
    this.data.delete(key);
  }
}

export function quotaError(): Error {
  const err = new Error('The quota has been exceeded.');
  err.name = 'QuotaExceededError';
  return err;
}

export function securityError(): Error {
  const err = new Error('The operation is insecure.');
  err.name = 'SecurityError';
  return err;
}

/** Installs a minimal `window` so store modules that read localStorage at import time can load under node. */
export function installFakeWindow(storage: StorageLike): void {
  Object.assign(globalThis, { window: { localStorage: storage, location: { search: '' } } });
}
