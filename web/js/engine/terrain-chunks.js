import { mulberry32, hashString } from './prng.js';
import { fbm2D } from './noise.js';
import { getTextureCanvas, resolveTextureId, getTextureDef } from './textures.js';
import { erodeMaskBuffer } from './coast-erosion.js';

export const CHUNK_SIZE = 512;

export const TERRAIN_PALETTE = [
  { id: 'grass', name: 'Planície Verdejante', color: '#8aa563', textureId: 'grass_lush' },
  { id: 'grass_golden', name: 'Estepe Dourada', color: '#b7a967', textureId: 'grass_golden' },
  { id: 'forest_floor', name: 'Solo de Floresta', color: '#567444', textureId: 'forest_floor' },
  { id: 'autumn', name: 'Bosque Outonal', color: '#b07846', textureId: 'autumn_woods' },
  { id: 'sand', name: 'Dunas do Deserto', color: '#d9b574', textureId: 'desert_dunes' },
  { id: 'beach_sand', name: 'Areia Costeira', color: '#e2cf9f', textureId: 'beach_sand' },
  { id: 'savanna', name: 'Savana Seca', color: '#c4ab67', textureId: 'savanna' },
  { id: 'badlands', name: 'Terras Áridas', color: '#a96c4d', textureId: 'badlands' },
  { id: 'rock', name: 'Rocha Alpina', color: '#8c8376', textureId: 'alpine_rock' },
  { id: 'snow', name: 'Neve e Geleira', color: '#e9eef0', textureId: 'snow_glacier' },
  { id: 'tundra', name: 'Tundra Fria', color: '#9ea894', textureId: 'tundra' },
  { id: 'marsh', name: 'Pântano e Turfa', color: '#627358', textureId: 'swamp_mire' },
  { id: 'volcanic_ash', name: 'Cinza Vulcânica', color: '#464142', textureId: 'volcanic_ash' },
  { id: 'farmland', name: 'Campos Cultivados', color: '#b8a962', textureId: 'farmland' },
  { id: 'parchment', name: 'Pergaminho Clássico', color: '#dfd0a5', textureId: 'parchment' },
  { id: 'stonefloor', name: 'Pedra Tática', color: '#6b6f76', textureId: 'stonefloor' },
  { id: 'woodfloor', name: 'Madeira Tática', color: '#835935', textureId: 'woodfloor' },
  { id: 'dirtfloor', name: 'Terra Batida', color: '#7b6246', textureId: 'dirtfloor' },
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
  const pad = Math.max(12, size * 0.9);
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

let paintScratch = null;
function getPaintScratch(size) {
  const dim = Math.max(64, Math.ceil(size + 16));
  if (!paintScratch) paintScratch = makeCanvas(dim, dim);
  if (paintScratch && (paintScratch.width < dim || paintScratch.height < dim)) {
    paintScratch.width = dim;
    paintScratch.height = dim;
  }
  return paintScratch;
}

function drawFractalDab(ctx, wx, wy, ox, oy, radius, roughness, seed) {
  const segs = 32;
  const freq = Math.max(0.015, 0.085 - radius * 0.00022);
  ctx.beginPath();
  for (let i = 0; i <= segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const nx = (wx + dx * radius) * freq;
    const ny = (wy + dy * radius) * freq;
    const n = (fbm2D(nx, ny, 3, seed) - 0.5) * 2;
    const r = Math.max(2, radius * (1 + roughness * 0.48 * n));
    const px = wx - ox + dx * r;
    const py = wy - oy + dy * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

export function drawStrokeIntoContext(ctx, stroke, offsetX = 0, offsetY = 0) {
  const pts = stroke.points || [];
  if (!pts.length || !ctx) return;
  const seed = stroke.seed ?? hashString(stroke.id || 'stroke');
  const rng = mulberry32(seed);
  const size = Math.max(2, stroke.size || 48);
  const radius = size * 0.5;
  const softness = Math.max(0, Math.min(1, stroke.softness ?? 0.65));
  const roughness = Math.max(0, Math.min(1, stroke.roughness ?? 0.35));
  const opacity = Math.max(0.02, Math.min(1, stroke.opacity ?? 0.78));
  const brushShape = stroke.brushShape || 'fractal';
  const texId = resolveTextureId(stroke.textureId || stroke.terrain || 'grass_lush');
  const legacyCol = TERRAIN_PALETTE.find((t) => t.id === stroke.terrain || t.textureId === texId)?.color;
  const fallbackColor = stroke.color || legacyCol || getTextureDef(texId)?.base || '#8aa563';

  ctx.save();
  if (stroke.mode === 'water') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    const step = Math.max(3, size * (brushShape === 'river_carve' ? 0.16 : 0.22));
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1] ?? a;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(dist / step));
      for (let s = 0; s < steps; s++) {
        const t = dist === 0 ? 0 : s / steps;
        const wander = brushShape === 'river_carve' ? (fbm2D((a.x + (b.x - a.x) * t) * 0.02, (a.y + (b.y - a.y) * t) * 0.02, 2, seed) - 0.5) * size * 0.6 : 0;
        const wx = a.x + (b.x - a.x) * t + wander;
        const wy = a.y + (b.y - a.y) * t + wander * 0.5;
        if (brushShape === 'circle') {
          ctx.beginPath();
          ctx.arc(wx - offsetX, wy - offsetY, radius, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const rEff = brushShape === 'river_carve' ? radius * 0.55 : radius;
          drawFractalDab(ctx, wx, wy, offsetX, offsetY, rEff, Math.max(0.2, roughness), seed);
        }
      }
    }
    ctx.restore();
    return;
  }

  if (stroke.mode === 'land') {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#d7ceb0';
    const step = Math.max(3, size * 0.22);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1] ?? a;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(dist / step));
      for (let s = 0; s < steps; s++) {
        const t = dist === 0 ? 0 : s / steps;
        const wx = a.x + (b.x - a.x) * t;
        const wy = a.y + (b.y - a.y) * t;
        if (brushShape === 'circle' || roughness <= 0.02) {
          ctx.beginPath();
          ctx.arc(wx - offsetX, wy - offsetY, radius, 0, Math.PI * 2);
          ctx.fill();
        } else {
          drawFractalDab(ctx, wx, wy, offsetX, offsetY, radius, roughness, seed);
        }
      }
    }
    ctx.restore();
    return;
  }

  // Pintura de textura em Terra ('paint') ou Oceano ('water_paint')
  const texCanvas = getTextureCanvas(texId);
  let pattern = null;
  if (texCanvas && typeof ctx.createPattern === 'function') {
    pattern = ctx.createPattern(texCanvas, 'repeat');
    if (pattern && typeof pattern.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
      const sc = Math.max(0.25, Math.min(3, stroke.textureScale ?? 1));
      const rot = stroke.textureRotation || 0;
      const m = new DOMMatrix()
        .translate(-offsetX, -offsetY)
        .rotate(rot)
        .scale(sc, sc);
      pattern.setTransform(m);
    }
  }

  const step = Math.max(4, size * 0.24);
  const scratch = pattern ? getPaintScratch(size) : null;
  if (scratch && pattern) {
    const sctx = scratch.getContext('2d');
    const half = scratch.width / 2;
    ctx.globalCompositeOperation = stroke.blendMode || 'source-over';

    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1] ?? a;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(dist / step));
      for (let s = 0; s < steps; s++) {
        const t = dist === 0 ? 0 : s / steps;
        const jx = (rng() - 0.5) * size * roughness * 0.28;
        const jy = (rng() - 0.5) * size * roughness * 0.28;
        const lx = a.x + (b.x - a.x) * t + jx - offsetX;
        const ly = a.y + (b.y - a.y) * t + jy - offsetY;
        const r = radius * (1 - roughness * 0.12 + rng() * roughness * 0.16);

        sctx.globalCompositeOperation = 'source-over';
        sctx.clearRect(0, 0, scratch.width, scratch.height);
        const grad = sctx.createRadialGradient(half, half, r * Math.max(0.04, 1 - softness), half, half, r);
        grad.addColorStop(0, `rgba(255,255,255,${opacity})`);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        sctx.fillStyle = grad;
        sctx.beginPath();
        sctx.arc(half, half, r, 0, Math.PI * 2);
        sctx.fill();

        sctx.globalCompositeOperation = 'source-in';
        if (typeof pattern.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
          const sc = Math.max(0.25, Math.min(3, stroke.textureScale ?? 1));
          const rot = stroke.textureRotation || 0;
          pattern.setTransform(
            new DOMMatrix()
              .translate(-(lx + offsetX) + half, -(ly + offsetY) + half)
              .rotate(rot)
              .scale(sc, sc)
          );
        }
        sctx.fillStyle = pattern;
        sctx.fillRect(0, 0, scratch.width, scratch.height);

        ctx.drawImage(scratch, lx - half, ly - half);
      }
    }
  } else {
    ctx.globalCompositeOperation = stroke.blendMode || 'source-over';
    ctx.globalAlpha = opacity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1] ?? a;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(dist / step));
      for (let s = 0; s < steps; s++) {
        const t = dist === 0 ? 0 : s / steps;
        const lx = a.x + (b.x - a.x) * t - offsetX;
        const ly = a.y + (b.y - a.y) * t - offsetY;
        const grad = ctx.createRadialGradient(lx, ly, radius * Math.max(0.05, 1 - softness), lx, ly, radius);
        grad.addColorStop(0, fallbackColor);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(lx, ly, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function cloneCanvasBitmap(canvas) {
  if (!canvas) return null;
  const copy = makeCanvas(canvas.width, canvas.height);
  if (!copy) return null;
  copy.getContext('2d').drawImage(canvas, 0, 0);
  return copy;
}

export class TerrainChunkStore {
  constructor(width = 1600, height = 1000) {
    this.width = width;
    this.height = height;
    this.layers = new Map();
    this.version = 1;
    this.undoStack = [];
    this.redoStack = [];
    this._pendingUndo = null;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.version++;
  }

  clear() {
    this.layers.clear();
    this.undoStack = [];
    this.redoStack = [];
    this._pendingUndo = null;
    this.version++;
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
        water: makeCanvas(CHUNK_SIZE, CHUNK_SIZE),
        dirtyMask: false,
        dirtyPaint: false,
        dirtyWater: false,
      });
    }
    return map.get(key);
  }

  _captureChunksState(layerId, coords, kindList) {
    const items = [];
    for (const [cx, cy] of coords) {
      const ch = this.ensureChunk(layerId, cx, cy);
      const item = { cx, cy };
      for (const k of kindList) {
        item[k] = cloneCanvasBitmap(ch[k]);
      }
      items.push(item);
    }
    return items;
  }

  beginUndoCapture(layerId, kindList = ['mask', 'paint', 'water']) {
    this._pendingUndo = { layerId, kindList, before: new Map() };
  }

  _touchUndoCoords(layerId, coords) {
    if (!this._pendingUndo || this._pendingUndo.layerId !== layerId) return;
    for (const [cx, cy] of coords) {
      const key = `${cx},${cy}`;
      if (this._pendingUndo.before.has(key)) continue;
      const ch = this.ensureChunk(layerId, cx, cy);
      const snap = { cx, cy };
      for (const k of this._pendingUndo.kindList) {
        snap[k] = cloneCanvasBitmap(ch[k]);
      }
      this._pendingUndo.before.set(key, snap);
    }
  }

  commitUndoCapture() {
    if (!this._pendingUndo || !this._pendingUndo.before.size) {
      this._pendingUndo = null;
      return null;
    }
    const { layerId, kindList, before } = this._pendingUndo;
    const coords = [...before.values()].map((s) => [s.cx, s.cy]);
    const afterItems = this._captureChunksState(layerId, coords, kindList);
    const rec = {
      layerId,
      kindList,
      before: [...before.values()],
      after: afterItems,
    };
    this.undoStack.push(rec);
    if (this.undoStack.length > 25) this.undoStack.shift();
    this.redoStack = [];
    this._pendingUndo = null;
    return rec;
  }

  canUndoTerrain() {
    return this.undoStack.length > 0;
  }

  canRedoTerrain() {
    return this.redoStack.length > 0;
  }

  _restoreItems(layerId, kindList, items) {
    const coords = [];
    for (const item of items) {
      const ch = this.ensureChunk(layerId, item.cx, item.cy);
      for (const k of kindList) {
        if (!ch[k]) continue;
        const g = ch[k].getContext('2d');
        g.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        if (item[k]) g.drawImage(item[k], 0, 0);
        if (k === 'mask') ch.dirtyMask = true;
        if (k === 'paint') ch.dirtyPaint = true;
        if (k === 'water') ch.dirtyWater = true;
      }
      coords.push([item.cx, item.cy]);
    }
    this.version++;
    return coords;
  }

  undoTerrain() {
    const rec = this.undoStack.pop();
    if (!rec) return null;
    this.redoStack.push(rec);
    return { layerId: rec.layerId, coords: this._restoreItems(rec.layerId, rec.kindList, rec.before) };
  }

  redoTerrain() {
    const rec = this.redoStack.pop();
    if (!rec) return null;
    this.undoStack.push(rec);
    return { layerId: rec.layerId, coords: this._restoreItems(rec.layerId, rec.kindList, rec.after) };
  }

  applyStroke(layerId, stroke) {
    const bounds = strokeBounds(stroke.points || [], stroke.size || 48);
    const coords = affectedChunks(bounds, this.width, this.height);
    this._touchUndoCoords(layerId, coords);

    if (stroke.mode === 'erode') {
      const pts = stroke.points || [];
      if (pts.length && coords.length) {
        const bx0 = Math.max(0, Math.floor(bounds.x));
        const by0 = Math.max(0, Math.floor(bounds.y));
        const bx1 = Math.min(this.width, Math.ceil(bounds.x + bounds.w));
        const by1 = Math.min(this.height, Math.ceil(bounds.y + bounds.h));
        const bw = Math.max(1, bx1 - bx0);
        const bh = Math.max(1, by1 - by0);
        const work = makeCanvas(bw, bh);
        if (work) {
          const wctx = work.getContext('2d', { willReadFrequently: true });
          for (const [cx, cy] of coords) {
            const ch = this.ensureChunk(layerId, cx, cy);
            if (ch.mask) wctx.drawImage(ch.mask, cx * CHUNK_SIZE - bx0, cy * CHUNK_SIZE - by0);
          }
          const img = wctx.getImageData(0, 0, bw, bh);
          const size = Math.max(10, stroke.size || 64);
          const radius = size * 0.5;
          const step = Math.max(4, size * 0.28);
          for (let i = 0; i < pts.length; i++) {
            const a = pts[i];
            const b = pts[i + 1] ?? a;
            const dist = Math.hypot(b.x - a.x, b.y - a.y);
            const steps = Math.max(1, Math.ceil(dist / step));
            for (let s = 0; s < steps; s++) {
              const t = dist === 0 ? 0 : s / steps;
              const wx = a.x + (b.x - a.x) * t;
              const wy = a.y + (b.y - a.y) * t;
              erodeMaskBuffer(img.data, bw, bh, wx - bx0, wy - by0, {
                radius,
                roughness: stroke.roughness ?? 0.55,
                bias: stroke.erosionBias ?? 0,
                seed: stroke.seed ?? 42,
                worldOffsetX: bx0,
                worldOffsetY: by0,
              });
            }
          }
          wctx.putImageData(img, 0, 0);
          for (const [cx, cy] of coords) {
            const ch = this.ensureChunk(layerId, cx, cy);
            if (!ch.mask) continue;
            const ox = cx * CHUNK_SIZE;
            const oy = cy * CHUNK_SIZE;
            const ix0 = Math.max(ox, bx0);
            const iy0 = Math.max(oy, by0);
            const ix1 = Math.min(ox + CHUNK_SIZE, bx1);
            const iy1 = Math.min(oy + CHUNK_SIZE, by1);
            const iw = ix1 - ix0;
            const ih = iy1 - iy0;
            if (iw > 0 && ih > 0) {
              const g = ch.mask.getContext('2d');
              g.clearRect(ix0 - ox, iy0 - oy, iw, ih);
              g.drawImage(work, ix0 - bx0, iy0 - by0, iw, ih, ix0 - ox, iy0 - oy, iw, ih);
              ch.dirtyMask = true;
            }
          }
        }
      }
      this.version++;
      return coords;
    }

    for (const [cx, cy] of coords) {
      const ch = this.ensureChunk(layerId, cx, cy);
      if (!ch.mask || !ch.paint || !ch.water) continue;
      const ox = cx * CHUNK_SIZE;
      const oy = cy * CHUNK_SIZE;
      if (stroke.mode === 'land' || stroke.mode === 'water') {
        drawStrokeIntoContext(ch.mask.getContext('2d'), stroke, ox, oy);
        ch.dirtyMask = true;
      } else if (stroke.mode === 'water_paint') {
        drawStrokeIntoContext(ch.water.getContext('2d'), stroke, ox, oy);
        ch.dirtyWater = true;
      } else {
        drawStrokeIntoContext(ch.paint.getContext('2d'), stroke, ox, oy);
        ch.dirtyPaint = true;
      }
    }
    this.version++;
    return coords;
  }

  fillAllLand(layerId, clearPaint = false) {
    const cols = Math.ceil(this.width / CHUNK_SIZE);
    const rows = Math.ceil(this.height / CHUNK_SIZE);
    const coords = [];
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) coords.push([cx, cy]);
    }
    this.beginUndoCapture(layerId, clearPaint ? ['mask', 'paint'] : ['mask']);
    this._touchUndoCoords(layerId, coords);
    for (const [cx, cy] of coords) {
      const ch = this.ensureChunk(layerId, cx, cy);
      if (ch.mask) {
        const g = ch.mask.getContext('2d');
        g.fillStyle = '#d7ceb0';
        g.fillRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        ch.dirtyMask = true;
      }
      if (clearPaint && ch.paint) {
        ch.paint.getContext('2d').clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        ch.dirtyPaint = true;
      }
    }
    this.commitUndoCapture();
    this.version++;
  }

  clearAllLand(layerId) {
    const cols = Math.ceil(this.width / CHUNK_SIZE);
    const rows = Math.ceil(this.height / CHUNK_SIZE);
    const coords = [];
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) coords.push([cx, cy]);
    }
    this.beginUndoCapture(layerId, ['mask', 'paint', 'water']);
    this._touchUndoCoords(layerId, coords);
    for (const [cx, cy] of coords) {
      const ch = this.ensureChunk(layerId, cx, cy);
      if (ch.mask) { ch.mask.getContext('2d').clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE); ch.dirtyMask = true; }
      if (ch.paint) { ch.paint.getContext('2d').clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE); ch.dirtyPaint = true; }
      if (ch.water) { ch.water.getContext('2d').clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE); ch.dirtyWater = true; }
    }
    this.commitUndoCapture();
    this.version++;
  }

  applyFullCanvases(layerId, { maskCanvas, paintCanvas, waterCanvas }) {
    const cols = Math.ceil(this.width / CHUNK_SIZE);
    const rows = Math.ceil(this.height / CHUNK_SIZE);
    const coords = [];
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) coords.push([cx, cy]);
    }
    this.beginUndoCapture(layerId, ['mask', 'paint', 'water']);
    this._touchUndoCoords(layerId, coords);
    for (const [cx, cy] of coords) {
      const ch = this.ensureChunk(layerId, cx, cy);
      const sx = cx * CHUNK_SIZE;
      const sy = cy * CHUNK_SIZE;
      const sw = Math.min(CHUNK_SIZE, this.width - sx);
      const sh = Math.min(CHUNK_SIZE, this.height - sy);
      if (maskCanvas && ch.mask) {
        const g = ch.mask.getContext('2d');
        g.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        g.drawImage(maskCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
        ch.dirtyMask = true;
      }
      if (paintCanvas && ch.paint) {
        const g = ch.paint.getContext('2d');
        g.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        g.drawImage(paintCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
        ch.dirtyPaint = true;
      }
      if (waterCanvas && ch.water) {
        const g = ch.water.getContext('2d');
        g.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
        g.drawImage(waterCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
        ch.dirtyWater = true;
      }
    }
    this.commitUndoCapture();
    this.version++;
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
    const target = kind === 'mask' ? ch.mask : kind === 'water' ? ch.water : ch.paint;
    if (target) {
      const ctx = target.getContext('2d');
      ctx.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
      ctx.drawImage(bmp, 0, 0);
    }
    bmp.close?.();
    this.version++;
  }

  async exportChunkBlob(layerId, cx, cy, kind) {
    const ch = this.layers.get(layerId)?.get(`${cx},${cy}`);
    if (!ch) return null;
    const c = kind === 'mask' ? ch.mask : kind === 'water' ? ch.water : ch.paint;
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
      if (ch.dirtyWater) out.push({ cx: ch.cx, cy: ch.cy, kind: 'water' });
    }
    return out;
  }

  markClean(layerId, cx, cy, kind) {
    const ch = this.layers.get(layerId)?.get(`${cx},${cy}`);
    if (!ch) return;
    if (kind === 'mask') ch.dirtyMask = false;
    if (kind === 'paint') ch.dirtyPaint = false;
    if (kind === 'water') ch.dirtyWater = false;
  }
}
