import { drawStrokeIntoContext } from '../engine/terrain-chunks.js';

const GROUND_MAP = {
  mountain: { mode: 'paint', tex: 'alpine_rock', opacity: 0.34, softness: 0.85, scale: 1.55 },
  snowmountain: { mode: 'paint', tex: 'snow_glacier', opacity: 0.32, softness: 0.85, scale: 1.45 },
  forest: { mode: 'paint', tex: 'forest_floor', opacity: 0.36, softness: 0.85, scale: 1.4 },
  desert: { mode: 'paint', tex: 'desert_dunes', opacity: 0.32, softness: 0.85, scale: 1.45 },
  swamp: { mode: 'paint', tex: 'swamp_mire', opacity: 0.36, softness: 0.85, scale: 1.4 },
  settlement: { mode: 'paint', tex: 'dirtfloor', opacity: 0.30, softness: 0.88, scale: 1.35 },
  arcane: { mode: 'paint', tex: 'volcanic_ash', opacity: 0.28, softness: 0.88, scale: 1.3 },
  water: { mode: 'water_paint', tex: 'ocean_turquoise', opacity: 0.28, softness: 0.88, scale: 1.5 },
};

/** Pinta automaticamente um halo discreto no terreno/água sob a base do carimbo para ancoragem orgânica. */
export function applyAutoGroundFootprint(chunks, terrainLayerId, x, y, size, groundKind) {
  if (!chunks || !terrainLayerId || !groundKind || groundKind === 'none') return false;
  const spec = GROUND_MAP[groundKind] || GROUND_MAP.settlement;
  const stroke = {
    id: `ag_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    seed: Math.round(x * 31 + y * 17) >>> 0,
    mode: spec.mode,
    textureId: spec.tex,
    size: Math.max(28, size * spec.scale),
    opacity: spec.opacity,
    softness: spec.softness,
    roughness: 0.45,
    points: [{ x, y: y + size * 0.28 }],
  };
  chunks.applyStroke(terrainLayerId, stroke);
  return true;
}

export { drawStrokeIntoContext };
