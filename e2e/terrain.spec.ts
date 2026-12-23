import { expect, test, type Page } from '@playwright/test';
import { getLevelForXp } from '../src/game-rules';
import { cameraState, city, clickTile, findTiles, pickCategory, startPlaying, tilePoint, trackConsole, waitForGame } from './helpers';

const KEY = 'commitopia.city_state.v1';

const stats = (page: Page) => page.evaluate(() => window.__COMMITOPIA_E2E__!.renderStats());
const selected = (page: Page) => page.evaluate(() => window.__COMMITOPIA_E2E__!.store().selectedBuildingId);
const settle = async (page: Page) => {
  await expect
    .poll(async () => {
      const a = (await cameraState(page)).zoom;
      await page.waitForTimeout(250);
      return Math.abs(a - (await cameraState(page)).zoom) < 0.0005;
    })
    .toBe(true);
};

test.describe('Terrain, render and camera (DT-101..DT-106)', () => {
  test('T01 seeded terrain is stored with the save and identical after reload', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    // Autosave runs on state changes (an untouched starter town is not stored yet); make one.
    await page.evaluate(() => window.__COMMITOPIA_E2E__!.store().renameCity('Seeded'));
    const before = await city(page);
    expect(before.terrain?.version).toBe(1);
    expect(typeof before.terrain?.seed).toBe('number');
    await page.reload();
    await waitForGame(page);
    const after = await city(page);
    expect(after.terrain).toEqual(before.terrain);
    expect(after.tiles).toEqual(before.tiles);
    expect(log.errors).toEqual([]);
  });

  test('T02 a save without terrain metadata (pre-v1) loads with its tiles untouched', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const legacy = { ...(await city(page)) } as Record<string, unknown>;
    delete legacy.terrain;
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(legacy)]);
    await page.goto('about:blank');
    await page.goto('/?autostart=1');
    await waitForGame(page);
    const loaded = await city(page);
    expect(loaded.terrain).toBeUndefined();
    expect(loaded.tiles).toEqual(legacy.tiles);
    expect(loaded.buildings).toEqual(legacy.buildings);
    expect(log.errors).toEqual([]);
  });

  test('T03 expansion charges once, keeps terrain and buildings, and survives reload', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const base = await city(page);
    const rich = { ...base, resources: { materials: 900, coins: 900, research: 300, xp: 700 }, level: getLevelForXp(700) };
    expect(rich.level).toBeGreaterThanOrEqual(3);
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(rich)]);
    await page.goto('about:blank');
    await page.goto('/?autostart=1');
    await waitForGame(page);

    await page.evaluate(() => window.__COMMITOPIA_E2E__!.store().performExpandTerritory());
    const once = await city(page);
    expect(once.unlockedGridSize).toBe(14);
    expect(once.resources.materials).toBe(rich.resources.materials - 110);
    expect(once.tiles).toEqual(rich.tiles);
    expect(once.buildings).toEqual(rich.buildings);

    // Level 5 is required for the next tier: a rejected expansion must not charge.
    await page.evaluate(() => window.__COMMITOPIA_E2E__!.store().performExpandTerritory());
    const twice = await city(page);
    expect(twice.unlockedGridSize).toBe(14);
    expect(twice.resources).toEqual(once.resources);

    await page.reload();
    await waitForGame(page);
    const reloaded = await city(page);
    expect(reloaded.unlockedGridSize).toBe(14);
    expect(reloaded.resources).toEqual(once.resources);
    expect(reloaded.tiles).toEqual(once.tiles);
    expect(log.errors).toEqual([]);
  });

  test('T04 tile selection stays aligned after wheel zoom at the cursor, drag pan and keyboard pan', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    await settle(page);

    // Zoom-to-cursor: the tile under the pointer stays under it.
    const hall = await tilePoint(page, 6, 6);
    await page.mouse.move(hall.px, hall.py);
    await page.mouse.wheel(0, -300);
    await settle(page);
    const hallAfter = await tilePoint(page, 6, 6);
    expect(Math.hypot(hallAfter.px - hall.px, hallAfter.py - hall.py)).toBeLessThan(6);

    await page.mouse.move(700, 500);
    await page.mouse.down();
    await page.mouse.move(640, 470, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.down('a');
    await page.waitForTimeout(250);
    await page.keyboard.up('a');
    await page.mouse.wheel(0, 300);
    await settle(page);

    await clickTile(page, 6, 6);
    expect(await selected(page)).toBe('starter_hall');
    await clickTile(page, 7, 7);
    expect(await selected(page)).toBe('starter_hall');
    const [free] = await findTiles(page, 'free', 1);
    await page.mouse.click(free.px, free.py);
    expect(await selected(page)).toBeNull();
    expect(log.errors).toEqual([]);
  });

  test('T05 camera stays within map bounds; zoom keys and Home work', async ({ page }) => {
    await startPlaying(page);
    for (let i = 0; i < 8; i++) {
      await page.mouse.move(1000, 600);
      await page.mouse.down();
      await page.mouse.move(100, 100, { steps: 6 });
      await page.mouse.up();
    }
    const cam = await cameraState(page);
    const vw = 1440;
    const vh = 900;
    const midX = cam.scrollX + vw / 2;
    const midY = cam.scrollY + vh / 2;
    expect(midX).toBeGreaterThanOrEqual(-16 * 32 - 96 - 1);
    expect(midX).toBeLessThanOrEqual(16 * 32 + 96 + 1);
    expect(midY).toBeGreaterThanOrEqual(-120 - 96 - 1);
    expect(midY).toBeLessThanOrEqual(-120 + 16 * 32 + 96 + 1);

    const z0 = cam.zoom;
    await page.keyboard.press('Equal', { delay: 80 });
    await page.keyboard.press('Equal', { delay: 80 });
    await settle(page);
    expect((await cameraState(page)).zoom).toBeGreaterThan(z0 + 0.1);
    await page.keyboard.press('Home', { delay: 80 });
    await settle(page);
    await page.waitForTimeout(500);
    expect((await cameraState(page)).zoom).toBeCloseTo(1.2, 1);
  });

  test('T06 a press that starts on the HUD and ends on the map does not place or select', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    await pickCategory(page, 'Housing');
    await page.getByRole('button', { name: /^Build Cottage/ }).click();
    const before = await city(page);
    const [free] = await findTiles(page, 'free', 1);
    const hud = await page.getByRole('tab', { name: 'Housing', exact: true }).boundingBox();
    expect(hud).toBeTruthy();
    await page.mouse.move(hud!.x + hud!.width / 2, hud!.y + hud!.height / 2);
    await page.mouse.down();
    await page.mouse.move(free.px, free.py, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    const after = await city(page);
    expect(after.buildings.length).toBe(before.buildings.length);
    expect(after.resources).toEqual(before.resources);
    expect(log.errors).toEqual([]);
  });

  test('T07 tile grid shows only for placement tools; scene objects and listeners do not grow', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    await settle(page);
    const base = await stats(page);
    expect(base.gridVisible).toBe(false);
    expect(base.inputListeners).toBeGreaterThan(0);

    await pickCategory(page, 'Housing');
    await page.getByRole('button', { name: /^Build Cottage/ }).click();
    await expect.poll(async () => (await stats(page)).gridVisible).toBe(true);
    await page.evaluate(() => window.__COMMITOPIA_E2E__!.store().setTool({ kind: 'select' }));
    await expect.poll(async () => (await stats(page)).gridVisible).toBe(false);

    // Repeatedly rebuild the scene (visit showcase towns and return, toggle tools); counts must return to baseline.
    for (let i = 0; i < 8; i++) {
      await page.evaluate(() => window.__COMMITOPIA_E2E__!.store().visitNeighbor('merge-harbor'));
      await page.waitForTimeout(80);
      await page.evaluate(() => window.__COMMITOPIA_E2E__!.store().visitNeighbor(null));
      await page.waitForTimeout(80);
    }
    const end = await stats(page);
    expect(end.displayObjects).toBe(base.displayObjects);
    expect(end.tileSprites).toBe(base.tileSprites);
    expect(end.objectSprites).toBe(base.objectSprites);
    expect(end.inputListeners).toBe(base.inputListeners);
    expect(await page.locator('canvas').count()).toBe(1);
    expect(log.errors).toEqual([]);
  });
});
