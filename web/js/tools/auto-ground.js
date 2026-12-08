import { drawStrokeIntoContext } from '../engine/terrain-chunks.js';

const GROUND_MAP = {
  mountain: { mode: 'paint', tex: 'alpine_rock', opacity: 0.34, softness: 0.85, scale: 1.55 },
  snowmountain: { mode: 'paint', tex: 'snow_glacier', opacity: 0.32, softness: 0.85, scale: 1.45 },
  forest: { mode: 'paint', tex: 'forest_floor', opacity: 0.38, softness: 0.86, scale: 1.45 },
  desert: { mode: 'paint', tex: 'desert_dunes', opacity: 0.32, softness: 0.86, scale: 1.45 },
  swamp: { mode: 'paint', tex: 'swamp_mire', opacity: 0.38, softness: 0.86, scale: 1.4 },
  settlement: { mode: 'paint', tex: 'dirtfloor', opacity: 0.34, softness: 0.88, scale: 1.4 },
  arcane: { mode: 'paint', tex: 'volcanic_ash', opacity: 0.32, softness: 0.88, scale: 1.35 },
  water: { mode: 'water_paint', tex: 'ocean_turquoise', opacity: 0.28, softness: 0.88, scale: 1.5 },
};

/** Pinta saia orgânica em 2 passes diretamente no chunkStore para ancoragem do carimbo ao solo. */
export function applyAutoGroundFootprint(chunks, terrainLayerId, x, y, size, groundKind) {
  if (!chunks || !terrainLayerId || !groundKind || groundKind === 'none') return false;
  const spec = GROUND_MAP[groundKind] || GROUND_MAP.settlement;
  const seed = Math.round(x * 31 + y * 17) >>> 0;
  const ay = y + size * 0.28;

  // Pass 1: halo amplo suave de transição com o bioma
  chunks.applyStroke(terrainLayerId, {
    id: `ag1_${Date.now()}_${seed % 997}`,
    seed,
    mode: spec.mode,
    textureId: spec.tex,
    size: Math.max(30, size * spec.scale),
    opacity: spec.opacity * 0.62,
    softness: 0.92,
    roughness: 0.5,
    points: [{ x, y: ay }],
  });

  // Pass 2: núcleo de solo logo sob a base do objeto
  chunks.applyStroke(terrainLayerId, {
    id: `ag2_${Date.now()}_${(seed + 13) % 997}`,
    seed: seed + 13,
    mode: spec.mode,
    textureId: spec.tex,
    size: Math.max(22, size * spec.scale * 0.64),
    opacity: spec.opacity * 0.85,
    softness: spec.softness,
    roughness: 0.35,
    points: [{ x, y: ay + size * 0.04 }],
  });
  return true;
}

/** Pinta saia orgânica em Canvas2D livre (usado na geração procedural de mundos). */
export function paintAutoGroundOnCanvas(paintCtx, x, y, size, groundKind) {
  if (!paintCtx || !groundKind || groundKind === 'none' || groundKind === 'water') return false;
  const spec = GROUND_MAP[groundKind] || GROUND_MAP.settlement;
  const seed = Math.round(x * 31 + y * 17) >>> 0;
  drawStrokeIntoContext(paintCtx, {
    id: `pg_${seed}`,
    seed,
    mode: 'paint',
    textureId: spec.tex,
    size: Math.max(28, size * spec.scale),
    opacity: spec.opacity * 0.72,
    softness: 0.9,
    roughness: 0.45,
    points: [{ x, y: y + size * 0.28 }],
  }, 0, 0);
  return true;
}

export { drawStrokeIntoContext };
