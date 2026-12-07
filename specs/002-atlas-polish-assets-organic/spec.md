# Feature Specification: Atlas Polish, Painted Assets, Organic Ground Integration & P0 Studio Tools

**Feature Branch**: `002-atlas-polish-assets-organic`  
**Created**: 2026-12-07  
**Status**: Approved (`Abordagem A + P0`)

## Requirements
- **FR-01 (Bounds Safety):** No tool may place or drag symbols, texts, pins, paths, regions, lights, or walls outside `[0..width, 0..height]`; renderer MUST clip all map layers inside the map boundary; Rust `validate_document` MUST reject `NaN`/`Infinity` and out-of-range coordinates.
- **FR-02 (Interaction & Persistence Fixes):** Fix `scatter-brush` server persistence (`groupId` consistency), ocean label placement (guarantee water cells), history restore terrain chunk reload, `PackImageCache.getSpriteSync` first-load bug, accurate geometry `hitTest`, `setPointerCapture`, `dblclick` deduplication, smooth legacy coastlines, HTML escaping, and UI wiring.
- **FR-03 (Abordagem A — Hybrid Asset Overhaul):** Replace flat SVGs of terrain/settlements/creatures with 4 painted PNG spritesheets matching `core-atlas` painterly style + keep 6 engraved SVGs for heraldic/nautical emblems (`atlas-extended` with 39 assets).
- **FR-04 (Organic Ground Integration):** Symbols blend seamlessly with the sampled underlying terrain (`groundBlend`), cast ground-anchored `contactShadow`, support `baseFeather`, and optionally paint subtle ground/water halos (`auto-ground`).
- **FR-05 (Water/River Guard):** Terrain scatter, drag-scatter, stamp-along-path, and procedural placement protect both oceans and rivers (`water-guard.js`).
- **FR-06 (Stamp-along-Path):** Stamps can be placed evenly along drawn curves with spacing, rotation alignment, jitter, and water protection (`stamp-path.js`).
- **FR-07 (RPG Travel Ruler):** Interactive multi-segment ruler converting pixels + `grid.scaleLabel` into distance and RPG travel durations (`ruler.js`).
- **FR-08 (Zoom-to-Detail Regional Crop):** Select a rectangular region on any Atlas and spawn a zoomed regional Atlas preserving scaled terrain chunks, coastline sharpness, and remapped objects (`region-crop.js`, `crop-region-modal.js`).
