# Feature Specification: Atlas Visual Perfection & World Studio (`004`)

**Created:** 2026-12-08  
**Status:** Approved (Abordagem C)

## Requirements

- **FR-01:** `PackImageCache.getGroundedSprite` MUST NOT emit any semi-transparent rectangular artifacts outside the sprite's opaque silhouette (`alpha === 0` pixels MUST remain `0`).
- **FR-02:** Waterborne assets (`groundKind === 'water'` or naval IDs) MUST render water-line ripple shading instead of terrestrial dirt bleed, and `auto-ground.js` MUST NOT paint dirt circles beneath `harbor`, `docks`, `lighthouse`, `stone-bridge`, or naval assets.
- **FR-03:** `stone-bridge`, `docks`, `lighthouse`, and `sunken-ruins` MUST use clean alpha-extracted artwork without baked river/ocean/grass patches, and existing sheets (`sheet-nautical.png`, `sheet-settlements.png`, `sheet-fantasy.png`, `sheet-nature.png`) MUST have enclosed pure-white background pockets removed while keeping snowy/sail highlights intact.
- **FR-04:** Symbol placement across procedural generation, A* bridge placement, scatter, stamp-path, and single-stamp MUST preserve each asset's natural aspect ratio via `computeSymbolSize`. Bridges MUST NOT be placed within `64px` of a settlement hub.
- **FR-05:** Procedural terrain synthesis MUST sample `(elevation, moisture, temperature)` bilinearly with smooth biome transitions and `1:1` watercolor-granulated textures without coarse blocky artifacts at 200% zoom.
- **FR-06:** Procedural world generation MUST decouple landmass silhouette from relief height so mountains/snow are NOT forced at center: support `allowSnow` (default `false`), `mountainPattern` (`tectonic`, `coastal`, `scattered`, `rolling`, `none`), climate presets, density sliders, a guaranteed ocean strait in `twin_continents`, and genuine multi-island scatter (`>= 5` separated island components) in `archipelago`.
