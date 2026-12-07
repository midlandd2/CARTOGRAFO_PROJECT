# Research & Technical Decisions

1. **Painted Spritesheet Alpha Extraction without Python/PIL:**
   - Python is absent on the host machine; Windows `.NET System.Drawing` via PowerShell (`LockBits` 32bppArgb + border BFS flood-fill + white-fringe decontamination) executes natively in ~1s per sheet with zero external dependencies, preserves bright interior details (snow peaks, ship sails, crystal spires), and outputs exact `[x, y, w, h]` cell rects into `pack.json`.
2. **Inkarnate & Wonderdraft Benchmark Priorities:**
   - **Stamp-along-Path**, **River/Water Protection during scatter**, **RPG Travel Time Ruler**, and **Regional Zoom-to-Detail Crop** represent the highest-leverage workflow upgrades beyond baseline Inkarnate/Wonderdraft.
3. **Organic Ground Blending Performance:**
   - Caching composited terrain downsampled at `0.2x` (`TerrainCompositor.sampleTerrainColor`) and quantizing `(r, g, b)` into 16-step buckets yields instant O(1) color sampling and high cache hit rate for `_getOrganicSprite` without lagging 60fps pan/zoom.
