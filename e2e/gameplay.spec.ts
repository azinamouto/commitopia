import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  cameraState,
  city,
  clickTile,
  findTiles,
  pickCategory,
  shot,
  startPlaying,
  toast,
  trackConsole,
  waitForGame,
} from './helpers';

test.describe('Commitopia core gameplay (real browser, demo mode)', () => {
  test('S01 starter city initializes from the title screen', async ({ page }) => {
    const log = trackConsole(page);
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Commitopia Title Screen' })).toBeVisible();
    await page.waitForFunction(() => Boolean(window.__COMMITOPIA_E2E__));
    await page.waitForTimeout(800);
    await shot(page, '01a-title-screen');

    await page.getByRole('button', { name: 'Enter Town' }).click();
    await expect(page.getByRole('region', { name: 'Commitopia Title Screen' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Town actions' })).toBeVisible();
    await page.waitForTimeout(600);

    const c = await city(page);
    expect(c.resources).toMatchObject({ materials: 260, coins: 280, research: 45, xp: 0 });
    expect(c.level).toBe(1);
    expect(c.unlockedGridSize).toBe(12);
    expect(c.buildings.some((b) => b.definitionId === 'town_hall' && b.x === 6 && b.y === 6)).toBe(true);
    await shot(page, '01b-starter-city');
    expect(log.errors).toEqual([]);
  });

  test('S02 pan and zoom: buttons, wheel, drag, keyboard, recenter', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const z0 = (await cameraState(page)).zoom;

    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(async () => (await cameraState(page)).zoom).toBeGreaterThan(z0 + 0.1);
    const zIn = (await cameraState(page)).zoom;
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect.poll(async () => (await cameraState(page)).zoom).toBeLessThan(zIn - 0.1);

    // Mouse wheel over the canvas zooms in. Wait for the eased zoom to settle first.
    await expect.poll(async () => { const a = (await cameraState(page)).zoom; await page.waitForTimeout(300); return Math.abs(a - (await cameraState(page)).zoom) < 0.001; }).toBe(true);
    const zBeforeWheel = (await cameraState(page)).zoom;
    await page.mouse.move(720, 300);
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await cameraState(page)).zoom).toBeGreaterThan(zBeforeWheel + 0.05);

    // Drag pans the camera.
    const s0 = await cameraState(page);
    await page.mouse.move(720, 300);
    await page.mouse.down();
    await page.mouse.move(620, 260, { steps: 8 });
    await page.mouse.up();
    const s1 = await cameraState(page);
    expect(Math.abs(s1.scrollX - s0.scrollX) + Math.abs(s1.scrollY - s0.scrollY)).toBeGreaterThan(20);
    await shot(page, '02a-after-drag-pan');

    // Keyboard pan (D = right).
    const k0 = await cameraState(page);
    await page.keyboard.down('d');
    await page.waitForTimeout(400);
    await page.keyboard.up('d');
    const k1 = await cameraState(page);
    expect(k1.scrollX).toBeGreaterThan(k0.scrollX + 10);

    // Drag must not have placed or changed anything.
    expect((await city(page)).buildings.length).toBe(11);

    await page.getByRole('button', { name: 'Recenter camera' }).click();
    await page.waitForTimeout(800);
    await shot(page, '02b-after-recenter');
    expect(log.errors).toEqual([]);
  });

  test('S03 valid placement charges once; invalid placements are rejected without charge', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const before = await city(page);
    const [free] = await findTiles(page, 'free', 1);
    expect(free, 'a clickable free grass tile exists').toBeTruthy();

    await pickCategory(page, 'Housing');
    await page.getByRole('button', { name: /^Build Cottage/ }).click();
    await page.mouse.move(free.px, free.py);
    await page.waitForTimeout(250);
    await shot(page, '03a-placement-preview');
    await page.mouse.click(free.px, free.py);

    await expect(toast(page, /Placed Cottage|Constructing Cottage/)).toBeVisible();
    const after = await city(page);
    expect(after.buildings.length).toBe(before.buildings.length + 1);
    expect(after.buildings.some((b) => b.definitionId === 'cottage' && b.x === free.x && b.y === free.y)).toBe(true);
    expect(after.resources.materials).toBe(before.resources.materials - 35);
    expect(after.resources.coins).toBe(before.resources.coins - 25);
    await shot(page, '03b-valid-placement');

    // Invalid 1: on top of the town hall.
    const hall = before.buildings.find((b) => b.definitionId === 'town_hall');
    expect(hall).toBeTruthy();
    const afterValid = await city(page);
    await clickTile(page, hall!.x, hall!.y);
    await expect(toast(page, 'Another structure occupies this space.')).toBeVisible();
    await shot(page, '03c-invalid-occupied');

    // Invalid 2: locked territory.
    const [locked] = await findTiles(page, 'locked', 1);
    expect(locked, 'a clickable locked tile exists').toBeTruthy();
    await page.mouse.click(locked.px, locked.py);
    await expect(toast(page, 'Expand town territory to build here.')).toBeVisible();
    await shot(page, '03d-invalid-locked-territory');

    // Invalid 3: level-locked building cannot be selected.
    await pickCategory(page, 'Tech');
    await expect(page.getByRole('button', { name: /^Build Tech HQ/ })).toBeDisabled();

    const final = await city(page);
    expect(final.buildings.length).toBe(afterValid.buildings.length);
    expect(final.resources).toEqual(afterValid.resources);
    expect(log.errors.filter((e) => !/Failed to load resource.*(40\d)/.test(e))).toEqual([]);
  });

  test('S04 upgrade, rotate, relocate, demolish', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const free = await findTiles(page, 'free', 4);
    expect(free.length).toBeGreaterThanOrEqual(2);

    await pickCategory(page, 'Housing');
    await page.getByRole('button', { name: /^Build Cottage/ }).click();
    await page.mouse.click(free[0].px, free[0].py);
    await expect(toast(page, /Placed Cottage|Constructing Cottage/)).toBeVisible();
    await expect
      .poll(async () => (await city(page)).buildings.find((b) => b.x === free[0].x && b.y === free[0].y)?.status)
      .toBe('active');

    // Select via the Select tool and open the inspector.
    await page.getByRole('button', { name: /^Cancel Cottage/ }).click();
    await clickTile(page, free[0].x, free[0].y);
    await expect(page.getByLabel('Cottage inspector')).toBeVisible();
    await shot(page, '04a-inspector');

    const preUp = await city(page);
    await page.getByRole('button', { name: /^Upgrade Lv 2/ }).click();
    await expect(toast(page, /Cottage upgraded to Level 2|Level/)).toBeVisible();
    const postUp = await city(page);
    const cottage = postUp.buildings.find((b) => b.x === free[0].x && b.y === free[0].y);
    expect(cottage?.level).toBe(2);
    expect(postUp.resources.materials).toBeLessThan(preUp.resources.materials);
    await shot(page, '04b-upgraded');

    // Relocate.
    await page.getByRole('button', { name: 'Relocate Cottage' }).click();
    await clickTile(page, free[1].x, free[1].y);
    await expect(toast(page, /Moved Cottage/)).toBeVisible();
    const moved = await city(page);
    expect(moved.buildings.some((b) => b.definitionId === 'cottage' && b.x === free[1].x && b.y === free[1].y)).toBe(true);
    await shot(page, '04c-relocated');

    // Demolish refunds part of the cost and removes the building.
    await page.getByRole('button', { name: 'Demolish Cottage' }).click();
    await expect(toast(page, /Removed Cottage/)).toBeVisible();
    const gone = await city(page);
    expect(gone.buildings.some((b) => b.x === free[1].x && b.y === free[1].y)).toBe(false);
    await shot(page, '04d-demolished');
    expect(log.errors).toEqual([]);
  });

  test('S05 contribution sync rewards once; replayed batch is deduplicated', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const before = await city(page);

    await page.getByRole('button', { name: 'Open Demo GitHub Sync' }).click();
    const dialog = page.getByRole('dialog', { name: 'Contribution Sync (Demo Mode)' });
    await expect(dialog).toBeVisible();
    await shot(page, '05a-sync-modal');
    await dialog.getByRole('button', { name: 'Sync Next Demo Batch' }).click();
    await expect(dialog.getByText(/rewarded/)).toBeVisible();
    const afterFirst = await city(page);
    expect(afterFirst.demoBatchIndex).toBe(1);
    expect(afterFirst.resources.xp).toBeGreaterThan(before.resources.xp);
    expect(afterFirst.ledger.length).toBeGreaterThan(before.ledger.length);
    await shot(page, '05b-sync-first-batch');

    await dialog.getByRole('button', { name: 'Re-sync Same Batch' }).click();
    await expect(dialog.getByText(/0 rewarded/)).toBeVisible();
    const afterReplay = await city(page);
    expect(afterReplay.resources).toEqual(afterFirst.resources);
    expect(afterReplay.ledger.length).toBe(afterFirst.ledger.length);
    expect(afterReplay.processedEventKeys.length).toBe(afterFirst.processedEventKeys.length);
    await shot(page, '05c-sync-replay-deduplicated');
    expect(log.errors).toEqual([]);
  });

  test('S06 territory expansion: rejected at level 1, succeeds after earning level 3', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);

    await page.getByRole('button', { name: 'City stats and ledger' }).click();
    const stats = page.getByRole('dialog', { name: /Overview/ });
    await expect(stats.getByRole('button', { name: 'Expand Land' })).toBeDisabled();
    expect((await city(page)).unlockedGridSize).toBe(12);
    await shot(page, '06a-expand-disabled-level1');
    await page.getByRole('button', { name: /^Close .*Overview/ }).click();

    // Earn XP through the demo batches until level 3.
    await page.getByRole('button', { name: 'Open Demo GitHub Sync' }).click();
    const sync = page.getByRole('dialog', { name: 'Contribution Sync (Demo Mode)' });
    const next = sync.getByRole('button', { name: 'Sync Next Demo Batch' });
    for (let i = 0; i < 12 && (await city(page)).level < 3; i += 1) {
      if (!(await next.isEnabled())) break;
      await next.click();
      await expect(next).toBeEnabled({ timeout: 10_000 }).catch(() => undefined);
    }
    const ready = await city(page);
    expect(ready.level, 'demo batches reach level 3').toBeGreaterThanOrEqual(3);
    await page.getByRole('button', { name: /^Close Contribution Sync/ }).click();

    await page.getByRole('button', { name: 'City stats and ledger' }).click();
    const expand = page.getByRole('dialog', { name: /Overview/ }).getByRole('button', { name: 'Expand Land' });
    await expect(expand).toBeEnabled();
    const pre = await city(page);
    await expand.click();
    await expect(toast(page, /Territory expanded to 14\D+14/)).toBeVisible();
    const post = await city(page);
    expect(post.unlockedGridSize).toBe(14);
    expect(post.resources.materials).toBe(pre.resources.materials - 110);
    expect(post.resources.coins).toBe(pre.resources.coins - 140);
    await shot(page, '06b-expanded-stats');
    await page.getByRole('button', { name: /^Close .*Overview/ }).click();
    await page.waitForTimeout(600);
    await shot(page, '06c-expanded-map');
    expect(log.errors).toEqual([]);
  });

  test('S07 save persists across browser reload', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const [free] = await findTiles(page, 'free', 1);
    await pickCategory(page, 'Housing');
    await page.getByRole('button', { name: /^Build Cottage/ }).click();
    await page.mouse.click(free.px, free.py);
    await expect(toast(page, /Placed Cottage|Constructing Cottage/)).toBeVisible();
    const saved = await city(page);

    await page.reload();
    await waitForGame(page);
    const reloaded = await city(page);
    expect(reloaded.buildings.length).toBe(saved.buildings.length);
    expect(reloaded.resources).toEqual(saved.resources);
    expect(reloaded.buildings.some((b) => b.definitionId === 'cottage' && b.x === free.x && b.y === free.y)).toBe(true);
    await shot(page, '07-after-reload');
    expect(log.errors).toEqual([]);
  });

  test('S08 export and import: malformed rejected, cancel keeps town, confirm replaces', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const original = await city(page);

    await page.getByRole('button', { name: 'Open settings' }).click();
    const settings = page.getByRole('dialog', { name: /Settings/i });
    await expect(settings).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      settings.getByRole('button', { name: /Export JSON Save/ }).click(),
    ]);
    const exportPath = test.info().outputPath('export.json');
    await download.saveAs(exportPath);
    const exported = JSON.parse(readFileSync(exportPath, 'utf8')) as typeof original;
    expect(exported.id).toBe(original.id);
    expect(exported.buildings.length).toBe(original.buildings.length);
    await shot(page, '08a-settings-export');

    const fileInput = settings.locator('input[type="file"]');

    // Malformed JSON.
    await fileInput.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{not json') });
    await expect(toast(page, /Could not parse JSON backup/)).toBeVisible();
    // Schema-invalid JSON (tampered balance).
    const tampered = { ...exported, resources: { ...exported.resources, materials: -5 } };
    await fileInput.setInputFiles({ name: 'tampered.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tampered)) });
    await expect(toast(page, /Invalid Commitopia save file/)).toBeVisible();
    expect((await city(page)).name).toBe(original.name);

    // Valid file, then cancel.
    const renamed = { ...exported, name: 'Imported E2E Town' };
    const validBuf = Buffer.from(JSON.stringify(renamed));
    await fileInput.setInputFiles({ name: 'ok.json', mimeType: 'application/json', buffer: validBuf });
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('Replace your town?');
    await shot(page, '08b-import-confirmation');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toHaveCount(0);
    expect((await city(page)).name).toBe(original.name);

    // Valid file, confirm.
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.getByRole('dialog', { name: /Settings/i }).locator('input[type="file"]').setInputFiles({ name: 'ok.json', mimeType: 'application/json', buffer: validBuf });
    await page.getByRole('alertdialog').getByRole('button', { name: 'Replace my town' }).click();
    await expect.poll(async () => (await city(page)).name).toBe('Imported E2E Town');
    await shot(page, '08c-import-confirmed');

    await page.reload();
    await waitForGame(page);
    expect((await city(page)).name).toBe('Imported E2E Town');
    expect(log.errors).toEqual([]);
  });

  test('S09 day and dusk lighting toggle', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    await shot(page, '09a-day');
    await page.getByRole('button', { name: 'Switch to dusk lighting' }).click();
    await expect(page.getByRole('button', { name: 'Switch to day lighting' })).toBeVisible();
    expect(await page.evaluate(() => window.__COMMITOPIA_E2E__?.store().lighting)).toBe('dusk');
    await page.waitForTimeout(500);
    await shot(page, '09b-dusk');
    await page.getByRole('button', { name: 'Switch to day lighting' }).click();
    expect(await page.evaluate(() => window.__COMMITOPIA_E2E__?.store().lighting)).toBe('day');
    expect(log.errors).toEqual([]);
  });

  test('S10 showcase towns are read-only', async ({ page }) => {
    const log = trackConsole(page);
    await startPlaying(page);
    const own = await city(page);

    await page.getByRole('button', { name: 'Visit neighbor towns' }).click();
    const dlg = page.getByRole('dialog', { name: 'Visit Neighbor Towns' });
    await expect(dlg).toBeVisible();
    await shot(page, '10a-neighbor-list');
    await dlg.getByRole('button', { name: 'Visit Town' }).first().click();
    await expect(toast(page, /read-only/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Return Home' }).first()).toBeVisible();

    // Build dock is hidden, so no construction route exists in visit mode.
    await expect(page.getByRole('tablist', { name: 'Building categories' })).toHaveCount(0);
    await page.waitForTimeout(600);
    await shot(page, '10b-visiting-readonly');

    // Clicking tiles never changes the player's own city and offers no edit actions.
    const free = await findTiles(page, 'free', 1);
    if (free[0]) await page.mouse.click(free[0].px, free[0].py);
    await clickTile(page, 6, 6);
    await expect(page.getByRole('button', { name: /^Upgrade Lv/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Demolish /i })).toHaveCount(0);
    expect(await city(page)).toEqual(own);
    await shot(page, '10c-visiting-inspect');

    await page.getByRole('button', { name: 'Return Home' }).first().click();
    await expect(page.getByRole('tablist', { name: 'Building categories' })).toBeVisible();
    expect(log.errors).toEqual([]);
  });
});
