import { parseScaleLabel } from './ruler.js';
import { CHUNK_SIZE } from '../engine/terrain-chunks.js';
import { clamp } from '../engine/geometry.js';

/** Recalcula rótulo de escala para um mapa regional recortado preservando proporcionalidade geográfica. */
export function computeRegionalScale(sourceScaleLabel, cropWidth, docWidth, targetWidth) {
  const { value, unit } = parseScaleLabel(sourceScaleLabel || '50 km');
  const ratio = (cropWidth / Math.max(1, docWidth)) * (docWidth / Math.max(1, targetWidth));
  const scaled = Math.max(0.5, value * ratio);
  const rounded = scaled >= 25 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
  return `${rounded} ${unit}`;
}

/** Remapeia e recorta objetos (símbolos, caminhos, regiões, textos, pins) do mapa-múndi para o recorte regional. */
export function remapObjectsForCrop(objects = [], cropRect, targetW, targetH, layerId = 'main') {
  const sx = targetW / Math.max(1, cropRect.w);
  const sy = targetH / Math.max(1, cropRect.h);
  const scaleAvg = (sx + sy) / 2;
  const pad = Math.max(60, Math.min(cropRect.w, cropRect.h) * 0.12);
  const out = [];

  for (const obj of objects) {
    if (obj.hidden) continue;
    if (obj.type === 'symbol' || obj.type === 'text' || obj.type === 'pin') {
      const pPts = obj.type === 'text' && obj.pathPoints?.length >= 2 ? obj.pathPoints : null;
      const inBox = (pt) => pt.x >= cropRect.x - pad && pt.y >= cropRect.y - pad && pt.x <= cropRect.x + cropRect.w + pad && pt.y <= cropRect.y + cropRect.h + pad;
      const touches = pPts ? pPts.some(inBox) : inBox(obj);
      if (!touches) continue;
      const clone = structuredClone(obj);
      clone.id = `rc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      clone.layerId = layerId;
      delete clone.groupId;
      clone.x = clamp(Math.round((obj.x - cropRect.x) * sx), 0, targetW);
      clone.y = clamp(Math.round((obj.y - cropRect.y) * sy), 0, targetH);
      if (pPts) {
        clone.pathPoints = pPts.map((p) => ({
          x: clamp(Math.round((p.x - cropRect.x) * sx * 10) / 10, 0, targetW),
          y: clamp(Math.round((p.y - cropRect.y) * sy * 10) / 10, 0, targetH),
        }));
      }
      if (obj.type === 'symbol') {
        clone.width = Math.min(480, Math.round((obj.width || 80) * scaleAvg));
        clone.height = Math.min(480, Math.round((obj.height || 80) * scaleAvg));
      } else if (obj.type === 'text') {
        clone.size = Math.min(120, Math.max(12, Math.round((obj.size || 24) * Math.min(2.2, scaleAvg))));
      }
      out.push(clone);
    } else if (obj.type === 'path' || obj.type === 'polygon') {
      const pts = obj.points || [];
      const touches = pts.some(
        (p) => p.x >= cropRect.x - pad && p.y >= cropRect.y - pad && p.x <= cropRect.x + cropRect.w + pad && p.y <= cropRect.y + cropRect.h + pad
      );
      if (!touches || pts.length < 2) continue;
      const clone = structuredClone(obj);
      clone.id = `rc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      clone.layerId = layerId;
      delete clone.groupId;
      clone.points = pts.map((p) => ({
        ...p,
        x: clamp(Math.round((p.x - cropRect.x) * sx * 10) / 10, -Math.round(targetW * 0.15), Math.round(targetW * 1.15)),
        y: clamp(Math.round((p.y - cropRect.y) * sy * 10) / 10, -Math.round(targetH * 0.15), Math.round(targetH * 1.15)),
      }));
      if (clone.width) clone.width = Math.min(42, Math.max(1.5, Math.round(clone.width * Math.min(2.2, scaleAvg) * 10) / 10));
      out.push(clone);
    }
  }
  return out;
}

/** Recorta e amplia os chunks de máscara, pintura de terra e pintura de mar com nitidez de borda. */
export function cropTerrainCanvases(chunks, terrainLayerId, cropRect, targetW, targetH, docW, docH) {
  if (typeof document === 'undefined' || !chunks || !terrainLayerId) return null;
  const map = chunks.layers.get(terrainLayerId);
  const assemble = (kind) => {
    const src = document.createElement('canvas');
    src.width = docW;
    src.height = docH;
    const g = src.getContext('2d');
    if (map) {
      for (const ch of map.values()) {
        if (ch[kind]) g.drawImage(ch[kind], ch.cx * CHUNK_SIZE, ch.cy * CHUNK_SIZE);
      }
    }
    const dst = document.createElement('canvas');
    dst.width = targetW;
    dst.height = targetH;
    const dg = dst.getContext('2d');
    dg.imageSmoothingEnabled = true;
    dg.drawImage(src, cropRect.x, cropRect.y, cropRect.w, cropRect.h, 0, 0, targetW, targetH);
    return dst;
  };

  const maskCanvas = assemble('mask');
  // Re-limiariza suavemente a máscara ampliada para costa continuar nítida sem borrão
  const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  const img = mctx.getImageData(0, 0, targetW, targetH);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a > 0 && a < 255) {
      d[i] = 215; d[i + 1] = 206; d[i + 2] = 176;
      d[i + 3] = a >= 120 ? Math.min(255, (a - 90) * 2) : 0;
    }
  }
  mctx.putImageData(img, 0, 0);

  return {
    maskCanvas,
    paintCanvas: assemble('paint'),
    waterCanvas: assemble('water'),
  };
}
