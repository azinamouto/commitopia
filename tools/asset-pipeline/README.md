# Asset pipeline (DT-201)

Generates the candidate art set in `assets/next/` from code. No dependencies beyond the repo's existing `tsx` and Node.

```
npx tsx tools/asset-pipeline/src/build.ts     # atlases, typed metadata, manifest, sheets, preview data
npx tsx tools/asset-pipeline/src/verify.ts    # 17 checks; exit 1 on any failure
npx tsc -p tools/asset-pipeline/tsconfig.json # strict typecheck
```

Then open `prototypes/art-preview/index.html` in a browser (no server needed).

| File | Job |
| --- | --- |
| `src/palette.ts` | Master palette. Only source of colors |
| `src/sprite.ts` | Pixel buffer, 2:1 face rasteriser, outline and shading passes |
| `src/materials.ts` | Wall, roof, window and deck textures |
| `src/gen/*.ts` | Terrain, infrastructure, vegetation, buildings |
| `src/atlas.ts` | Trim, shelf pack, extrude, Phaser JSON |
| `src/provenance.ts` | Origin and rights per group |
| `src/previewScene.ts` | Showcase worlds built with `assets/next/autotile.ts` |

Edit a generator, rebuild, run verify, then review `docs/art/sheets/`. Never edit `assets/next/generated/` or the atlases by hand.
