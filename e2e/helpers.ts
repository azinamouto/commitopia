import { expect, type Locator, type Page } from '@playwright/test';
import type { CityState } from '../src/contracts';

export const SHOTS = 'docs/screenshots';

export interface ConsoleLog {
  errors: string[];
}

/** Collects uncaught page errors and console.error output so a test can assert none occurred. */
export function trackConsole(page: Page): ConsoleLog {
  const log: ConsoleLog = { errors: [] };
  page.on('pageerror', (e) => log.errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') log.errors.push(`console.error: ${m.text()}`);
  });
  return log;
}

export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

export async function startPlaying(page: Page): Promise<void> {
  await page.goto('/?autostart=1');
  await waitForGame(page);
}

export async function waitForGame(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean(window.__COMMITOPIA_E2E__));
  await expect(page.getByTestId('commitopia-canvas-host').locator('canvas')).toBeVisible();
  // Let the first scene snapshot render before reading geometry.
  await page.waitForTimeout(600);
}

export function city(page: Page): Promise<CityState> {
  return page.evaluate(() => {
    const bridge = window.__COMMITOPIA_E2E__;
    if (!bridge) throw new Error('E2E bridge missing');
    return bridge.city();
  });
}

export function cameraState(page: Page) {
  return page.evaluate(() => {
    const bridge = window.__COMMITOPIA_E2E__;
    if (!bridge) throw new Error('E2E bridge missing');
    return bridge.camera();
  });
}

export function toast(page: Page, text: string | RegExp): Locator {
  return page.getByRole('status').filter({ hasText: text }).first();
}

export interface TilePoint {
  x: number;
  y: number;
  px: number;
  py: number;
}

/**
 * Screen-clickable tiles (canvas is the top element at the pixel) that satisfy a predicate,
 * ordered by closeness to the map center.
 */
export async function findTiles(
  page: Page,
  kind: 'free' | 'locked',
  limit = 6,
): Promise<TilePoint[]> {
  return page.evaluate(
    ({ kind: k, limit: n }) => {
      const bridge = window.__COMMITOPIA_E2E__;
      if (!bridge) throw new Error('E2E bridge missing');
      const c = bridge.city();
      const margin = Math.floor((c.gridSize - c.unlockedGridSize) / 2);
      const lo = margin;
      const hi = margin + c.unlockedGridSize - 1;
      const out: Array<{ x: number; y: number; px: number; py: number; d: number }> = [];
      const rect = document.querySelector('canvas')?.getBoundingClientRect();
      if (!rect) throw new Error('no canvas');
      for (const t of c.tiles) {
        const inside = t.x >= lo && t.x <= hi && t.y >= lo && t.y <= hi;
        if (k === 'locked' && inside) continue;
        if (k === 'free') {
          if (!inside || t.terrain !== 'grass') continue;
          // Conservative clearance: footprints reach up to 2 tiles right/down of a building origin.
          const near = c.buildings.some((b) => t.x >= b.x - 1 && t.x <= b.x + 2 && t.y >= b.y - 1 && t.y <= b.y + 2);
          if (near) continue;
        }
        const p = bridge.tileToClient(t.x, t.y);
        const px = rect.left + p.x;
        const py = rect.top + p.y;
        if (px < 5 || py < 5 || px > rect.width - 5 || py > rect.height - 5) continue;
        const top = document.elementFromPoint(px, py);
        if (!top || top.tagName !== 'CANVAS') continue;
        const d = Math.hypot(t.x - 7.5, t.y - 7.5);
        out.push({ x: t.x, y: t.y, px, py, d });
      }
      out.sort((a, b) => a.d - b.d);
      return out.slice(0, n).map(({ x, y, px, py }) => ({ x, y, px, py }));
    },
    { kind, limit },
  );
}

export async function tilePoint(page: Page, x: number, y: number): Promise<{ px: number; py: number }> {
  return page.evaluate(
    ({ x: gx, y: gy }) => {
      const bridge = window.__COMMITOPIA_E2E__;
      const rect = document.querySelector('canvas')?.getBoundingClientRect();
      if (!bridge || !rect) throw new Error('bridge/canvas missing');
      const p = bridge.tileToClient(gx, gy);
      return { px: rect.left + p.x, py: rect.top + p.y };
    },
    { x, y },
  );
}

export async function clickTile(page: Page, x: number, y: number): Promise<void> {
  const { px, py } = await tilePoint(page, x, y);
  await page.mouse.click(px, py);
}

export async function pickCategory(page: Page, label: string): Promise<void> {
  await page.getByRole('tab', { name: label, exact: true }).click();
}

export async function openModalByLabel(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: label }).click();
}
