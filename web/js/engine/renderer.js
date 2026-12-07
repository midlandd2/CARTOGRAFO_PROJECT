import { SpatialQuadtree } from './spatial-index.js';
import { TerrainCompositor } from './terrain-renderer.js';
import { drawGrid, drawFrameAndCompass } from './grid-frame.js';
import { drawLightingLayer } from './lighting.js';
import { getTextureCanvas, getHatchPattern } from './textures.js';
import { fbm2D } from './noise.js';

const OCEANS = {
  teal: '#7fa1a8',
  parchment: '#bfb08d',
  blue: '#4d98a5',
  void: '#161522',
};

export function objectBounds(obj) {
  if (obj.type === 'symbol') {
    const w = obj.width || 64;
    const h = obj.height || 64;
    return { x: obj.x - w / 2, y: obj.y - h / 2, w, h };
  }
  if (obj.type === 'text') {
    const size = obj.size || 20;
    const lines = String(obj.text || '').split('\n');
    const maxLen = Math.max(1, ...lines.map((l) => l.length));
    const ls = (obj.letterSpacing || 0) * maxLen;
    const w = maxLen * size * 0.62 + ls + 24;
    const h = lines.length * size * (obj.lineHeight || 1.2) + 16;
    return { x: obj.x - w / 2, y: obj.y - h / 2, w, h };
  }
  if (obj.type === 'pin') {
    return { x: obj.x - 16, y: obj.y - 34, w: 32, h: 38 };
  }
  const pts = obj.points || [];
  if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = Math.max(10, (obj.width || obj.strokeWidth || 4) * 1.5);
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

export function getSelectionHandles(obj, zoom = 1) {
  if (!obj) return null;
  if (obj.type === 'path' || obj.type === 'polygon') {
    const pts = obj.points || [];
    const midpoints = [];
    const count = obj.type === 'polygon' ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      midpoints.push({ index: i + 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    return { kind: 'poly', bounds: objectBounds(obj), vertices: pts, midpoints };
  }
  const b = objectBounds(obj);
  const cx = obj.x;
  const cy = obj.y;
  const rot = ((obj.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const toWorld = (lx, ly) => ({ x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos });
  const hw = b.w / 2;
  const hh = b.h / 2;
  const corners = [
    { name: 'nw', ...toWorld(-hw, -hh) },
    { name: 'ne', ...toWorld(hw, -hh) },
    { name: 'se', ...toWorld(hw, hh) },
    { name: 'sw', ...toWorld(-hw, hh) },
  ];
  const rotateDist = hh + 26 / Math.max(0.25, zoom);
  const rotateHandle = obj.type !== 'pin' ? toWorld(0, -rotateDist) : null;
  return { kind: 'box', bounds: b, center: { x: cx, y: cy }, corners, rotateHandle };
}

export function hitHandle(pt, obj, zoom = 1) {
  const handles = getSelectionHandles(obj, zoom);
  if (!handles) return null;
  const r = 10 / Math.max(0.25, zoom);
  if (handles.kind === 'poly') {
    for (let i = 0; i < handles.vertices.length; i++) {
      if (Math.hypot(pt.x - handles.vertices[i].x, pt.y - handles.vertices[i].y) <= r) {
        return { type: 'vertex', index: i };
      }
    }
    for (const m of handles.midpoints) {
      if (Math.hypot(pt.x - m.x, pt.y - m.y) <= r * 0.9) {
        return { type: 'midpoint', index: m.index, x: m.x, y: m.y };
      }
    }
    return null;
  }
  if (handles.rotateHandle && Math.hypot(pt.x - handles.rotateHandle.x, pt.y - handles.rotateHandle.y) <= r) {
    return { type: 'rotate' };
  }
  for (const c of handles.corners) {
    if (Math.hypot(pt.x - c.x, pt.y - c.y) <= r) {
      return { type: 'scale', corner: c.name };
    }
  }
  return null;
}

export class PackImageCache {
  constructor() {
    this.cache = new Map();
    this.packs = new Map();
    this.tintedCache = new Map();
  }

  setPacks(packList) {
    this.packs.clear();
    for (const p of packList || []) {
      const assets = new Map();
      for (const a of p.assets || []) assets.set(a.id, a);
      this.packs.set(p.id, { manifest: p, assets });
    }
  }

  getAssetDef(packId, assetId) {
    return this.packs.get(packId)?.assets.get(assetId) || null;
  }

  loadImage(url) {
    if (!this.cache.has(url)) {
      const p = new Promise((resolve) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => resolve(null);
        im.src = url;
      });
      this.cache.set(url, p);
    }
    return this.cache.get(url);
  }

  getSpriteSync(packId, assetId, onReady) {
    const def = this.getAssetDef(packId, assetId);
    if (!def) return null;
    const url = `./api/packs/${encodeURIComponent(packId)}/assets/${def.file}`;
    const entry = this.cache.get(url);
    if (!entry) {
      this.loadImage(url).then((im) => {
        entry && (entry._img = im);
        if (im && onReady) onReady();
      });
      return null;
    }
    if (entry._img) return { image: entry._img, rect: def.rect || [0, 0, entry._img.width, entry._img.height], def };
    entry.then((im) => {
      entry._img = im;
      if (im && onReady) onReady();
    });
    return null;
  }

  getTintedCanvas(packId, assetId, sp, tint, strength) {
    if (!tint || !strength || strength <= 0.01) return null;
    const key = `${packId}|${assetId}|${tint}|${Math.round(strength * 20)}`;
    if (this.tintedCache.has(key)) return this.tintedCache.get(key);
    const [rx, ry, rw, rh] = sp.rect;
    const c = document.createElement('canvas');
    c.width = Math.max(1, rw);
    c.height = Math.max(1, rh);
    const g = c.getContext('2d');
    g.drawImage(sp.image, rx, ry, rw, rh, 0, 0, rw, rh);
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = Math.max(0, Math.min(0.85, strength));
    g.fillStyle = tint;
    g.fillRect(0, 0, rw, rh);
    g.globalCompositeOperation = 'source-over';
    if (this.tintedCache.size > 160) this.tintedCache.clear();
    this.tintedCache.set(key, c);
    return c;
  }
}

function drawSmoothCurve(ctx, pts, closed = false) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
  } else if (closed) {
    const startX = (pts[pts.length - 1].x + pts[0].x) / 2;
    const startY = (pts[pts.length - 1].y + pts[0].y) / 2;
    ctx.moveTo(startX, startY);
    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const next = pts[(i + 1) % pts.length];
      ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) / 2, (curr.y + next.y) / 2);
    }
    ctx.closePath();
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
  }
}

function drawSpacedLine(ctx, line, x, y, letterSpacing, outline) {
  if (!letterSpacing) {
    if (outline) ctx.strokeText(line, x, y);
    ctx.fillText(line, x, y);
    return;
  }
  const chars = [...line];
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + letterSpacing * Math.max(0, chars.length - 1);
  let cx = x - total / 2;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    if (outline) ctx.strokeText(chars[i], cx, y);
    ctx.fillText(chars[i], cx, y);
    cx += widths[i] + letterSpacing;
  }
  ctx.textAlign = prevAlign;
}

function drawCurvedText(ctx, obj) {
  const txt = String(obj.text || '');
  const r = obj.curveRadius;
  const sign = r > 0 ? 1 : -1;
  const absR = Math.max(40, Math.abs(r));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const widths = [...txt].map((ch) => ctx.measureText(ch).width + (obj.letterSpacing || 0));
  const totalW = widths.reduce((a, b) => a + b, 0);
  const totalAng = totalW / absR;
  let curAng = -totalAng / 2;

  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    const half = widths[i] / 2 / absR;
    curAng += half;
    ctx.save();
    ctx.translate(0, sign * absR);
    ctx.rotate(sign * curAng);
    ctx.translate(0, -sign * absR);
    if (obj.outlineColor && (obj.outlineWidth || 0) > 0) {
      ctx.strokeText(ch, 0, 0);
    }
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    curAng += half;
  }
}

let cloudsOverlayCache = null;
function getCloudsOverlayCanvas() {
  if (cloudsOverlayCache || typeof document === 'undefined') return cloudsOverlayCache;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  const img = g.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const n = fbm2D(x * 0.012, y * 0.012, 4, 881);
      const a = Math.max(0, (n - 0.54) / 0.46);
      const idx = (y * 512 + x) * 4;
      img.data[idx] = 250;
      img.data[idx + 1] = 247;
      img.data[idx + 2] = 236;
      img.data[idx + 3] = Math.round(a * a * 210);
    }
  }
  g.putImageData(img, 0, 0);
  cloudsOverlayCache = c;
  return c;
}

export class MapRenderer {
  constructor(chunkStore, imageCache) {
    this.chunks = chunkStore;
    this.images = imageCache;
    this.terrainCompositor = new TerrainCompositor();
    this.quadtree = new SpatialQuadtree({ x: 0, y: 0, w: 8192, h: 8192 });
    this.doc = null;
    this.onAsyncAsset = null;
  }

  setDocument(doc) {
    this.doc = doc;
    this.rebuildIndex();
  }

  rebuildIndex() {
    if (!this.doc) return;
    this.quadtree = new SpatialQuadtree({ x: -200, y: -200, w: this.doc.width + 400, h: this.doc.height + 400 });
    for (const o of this.doc.objects || []) {
      const b = objectBounds(o);
      this.quadtree.insert({ id: o.id, obj: o, ...b });
    }
  }

  hitTest(pt) {
    if (!this.doc) return null;
    const layerMap = new Map(this.doc.layers.map((l, i) => [l.id, { l, rank: i }]));
    const hits = this.quadtree
      .queryPoint(pt.x, pt.y)
      .filter((item) => {
        const linfo = layerMap.get(item.obj.layerId);
        return linfo && linfo.l.visible && !linfo.l.locked && !item.obj.hidden && !item.obj.locked;
      })
      .sort((a, b) => {
        const ra = layerMap.get(a.obj.layerId)?.rank ?? 0;
        const rb = layerMap.get(b.obj.layerId)?.rank ?? 0;
        if (rb !== ra) return rb - ra;
        return (b.obj.y || 0) - (a.obj.y || 0);
      });
    return hits[0]?.obj || null;
  }

  queryBox(rect) {
    if (!this.doc) return [];
    const layerMap = new Map(this.doc.layers.map((l) => [l.id, l]));
    return this.quadtree
      .queryRect(rect)
      .filter((item) => {
        const l = layerMap.get(item.obj.layerId);
        return l && l.visible && !l.locked && !item.obj.hidden && !item.obj.locked;
      })
      .map((item) => item.obj);
  }

  render(ctx, doc, opts = {}) {
    if (!doc) return;
    const {
      selectedIds = new Set(),
      showGrid = true,
      showLighting = true,
      showPins = true,
      showHiddenWallsOverlay = false,
      cursors = [],
      referenceImg = null,
      zoom = 1,
      brushCursor = null,
      previewPath = null,
    } = opts;

    ctx.save();
    // 1. Fundo base
    const bg = doc.background || {};
    ctx.fillStyle = bg.kind === 'color' && bg.color ? bg.color : (OCEANS[bg.preset] || '#7fa1a8');
    ctx.fillRect(0, 0, doc.width, doc.height);

    // 2. Camadas na ordem
    for (const layer of doc.layers || []) {
      if (!layer.visible) continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity ?? 1;
      ctx.globalCompositeOperation = layer.blendMode || 'source-over';

      if (layer.kind === 'terrain') {
        this.drawTerrainLayer(ctx, doc, layer);
      } else if (layer.kind === 'objects') {
        const list = (doc.objects || []).filter((o) => o.layerId === layer.id && !o.hidden && (o.type !== 'pin' || showPins || o.exportInPng));
        if (layer.ySort) {
          const ground = [];
          const symbols = [];
          const top = [];
          for (const o of list) {
            if (o.type === 'polygon' || o.type === 'path') ground.push(o);
            else if (o.type === 'symbol') symbols.push(o);
            else top.push(o);
          }
          symbols.sort((a, b) => (a.y + (a.height || 64) * 0.42) - (b.y + (b.height || 64) * 0.42));
          for (const o of ground) this.drawObject(ctx, o);
          for (const o of symbols) this.drawObject(ctx, o);
          for (const o of top) this.drawObject(ctx, o);
        } else {
          for (const o of list) this.drawObject(ctx, o);
        }
      } else if (layer.kind === 'walls') {
        this.drawWallsLayer(ctx, doc, layer, showHiddenWallsOverlay);
      } else if (layer.kind === 'lighting' && showLighting) {
        drawLightingLayer(ctx, doc, layer);
      } else if (layer.kind === 'reference' && doc.reference && referenceImg && doc.reference.visible) {
        if (!opts.isExport || doc.reference.exported) {
          this.drawReference(ctx, doc.reference, referenceImg);
        }
      }
      ctx.restore();
    }

    if (doc.reference && referenceImg && doc.reference.visible && !doc.layers.some((l) => l.kind === 'reference')) {
      if (!opts.isExport || doc.reference.exported) {
        this.drawReference(ctx, doc.reference, referenceImg);
      }
    }

    // 3. Filtros de pós-processamento cartográfico (Atlas)
    if (doc.mode === 'atlas') {
      this.drawAtlasFinishingPass(ctx, doc);
    }

    // 4. Grade & Moldura
    if (showGrid) drawGrid(ctx, doc.width, doc.height, doc.grid);
    if (!opts.omitFrame) drawFrameAndCompass(ctx, doc);

    // 5. Seleção, Alças, Prévia de Pincel e Cursores (nunca na exportação)
    if (!opts.isExport) {
      if (previewPath?.points?.length >= 2) {
        ctx.save();
        ctx.strokeStyle = previewPath.kind === 'region' ? '#ffb547' : '#6cf0d2';
        ctx.lineWidth = Math.max(2, 3 / zoom);
        ctx.setLineDash([7 / zoom, 5 / zoom]);
        ctx.beginPath();
        previewPath.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        if (previewPath.kind === 'region') {
          ctx.closePath();
          ctx.fillStyle = 'rgba(255, 181, 71, 0.14)';
          ctx.fill();
        }
        ctx.stroke();
        ctx.restore();
      }

      const selectedList = (doc.objects || []).filter((o) => selectedIds.has(o.id));
      for (const obj of selectedList) {
        this.drawSelectionGizmo(ctx, obj, zoom, selectedList.length === 1);
      }

      if (brushCursor) {
        this.drawBrushCursor(ctx, brushCursor, zoom);
      }

      for (const c of cursors) {
        if (!c.cursor) continue;
        ctx.save();
        ctx.fillStyle = c.color || '#ffb547';
        ctx.beginPath();
        ctx.arc(c.cursor.x, c.cursor.y, 6 / zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `600 ${Math.round(12 / zoom)}px sans-serif`;
        ctx.fillText(c.name || '', c.cursor.x + 9 / zoom, c.cursor.y + 4 / zoom);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  drawTerrainLayer(ctx, doc, layer) {
    const comp = this.terrainCompositor.getComposite(doc, layer, this.chunks);
    if (comp) ctx.drawImage(comp, 0, 0);
  }

  drawAtlasFinishingPass(ctx, doc) {
    const st = doc.atmosphere?.style;
    if (!st) return;
    const w = doc.width;
    const h = doc.height;

    if ((st.paperGrain ?? 0) > 0.01) {
      const tex = getTextureCanvas('paper_ivory');
      if (tex) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = Math.min(0.45, st.paperGrain * 0.52);
        ctx.fillStyle = ctx.createPattern(tex, 'repeat');
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }

    if ((st.clouds ?? 0) > 0.01) {
      const cl = getCloudsOverlayCanvas();
      if (cl) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.5, st.clouds * 0.65);
        const pat = ctx.createPattern(cl, 'repeat');
        if (pat && typeof pat.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
          pat.setTransform(new DOMMatrix().scale(1.8, 1.4));
        }
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }

    if (Math.abs(st.warmth || 0) > 0.02) {
      ctx.save();
      if (st.warmth > 0) {
        ctx.globalCompositeOperation = 'color';
        ctx.globalAlpha = Math.min(0.42, st.warmth * 0.55);
        ctx.fillStyle = '#c9974c';
      } else {
        ctx.globalCompositeOperation = 'color';
        ctx.globalAlpha = Math.min(0.42, Math.abs(st.warmth) * 0.55);
        ctx.fillStyle = '#476899';
      }
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    if ((st.vignette ?? 0) > 0.01) {
      ctx.save();
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, w * 0.5, h * 0.5, Math.max(w, h) * 0.74);
      grad.addColorStop(0, 'rgba(26, 18, 10, 0)');
      grad.addColorStop(1, `rgba(26, 18, 10, ${Math.min(0.7, st.vignette * 0.9)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  drawSelectionGizmo(ctx, obj, zoom, showHandles) {
    const handles = getSelectionHandles(obj, zoom);
    if (!handles) return;
    const invZ = 1 / Math.max(0.2, zoom);
    ctx.save();

    if (handles.kind === 'poly') {
      const b = handles.bounds;
      ctx.strokeStyle = 'rgba(108, 240, 210, 0.75)';
      ctx.lineWidth = 1.5 * invZ;
      ctx.setLineDash([5 * invZ, 4 * invZ]);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.setLineDash([]);
      if (showHandles) {
        for (const m of handles.midpoints) {
          ctx.fillStyle = 'rgba(255, 181, 71, 0.85)';
          ctx.strokeStyle = '#12101a';
          ctx.lineWidth = 1.5 * invZ;
          ctx.beginPath();
          ctx.arc(m.x, m.y, 4.5 * invZ, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        for (const v of handles.vertices) {
          ctx.fillStyle = '#6cf0d2';
          ctx.strokeStyle = '#12101a';
          ctx.lineWidth = 1.8 * invZ;
          ctx.beginPath();
          ctx.arc(v.x, v.y, 6 * invZ, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
      return;
    }

    const b = handles.bounds;
    ctx.translate(obj.x, obj.y);
    ctx.rotate(((obj.rotation || 0) * Math.PI) / 180);
    ctx.strokeStyle = '#6cf0d2';
    ctx.lineWidth = 1.8 * invZ;
    ctx.setLineDash([6 * invZ, 4 * invZ]);
    ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
    ctx.setLineDash([]);

    if (showHandles && handles.rotateHandle) {
      const topY = -b.h / 2;
      const rotY = topY - 26 * invZ;
      ctx.beginPath();
      ctx.moveTo(0, topY);
      ctx.lineTo(0, rotY);
      ctx.stroke();
      ctx.fillStyle = '#ffb547';
      ctx.strokeStyle = '#12101a';
      ctx.lineWidth = 1.6 * invZ;
      ctx.beginPath();
      ctx.arc(0, rotY, 6 * invZ, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    if (showHandles) {
      ctx.save();
      const s = 9 * invZ;
      ctx.fillStyle = '#6cf0d2';
      ctx.strokeStyle = '#12101a';
      ctx.lineWidth = 1.6 * invZ;
      for (const c of handles.corners) {
        ctx.fillRect(c.x - s / 2, c.y - s / 2, s, s);
        ctx.strokeRect(c.x - s / 2, c.y - s / 2, s, s);
      }
      ctx.restore();
    }
  }

  drawBrushCursor(ctx, cursor, zoom) {
    const invZ = 1 / Math.max(0.2, zoom);
    ctx.save();
    if (cursor.kind === 'symbol' && cursor.packId && cursor.assetId) {
      const sp = this.images.getSpriteSync(cursor.packId, cursor.assetId, this.onAsyncAsset);
      if (sp?.image) {
        const [, , rw, rh] = sp.rect;
        const w = cursor.size || 88;
        const h = (w * rh) / Math.max(1, rw);
        ctx.translate(cursor.x, cursor.y);
        ctx.rotate(((cursor.rotation || 0) * Math.PI) / 180);
        ctx.scale(cursor.flipX ? -1 : 1, cursor.flipY ? -1 : 1);
        ctx.globalAlpha = 0.56;
        ctx.drawImage(sp.image, sp.rect[0], sp.rect[1], rw, rh, -w / 2, -h / 2, w, h);
      }
    } else if (cursor.radius > 0) {
      ctx.strokeStyle = cursor.color || '#6cf0d2';
      ctx.lineWidth = 1.8 * invZ;
      ctx.setLineDash([5 * invZ, 4 * invZ]);
      ctx.beginPath();
      ctx.arc(cursor.x, cursor.y, cursor.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawObject(ctx, obj) {
    ctx.save();
    if (obj.type === 'path') {
      ctx.globalAlpha = obj.opacity ?? 1;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (obj.dash?.length) ctx.setLineDash(obj.dash);

      const pts = obj.points || [];
      if (obj.preset === 'river' && pts.length >= 2) {
        const steps = pts.length - 1;
        // Borda da margem
        for (let i = 0; i < steps; i++) {
          const t = (i + 0.5) / Math.max(1, steps);
          const factor = (obj.taperStart ?? 0.25) * (1 - t) + (obj.taperEnd ?? 1.45) * t;
          const baseW = Math.max(1.5, (obj.width || 7) * factor);
          if (obj.outlineColor && (obj.outlineWidth || 0) > 0) {
            ctx.strokeStyle = obj.outlineColor;
            ctx.lineWidth = baseW + obj.outlineWidth * 2;
            ctx.beginPath();
            ctx.moveTo(pts[i].x, pts[i].y);
            ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
            ctx.stroke();
          }
        }
        // Leito d'água + brilho central sutil
        for (let i = 0; i < steps; i++) {
          const t = (i + 0.5) / Math.max(1, steps);
          const factor = (obj.taperStart ?? 0.25) * (1 - t) + (obj.taperEnd ?? 1.45) * t;
          const baseW = Math.max(1.5, (obj.width || 7) * factor);
          ctx.strokeStyle = obj.strokeColor || '#568b99';
          ctx.lineWidth = baseW;
          ctx.beginPath();
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(222, 246, 250, 0.35)';
          ctx.lineWidth = Math.max(1, baseW * 0.28);
          ctx.beginPath();
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
          ctx.stroke();
        }
      } else if (obj.preset === 'cliff' && pts.length >= 2) {
        ctx.strokeStyle = obj.strokeColor || '#3b2e21';
        ctx.lineWidth = obj.width || 3.5;
        drawSmoothCurve(ctx, pts);
        ctx.stroke();
        // Traços de declive perpendiculares ao penhasco
        ctx.lineWidth = Math.max(1.2, (obj.width || 3.5) * 0.45);
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len, ny = dx / len;
          const ticks = Math.max(1, Math.floor(len / 14));
          for (let k = 0; k < ticks; k++) {
            const t = (k + 0.5) / ticks;
            const px = a.x + dx * t, py = a.y + dy * t;
            const tickLen = (k % 2 === 0 ? 11 : 7);
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + nx * tickLen, py + ny * tickLen);
            ctx.stroke();
          }
        }
      } else {
        if (obj.outlineColor && (obj.outlineWidth || 0) > 0) {
          ctx.strokeStyle = obj.outlineColor;
          ctx.lineWidth = (obj.width || 4) + obj.outlineWidth * 2;
          if (obj.smooth !== false) drawSmoothCurve(ctx, pts);
          else {
            ctx.beginPath();
            pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          }
          ctx.stroke();
        }
        ctx.strokeStyle = obj.strokeColor || '#897158';
        ctx.lineWidth = obj.width || 4;
        if (obj.smooth !== false) drawSmoothCurve(ctx, pts);
        else {
          ctx.beginPath();
          pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        }
        ctx.stroke();
      }
    } else if (obj.type === 'polygon') {
      const pts = obj.points || [];
      if (pts.length >= 3) {
        const buildPath = () => {
          if (obj.smooth) drawSmoothCurve(ctx, pts, true);
          else {
            ctx.beginPath();
            pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.closePath();
          }
        };
        buildPath();
        ctx.save();
        ctx.globalAlpha = obj.fillOpacity ?? 0.38;
        ctx.fillStyle = obj.fillColor || '#8f3f2f';
        ctx.fill();
        if (obj.fillPatternRef && obj.fillPatternRef !== 'none') {
          const pat = getHatchPattern(ctx, obj.fillPatternRef, obj.strokeColor || obj.fillColor || '#3b2412');
          if (pat) {
            ctx.globalAlpha = Math.min(0.65, (obj.fillOpacity ?? 0.38) + 0.15);
            ctx.fillStyle = pat;
            ctx.fill();
          }
        }
        if ((obj.innerGlow || 0) > 0) {
          ctx.clip();
          ctx.shadowColor = obj.strokeColor || obj.fillColor || '#2c1e12';
          ctx.shadowBlur = obj.innerGlow;
          ctx.lineWidth = 4;
          ctx.strokeStyle = obj.strokeColor || obj.fillColor || '#2c1e12';
          buildPath();
          ctx.stroke();
        }
        ctx.restore();
        if ((obj.strokeWidth || 0) > 0) {
          buildPath();
          ctx.strokeStyle = obj.strokeColor || '#3b2412';
          ctx.lineWidth = obj.strokeWidth;
          if (obj.dash?.length) ctx.setLineDash(obj.dash);
          ctx.stroke();
        }
      }
    } else if (obj.type === 'symbol') {
      const sp = this.images.getSpriteSync(obj.packId, obj.assetId, this.onAsyncAsset);
      ctx.translate(obj.x, obj.y);
      ctx.rotate(((obj.rotation || 0) * Math.PI) / 180);
      ctx.scale(obj.flipX ? -1 : 1, obj.flipY ? -1 : 1);
      ctx.globalAlpha = obj.opacity ?? 1;
      ctx.globalCompositeOperation = obj.blendMode || 'source-over';
      if (obj.shadow?.on) {
        ctx.shadowColor = obj.shadow.color || 'rgba(0,0,0,0.38)';
        ctx.shadowBlur = obj.shadow.blur ?? 8;
        ctx.shadowOffsetX = obj.shadow.offsetX ?? 3;
        ctx.shadowOffsetY = obj.shadow.offsetY ?? 4;
      }
      if (sp?.image) {
        const [, , rw, rh] = sp.rect;
        const w = obj.width || 80;
        const h = obj.height || (w * rh) / Math.max(1, rw);
        const tinted = this.images.getTintedCanvas(obj.packId, obj.assetId, sp, obj.tint, obj.tintStrength);
        if (tinted) {
          ctx.drawImage(tinted, 0, 0, tinted.width, tinted.height, -w / 2, -h / 2, w, h);
        } else {
          ctx.drawImage(sp.image, sp.rect[0], sp.rect[1], rw, rh, -w / 2, -h / 2, w, h);
        }
      }
    } else if (obj.type === 'text') {
      ctx.translate(obj.x, obj.y);
      ctx.rotate(((obj.rotation || 0) * Math.PI) / 180);
      ctx.font = `${obj.italic ? 'italic ' : ''}${obj.fontWeight || '500'} ${obj.size || 22}px ${obj.fontFamily || "'Cinzel', Georgia, serif"}`;
      ctx.textAlign = obj.align || 'center';
      ctx.textBaseline = 'middle';

      const lines = String(obj.text || '').split('\n');
      const lh = (obj.size || 22) * (obj.lineHeight || 1.2);
      const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width + Math.max(0, l.length - 1) * (obj.letterSpacing || 0)));
      const totalH = lines.length * lh;

      if (obj.bannerStyle && obj.bannerStyle !== 'none' && (!obj.curveRadius || Math.abs(obj.curveRadius) <= 10)) {
        const bw = maxLineW + 34;
        const bh = totalH + 14;
        ctx.save();
        ctx.fillStyle = obj.bannerStyle === 'plaque' ? '#2c2219' : obj.bannerStyle === 'ribbon' ? '#f0e2be' : 'rgba(241, 230, 198, 0.9)';
        ctx.strokeStyle = obj.bannerStyle === 'plaque' ? '#c9a354' : '#4a3621';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect?.(-bw / 2, -bh / 2, bw, bh, obj.bannerStyle === 'ribbon' ? 2 : 6) ?? ctx.rect(-bw / 2, -bh / 2, bw, bh);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = obj.color || '#3c2b19';
      ctx.strokeStyle = obj.outlineColor || 'rgba(235, 223, 192, 0.8)';
      ctx.lineWidth = obj.outlineWidth ?? 3;
      if (obj.shadow?.on) {
        ctx.shadowColor = obj.shadow.color || 'rgba(0,0,0,0.4)';
        ctx.shadowBlur = obj.shadow.blur ?? 6;
        ctx.shadowOffsetX = obj.shadow.offsetX ?? 1;
        ctx.shadowOffsetY = obj.shadow.offsetY ?? 2;
      }
      if (obj.curveRadius && Math.abs(obj.curveRadius) > 10) {
        drawCurvedText(ctx, obj);
      } else {
        const startY = -((lines.length - 1) * lh) / 2;
        lines.forEach((line, idx) => {
          const ly = startY + idx * lh;
          drawSpacedLine(ctx, line, 0, ly, obj.letterSpacing || 0, (obj.outlineWidth ?? 3) > 0);
        });
      }
    } else if (obj.type === 'pin') {
      ctx.translate(obj.x, obj.y);
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 1, 7, 3, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = obj.color || '#c93c3c';
      ctx.strokeStyle = '#1f1610';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -18, 12, Math.PI * 0.18, Math.PI * 0.82, true);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff9ee';
      ctx.fillText(obj.icon || '📍', 0, -18);

      if (obj.title) {
        ctx.font = '600 11px sans-serif';
        const tw = ctx.measureText(obj.title).width + 12;
        ctx.fillStyle = 'rgba(24, 20, 18, 0.85)';
        ctx.strokeStyle = 'rgba(255, 226, 168, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect?.(-tw / 2, -46, tw, 18, 5) ?? ctx.rect(-tw / 2, -46, tw, 18);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f5ecd8';
        ctx.fillText(obj.title, 0, -37);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  drawWallsLayer(ctx, doc, layer, showHiddenOverlay) {
    const walls = (doc.walls || []).filter((w) => w.layerId === layer.id);
    for (const w of walls) {
      const hiddenType = w.k === 'invisible' || w.k === 'ethereal' || w.visual?.style === 'none';
      if (!hiddenType) {
        ctx.save();
        ctx.lineCap = 'square';
        const width = w.visual?.widthPx || 12;
        if (w.k === 'window') {
          ctx.strokeStyle = '#4f5565';
          ctx.lineWidth = width;
          ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
          ctx.strokeStyle = '#8fd8ff';
          ctx.lineWidth = Math.max(3, width * 0.45);
          ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
        } else if (w.k === 'door') {
          ctx.strokeStyle = '#8b5a2b';
          ctx.lineWidth = width;
          ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
          ctx.strokeStyle = '#e7b564';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
        } else {
          ctx.strokeStyle = w.visual?.color || '#3d3946';
          ctx.lineWidth = width;
          ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
        }
        ctx.restore();
      }
      if (showHiddenOverlay) {
        ctx.save();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = w.k === 'secret' ? '#a855f7'
          : w.k === 'invisible' ? '#38bdf8'
          : w.k === 'ethereal' ? '#94a3b8'
          : w.k === 'door' ? '#fbbf24'
          : w.k === 'window' ? '#67e8f9'
          : '#f87171';
        if (hiddenType || w.k === 'secret') ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
        ctx.restore();
      }
    }
  }

  drawReference(ctx, ref, img) {
    ctx.save();
    ctx.globalAlpha = ref.opacity ?? 0.5;
    ctx.translate(ref.x, ref.y);
    ctx.rotate(((ref.rotation || 0) * Math.PI) / 180);
    ctx.drawImage(img, -ref.width / 2, -ref.height / 2, ref.width, ref.height);
    ctx.restore();
  }

  exportToCanvas(doc, { scale = 1, maxSide = 0, showGrid = true, showLighting = true, showPins = false, omitFrame = false, referenceImg = null } = {}) {
    let s = scale;
    const largest = Math.max(doc.width, doc.height);
    if (maxSide > 0 && largest * s > maxSide) {
      s = maxSide / largest;
    }
    const outW = Math.max(1, Math.round(doc.width * s));
    const outH = Math.max(1, Math.round(doc.height * s));
    const raw = document.createElement('canvas');
    raw.width = outW;
    raw.height = outH;
    const rctx = raw.getContext('2d');
    rctx.scale(s, s);
    this.render(rctx, doc, {
      isExport: true,
      showGrid,
      showLighting,
      showPins,
      omitFrame,
      showHiddenWallsOverlay: false,
      referenceImg,
    });

    const st = doc.atmosphere?.style;
    if (st && ((st.saturation ?? 1) !== 1 || (st.contrast ?? 1) !== 1)) {
      const graded = document.createElement('canvas');
      graded.width = outW;
      graded.height = outH;
      const gctx = graded.getContext('2d');
      gctx.filter = `saturate(${st.saturation ?? 1}) contrast(${st.contrast ?? 1})`;
      gctx.drawImage(raw, 0, 0);
      return graded;
    }
    return raw;
  }
}
