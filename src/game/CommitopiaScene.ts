import Phaser from 'phaser';
import type {
  ActiveTool,
  AppScreen,
  CityState,
  CityTile,
  LightingMode,
  PlacedBuilding,
} from '../contracts';
import {
  BUILDING_DEFINITIONS,
  HALF_TILE_H,
  HALF_TILE_W,
  getBuildingAtTile,
  getPathTileCoords,
  getUnlockedBounds,
  gridToIso,
  isTileInUnlockedBounds,
  isoToGrid,
  validateFootprintPlacement,
} from '../game-rules';
import {
  clampMid,
  clampZoom,
  getMapBounds,
  midForZoomAt,
  pinchZoom,
} from './cameraMath';
import { ATLASES, SPRITES, type SpriteKey } from '../../assets/next/generated/spriteMeta';
import {
  WATER_FRAMES,
  anchorWorld,
  bridgeKey,
  buildingKey,
  buildingShadowKey,
  groundKey,
  landOverlayKeys,
  pathMask,
  rimKey,
  roadKey,
  tileHash,
  waterOverlayKeys,
} from '../../assets/next/autotile';
import type { BuildingKey, TerrainKind } from '../../assets/next/types';
import { ATLAS_URLS } from './atlasAssets';
import { registerPixelArtTextures } from './pixelArt';
import {
  OVERLAY_BAND,
  buildingDepth,
  citizenDepth,
  decorDepth,
  groundDepth,
  groundOverlayDepth,
  roadDepth,
  shadowDepth,
} from './renderOrder';

/** Existing decor ids map to several atlas sprites; the pick is a stable per-tile hash (never random). */
const DECOR_SPRITES: Readonly<Record<NonNullable<CityTile['decor']>, readonly SpriteKey[]>> = {
  tree_oak: ['tree_oak_s', 'tree_oak_m', 'tree_oak_l', 'tree_oak_autumn', 'tree_birch', 'tree_blossom'],
  tree_pine: ['tree_pine_s', 'tree_pine_l'],
  bush: ['bush_a', 'bush_berry', 'bush_blossom'],
  flowers: ['flowers_mixed', 'flowers_wild'],
  rock: ['rock_a', 'rock_b'],
};

export interface SceneSnapshot {
  screen: AppScreen;
  city: CityState;
  activeTool: ActiveTool;
  selectedBuildingId: string | null;
  lighting: LightingMode;
  readOnly: boolean;
}

export interface RenderStats {
  /** Display objects owned by the scene (excludes the camera and input plugins). */
  displayObjects: number;
  tileSprites: number;
  objectSprites: number;
  citizens: number;
  /** Listeners registered on the scene input plugin; must stay constant across rebuilds. */
  inputListeners: number;
  /** True while the tile grid overlay is drawn (placement-style tools only). */
  gridVisible: boolean;
}

interface CitizenActor {
  sprite: Phaser.GameObjects.Image;
  palette: number;
  gx: number;
  gy: number;
  targetX: number;
  targetY: number;
  progress: number;
  speed: number;
  stepTimer: number;
  frame: 0 | 1;
}

interface PopBurst {
  x: number;
  y: number;
  vy: number;
  vx: number;
  life: number;
  maxLife: number;
  color: number;
  size: number;
}

const ORIGIN_X = 0;
const ORIGIN_Y = -120;
const TAP_SLOP_MOUSE = 6;
const TAP_SLOP_TOUCH = 12;
const DEFAULT_ZOOM = 1.2;

/** Keyboard focus in a text field must never move the camera or be swallowed by it. */
function isTypingTarget(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}

export class CommitopiaScene extends Phaser.Scene {
  private snapshot: SceneSnapshot | null = null;
  private onTileClick: ((gx: number, gy: number, buildingId: string | null) => void) | null = null;

  private gridGraphics!: Phaser.GameObjects.Graphics;
  private overlayGraphics!: Phaser.GameObjects.Graphics;
  private progressGraphics!: Phaser.GameObjects.Graphics;
  private particleGraphics!: Phaser.GameObjects.Graphics;
  private selectionRing!: Phaser.GameObjects.Graphics;

  private tileSprites: Phaser.GameObjects.Image[] = [];
  private waterSprites: Array<{ sprite: Phaser.GameObjects.Image; gx: number; gy: number }> = [];
  private roadSprites: Phaser.GameObjects.Image[] = [];
  private buildingSprites = new Map<string, Phaser.GameObjects.Image>();
  private decorSprites: Phaser.GameObjects.Image[] = [];
  private citizens: CitizenActor[] = [];
  private bursts: PopBurst[] = [];

  private keys!: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
    w: Phaser.Input.Keyboard.Key;
    a: Phaser.Input.Keyboard.Key;
    s: Phaser.Input.Keyboard.Key;
    d: Phaser.Input.Keyboard.Key;
    plus: Phaser.Input.Keyboard.Key;
    minus: Phaser.Input.Keyboard.Key;
    padPlus: Phaser.Input.Keyboard.Key;
    padMinus: Phaser.Input.Keyboard.Key;
    home: Phaser.Input.Keyboard.Key;
  };

  /** A press that started on the canvas. Presses that start on the HUD never arm a tap. */
  private pressArmed = false;
  private dragMoved = false;
  private panning = false;
  private pinching = false;
  private pinchStartDistance = 0;
  private pinchStartZoom = 1;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragStartMid = { x: 0, y: 0 };
  private hoverTile: { x: number; y: number } | null = null;
  private animTimer = 0;
  private waterFrame = 0;
  private tourAngle = 0;
  private targetZoom = DEFAULT_ZOOM;
  /** Screen point the eased zoom keeps fixed (wheel and pinch); null zooms about the viewport center. */
  private zoomAnchor: { x: number; y: number } | null = null;
  private lastCityKey = '';
  private lastTerrainKey = '';
  private lastToolKey = '';
  private lastOverlayKey = '';
  private lastGridKey = '';
  private cachedPathSet = new Set<string>();
  private hasConstructing = false;
  private isReady = false;
  private terrainTiles: CityTile[] | null = null;

  constructor() {
    super('CommitopiaScene');
  }

  public initSceneCallbacks(
    onTileClick: (gx: number, gy: number, buildingId: string | null) => void,
  ) {
    this.onTileClick = onTileClick;
  }

  preload() {
    for (const a of ATLASES) this.load.atlas(a.key, ATLAS_URLS[a.key].image, ATLAS_URLS[a.key].data);
  }

  /** Adds an atlas sprite with the origin and anchor rule from docs/art/INTEGRATION_GUIDE.md section 3. */
  private addSprite(key: SpriteKey, gx: number, gy: number): Phaser.GameObjects.Image {
    const m = SPRITES[key];
    const p = anchorWorld(gx, gy, m.footprint.w, m.footprint.h, ORIGIN_X, ORIGIN_Y);
    return this.add.image(p.x, p.y, m.atlas, key).setOrigin(m.origin.x, m.origin.y);
  }

  create() {
    // Atlases are generated with 1px extrusion; NEAREST keeps pixel art crisp.
    for (const a of ATLASES) this.textures.get(a.key).setFilter(Phaser.Textures.FilterMode.NEAREST);
    // Only scaffolds and citizens remain procedural (DT-204 replaces them).
    registerPixelArtTextures(this);

    this.cameras.main.setBackgroundColor('#2b5570');

    this.gridGraphics = this.add.graphics().setDepth(OVERLAY_BAND);
    this.selectionRing = this.add.graphics().setDepth(OVERLAY_BAND + 1);
    this.overlayGraphics = this.add.graphics().setDepth(OVERLAY_BAND + 2);
    this.progressGraphics = this.add.graphics().setDepth(OVERLAY_BAND + 3);
    this.particleGraphics = this.add.graphics().setDepth(OVERLAY_BAND + 4);

    this.recenter(false);
    this.cameras.main.setZoom(this.targetZoom);
    this.cameras.main.roundPixels = true;

    // Second pointer enables two-finger pinch on touch screens.
    this.input.addPointer(1);

    // enableCapture=false: capturing W/A/S/D globally would swallow typing in HUD text fields.
    const KC = Phaser.Input.Keyboard.KeyCodes;
    this.keys = this.input.keyboard!.addKeys(
      {
        up: KC.UP,
        down: KC.DOWN,
        left: KC.LEFT,
        right: KC.RIGHT,
        w: KC.W,
        a: KC.A,
        s: KC.S,
        d: KC.D,
        plus: KC.PLUS,
        minus: KC.MINUS,
        padPlus: KC.NUMPAD_ADD,
        padMinus: KC.NUMPAD_SUBTRACT,
        home: KC.HOME,
      },
      false,
    ) as typeof this.keys;

    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);
    this.input.on('wheel', this.onWheel, this);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown, this);

    this.isReady = true;
    if (this.snapshot) {
      this.lastCityKey = '';
      this.lastTerrainKey = '';
      this.lastToolKey = '';
      this.applySnapshot(this.snapshot);
    }
  }

  private onShutdown() {
    this.isReady = false;
    this.clearTerrainSprites();
    this.clearObjectSprites();
    for (const c of this.citizens) c.sprite.destroy();
    this.citizens = [];
    this.bursts = [];
    this.terrainTiles = null;
    this.pressArmed = false;
    this.panning = false;
    this.pinching = false;
  }

  // ---------------------------------------------------------------- input (DT-104)

  private get playing(): boolean {
    return this.snapshot?.screen === 'playing';
  }

  private isTouch(pointer: Phaser.Input.Pointer): boolean {
    return pointer.wasTouch;
  }

  private onPointerDown(pointer: Phaser.Input.Pointer) {
    // Phaser only delivers presses that start on the canvas, so HUD presses never arm a tap.
    const second = this.input.pointer1.isDown && this.input.pointer2.isDown;
    if (second && this.playing) {
      this.pinching = true;
      this.pressArmed = false;
      this.pinchStartDistance = Phaser.Math.Distance.Between(
        this.input.pointer1.x,
        this.input.pointer1.y,
        this.input.pointer2.x,
        this.input.pointer2.y,
      );
      this.pinchStartZoom = this.cameras.main.zoom;
      return;
    }
    this.pressArmed = true;
    this.panning = pointer.rightButtonDown() || pointer.middleButtonDown();
    this.dragMoved = this.panning;
    this.dragStartX = pointer.x;
    this.dragStartY = pointer.y;
    const mid = this.cameras.main.midPoint;
    this.dragStartMid = { x: mid.x, y: mid.y };
  }

  private onPointerMove(pointer: Phaser.Input.Pointer) {
    if (!this.isTouch(pointer)) {
      const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.hoverTile = isoToGrid(worldPt.x, worldPt.y, ORIGIN_X, ORIGIN_Y);
    }

    if (this.pinching && this.playing) {
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;
      if (p1.isDown && p2.isDown) {
        const dist = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
        this.targetZoom = pinchZoom(this.pinchStartZoom, this.pinchStartDistance, dist);
        this.zoomAnchor = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      }
      return;
    }

    if (this.pressArmed && pointer.isDown) {
      const dx = pointer.x - this.dragStartX;
      const dy = pointer.y - this.dragStartY;
      const slop = this.isTouch(pointer) ? TAP_SLOP_TOUCH : TAP_SLOP_MOUSE;
      if (Math.hypot(dx, dy) > slop) this.dragMoved = true;
      if (this.dragMoved && this.playing) {
        const zoom = this.cameras.main.zoom;
        this.setMid({ x: this.dragStartMid.x - dx / zoom, y: this.dragStartMid.y - dy / zoom });
      }
    }
  }

  private onPointerUp(pointer: Phaser.Input.Pointer) {
    if (this.pinching) {
      // A pinch never ends in a tap, even when the first finger lifts last.
      if (!this.input.pointer1.isDown && !this.input.pointer2.isDown) this.pinching = false;
      this.pressArmed = false;
      this.dragMoved = false;
      this.panning = false;
      return;
    }
    const armed = this.pressArmed;
    const wasDrag = this.dragMoved;
    this.pressArmed = false;
    this.dragMoved = false;
    this.panning = false;

    // `armed` guards against a press that began on the HUD and was released over the canvas.
    if (!armed || wasDrag || !pointer.leftButtonReleased() || !this.playing || !this.snapshot) return;

    const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const grid = isoToGrid(worldPt.x, worldPt.y, ORIGIN_X, ORIGIN_Y);
    const size = this.snapshot.city.gridSize;
    if (grid.x >= 0 && grid.y >= 0 && grid.x < size && grid.y < size) {
      const b = getBuildingAtTile(this.snapshot.city, grid.x, grid.y);
      this.onTileClick?.(grid.x, grid.y, b?.id ?? null);
      this.spawnBurst(worldPt.x, worldPt.y, 0xf0be5b, 6);
    } else {
      this.onTileClick?.(-1, -1, null);
    }
  }

  private onWheel(pointer: Phaser.Input.Pointer, _objs: unknown[], _dx: number, dy: number) {
    if (!this.playing) return;
    const step = dy > 0 ? -0.14 : 0.14;
    this.targetZoom = clampZoom(this.targetZoom + step);
    this.zoomAnchor = { x: pointer.x, y: pointer.y };
  }

  private setMid(mid: { x: number; y: number }) {
    const size = this.snapshot?.city.gridSize ?? 16;
    const c = clampMid(mid, getMapBounds(size, ORIGIN_X, ORIGIN_Y));
    this.cameras.main.centerOn(c.x, c.y);
  }

  private mapCenter(): { x: number; y: number } {
    const size = this.snapshot?.city.gridSize ?? 16;
    const c = gridToIso(size / 2 - 0.5, size / 2 - 0.5, ORIGIN_X, ORIGIN_Y);
    return { x: c.x, y: c.y - 10 };
  }

  private recenter(animate: boolean) {
    const c = this.mapCenter();
    if (animate) this.cameras.main.pan(c.x, c.y, 350, 'Sine.easeOut');
    else this.cameras.main.centerOn(c.x, c.y);
    this.targetZoom = DEFAULT_ZOOM;
    this.zoomAnchor = null;
  }

  public applySnapshot(next: SceneSnapshot) {
    const prevCity = this.snapshot?.city;
    const prevScreen = this.snapshot?.screen;
    this.snapshot = next;

    if (!this.isReady || !this.gridGraphics) return;

    const terrainKey = `${next.city.id}|${next.city.unlockedGridSize}|${next.city.terrain?.seed ?? 'legacy'}`;
    const terrainChanged = terrainKey !== this.lastTerrainKey || next.city.tiles !== this.terrainTiles;

    const cityKey = `${next.city.id}|${next.city.unlockedGridSize}|${next.city.buildings
      .map((b) => `${b.id}:${b.x},${b.y},${b.level},${b.status},${b.rotation}`)
      .join(';')}`;

    if (terrainChanged) {
      this.lastTerrainKey = terrainKey;
      this.terrainTiles = next.city.tiles;
      this.rebuildTerrain(next.city);
    }

    if (cityKey !== this.lastCityKey) {
      this.lastCityKey = cityKey;
      // Spawn subtle dust burst when buildings appear or upgrade
      if (prevCity && prevCity.id === next.city.id) {
        for (const b of next.city.buildings) {
          const old = prevCity.buildings.find((o) => o.id === b.id);
          if (!old || old.level < b.level || (old.status === 'constructing' && b.status === 'active')) {
            const def = BUILDING_DEFINITIONS[b.definitionId];
            const pos = gridToIso(b.x + def.footprint.width / 2, b.y + def.footprint.height / 2, ORIGIN_X, ORIGIN_Y);
            this.spawnBurst(pos.x, pos.y + 8, old && old.level < b.level ? 0xffe38f : 0xd6c7ab, 10);
          }
        }
      }
      this.rebuildObjects(next.city);
    }

    const toolKey = `${next.activeTool.kind}|${next.selectedBuildingId ?? ''}`;
    if (toolKey !== this.lastToolKey) {
      this.lastToolKey = toolKey;
      this.drawSelectionHighlight();
    }

    if (prevScreen === 'title' && next.screen === 'playing') {
      this.recenter(true);
    }
  }

  public executeCameraCommand(type: 'zoom_in' | 'zoom_out' | 'recenter') {
    if (!this.cameras?.main) return;
    if (type === 'zoom_in') {
      this.targetZoom = clampZoom(this.targetZoom + 0.22);
      this.zoomAnchor = null;
    } else if (type === 'zoom_out') {
      this.targetZoom = clampZoom(this.targetZoom - 0.22);
      this.zoomAnchor = null;
    } else {
      this.recenter(true);
    }
  }

  /** Viewport-relative pixel of a tile center; used only by the opt-in E2E bridge. */
  public getTileScreenPoint(gx: number, gy: number): { x: number; y: number } {
    const cam = this.cameras.main;
    const world = gridToIso(gx + 0.5, gy + 0.5, ORIGIN_X, ORIGIN_Y);
    return {
      x: (world.x - cam.midPoint.x) * cam.zoom + cam.width / 2,
      y: (world.y - cam.midPoint.y) * cam.zoom + cam.height / 2,
    };
  }

  public getCameraState(): { scrollX: number; scrollY: number; zoom: number } {
    const cam = this.cameras.main;
    return { scrollX: cam.scrollX, scrollY: cam.scrollY, zoom: cam.zoom };
  }

  /** Counts for DT-106 leak and budget checks; read-only. */
  public getRenderStats(): RenderStats {
    return {
      displayObjects: this.children.length,
      tileSprites: this.tileSprites.length,
      objectSprites: this.roadSprites.length + this.buildingSprites.size + this.decorSprites.length,
      citizens: this.citizens.length,
      gridVisible: this.lastGridKey !== 'off' && this.lastGridKey !== '',
      inputListeners: ['pointerdown', 'pointermove', 'pointerup', 'wheel'].reduce(
        (n, ev) => n + this.input.listenerCount(ev),
        0,
      ),
    };
  }

  private spawnBurst(x: number, y: number, color: number, count: number) {
    for (let i = 0; i < count; i++) {
      this.bursts.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 60,
        vy: -25 - Math.random() * 45,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.25,
        color,
        size: Math.random() > 0.4 ? 3 : 2,
      });
    }
  }

  private clearTerrainSprites() {
    for (const s of this.tileSprites) s.destroy();
    for (const s of this.decorSprites) s.destroy();
    this.tileSprites = [];
    this.waterSprites = [];
    this.decorSprites = [];
  }

  private clearObjectSprites() {
    for (const s of this.roadSprites) s.destroy();
    for (const s of this.buildingSprites.values()) s.destroy();
    this.roadSprites = [];
    this.buildingSprites.clear();
  }

  /** Ground tiles, shoreline/blend overlays and natural decor. Rebuilt only when terrain or territory changes. */
  private rebuildTerrain(city: CityState) {
    this.clearTerrainSprites();

    const size = city.gridSize;
    const at = (x: number, y: number): TerrainKind | null =>
      x < 0 || y < 0 || x >= size || y >= size ? null : city.tiles[y * size + x].terrain;

    for (const tile of city.tiles) {
      const { x, y } = tile;
      const unlocked = isTileInUnlockedBounds(x, y, size, city.unlockedGridSize);
      const nb = (dx: number, dy: number): TerrainKind | null => at(x + dx, y + dy);

      // Grass on the camera-facing map border uses the rim sprite (sand, stone and water have none).
      const rim = tile.terrain === 'grass' ? rimKey(at(x, y + 1) === null, at(x + 1, y) === null) : null;
      const key =
        rim ?? groundKey(tile.terrain, x, y, { locked: tile.terrain === 'grass' && !unlocked, waterFrame: this.waterFrame });
      const sprite = this.addSprite(key, x, y).setDepth(groundDepth(x, y));
      this.tileSprites.push(sprite);
      if (tile.terrain === 'water') this.waterSprites.push({ sprite, gx: x, gy: y });

      const overlays =
        tile.terrain === 'water'
          ? waterOverlayKeys((dx, dy) => {
              const n = nb(dx, dy);
              return n !== null && n !== 'water';
            })
          : landOverlayKeys(tile.terrain, nb);
      for (const o of overlays) {
        this.tileSprites.push(this.addSprite(o, x, y).setDepth(groundOverlayDepth(x, y)));
      }

      if (tile.decor) {
        const options = DECOR_SPRITES[tile.decor];
        const pick = options[Math.floor(tileHash(x, y, 3) * options.length)];
        const dSprite = this.addSprite(pick, x, y).setDepth(decorDepth(x, y));
        if (!unlocked) dSprite.setAlpha(0.75);
        this.decorSprites.push(dSprite);
      }
    }
    this.lastOverlayKey = '';
    this.lastGridKey = '';
  }

  /** Roads, bridges, buildings (with shadows) and citizens. */
  private rebuildObjects(city: CityState) {
    this.clearObjectSprites();

    this.lastOverlayKey = '';
    this.cachedPathSet = getPathTileCoords(city);
    this.hasConstructing = city.buildings.some((b) => b.status === 'constructing');
    if (!this.hasConstructing) {
      this.progressGraphics.clear();
    }
    const pathSet = new Set<string>();
    for (const b of city.buildings) {
      if (b.definitionId === 'road' || b.definitionId === 'bridge') {
        pathSet.add(`${b.x},${b.y}`);
      }
    }

    for (const b of city.buildings) {
      if (b.definitionId !== 'road' && b.definitionId !== 'bridge') continue;
      const mask = pathMask((dx, dy) => pathSet.has(`${b.x + dx},${b.y + dy}`));
      if (b.definitionId === 'road') {
        this.roadSprites.push(this.addSprite(roadKey(mask), b.x, b.y).setDepth(roadDepth(b.x, b.y) + 0.5));
      } else if (b.status === 'constructing') {
        const anchor = gridToIso(b.x + 1, b.y + 1, ORIGIN_X, ORIGIN_Y);
        this.roadSprites.push(
          this.add.image(anchor.x, anchor.y, 'scaffold_1x1').setOrigin(0.5, 80 / 96).setDepth(roadDepth(b.x, b.y) + 0.6),
        );
      } else {
        this.roadSprites.push(this.addSprite(bridgeKey(mask), b.x, b.y).setDepth(roadDepth(b.x, b.y) + 0.6));
      }
    }

    for (const b of city.buildings) {
      const def = BUILDING_DEFINITIONS[b.definitionId];
      if (def.isPath) continue;
      const { width: fw, height: fh } = def.footprint;
      const depth = buildingDepth(b.x, b.y, fw, fh);

      if (b.status === 'constructing') {
        const anchor = gridToIso(b.x + fw, b.y + fh, ORIGIN_X, ORIGIN_Y);
        const sprite = this.add
          .image(anchor.x, anchor.y, fw === 2 ? 'scaffold_2x2' : 'scaffold_1x1')
          .setOrigin(0.5, fw === 2 ? 112 / 128 : 80 / 96)
          .setDepth(depth);
        this.buildingSprites.set(b.id, sprite);
        continue;
      }

      // No mirroring for rotatable buildings: the art light comes from the left, so a flipped sprite is wrong.
      const id = b.definitionId as BuildingKey;
      const shadow = this.addSprite(buildingShadowKey(id, b.level), b.x, b.y).setDepth(shadowDepth(b.x, b.y, fw, fh));
      this.roadSprites.push(shadow);
      this.buildingSprites.set(b.id, this.addSprite(buildingKey(id, b.level), b.x, b.y).setDepth(depth));
    }

    this.syncCitizens(city);
    this.drawSelectionHighlight();
  }

  private syncCitizens(city: CityState) {
    const pathTiles = Array.from(getPathTileCoords(city)).map((key) => {
      const [x, y] = key.split(',').map(Number);
      return { x, y };
    });

    const targetCount = Math.min(
      14,
      pathTiles.length > 0 ? Math.max(3, Math.floor(city.buildings.length * 0.7)) : 0,
    );

    if (pathTiles.length === 0) {
      for (const c of this.citizens) c.sprite.destroy();
      this.citizens = [];
      return;
    }

    while (this.citizens.length > targetCount) {
      const removed = this.citizens.pop();
      removed?.sprite.destroy();
    }

    while (this.citizens.length < targetCount) {
      const start = pathTiles[this.citizens.length % pathTiles.length];
      const palette = this.citizens.length % 4;
      const iso = gridToIso(start.x + 0.5, start.y + 0.5, ORIGIN_X, ORIGIN_Y);
      const sprite = this.add
        .image(iso.x, iso.y, `citizen_${palette}_0`)
        .setOrigin(0.5, 20 / 24)
        .setDepth(citizenDepth(start.x, start.y));
      this.citizens.push({
        sprite,
        palette,
        gx: start.x,
        gy: start.y,
        targetX: start.x,
        targetY: start.y,
        progress: 1,
        speed: 0.75 + (this.citizens.length % 3) * 0.16,
        stepTimer: 0,
        frame: 0,
      });
    }
  }

  private drawSelectionHighlight() {
    this.selectionRing.clear();
    if (!this.snapshot?.selectedBuildingId) return;
    const b = this.snapshot.city.buildings.find(
      (x) => x.id === this.snapshot!.selectedBuildingId,
    );
    if (!b) return;
    this.strokeFootprint(
      this.selectionRing,
      b.x,
      b.y,
      BUILDING_DEFINITIONS[b.definitionId].footprint.width,
      BUILDING_DEFINITIONS[b.definitionId].footprint.height,
      0xf0be5b,
      0xf0be5b,
      0.16,
      2,
    );
  }

  private strokeFootprint(
    g: Phaser.GameObjects.Graphics,
    gx: number,
    gy: number,
    w: number,
    h: number,
    lineColor: number,
    fillColor: number,
    fillAlpha: number,
    lineWidth = 2,
  ) {
    const pTop = gridToIso(gx, gy, ORIGIN_X, ORIGIN_Y);
    const pRight = gridToIso(gx + w, gy, ORIGIN_X, ORIGIN_Y);
    const pBot = gridToIso(gx + w, gy + h, ORIGIN_X, ORIGIN_Y);
    const pLeft = gridToIso(gx, gy + h, ORIGIN_X, ORIGIN_Y);

    g.fillStyle(fillColor, fillAlpha);
    g.beginPath();
    g.moveTo(pTop.x, pTop.y);
    g.lineTo(pRight.x, pRight.y);
    g.lineTo(pBot.x, pBot.y);
    g.lineTo(pLeft.x, pLeft.y);
    g.closePath();
    g.fillPath();

    g.lineStyle(lineWidth, lineColor, 0.95);
    g.strokePath();
  }

  /** Tile grid inside the unlocked territory, drawn only while a placement-style tool is active. */
  private updateGrid() {
    if (!this.snapshot) return;
    const { city, activeTool, screen } = this.snapshot;
    const show = screen === 'playing' && activeTool.kind !== 'select';
    const gridKey = show ? `${city.unlockedGridSize}|${city.gridSize}` : 'off';
    if (gridKey === this.lastGridKey) return;
    this.lastGridKey = gridKey;
    this.gridGraphics.clear();
    if (!show) return;

    const b = getUnlockedBounds(city.gridSize, city.unlockedGridSize);
    this.gridGraphics.lineStyle(1, 0xffffff, 0.14);
    this.gridGraphics.beginPath();
    for (let i = 0; i <= b.maxX - b.minX + 1; i++) {
      const a = gridToIso(b.minX + i, b.minY, ORIGIN_X, ORIGIN_Y);
      const z = gridToIso(b.minX + i, b.maxY + 1, ORIGIN_X, ORIGIN_Y);
      this.gridGraphics.moveTo(a.x, a.y);
      this.gridGraphics.lineTo(z.x, z.y);
    }
    for (let j = 0; j <= b.maxY - b.minY + 1; j++) {
      const a = gridToIso(b.minX, b.minY + j, ORIGIN_X, ORIGIN_Y);
      const z = gridToIso(b.maxX + 1, b.minY + j, ORIGIN_X, ORIGIN_Y);
      this.gridGraphics.moveTo(a.x, a.y);
      this.gridGraphics.lineTo(z.x, z.y);
    }
    this.gridGraphics.strokePath();
  }

  private updateOverlays() {
    if (!this.snapshot) return;
    const { city, activeTool, screen } = this.snapshot;

    const toolId =
      activeTool.kind === 'build'
        ? activeTool.definitionId
        : activeTool.kind === 'relocate'
        ? activeTool.buildingId
        : '';
    const overlayKey = `${screen}|${city.unlockedGridSize}|${activeTool.kind}|${toolId}|${this.hoverTile?.x ?? -9},${this.hoverTile?.y ?? -9}`;

    if (overlayKey !== this.lastOverlayKey) {
      this.lastOverlayKey = overlayKey;
      this.overlayGraphics.clear();

      // Subtle territory border outline when unlocked area < full grid
      if (city.unlockedGridSize < city.gridSize) {
        const b = getUnlockedBounds(city.gridSize, city.unlockedGridSize);
        const pTop = gridToIso(b.minX, b.minY, ORIGIN_X, ORIGIN_Y);
        const pRight = gridToIso(b.maxX + 1, b.minY, ORIGIN_X, ORIGIN_Y);
        const pBot = gridToIso(b.maxX + 1, b.maxY + 1, ORIGIN_X, ORIGIN_Y);
        const pLeft = gridToIso(b.minX, b.maxY + 1, ORIGIN_X, ORIGIN_Y);
        this.overlayGraphics.lineStyle(2, 0xf2dfad, 0.55);
        this.overlayGraphics.beginPath();
        this.overlayGraphics.moveTo(pTop.x, pTop.y);
        this.overlayGraphics.lineTo(pRight.x, pRight.y);
        this.overlayGraphics.lineTo(pBot.x, pBot.y);
        this.overlayGraphics.lineTo(pLeft.x, pLeft.y);
        this.overlayGraphics.closePath();
        this.overlayGraphics.strokePath();
      }

      // Placement / relocate / demolish hover preview. The select tool shows no hover grid.
      if (screen === 'playing' && this.hoverTile && !this.snapshot.readOnly) {
        const { x, y } = this.hoverTile;
        if (x >= 0 && y >= 0 && x < city.gridSize && y < city.gridSize) {
          if (activeTool.kind === 'build') {
            const def = BUILDING_DEFINITIONS[activeTool.definitionId];
            const check = validateFootprintPlacement(city, def, x, y);
            const color = check.valid ? 0x5be095 : 0xe0584e;
            this.strokeFootprint(this.overlayGraphics, x, y, def.footprint.width, def.footprint.height, color, color, 0.28, 2);
          } else if (activeTool.kind === 'relocate') {
            const moving = city.buildings.find((b) => b.id === activeTool.buildingId);
            if (moving) {
              const def = BUILDING_DEFINITIONS[moving.definitionId];
              const check = validateFootprintPlacement(city, def, x, y, moving.id);
              const color = check.valid ? 0x62d6f5 : 0xe0584e;
              this.strokeFootprint(this.overlayGraphics, x, y, def.footprint.width, def.footprint.height, color, color, 0.28, 2);
            }
          } else if (activeTool.kind === 'demolish') {
            this.strokeFootprint(this.overlayGraphics, x, y, 1, 1, 0xe0584e, 0xe0584e, 0.25, 2);
          }
        }
      }
    }

    if (!this.hasConstructing) return;
    this.progressGraphics.clear();
    // Construction progress bars over active scaffolds
    const now = Date.now();
    for (const b of city.buildings) {
      if (b.status !== 'constructing') continue;
      const def = BUILDING_DEFINITIONS[b.definitionId];
      const total = Math.max(1, b.buildEndsAt - b.buildStartedAt);
      const ratio = Phaser.Math.Clamp((now - b.buildStartedAt) / total, 0, 1);
      const center = gridToIso(
        b.x + def.footprint.width / 2,
        b.y + def.footprint.height / 2,
        ORIGIN_X,
        ORIGIN_Y,
      );
      const barW = 36;
      const barH = 5;
      const bx = center.x - barW / 2;
      const by = center.y - 34;
      this.progressGraphics.fillStyle(0x1b1713, 0.9);
      this.progressGraphics.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      this.progressGraphics.fillStyle(0x5be095, 1);
      this.progressGraphics.fillRect(bx, by, barW * ratio, barH);
    }
  }

  private updateCitizens(dt: number) {
    if (!this.snapshot || this.citizens.length === 0) return;
    const pathSet = this.cachedPathSet;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    for (const c of this.citizens) {
      c.stepTimer += dt;
      if (c.stepTimer > 0.24) {
        c.stepTimer = 0;
        c.frame = c.frame === 0 ? 1 : 0;
        c.sprite.setTexture(`citizen_${c.palette}_${c.frame}`);
      }

      if (c.progress >= 1) {
        const candidates = dirs
          .map(([dx, dy]) => ({ x: c.targetX + dx, y: c.targetY + dy }))
          .filter((p) => pathSet.has(`${p.x},${p.y}`));
        c.gx = c.targetX;
        c.gy = c.targetY;
        if (candidates.length > 0) {
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          c.targetX = pick.x;
          c.targetY = pick.y;
          c.progress = 0;
        }
      } else {
        c.progress = Math.min(1, c.progress + dt * c.speed);
      }

      const curX = Phaser.Math.Linear(c.gx, c.targetX, c.progress);
      const curY = Phaser.Math.Linear(c.gy, c.targetY, c.progress);
      const iso = gridToIso(curX + 0.5, curY + 0.5, ORIGIN_X, ORIGIN_Y);
      c.sprite.setPosition(iso.x, iso.y);
      c.sprite.setDepth(citizenDepth(curX, curY));
      c.sprite.setFlipX(c.targetX < c.gx || c.targetY > c.gy);
    }
  }

  private updateParticles(dt: number) {
    if (this.bursts.length === 0) return;
    this.particleGraphics.clear();
    const alive: PopBurst[] = [];
    for (const p of this.bursts) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt;
      const alpha = 1 - p.life / p.maxLife;
      this.particleGraphics.fillStyle(p.color, alpha);
      this.particleGraphics.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      alive.push(p);
    }
    this.bursts = alive;
    if (alive.length === 0) {
      this.particleGraphics.clear();
    }
  }

  private updateKeyboard(dt: number) {
    const cam = this.cameras.main;
    if (isTypingTarget()) return;
    const k = this.keys;

    let vx = 0;
    let vy = 0;
    if (k.left.isDown || k.a.isDown) vx -= 1;
    if (k.right.isDown || k.d.isDown) vx += 1;
    if (k.up.isDown || k.w.isDown) vy -= 1;
    if (k.down.isDown || k.s.isDown) vy += 1;
    if (vx !== 0 || vy !== 0) {
      const panSpeed = 340 / cam.zoom;
      const mid = cam.midPoint;
      this.setMid({ x: mid.x + vx * panSpeed * dt, y: mid.y + vy * panSpeed * dt });
    }

    const JustDown = Phaser.Input.Keyboard.JustDown;
    if (JustDown(k.plus) || JustDown(k.padPlus)) this.executeCameraCommand('zoom_in');
    if (JustDown(k.minus) || JustDown(k.padMinus)) this.executeCameraCommand('zoom_out');
    if (JustDown(k.home)) this.executeCameraCommand('recenter');
  }

  update(_time: number, rawDelta: number) {
    const dt = Math.min(rawDelta / 1000, 0.05);
    const cam = this.cameras.main;

    // Gentle camera tour on title screen; offset slightly so top-left lockup stays in calm ocean
    if (this.snapshot?.screen === 'title') {
      this.tourAngle += dt * 0.14;
      const center = this.mapCenter();
      cam.centerOn(
        center.x - 105 + Math.sin(this.tourAngle) * 30,
        center.y - 22 + Math.cos(this.tourAngle * 0.7) * 10,
      );
      cam.setZoom(1.06);
    } else if (this.snapshot?.screen === 'playing') {
      this.updateKeyboard(dt);
      // Eased zoom. With an anchor (wheel, pinch) the world point under the cursor stays put.
      const prevZoom = cam.zoom;
      const nextZoom = Phaser.Math.Linear(prevZoom, this.targetZoom, Math.min(1, dt * 10));
      if (nextZoom !== prevZoom) {
        cam.setZoom(nextZoom);
        if (this.zoomAnchor) {
          const view = { width: cam.width, height: cam.height };
          const mid = midForZoomAt(cam.midPoint, prevZoom, nextZoom, view, this.zoomAnchor.x, this.zoomAnchor.y);
          this.setMid(mid);
        }
      } else {
        this.zoomAnchor = null;
      }
    }

    // Animated water shimmer
    this.animTimer += dt;
    // Atlas water has 4 frames at about 3 fps; all water sprites advance together so the surface never tears.
    if (this.animTimer > 0.33) {
      this.animTimer = 0;
      this.waterFrame = (this.waterFrame + 1) % WATER_FRAMES;
      for (const w of this.waterSprites) {
        w.sprite.setFrame(groundKey('water', w.gx, w.gy, { waterFrame: this.waterFrame }));
      }
    }

    this.updateCitizens(dt);
    this.updateGrid();
    this.updateOverlays();
    this.updateParticles(dt);
  }
}

export type { PlacedBuilding };
export { HALF_TILE_W, HALF_TILE_H };
