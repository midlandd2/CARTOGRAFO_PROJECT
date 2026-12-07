import { distanceToSegment } from '../engine/geometry.js';

/** Verifica se (x, y) está sobre ou muito próximo de algum rio desenhado no mapa. */
export function isNearRiver(doc, x, y, padding = 10) {
  if (!doc?.objects?.length) return false;
  const pt = { x, y };
  for (const obj of doc.objects) {
    if (obj.hidden || obj.type !== 'path' || obj.preset !== 'river') continue;
    const pts = obj.points || [];
    const n = pts.length - 1;
    if (n < 1) continue;
    const baseW = obj.width || 7;
    const ts = obj.taperStart ?? 0.25;
    const te = obj.taperEnd ?? 1.45;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const w = baseW * (ts * (1 - t) + te * t);
      if (distanceToSegment(pt, pts[i], pts[i + 1]) <= w * 0.5 + padding) {
        return true;
      }
    }
  }
  return false;
}

/** Valida se um carimbo pode ser posicionado respeitando terra/água e rios. */
export function canPlaceOnTerrain(doc, chunks, terrainLayerId, x, y, opts = {}) {
  const { landOnly = false, waterOnly = false, protectRivers = true, riverPadding = 10 } = opts;
  if (x < 0 || y < 0 || x > (doc?.width || 0) || y > (doc?.height || 0)) return false;
  if (protectRivers && !waterOnly && isNearRiver(doc, x, y, riverPadding)) return false;
  if (!chunks || !terrainLayerId) return true;
  const isLand = chunks.isLandAt(terrainLayerId, x, y);
  if (landOnly && !isLand) return false;
  if (waterOnly && isLand) return false;
  return true;
}
