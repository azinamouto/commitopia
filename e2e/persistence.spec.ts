import { expect, test } from '@playwright/test';
import { city, findTiles, pickCategory, shot, startPlaying, toast, trackConsole, waitForGame } from './helpers';

const KEY = 'commitopia.city_state.v1';
const LEGACY_KEY = 'devtown.city_state.v1';

test.describe('Persistence recovery and storage failures (real browser)', () => {
  test('P01 corrupted save: recovery dialog, backup kept, primary key untouched, new town after confirm', async ({ page }) => {
    await page.addInitScript(
      ([k]) => {
        if (!sessionStorage.getItem('seeded')) {
          localStorage.setItem(k, '{"name": "broken');
          sessionStorage.setItem('seeded', '1');
        }
      },
      [KEY],
    );
    await page.goto('/?autostart=1');
    const dialog = page.getByRole('alertdialog', { name: 'Saved town could not be loaded' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/not valid JSON/)).toBeVisible();
    await expect(dialog.getByText(/copy of the damaged data was kept/)).toBeVisible();
    await shot(page, '10a-corrupt-recovery');

    const snapshot = await page.evaluate((k) => ({
      primary: localStorage.getItem(k),
      backups: Object.keys(localStorage).filter((x) => x.startsWith(`${k}.corrupt_backup.`)),
    }), KEY);
    expect(snapshot.primary).toBe('{"name": "broken');
    expect(snapshot.backups).toHaveLength(1);

    // Autosave stays paused while the dialog is open: the damaged value is not overwritten.
    await page.waitForTimeout(1500);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('{"name": "broken');

    await dialog.getByRole('button', { name: 'Start a new town' }).click();
    await expect(dialog).toHaveCount(0);
    await waitForGame(page);
    const stored = await page.evaluate((k) => localStorage.getItem(k), KEY);
    expect(() => JSON.parse(stored ?? '')).not.toThrow();
    const backupsAfter = await page.evaluate((k) => Object.keys(localStorage).filter((x) => x.startsWith(`${k}.corrupt_backup.`)).length, KEY);
    expect(backupsAfter).toBeGreaterThanOrEqual(1);
  });

  test('P02 schema-invalid save is reported as corrupt, not replaced by a default town', async ({ page }) => {
    await page.addInitScript(
      ([k]) => {
        if (!sessionStorage.getItem('seeded')) {
          localStorage.setItem(k, JSON.stringify({ id: 'x', resources: { materials: -5 } }));
          sessionStorage.setItem('seeded', '1');
        }
      },
      [KEY],
    );
    await page.goto('/?autostart=1');
    await expect(page.getByRole('alertdialog', { name: 'Saved town could not be loaded' })).toBeVisible();
    await expect(page.getByRole('alertdialog').getByText(/failed validation/)).toBeVisible();
  });

  test('P03 legacy DevTown save is migrated to the Commitopia key and the legacy copy is kept', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const original = await city(page);
    const legacyCity = { ...original, name: 'Legacy Town' };
    await page.evaluate(([k, lk, c]) => {
      localStorage.removeItem(k);
      localStorage.setItem(lk, c);
    }, [KEY, LEGACY_KEY, JSON.stringify(legacyCity)]);
    await page.goto('about:blank');
    await page.goto('/?autostart=1');
    await waitForGame(page);
    expect((await city(page)).name).toBe('Legacy Town');
    const keys = await page.evaluate(([k, lk]) => ({ current: localStorage.getItem(k), legacy: localStorage.getItem(lk) }), [KEY, LEGACY_KEY]);
    expect(JSON.parse(keys.current ?? 'null').name).toBe('Legacy Town');
    expect(JSON.parse(keys.legacy ?? 'null').name).toBe('Legacy Town');
    expect(log.errors).toEqual([]);
  });

  test('P04 quota error on save shows a persistent alert; retry succeeds once space is available', async ({ page }) => {
    await page.addInitScript(([k]) => {
      const original = Storage.prototype.setItem;
      (window as unknown as { __failWrites: boolean }).__failWrites = false;
      Storage.prototype.setItem = function (key: string, value: string) {
        if ((window as unknown as { __failWrites: boolean }).__failWrites && key === k) {
          throw new DOMException('quota', 'QuotaExceededError');
        }
        return original.call(this, key, value);
      };
    }, [KEY]);
    await startPlaying(page);
    await page.evaluate(() => { (window as unknown as { __failWrites: boolean }).__failWrites = true; });

    const [free] = await findTiles(page, 'free', 1);
    await pickCategory(page, 'Housing');
    await page.getByRole('button', { name: /^Build Cottage/ }).click();
    await page.mouse.click(free.px, free.py);

    const banner = page.getByRole('alert').filter({ hasText: /storage is full/i });
    await expect(banner).toBeVisible();
    await shot(page, '10b-storage-quota-banner');
    // The in-memory town keeps the building; the failure is not silent and not destructive.
    expect((await city(page)).buildings.some((b) => b.x === free.x && b.y === free.y)).toBe(true);

    await page.evaluate(() => { (window as unknown as { __failWrites: boolean }).__failWrites = false; });
    await banner.getByRole('button', { name: 'Retry save' }).click();
    await expect(banner).toHaveCount(0);
    await expect(toast(page, /saved to browser storage/i)).toBeVisible();
    const saved = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), KEY)) ?? 'null');
    expect(saved.buildings.some((b: { x: number; y: number }) => b.x === free.x && b.y === free.y)).toBe(true);
  });

  test('P05 blocked storage (SecurityError) starts the game with a visible warning', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    });
    await page.goto('/?autostart=1');
    await waitForGame(page);
    await expect(page.getByRole('alert').filter({ hasText: /storage is unavailable/i })).toBeVisible();
    await shot(page, '10c-storage-unavailable');
  });
});
