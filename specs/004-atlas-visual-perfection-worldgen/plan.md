# Implementation Plan: `004-atlas-visual-perfection-worldgen`

1. Generate `sheet-coastal-clean.png` (2×2 clean architecture sheet), update `tools/extract-spritesheet.ps1` (`-CleanInteriorWhite` + `-SkipInteriorCells`), clean enclosed white pockets in `sheet-{nautical,settlements,fantasy,nature}.png`, and update `web/packs/atlas-extended/pack.json`.
2. Create `web/js/engine/asset-metrics.js` and fix `web/js/engine/renderer.js`, `web/js/tools/{road-planner,scatter,stamp-path,auto-ground}.js`, and `web/js/main.js` for alpha-masked seating, directional shadow alignment, and aspect-ratio preservation.
3. Upgrade `web/js/engine/textures.js` and `web/js/engine/world-generator.js` (bilinear sampling, smooth multi-biome splatting, decoupled relief, true `twin_continents` strait & `archipelago` scatter, climate/snow/mountain controls, coastal harbors, safe realm label spans).
4. Expose World Studio controls in `web/js/ui/new-map-modal.js`.
5. Expand tests (`tests/js/world-generator.test.mjs`, `tests/js/road-planner.test.mjs`, `tests/js/renderer-metrics.test.mjs`), run JS + Rust tests, build release, run 200% zoomed Chromium visual QA, clean temp artifacts, commit and push `main`.
