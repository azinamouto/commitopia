# Commitopia Art Guide (DT-201)

Status: candidate. Not wired into the game. Source of truth for the new set under `assets/next/`.

## Look

Cozy indie city builder. Warm, saturated natural colors, readable silhouettes, one-pixel outlines in a darker tone of the material, ordered dithering instead of gradients. The existing identity is kept: dark warm outline family (`#241c15`), gold `#f2c14e`, grass greens near `#6fa653`, water near `#2c6f8e`, stone near `#a89c88`, wood near `#6e472b`, teal tech `#4db38b` / `#66e0d4`, red `#d9564e`.

## Projection and grid

| Item | Value |
| --- | --- |
| Tile | 64 x 32 px diamond, exact 2:1 (`x = (gx - gy) * 32`, `y = (gx + gy) * 16`) |
| Pixel density | 1 art pixel = 1 texture pixel. Render at integer zoom only |
| Ground tile coverage | exactly 1024 px (the pixel centres inside the diamond); no antialiasing, no stray pixels |
| Height unit | 1 screen px. A wall of 14 px is one storey |
| Footprints | 1x1 and 2x2 (matches `BUILDING_DEFINITIONS`) |
| Canvas size | width = (fw + fh) * 32. Height = tallest point + (fw + fh) * 16. Trimmed in the atlas, untrimmed size kept in metadata |

World axes inside the generator: `+u` runs down-right (`+gx`), `+v` runs down-left (`+gy`), `+z` is up.
Neighbour naming used everywhere: NE = `(0,-1)`, SE = `(+1,0)`, SW = `(0,+1)`, NW = `(-1,0)`. Bit values 1, 2, 4, 8 (same as the existing `road_<mask>`).

## Anchor

Every sprite is anchored at the **south vertex of its footprint diamond**. Place that pixel on `gridToIso(gx + fw, gy + fh)`. The existing buildings already use this rule. Ground tiles, overlays, roads and bridges use it too, so a 1x1 ground tile at `(gx, gy)` is placed at `gridToIso(gx + 1, gy + 1)`, not at the top vertex the current scene uses for terrain.

Metadata gives `anchor` (px, untrimmed) and `origin` (fraction, for `setOrigin`). Sprites are trimmed in the atlas; the trim offset is in the frame data, so Phaser draws them correctly with the untrimmed origin.

## Light and shadow

- Light comes from the upper left. Faces toward `+v` (screen left) are lit, tone 4. Faces toward `+u` (screen right) are shaded, tone 2. Roof planes: front-left 4, front-right 2, back planes 3 and 5. Top faces 4 to 5.
- Two pixels below any eave, awning or slab are darkened one tone (contact shade).
- Cast shadows are separate frames on layer `shadow` (`shadow_<building>_lv<n>`, `shadow_tree_<s|m|l>`). They fall to the right and slightly down, one flat color at 33% alpha with ordered-dither fade. Keeping them separate lets the renderer fade them at dusk or hide them for performance.
- Dusk in the preview is a multiply tint over the whole frame. Real dusk lighting (window glow, lamp pools) belongs to DT-204.

## Outlines

One pixel, drawn outside the silhouette, in the `ink` tone of the neighbouring material (not black). Ground tiles, overlays and flat decals have no outline so they join. Objects (buildings, trees, props, bridges) do. Internal creases are separated by tone steps, not lines.

## Palette

`tools/asset-pipeline/src/palette.ts`. 30 ramps, each with an ink tone plus five tones (1 deepest, 5 highlight). The generator can only write palette indices, so no shipped pixel is off palette (verified). 150 of the 174 defined colors are used. See `docs/art/previews/palette.png`.

## Terrain rules

- Ground tiles mix freely. Their outer 5% is identical across variants of a terrain, so any random pick joins invisibly. Variation lives in the interior (mottling, tufts, flowers).
- Edges between different terrains use overlays, not baked neighbours: `shore_<mask>` and `shore_corner_<N|E|S|W>` on water, `bank_<edge>` on land touching water, `blend_<sand|stone>_<edge>` on grass. Edge profiles are periodic with period one tile, so a straight shoreline has no kink at tile joins, and the beach (water side) and bank (land side) are sand on both sides of the shared edge.
- Water has two variants times four frames at 3 fps. Ripples stay off the border.
- Island rim: `rim_both`, `rim_sw`, `rim_se` replace the grass tile on the map border facing the camera (dirt side, 12 px). Strata repeat every 32 px so rims join.
- Roads: 16 masks, cobble with curb highlight (upper left) and shadow (lower right), worn dirt verge. Roads are overlays over any ground.
- Bridges: `bridge_gx` links NW and SE, `bridge_gy` links NE and SW.

## Buildings

12 building types x 3 levels = 36 sprites, plus 36 shadows. Every level changes the silhouette, not only the color. Cottage gains dormer, then storey and porch. Apartment grows from 3 to 4 to 6 floors with setback. Tech HQ goes from a slab to a stepped tower to a spire with a gold crown. See `docs/art/previews/catalog-buildings.png`.

Keys keep the existing convention `bld_<assetKey>_lv<level>`.

## Naming

`terrain_<kind>_<n>`, `terrain_water_<a|b>_<frame>`, `shore_*`, `bank_*`, `blend_*`, `rim_*`, `road_<mask>`, `bridge_<axis>`, `bld_<id>_lv<n>`, `shadow_*`, `tree_*`, `bush_*`, `flowers_*`, `rock_*`, `reeds`, `lily_pads`, `lamp_post`, `bench`. All lower case.

## Export process

```
npx tsx tools/asset-pipeline/src/build.ts     # regenerate atlases, typed metadata, manifest, sheets, preview data
npx tsx tools/asset-pipeline/src/verify.ts    # 17 checks, exit code 1 on failure
npx tsc -p tools/asset-pipeline/tsconfig.json # strict typecheck of the pipeline
```

Atlases: 1px extruded edge plus 1px gap per frame, power-of-two sizes, `terrain` 512x512, `nature` 128x256, `buildings` 1024x1024 (about 5.4 MB as RGBA in memory in total). The build is deterministic; `manifest.json` carries a SHA-256 of all atlas pixels.

## Do not

Use emoji or text as sprites, scale sprites by non-integer factors, mirror buildings (lighting breaks), add antialiased or semi-transparent pixels (only the shadow ramp is translucent), or hand-edit generated files.
