import Phaser from 'phaser';
import type {
  ActiveTool,
  AppScreen,
  CityState,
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
import { registerPixelArtTextures } from './pixelArt';

export interface SceneSnapshot {
  screen: AppScreen;
  city: CityState;
  activeTool: ActiveTool;
  selectedBuildingId: string | null;
  lighting: LightingMode;
  readOnly: boolean;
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

export class CommitopiaScene extends Phaser.Scene {
  private snapshot: SceneSnapshot | null = null;
  private onTileClick: ((gx: number, gy: number, buildingId: string | null) => void) | null = null;

  private tileLayer!: Phaser.GameObjects.Layer;
  private roadLayer!: Phaser.GameObjects.Layer;
  private worldLayer!: Phaser.GameObjects.Layer;
  private citizenLayer!: Phaser.GameObjects.Layer;
  private overlayGraphics!: Phaser.GameObjects.Graphics;
  private progressGraphics!: Phaser.GameObjects.Graphics;
  private particleGraphics!: Phaser.GameObjects.Graphics;

  private tileSprites: Phaser.GameObjects.Image[] = [];
  private waterSprites: Array<{ sprite: Phaser.GameObjects.Image; gx: number; gy: number }> = [];
  private roadSprites: Phaser.GameObjects.Image[] = [];
  private buildingSprites = new Map<string, Phaser.GameObjects.Image>();
  private decorSprites: Phaser.GameObjects.Image[] = [];
  private selectionRing!: Phaser.GameObjects.Graphics;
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
  };

  private dragging = false;
  private dragMoved = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private camStartX = 0;
  private camStartY = 0;
  private hoverTile: { x: number; y: number } | null = null;
  private animTimer = 0;
  private waterPhase: 0 | 1 = 0;
  private tourAngle = 0;
  private targetZoom = 1.15;
  private lastCityKey = '';
  private lastToolKey = '';
  private lastOverlayKey = '';
  private cachedPathSet = new Set<string>();
  private hasConstructing = false;
  private isReady = false;

  constructor() {
    super('CommitopiaScene');
  }

  public initSceneCallbacks(
    onTileClick: (gx: number, gy: number, buildingId: string | null) => void,
  ) {
    this.onTileClick = onTileClick;
  }

  create() {
    registerPixelArtTextures(this);

    // Subtle sunlit ocean background gradient via layered graphics
    this.cameras.main.setBackgroundColor('#2b5570');

    this.tileLayer = this.add.layer().setDepth(1);
    this.roadLayer = this.add.layer().setDepth(2);
    this.worldLayer = this.add.layer().setDepth(3);
    this.citizenLayer = this.add.layer().setDepth(4);
    this.selectionRing = this.add.graphics().setDepth(5);
    this.overlayGraphics = this.add.graphics().setDepth(6);
    this.progressGraphics = this.add.graphics().setDepth(7);
    this.particleGraphics = this.add.graphics().setDepth(8);

    const center = gridToIso(7.5, 7.5, ORIGIN_X, ORIGIN_Y);
    this.cameras.main.centerOn(center.x, center.y - 10);
    this.cameras.main.setZoom(this.targetZoom);
    this.cameras.main.roundPixels = true;

    this.keys = this.input.keyboard!.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.UP,
      down: Phaser.Input.Keyboard.KeyCodes.DOWN,
      left: Phaser.Input.Keyboard.KeyCodes.LEFT,
      right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
      w: Phaser.Input.Keyboard.KeyCodes.W,
      a: Phaser.Input.Keyboard.KeyCodes.A,
      s: Phaser.Input.Keyboard.KeyCodes.S,
      d: Phaser.Input.Keyboard.KeyCodes.D,
    }) as typeof this.keys;

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown()) {
        this.dragging = true;
        this.dragMoved = true;
      } else {
        this.dragging = true;
        this.dragMoved = false;
      }
      this.dragStartX = pointer.x;
      this.dragStartY = pointer.y;
      this.camStartX = this.cameras.main.scrollX;
      this.camStartY = this.cameras.main.scrollY;
    });

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.hoverTile = isoToGrid(worldPt.x, worldPt.y, ORIGIN_X, ORIGIN_Y);

      if (this.dragging && pointer.isDown) {
        const dx = pointer.x - this.dragStartX;
        const dy = pointer.y - this.dragStartY;
        if (Math.hypot(dx, dy) > 6) {
          this.dragMoved = true;
        }
        if (this.dragMoved && this.snapshot?.screen === 'playing') {
          this.cameras.main.scrollX = this.camStartX - dx / this.cameras.main.zoom;
          this.cameras.main.scrollY = this.camStartY - dy / this.cameras.main.zoom;
          this.clampCamera();
        }
      }
    });

    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      const wasDrag = this.dragMoved;
      this.dragging = false;
      this.dragMoved = false;

      if (!wasDrag && pointer.leftButtonReleased() && this.snapshot?.screen === 'playing') {
        const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const grid = isoToGrid(worldPt.x, worldPt.y, ORIGIN_X, ORIGIN_Y);
        if (
          grid.x >= 0 &&
          grid.y >= 0 &&
          grid.x < this.snapshot.city.gridSize &&
          grid.y < this.snapshot.city.gridSize
        ) {
          const b = getBuildingAtTile(this.snapshot.city, grid.x, grid.y);
          this.onTileClick?.(grid.x, grid.y, b?.id ?? null);
          this.spawnBurst(worldPt.x, worldPt.y, 0xf0be5b, 6);
        } else {
          this.onTileClick?.(-1, -1, null);
        }
      }
    });

    this.input.on(
      'wheel',
      (_pointer: Phaser.Input.Pointer, _objs: unknown[], _dx: number, dy: number) => {
        if (this.snapshot?.screen !== 'playing') return;
        const factor = dy > 0 ? -0.14 : 0.14;
        this.targetZoom = Phaser.Math.Clamp(this.targetZoom + factor, 0.72, 2.2);
      },
    );

    this.isReady = true;
    if (this.snapshot) {
      this.lastCityKey = '';
      this.lastToolKey = '';
      this.applySnapshot(this.snapshot);
    }
  }

  public applySnapshot(next: SceneSnapshot) {
    const prevCity = this.snapshot?.city;
    const prevScreen = this.snapshot?.screen;
    this.snapshot = next;

    if (!this.isReady || !this.tileLayer) return;

    const cityKey = `${next.city.id}|${next.city.unlockedGridSize}|${next.city.buildings
      .map((b) => `${b.id}:${b.x},${b.y},${b.level},${b.status},${b.rotation}`)
      .join(';')}`;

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
      this.rebuildWorld(next.city);
    }

    const toolKey = `${next.activeTool.kind}|${next.selectedBuildingId ?? ''}`;
    if (toolKey !== this.lastToolKey) {
      this.lastToolKey = toolKey;
      this.drawSelectionHighlight();
    }

    if (prevScreen === 'title' && next.screen === 'playing') {
      const center = gridToIso(7.5, 7.5, ORIGIN_X, ORIGIN_Y);
      this.cameras.main.pan(center.x, center.y - 10, 420, 'Sine.easeOut');
      this.targetZoom = 1.2;
    }
  }

  public executeCameraCommand(type: 'zoom_in' | 'zoom_out' | 'recenter') {
    if (!this.cameras?.main) return;
    if (type === 'zoom_in') {
      this.targetZoom = Phaser.Math.Clamp(this.targetZoom + 0.22, 0.72, 2.2);
    } else if (type === 'zoom_out') {
      this.targetZoom = Phaser.Math.Clamp(this.targetZoom - 0.22, 0.72, 2.2);
    } else {
      const center = gridToIso(7.5, 7.5, ORIGIN_X, ORIGIN_Y);
      this.cameras.main.pan(center.x, center.y - 10, 350, 'Sine.easeOut');
      this.targetZoom = 1.2;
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

  private clampCamera() {
    const cam = this.cameras.main;
    cam.scrollX = Phaser.Math.Clamp(cam.scrollX, -620, 620);
    cam.scrollY = Phaser.Math.Clamp(cam.scrollY, -340, 420);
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

  private clearWorldSprites() {
    for (const s of this.tileSprites) s.destroy();
    for (const s of this.roadSprites) s.destroy();
    for (const s of this.decorSprites) s.destroy();
    for (const s of this.buildingSprites.values()) s.destroy();
    this.tileSprites = [];
    this.waterSprites = [];
    this.roadSprites = [];
    this.decorSprites = [];
    this.buildingSprites.clear();
  }

  private rebuildWorld(city: CityState) {
    this.clearWorldSprites();

    // Build lookup of path tiles for road auto-tiling and cache walkable graph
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

    // 1. Terrain tiles
    for (const tile of city.tiles) {
      const pos = gridToIso(tile.x, tile.y, ORIGIN_X, ORIGIN_Y);
      const unlocked = isTileInUnlockedBounds(
        tile.x,
        tile.y,
        city.gridSize,
        city.unlockedGridSize,
      );

      let key = (tile.x + tile.y) % 2 === 0 ? 'terrain_grass_0' : 'terrain_grass_1';
      if (tile.terrain === 'water') {
        key = `terrain_water_${this.waterPhase}`;
      } else if (tile.terrain === 'stone') {
        key = 'terrain_stone';
      } else if (tile.terrain === 'sand') {
        key = 'terrain_sand';
      } else if (!unlocked) {
        key = 'terrain_grass_locked';
      }

      const sprite = this.add
        .image(pos.x, pos.y, key)
        .setOrigin(0.5, 0)
        .setDepth(tile.x + tile.y);
      this.tileLayer.add(sprite);
      this.tileSprites.push(sprite);

      if (tile.terrain === 'water') {
        this.waterSprites.push({ sprite, gx: tile.x, gy: tile.y });
      }

      // Natural decoration props
      if (tile.decor) {
        const dSprite = this.add
          .image(pos.x, pos.y + HALF_TILE_H, `decor_${tile.decor}`)
          .setOrigin(0.5, 48 / 64)
          .setDepth((tile.x + tile.y) * 10 + 2);
        if (!unlocked) dSprite.setAlpha(0.75);
        this.worldLayer.add(dSprite);
        this.decorSprites.push(dSprite);
      }
    }

    // 2. Roads & Bridges
    for (const b of city.buildings) {
      const pos = gridToIso(b.x, b.y, ORIGIN_X, ORIGIN_Y);
      if (b.definitionId === 'road') {
        let mask = 0;
        if (pathSet.has(`${b.x},${b.y - 1}`)) mask |= 1;
        if (pathSet.has(`${b.x + 1},${b.y}`)) mask |= 2;
        if (pathSet.has(`${b.x},${b.y + 1}`)) mask |= 4;
        if (pathSet.has(`${b.x - 1},${b.y}`)) mask |= 8;
        const rSprite = this.add
          .image(pos.x, pos.y, `road_${mask}`)
          .setOrigin(0.5, 0)
          .setDepth(b.x + b.y + 0.5);
        this.roadLayer.add(rSprite);
        this.roadSprites.push(rSprite);
      } else if (b.definitionId === 'bridge') {
        const brSprite = this.add
          .image(pos.x, pos.y, b.status === 'constructing' ? 'scaffold_1x1' : 'bridge_1')
          .setOrigin(0.5, b.status === 'constructing' ? 80 / 96 : 0)
          .setDepth((b.x + b.y) * 10 + 1);
        this.roadLayer.add(brSprite);
        this.roadSprites.push(brSprite);
      }
    }

    // 3. Buildings sorted by painter's depth
    const nonPath = city.buildings
      .filter((b) => !BUILDING_DEFINITIONS[b.definitionId].isPath)
      .sort((a, b) => {
        const da = BUILDING_DEFINITIONS[a.definitionId];
        const db = BUILDING_DEFINITIONS[b.definitionId];
        const depthA = (a.x + da.footprint.width - 1) + (a.y + da.footprint.height - 1);
        const depthB = (b.x + db.footprint.width - 1) + (b.y + db.footprint.height - 1);
        return depthA - depthB || a.x - b.x;
      });

    for (const b of nonPath) {
      const def = BUILDING_DEFINITIONS[b.definitionId];
      const is2x2 = def.footprint.width === 2;
      const anchor = gridToIso(
        b.x + def.footprint.width,
        b.y + def.footprint.height,
        ORIGIN_X,
        ORIGIN_Y,
      );
      const texKey =
        b.status === 'constructing'
          ? is2x2
            ? 'scaffold_2x2'
            : 'scaffold_1x1'
          : `bld_${b.definitionId}_lv${b.level}`;

      const sprite = this.add
        .image(anchor.x, anchor.y, texKey)
        .setOrigin(0.5, is2x2 ? 112 / 128 : 80 / 96)
        .setDepth((b.x + def.footprint.width - 1 + b.y + def.footprint.height - 1) * 10 + 5);

      if (def.rotatable && (b.rotation === 1 || b.rotation === 3)) {
        sprite.setFlipX(true);
      }
      this.worldLayer.add(sprite);
      this.buildingSprites.set(b.id, sprite);
    }

    // Ensure proper Z order within worldLayer children
    this.worldLayer.sort('depth');

    // Sync citizens to connected path tiles
    this.syncCitizens(city);
    this.drawUnlockedBoundary(city);
    this.drawSelectionHighlight();
  }

  private drawUnlockedBoundary(city: CityState) {
    // Visualized subtly via locked grass tiles plus crisp boundary markers inside update overlay
    void city;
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
        .setDepth((start.x + start.y) * 10 + 6);
      this.citizenLayer.add(sprite);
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

      // Placement / Relocate / Hover preview
      if (screen === 'playing' && this.hoverTile) {
        const { x, y } = this.hoverTile;
        if (x >= 0 && y >= 0 && x < city.gridSize && y < city.gridSize) {
          if (activeTool.kind === 'build') {
            const def = BUILDING_DEFINITIONS[activeTool.definitionId];
            const check = validateFootprintPlacement(city, def, x, y);
            const color = check.valid ? 0x5be095 : 0xe0584e;
            this.strokeFootprint(
              this.overlayGraphics,
              x,
              y,
              def.footprint.width,
              def.footprint.height,
              color,
              color,
              0.28,
              2,
            );
          } else if (activeTool.kind === 'relocate') {
            const moving = city.buildings.find((b) => b.id === activeTool.buildingId);
            if (moving) {
              const def = BUILDING_DEFINITIONS[moving.definitionId];
              const check = validateFootprintPlacement(city, def, x, y, moving.id);
              const color = check.valid ? 0x62d6f5 : 0xe0584e;
              this.strokeFootprint(
                this.overlayGraphics,
                x,
                y,
                def.footprint.width,
                def.footprint.height,
                color,
                color,
                0.28,
                2,
              );
            }
          } else if (activeTool.kind === 'demolish') {
            this.strokeFootprint(this.overlayGraphics, x, y, 1, 1, 0xe0584e, 0xe0584e, 0.25, 2);
          } else {
            this.strokeFootprint(this.overlayGraphics, x, y, 1, 1, 0xf6efe2, 0xf6efe2, 0.1, 1);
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
      c.sprite.setDepth((curX + curY) * 10 + 6);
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

  update(_time: number, rawDelta: number) {
    const dt = Math.min(rawDelta / 1000, 0.05);
    const cam = this.cameras.main;

    // Gentle camera tour on title screen — offset slightly so top-left lockup stays in calm ocean
    if (this.snapshot?.screen === 'title') {
      this.tourAngle += dt * 0.14;
      const center = gridToIso(7.5, 7.5, ORIGIN_X, ORIGIN_Y);
      cam.centerOn(
        center.x - 105 + Math.sin(this.tourAngle) * 30,
        center.y - 32 + Math.cos(this.tourAngle * 0.7) * 10,
      );
      cam.setZoom(1.06);
    } else if (this.snapshot?.screen === 'playing') {
      // Keyboard camera pan
      const panSpeed = 340 / cam.zoom;
      let vx = 0;
      let vy = 0;
      if (this.keys.left.isDown || this.keys.a.isDown) vx -= 1;
      if (this.keys.right.isDown || this.keys.d.isDown) vx += 1;
      if (this.keys.up.isDown || this.keys.w.isDown) vy -= 1;
      if (this.keys.down.isDown || this.keys.s.isDown) vy += 1;
      if (vx !== 0 || vy !== 0) {
        cam.scrollX += vx * panSpeed * dt;
        cam.scrollY += vy * panSpeed * dt;
        this.clampCamera();
      }
      // Smooth zoom interpolation
      const nextZoom = Phaser.Math.Linear(cam.zoom, this.targetZoom, Math.min(1, dt * 10));
      cam.setZoom(nextZoom);
    }

    // Animated water shimmer
    this.animTimer += dt;
    if (this.animTimer > 0.65) {
      this.animTimer = 0;
      this.waterPhase = this.waterPhase === 0 ? 1 : 0;
      for (const w of this.waterSprites) {
        w.sprite.setTexture(`terrain_water_${this.waterPhase}`);
      }
    }

    this.updateCitizens(dt);
    this.updateOverlays();
    this.updateParticles(dt);
  }
}

export type { PlacedBuilding };
export { HALF_TILE_W, HALF_TILE_H };
