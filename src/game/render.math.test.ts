import assert from 'node:assert/strict';
import test from 'node:test';
import { gridToIso } from '../game-rules/iso';
import {
  ZOOM_MAX,
  ZOOM_MIN,
  clampMid,
  clampZoom,
  getMapBounds,
  midForZoomAt,
  pinchZoom,
  worldAtScreen,
} from './cameraMath';
import { buildingDepth, citizenDepth, decorDepth, groundDepth, roadDepth } from './renderOrder';

test('depth bands: ground < road < any object, for every tile of a 16x16 map', () => {
  for (let x = 0; x < 16; x++) {
    for (let y = 0; y < 16; y++) {
      assert.ok(groundDepth(x, y) < roadDepth(0, 0));
      assert.ok(roadDepth(x, y) < decorDepth(0, 0));
      assert.ok(roadDepth(x, y) < buildingDepth(0, 0, 1, 1));
    }
  }
});

test('multi-tile buildings sort by their front corner; tall 2x2 hides what is behind it', () => {
  const hall = buildingDepth(6, 6, 2, 2);
  assert.ok(buildingDepth(5, 5, 1, 1) < hall, 'cottage behind the hall');
  assert.ok(buildingDepth(6, 9, 1, 1) > hall, 'building in front of the hall');
  assert.ok(buildingDepth(7, 4, 2, 2) < buildingDepth(6, 6, 2, 2), 'a 2x2 behind another 2x2');
  assert.ok(decorDepth(8, 5) < hall && decorDepth(7, 9) > hall);
});

test('citizens render behind a building they are north of and in front when south of it', () => {
  const hall = buildingDepth(6, 6, 2, 2);
  assert.ok(citizenDepth(6.5, 4.5) < hall);
  assert.ok(citizenDepth(6.5, 8.5) > hall);
  // Mid-step between two tiles is monotonic, so a walking citizen never pops past an object it does not pass.
  assert.ok(citizenDepth(6.4, 8) < citizenDepth(6.6, 8));
});

test('zoom-to-cursor keeps the world point under the cursor fixed', () => {
  const view = { width: 1000, height: 700 };
  const mid = { x: 120, y: -40 };
  for (const [sx, sy] of [[0, 0], [500, 350], [900, 120], [1000, 700]]) {
    for (const [z0, z1] of [[1, 1.5], [1.4, 0.8], [0.72, 2.2]]) {
      const before = worldAtScreen(mid, z0, view, sx, sy);
      const next = midForZoomAt(mid, z0, z1, view, sx, sy);
      const after = worldAtScreen(next, z1, view, sx, sy);
      assert.ok(Math.abs(before.x - after.x) < 1e-9 && Math.abs(before.y - after.y) < 1e-9);
    }
  }
});

test('camera bounds contain the whole island at its corners and clamp far-away centers', () => {
  const b = getMapBounds(16, 0, -120);
  for (const [gx, gy] of [[0, 0], [16, 0], [0, 16], [16, 16]]) {
    const p = gridToIso(gx, gy, 0, -120);
    assert.ok(p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY);
  }
  assert.deepEqual(clampMid({ x: 99999, y: -99999 }, b), { x: b.maxX, y: b.minY });
  assert.deepEqual(clampMid({ x: 10, y: 10 }, b), { x: 10, y: 10 });
});

test('zoom limits and pinch', () => {
  assert.equal(clampZoom(0.1), ZOOM_MIN);
  assert.equal(clampZoom(9), ZOOM_MAX);
  assert.equal(pinchZoom(1, 100, 150), 1.5);
  assert.equal(pinchZoom(1, 0, 150), 1);
  assert.equal(pinchZoom(2, 100, 400), ZOOM_MAX);
});
