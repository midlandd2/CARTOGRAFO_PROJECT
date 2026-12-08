# Data Model Additions (`004`)

## `worldParams` (`web/js/engine/world-generator.js`)
- `seed`: integer
- `archetype`: `'continent' | 'twin_continents' | 'archipelago' | 'pangea' | 'inland_sea' | 'coastal_region'`
- `climate`: `'temperate' | 'lush' | 'tropical' | 'arid' | 'nordic'`
- `temperature`: number (`0.10..0.95`)
- `allowSnow`: boolean (`false` by default)
- `mountainPattern`: `'tectonic' | 'coastal' | 'scattered' | 'rolling' | 'none'`
- `seaLevel`, `roughness`, `moisture`, `relief`, `forestDensity`, `settlementDensity`: numbers (`0..1`)
- `riverCount`: integer (`0..10`)
- `autoBiomes`, `autoRivers`, `autoRoads`, `autoSymbols`, `autoLabels`: booleans

## `ATLAS_ASSET_ASPECTS` (`web/js/engine/asset-metrics.js`)
- Map of `assetId -> rh / rw` ratio (`Number`) used by `computeSymbolSize(packId, assetId, size, packCache)`.
