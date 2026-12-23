# Integration Guide: `assets/next` into the game

For the engineer who wires the set in after Sprint 1. Nothing here has been run inside Phaser. The preview page uses a plain canvas, so the Phaser steps below are untested in this repository.

## 1. What to import

```
assets/next/atlases/{terrain,nature,buildings}.{png,json}   Phaser "JSON Hash" atlases
assets/next/generated/spriteMeta.ts                          SPRITES, ATLASES, SpriteKey (typed)
assets/next/autotile.ts                                      pure frame-selection helpers
assets/next/types.ts                                         shared types
assets/next/manifest.json                                    provenance, palette, digest
```

`autotile.ts` and `spriteMeta.ts` import nothing from Phaser, React or `src/`. Copy or alias them into `src/game/` when you wire them in. Serve the PNGs and JSON from `public/` (Vite) or import them as URLs.

## 2. Load

```ts
for (const a of ATLASES) this.load.atlas(a.key, `/art/${a.image}`, `/art/${a.data}`);
// create(): set NEAREST on each texture, as the current registerPixelArtTextures does
```

Frame names equal `SpriteKey`. Atlas key is `SPRITES[key].atlas`. Use the same `pixelArt: true` config and integer camera zoom. The atlas has a 1px extruded border, so fractional zoom will not bleed, but it will still blur.

## 3. Place (one rule for everything)

```ts
const m = SPRITES[key];
const p = anchorWorld(gx, gy, m.footprint.w, m.footprint.h, ORIGIN_X, ORIGIN_Y); // = gridToIso(gx + fw, gy + fh)
this.add.image(p.x, p.y, m.atlas, key).setOrigin(m.origin.x, m.origin.y).setDepth(depthOf(m.layer, gx, gy, m.footprint.w, m.footprint.h));
```

Trimming is handled by the frame data. Do not add manual offsets. `depthOf()` gives ground, then ground overlays, then shadows, then objects, and is compatible with `getIsoDepth()` ordering of buildings.

## 4. Replace existing keys

| Existing key | New key(s) | Notes |
| --- | --- | --- |
| `terrain_grass_0/1` | `groundKey('grass', gx, gy)` | 6 variants, hashed per tile. Anchor moves from top vertex to south vertex |
| `terrain_grass_locked` | `groundKey('grass', gx, gy, { locked: true })` | 2 variants |
| `terrain_sand`, `terrain_stone` | `groundKey('sand' or 'stone', gx, gy)` | 3 variants each |
| `terrain_water_<0/1>` | `groundKey('water', gx, gy, { waterFrame })` | 4 frames, 3 fps. Swap all water sprites together |
| (none) | `waterOverlayKeys(isLand)`, `landOverlayKeys(terrain, neighbour)` | Draw over the tile, depth `ground-overlay` |
| (none) | `rimKey(swOutside, seOutside)` | Replaces a grass tile on the map border |
| `road_<mask>` | `roadKey(mask)` | Same mask bits. Anchor moves to south vertex |
| `bridge_1` | `bridgeKey(mask)` | Two axes |
| `decor_tree_oak` | `tree_oak_s/m/l`, `tree_oak_autumn`, `tree_blossom`, `tree_birch` | Pick by `tileHash` |
| `decor_tree_pine` | `tree_pine_s/l` | |
| `decor_bush`, `decor_flowers`, `decor_rock` | `bush_*`, `flowers_*`, `rock_*` | |
| `bld_<id>_lv<n>` | same keys | Same anchor rule. Add `shadow_<id>_lv<n>` underneath |
| `scaffold_*`, `citizen_*` | unchanged | Not part of this set |

Neighbour lookups in `autotile.ts` take callbacks, so they work with whatever DT-101 world representation Sprint 1 ships.

## 5. Checks to run after wiring

1. `npx tsx tools/asset-pipeline/src/verify.ts` still passes (it reads `BUILDING_DEFINITIONS` and `iso.ts`, so it fails if footprints or tile size change).
2. Screenshot starter, expanded and dense worlds at 1x, 2x, 3x. Compare with `docs/art/previews/`.
3. Every key the scene asks for exists in `SPRITES` (the `SpriteKey` type catches typos at compile time).
4. Collision bounds: sprite footprint equals `BUILDING_DEFINITIONS[...].footprint` for all 12 types (verified in the pipeline, not in game).

## 6. Compatibility assumptions to revisit after Sprint 1

| # | Assumption | Revisit when |
| --- | --- | --- |
| 1 | Tile stays 64x32 and `gridToIso` is unchanged | DT-103 changes projection or render order |
| 2 | Terrain kinds are `grass`, `water`, `sand`, `stone`. Overlays cover only water to land, and sand or stone onto grass | DT-102 adds elevation, cliffs, forest floor, beach types or biomes |
| 3 | Water is flush with land. No elevation levels | Organic terrain adds height |
| 4 | Rim sprites exist for grass only. A sand or stone tile on the map border has no rim | DT-105 territory expansion moves the border or lets other terrain touch it |
| 5 | Footprints are 1x1 and 2x2 and match `BUILDING_DEFINITIONS` | DT-301 catalog changes footprints or adds 3x3 |
| 6 | No rotation. `rotatable: true` buildings have a single orientation, and mirroring is invalid because light comes from the left | A design decision on rotation |
| 7 | Decor type is the existing `DecorType` (5 values) and is mapped to many sprites by tile hash | World data gains richer decor ids |
| 8 | `park` includes its own lawn, path and trees and covers the tile beneath. 2x2 civic and tech buildings include a paved plinth | Terrain under buildings becomes meaningful |
| 9 | Shadows are always drawn when requested. No lighting model beyond a tint | DT-204 day and dusk lighting |
| 10 | Phaser 4 reads the atlas `pivot` field. The integration here sets origin from `SPRITES` instead, so it does not depend on that | Phaser upgrade |
| 11 | Total atlas memory about 5.4 MB RGBA, 76 + 23 + 72 frames | DT-106 sets a budget |
| 12 | Tallest sprite is 203 px (Tech HQ lv3). Culling margins must allow it | DT-104 camera and culling |
| 13 | Bridges draw only on water tiles and need both-axis masks of 2 or 8 (gx) or 1 or 4 (gy). A dead end falls back to `bridge_gx` | Rules allow bridge bends |
| 14 | Existing scaffold and citizen art stays procedural and is not re-lit | DT-204 |

## 7. Known gaps in this deliverable

- Not tested in Phaser or in the real scene. DT-202 and DT-203 acceptance ("in-game checks") is open.
- No construction scaffolds, citizens, particles or UI icons.
- Dusk is a tint, not lit windows.
- Ownership: the repo copy has no `LICENSE`. See `docs/art/PROVENANCE.md`.
