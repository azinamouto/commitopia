# Current Artwork Audit

Scope: `src/game/pixelArt.ts` (1071 lines) and its use in `src/game/CommitopiaScene.ts`. Read only. Nothing was changed.

## What exists

- All art is generated at startup by `registerPixelArtTextures()` onto canvases and registered as individual Phaser textures. There is no atlas and no image file.
- Projection is already 64x32 isometric, and `gridToIso` is the standard 2:1 mapping. This is kept.
- Buildings: 12 types x 3 levels as `bld_<id>_lv<n>`, placed with their south vertex at `gridToIso(x + w, y + h)`. This anchor rule is kept.
- Terrain: `terrain_grass_0/1`, `terrain_grass_locked`, `terrain_stone`, `terrain_sand`, `terrain_water_0/1`. Each is a diamond plus a 14 px slab (`slabH`), so every tile reads as a stacked block. Origin `(0.5, 0)` at the top vertex.
- Roads: `road_0..15` with the same bitmask as the new set. Bridge: one sprite `bridge_1`. Decor: `tree_oak`, `tree_pine`, `bush`, `flowers`, `rock` (64x64). Scaffolds `scaffold_1x1` and `scaffold_2x2`. Citizens `citizen_<0..3>_<0|1>` (16x24).
- Colors are inline hex strings scattered through the drawing code (no shared palette), outline `#241c15`.

## Findings that drove the new set

| # | Finding | Effect | Addressed by |
| --- | --- | --- | --- |
| 1 | Terrain is one block per tile with visible slabs, 2 grass variants chosen by `(x + y) % 2` | Checkerboard repetition, and block sides show inside the island | 6 flat grass variants, hash-chosen; slab only on the map border (`rim_*`) |
| 2 | No transitions between grass, sand, stone and water | Hard diamond edges, nothing reads as organic | `shore_*`, `bank_*`, `blend_*` overlays |
| 3 | Water has 2 frames and no shoreline | Flat | 2 variants x 4 frames plus beach, foam, shallows |
| 4 | One bridge sprite | Cannot show either axis | `bridge_gx`, `bridge_gy` |
| 5 | 5 decor sprites | Little vegetation variety | 8 trees, 3 bushes, flowers, rocks, reeds, lily pads, lamp, bench |
| 6 | Textures built at runtime from 1000+ lines of drawing code | Slow start, no review path, no provenance, no export | Deterministic build, atlases, manifest |
| 7 | No per-asset author, source or license | DT-201 acceptance not met | `assets/next/manifest.json`, `docs/art/PROVENANCE.md` |
| 8 | Terrain and decor anchors differ (`(0.5, 0)`, `(0.5, 48/64)`), buildings use the south vertex | Three conventions | One rule: south vertex of the footprint |
| 9 | Citizens, scaffolds | Out of scope here (DT-204) | Not replaced. Existing procedural art stays |

## Rendering requirements derived from the code

- Phaser setup must keep nearest-neighbour filtering and integer zoom (`pixelArt: true`).
- Depth is `getIsoDepth()` for buildings and `(x + y) * 10 + n` for props. The new `depthOf()` keeps buildings and ground compatible and adds a shadow layer.
- Water animation currently swaps `terrain_water_<phase>` for each tile. The new set keeps a global phase swap (frames 0 to 3).
- Road bitmask in the scene (NE 1, SE 2, SW 4, NW 8) is identical to the new masks.

## Not covered

Scaffolds, citizens, construction effects, particles, UI icons, HUD art. These belong to DT-204 and DT-205.
