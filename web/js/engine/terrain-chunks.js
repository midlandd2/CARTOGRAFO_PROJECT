import { mulberry32, hashString } from './prng.js';

export const CHUNK_SIZE = 512;

export const TERRAIN_PALETTE = [
  { id: 'grass', name: 'Planície', color: '#b8bd88' },
  { id: 'sand', name: 'Deserto', color: '#ddba7c' },
  { id: 'snow', name: 'Neve', color: '#f2eddb' },
  { id: 'rock', name: 'Rocha', color: '#a79a81' },
  { id: 'marsh', name: 'Pântano', color: '#829581' },
  { id: 'autumn', name: 'Terra outonal', color: '#b98c60' },
  { id: 'stonefloor', name: 'Pedra tática', color: '#6b6f76' },
  { id: 'woodfloor', name: 'Madeira tática', color: '#835935' },
  { id: 'dirtfloor', name: 'Terra batida', color: '#7b6246' },
];

export function affectedChunks(bounds, mapWidth, mapHeight) {
  const minCx = Math.max(0, Math.floor(bounds.x / CHUNK_SIZE));
  const minCy = Math.max(0, Math.floor(bounds.y / CHUNK_SIZE));
  const maxCx = Math.min(Math.max(0, Math.ceil(mapWidth / CHUNK_SIZE) - 1), Math.floor((bounds.x + bounds.w) / CHUNK_SIZE));
  const maxCy = Math.min(Math.max(0, Math.ceil(mapHeight / CHUNK_SIZE) - 1), Math.floor((bounds.y + bounds.h) / CHUNK_SIZE));
  const out = [];
  for (let cy = minCy; cy <= maxCy; cy++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      out.push([cx, cy]);
    }
  }
  return out;
}

export function strokeBounds(points, size) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = Math.max(8, size * 0.75);
  return { x: minX - pad, y: minY - pad, w: (maxX - minX) + pad * 2, h: (maxY - minY) + pad * 2 };
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}

export function drawStrokeIntoContext(ctx, stroke, offsetX = 0, offsetY = 0) {
  const pts = stroke.points || [];
  if (!pts.length) return;
  const rng = mulberry32(stroke.seed ?? hashString(stroke.id || 'stroke'));
  const size = Math.max(2, stroke.size || 48);
  const softness = stroke.softness ?? 0.65;
  const roughness = stroke.roughness ?? 0.25;
  const texture = stroke.texture ?? 0.3;
  const opacity = stroke.opacity ?? 0.75;
  const color = stroke.color || TERRAIN_PALETTE.find((t) => t.id === stroke.terrain)?.color || '#b8bd88';

  ctx.save();
  if (stroke.mode === 'water') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = stroke.mode === 'land' ? 1 : opacity;
  }

  // Amostra ao longo dos segmentos para manter densidade constante
  const step = Math.max(3, size * 0.22);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1] ?? a;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(dist / step));
    for (let s = 0; s < steps; s++) {
      const t = dist === 0 ? 0 : s / steps;
      const jx = (rng() - 0.5) * size * roughness * 0.5;
      const jy = (rng() - 0.5) * size * roughness * 0.5;
      const px = a.x + (b.x - a.x) * t + jx - offsetX;
      const py = a.y + (b.y - a.y) * t + jy - offsetY;
      const r = (size * 0.5) * (1 - roughness * 0.25 + rng() * roughness * 0.3);

      const grad = ctx.createRadialGradient(px, py, r * Math.max(0.05, 1 - softness), px, py, r);
      const fillCol = stroke.mode === 'land' || stroke.mode === 'water' ? '#d7ceb0' : color;
      grad.addColorStop(0, fillCol);
      grad.addColorStop(1, stroke.mode === 'land' || stroke.mode === 'water' ? 'rgba(215,206,176,0)' : 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();

      if (texture > 0.05 && stroke.mode === 'paint') {
        const specks = Math.floor(texture * 5);
        for (let k = 0; k < specks; k++) {
          const sx = px + (rng() - 0.5) * r * 1.4;
          const sy = py + (rng() - 0.5) * r * 1.4;
          ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,235,0.14)' : 'rgba(40,30,15,0.14)';
          ctx.fillRect(sx, sy, 2, 2);
        }
      }
    }
  }
  ctx.restore();
}

export class TerrainChunkStore {
  constructor(width = 1600, height = 1000) {
    this.width = width;
    this.height = height;
    this.layers = new Map(); // layerId -> Map<"cx,cy", { cx, cy, mask, paint, dirtyMask, dirtyPaint }>
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  clear() {
    this.layers.clear();
  }

  ensureChunk(layerId, cx, cy) {
    if (!this.layers.has(layerId)) this.layers.set(layerId, new Map());
    const map = this.layers.get(layerId);
    const key = `${cx},${cy}`;
    if (!map.has(key)) {
      map.set(key, {
        cx,
        cy,
        mask: makeCanvas(CHUNK_SIZE, CHUNK_SIZE),
        paint: makeCanvas(CHUNK_SIZE, CHUNK_SIZE),
        dirtyMask: false,
        dirtyPaint: false,
      });
    }
    return map.get(key);
  }

  applyStroke(layerId, stroke) {
    const bounds = strokeBounds(stroke.points || [], stroke.size || 48);
    const coords = affectedChunks(bounds, this.width, this.height);
    for (const [cx, cy] of coords) {
      const ch = this.ensureChunk(layerId, cx, cy);
      if (!ch.mask || !ch.paint) continue;
      const ox = cx * CHUNK_SIZE;
      const oy = cy * CHUNK_SIZE;
      if (stroke.mode === 'land' || stroke.mode === 'water') {
        drawStrokeIntoContext(ch.mask.getContext('2d'), stroke, ox, oy);
        ch.dirtyMask = true;
      } else {
        drawStrokeIntoContext(ch.paint.getContext('2d'), stroke, ox, oy);
        ch.dirtyPaint = true;
      }
    }
    return coords;
  }

  isLandAt(layerId, x, y) {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cy = Math.floor(y / CHUNK_SIZE);
    const ch = this.layers.get(layerId)?.get(`${cx},${cy}`);
    if (!ch || !ch.mask) return false;
    const lx = Math.max(0, Math.min(CHUNK_SIZE - 1, Math.floor(x - cx * CHUNK_SIZE)));
    const ly = Math.max(0, Math.min(CHUNK_SIZE - 1, Math.floor(y - cy * CHUNK_SIZE)));
    const alpha = ch.mask.getContext('2d', { willReadFrequently: true }).getImageData(lx, ly, 1, 1).data[3];
    return alpha > 32;
  }

  async loadChunkImage(layerId, cx, cy, kind, blob) {
    const bmp = await createImageBitmap(blob);
    const ch = this.ensureChunk(layerId, cx, cy);
    const target = kind === 'mask' ? ch.mask : ch.paint;
    const ctx = target.getContext('2d');
    ctx.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
    ctx.drawImage(bmp, 0, 0);
    bmp.close?.();
  }

  async exportChunkBlob(layerId, cx, cy, kind) {
    const ch = this.layers.get(layerId)?.get(`${cx},${cy}`);
    if (!ch) return null;
    const c = kind === 'mask' ? ch.mask : ch.paint;
    if (!c) return null;
    if (typeof c.convertToBlob === 'function') return await c.convertToBlob({ type: 'image/png' });
    return await new Promise((res) => c.toBlob(res, 'image/png'));
  }

  getDirtyChunks(layerId) {
    const map = this.layers.get(layerId);
    if (!map) return [];
    const out = [];
    for (const ch of map.values()) {
      if (ch.dirtyMask) out.push({ cx: ch.cx, cy: ch.cy, kind: 'mask' });
      if (ch.dirtyPaint) out.push({ cx: ch.cx, cy: ch.cy, kind: 'paint' });
    }
    return out;
  }

  markClean(layerId, cx, cy, kind) {
    const ch = this.layers.get(layerId)?.get(`${cx},${cy}`);
    if (!ch) return;
    if (kind === 'mask') ch.dirtyMask = false;
    if (kind === 'paint') ch.dirtyPaint = false;
  }
}
