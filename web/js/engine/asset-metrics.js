/** Proporções naturais (altura / largura) medidas nos spritesheets dos pacotes built-in. */
export const ATLAS_ASSET_ASPECTS = {
  // core-atlas
  mountain: 0.8345,
  snowmountain: 0.8084,
  hill: 0.5851,
  forest: 0.7756,
  pine: 0.964,
  dune: 0.6107,
  castle: 0.8868,
  village: 0.8103,
  ruin: 1.0073,
  ridge: 0.7708,
  volcano: 0.7285,
  greenhills: 0.6689,
  glacier: 0.7807,
  oak: 0.8647,
  snowpine: 0.8984,
  mangrove: 0.8669,
  oasis: 0.9789,
  fortress: 0.9094,
  harbor: 0.7926,
  temple: 0.8121,
  watchtower: 1.3676,
  whiteforest: 1.0821,
  burntforest: 1.1636,
  mountaincity: 1.0647,
  arenacity: 0.9431,

  // atlas-extended
  'crag-peak': 0.8046,
  'volcano-smoke': 0.9391,
  waterfall: 1.0802,
  cavern: 0.8623,
  'world-tree': 0.9933,
  'swamp-trees': 0.9329,
  'palm-grove': 0.836,
  'cactus-cluster': 0.8667,
  crater: 0.6019,
  'imperial-capital': 0.875,
  'elven-city': 0.9581,
  'dwarven-citadel': 0.9414,
  lighthouse: 1.3433,
  'stone-bridge': 0.7771,
  docks: 0.8915,
  windmill: 0.9507,
  'farmland-mill': 0.8544,
  camp: 0.8094,
  'wizard-tower': 2.5984,
  'runic-monolith': 0.9242,
  'arcane-portal': 1.3876,
  mine: 1.1021,
  'sunken-ruin': 1.0244,
  'dragon-lair': 0.9241,
  cathedral: 1.0986,
  aqueduct: 0.987,
  'crystal-spire': 1.1612,
  'sailing-ship': 1.0627,
  longship: 1.0789,
  'sea-serpent': 0.8686,
  kraken: 1.1597,
  iceberg: 1.1333,
  'sea-rocks': 0.9216,
};

export function getAssetAspectRatio(assetId, spRect = null) {
  if (spRect && spRect[2] > 0 && spRect[3] > 0) {
    return spRect[3] / spRect[2];
  }
  return ATLAS_ASSET_ASPECTS[assetId] || 1;
}

export function computeSymbolSize(assetId, widthPx, spRect = null) {
  const w = Math.max(12, Math.round(widthPx || 64));
  const ratio = getAssetAspectRatio(assetId, spRect);
  return {
    width: w,
    height: Math.max(12, Math.round(w * ratio)),
  };
}

const WATER_ASSET_RE = /ship|kraken|serpent|iceberg|sea-rocks|docks|harbor|sunken-ruin/i;
const NO_AUTO_GROUND_RE = /harbor|docks|lighthouse|stone-bridge|sailing-ship|longship|kraken|sea-serpent|iceberg|sea-rocks|sunken-ruin/i;

export function isWaterborneAsset(assetId, def = null) {
  if (def?.groundKind === 'water') return true;
  return WATER_ASSET_RE.test(String(assetId || ''));
}

export function shouldPaintAutoGround(assetId, def = null) {
  if (def?.groundKind === 'none' || def?.groundKind === 'water') return false;
  if (NO_AUTO_GROUND_RE.test(String(assetId || ''))) return false;
  return Boolean(def?.groundKind);
}
