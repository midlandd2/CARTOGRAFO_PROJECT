# Quickstart Verification

1. `node --test tests/js/*.test.mjs` -> Expect all tests green (geometry, textures, world-gen, water-guard, stamp-path, ruler, region-crop).
2. `cargo test` -> Expect all Rust unit & integration tests green (including symbol grounding fields, finite coord validation, and 39-asset `atlas-extended` pack).
3. `cargo build --release` -> Clean Windows binary in `target/release/cartografo.exe`.
4. Launch `.\target\release\cartografo.exe --no-open` and verify visually: out-of-bounds placement blocked, painted spritesheets crisp & blended organically with terrain, Stamp-along-Path, Travel Ruler (`G`), and Regional Crop (`✂`) working end-to-end.
