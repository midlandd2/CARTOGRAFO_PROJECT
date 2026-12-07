# Data Model Extensions

## Rust & JSON (`MapObject::Symbol`)
- `groundBlend: f64` (default `0.38`, `0.0..=1.0`): intensity of lower-base terrain color harmonization.
- `contactShadow: f64` (default `0.55`, `0.0..=1.0`): softness/opacity of base ground contact ellipse.
- `baseFeather: f64` (default `0.25`, `0.0..=1.0`): smooth alpha feather along bottom edge of terrain stamps.

## Pack Manifest (`PackAsset`)
- `groundKind?: "mountain" | "forest" | "settlement" | "desert" | "water" | "arcane" | "none"` — guides `auto-ground.js` terrain/water halo painting when placing stamps.

## Coordinate Validation (`validate_document`)
- Every point / object / wall / light coordinate is validated `is_finite()` and bounded within `[-0.25 * dim .. 1.25 * dim]`.
