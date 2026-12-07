import { CHUNK_SIZE, drawStrokeIntoContext } from '../engine/terrain-chunks.js';

/** Rasteriza `doc.legacyTerrain` (ilhas + pinceladas da 0.2.0) para chunks 512x512 na primeira abertura. */
export async function consolidateLegacyTerrain(doc, chunkStore, api) {
  if (!doc?.legacyTerrain) return false;
  const terrainLayer = doc.layers.find((l) => l.kind === 'terrain');
  if (!terrainLayer) return false;

  const { islands = [], strokes = [] } = doc.legacyTerrain;
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = doc.width;
  maskCanvas.height = doc.height;
  const mctx = maskCanvas.getContext('2d');
  mctx.fillStyle = '#d7ceb0';
  for (const poly of islands) {
    if (poly.length < 3) continue;
    const startX = (poly[poly.length - 1].x + poly[0].x) / 2;
    const startY = (poly[poly.length - 1].y + poly[0].y) / 2;
    mctx.beginPath();
    mctx.moveTo(startX, startY);
    for (let i = 0; i < poly.length; i++) {
      const curr = poly[i];
      const next = poly[(i + 1) % poly.length];
      mctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) / 2, (curr.y + next.y) / 2);
    }
    mctx.closePath();
    mctx.fill();
  }

  const paintCanvas = document.createElement('canvas');
  paintCanvas.width = doc.width;
  paintCanvas.height = doc.height;
  const pctx = paintCanvas.getContext('2d');

  for (const s of strokes) {
    if (s.mode === 'land' || s.mode === 'water') drawStrokeIntoContext(mctx, s, 0, 0);
    else drawStrokeIntoContext(pctx, s, 0, 0);
  }

  const cols = Math.ceil(doc.width / CHUNK_SIZE);
  const rows = Math.ceil(doc.height / CHUNK_SIZE);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const ch = chunkStore.ensureChunk(terrainLayer.id, cx, cy);
      const sx = cx * CHUNK_SIZE;
      const sy = cy * CHUNK_SIZE;
      const sw = Math.min(CHUNK_SIZE, doc.width - sx);
      const sh = Math.min(CHUNK_SIZE, doc.height - sy);
      ch.mask.getContext('2d').drawImage(maskCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      ch.paint.getContext('2d').drawImage(paintCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      const maskBlob = await chunkStore.exportChunkBlob(terrainLayer.id, cx, cy, 'mask');
      const paintBlob = await chunkStore.exportChunkBlob(terrainLayer.id, cx, cy, 'paint');
      if (api) {
        if (maskBlob) await api.putChunk(doc.id, terrainLayer.id, cx, cy, 'mask', maskBlob);
        if (paintBlob) await api.putChunk(doc.id, terrainLayer.id, cx, cy, 'paint', paintBlob);
      }
    }
  }
  return true;
}
