# Asset Origins and Usage Rights

Machine-readable copy: `assets/next/manifest.json` (`provenance` and per-sprite `provenance` ids). `verify.ts` fails if a sprite has no group.

| Group | Sprites | Method |
| --- | --- | --- |
| `terrain-ground` | grass, locked grass, sand, stone, dirt, water frames, island rim | Per-pixel procedural generation in iso tile space, seeded noise, ordered dither |
| `terrain-transition` | shore, shore corners, bank, blend overlays | Periodic edge profiles evaluated per pixel |
| `infrastructure` | roads (16), bridges (2) | Road masks rasterised per pixel; bridges from textured iso faces |
| `vegetation` | trees, bushes, flowers, rocks, reeds, lily pads, lamp post, bench, tree shadows | Sphere-lit dithered blobs and pixel stamps |
| `buildings` | 12 buildings x 3 levels, 36 shadows | Textured iso face rasteriser with painter ordering |

For every group:

- Author: the Commitopia asset pipeline in `tools/asset-pipeline`, written for ALZA.Net IT Solutions in this workspace.
- Third-party material: none. No image, tileset, font, brush, texture, screenshot or pretrained model was used.
- Generative AI: none. The output comes from deterministic code and a fixed palette. The same input gives byte-identical atlases (verified).
- Existing art: `src/game/pixelArt.ts` was read for palette and projection only. Its drawing code and output were not copied.
- Randomness: seeded hash functions only.

## Open item for the project owner

The repository has no `LICENSE` file, and the copyright holder is assumed to be ALZA.Net IT Solutions because `AGENTS.md` names it. The pipeline records that as "to be confirmed". Before public release, confirm the holder and license, then update `tools/asset-pipeline/src/provenance.ts` and rebuild.

## Rule for new assets

Any hand-drawn, commissioned or third-party addition needs its own group in `provenance.ts` with author, source URL or contract reference, license text, and date, before it enters an atlas.
