import { SpatialQuadtree } from './spatial-index.js';
import { CHUNK_SIZE } from './terrain-chunks.js';
import { drawGrid, drawFrameAndCompass } from './grid-frame.js';
import { drawLightingLayer } from './lighting.js';

const OCEANS = {
  teal: '#a4b6a5',
  parchment: '#c9c4a4',
  blue: '#93adba',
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
    const w = maxLen * size * 0.62 + 16;
    const h = lines.length * size * (obj.lineHeight || 1.2) + 12;
    return { x: obj.x - w / 2, y: obj.y - h / 2, w, h };
  }
  if (obj.type === 'pin') {
    return { x: obj.x - 16, y: obj.y - 32, w: 32, h: 36 };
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

export class PackImageCache {
  constructor() {
    this.cache = new Map();
    this.packs = new Map();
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
      this.loadImage(url).then((im) => { if (im && onReady) onReady(); });
      return null;
    }
    if (entry._img) return { image: entry._img, rect: def.rect || [0, 0, entry._img.width, entry._img.height], def };
    entry.then((im) => {
      entry._img = im;
      if (im && onReady) onReady();
    });
    return null;
  }
}

function drawSmoothCurve(ctx, pts, closed = false) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  if (closed) ctx.closePath();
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

export class MapRenderer {
  constructor(chunkStore, imageCache) {
    this.chunks = chunkStore;
    this.images = imageCache;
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
      .sort((a, b) => (layerMap.get(b.obj.layerId)?.rank ?? 0) - (layerMap.get(a.obj.layerId)?.rank ?? 0));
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
    } = opts;

    ctx.save();
    // 1. Fundo
    const bg = doc.background || {};
    ctx.fillStyle = bg.kind === 'color' && bg.color ? bg.color : (OCEANS[bg.preset] || '#a4b6a5');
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
        for (const obj of doc.objects || []) {
          if (obj.layerId !== layer.id || obj.hidden) continue;
          if (obj.type === 'pin' && !showPins && !obj.exportInPng) continue;
          this.drawObject(ctx, obj);
        }
      } else if (layer.kind === 'walls') {
        this.drawWallsLayer(ctx, doc, layer, showHiddenWallsOverlay);
      } else if (layer.kind === 'lighting' && showLighting) {
        drawLightingLayer(ctx, doc, layer);
      } else if (layer.kind === 'reference' && doc.reference && referenceImg && doc.reference.visible) {
        this.drawReference(ctx, doc.reference, referenceImg);
      }
      ctx.restore();
    }

    // Referência caso não tenha camada dedicada
    if (doc.reference && referenceImg && doc.reference.visible && !doc.layers.some((l) => l.kind === 'reference')) {
      if (!opts.isExport || doc.reference.exported) {
        this.drawReference(ctx, doc.reference, referenceImg);
      }
    }

    // 3. Grade & Moldura
    if (showGrid) drawGrid(ctx, doc.width, doc.height, doc.grid);
    if (!opts.omitFrame) drawFrameAndCompass(ctx, doc);

    // 4. Seleção & Cursores (nunca na exportação)
    if (!opts.isExport) {
      for (const obj of doc.objects || []) {
        if (!selectedIds.has(obj.id)) continue;
        const b = objectBounds(obj);
        ctx.save();
        ctx.strokeStyle = '#6cf0d2';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        ctx.restore();
      }
      for (const c of cursors) {
        if (!c.cursor) continue;
        ctx.save();
        ctx.fillStyle = c.color || '#ffb547';
        ctx.beginPath();
        ctx.arc(c.cursor.x, c.cursor.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '600 12px sans-serif';
        ctx.fillText(c.name || '', c.cursor.x + 9, c.cursor.y + 4);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  drawTerrainLayer(ctx, doc, layer) {
    const map = this.chunks.layers.get(layer.id);
    if (!map || !map.size) return;

    // Compõe máscara composta para costa + recorte de pintura
    const maskAll = document.createElement('canvas');
    maskAll.width = doc.width;
    maskAll.height = doc.height;
    const mctx = maskAll.getContext('2d');

    const paintAll = document.createElement('canvas');
    paintAll.width = doc.width;
    paintAll.height = doc.height;
    const pctx = paintAll.getContext('2d');

    for (const ch of map.values()) {
      const ox = ch.cx * CHUNK_SIZE;
      const oy = ch.cy * CHUNK_SIZE;
      if (ch.mask) mctx.drawImage(ch.mask, ox, oy);
      if (ch.paint) pctx.drawImage(ch.paint, ox, oy);
    }

    const tc = layer.terrainConfig || { coastStyle: 'soft', coastWidth: 20, coastColor: '#625239', rippleCount: 2 };
    if (tc.coastStyle && tc.coastStyle !== 'none') {
      ctx.save();
      if (tc.coastStyle === 'ripples') {
        const count = Math.max(1, Math.min(4, tc.rippleCount || 2));
        for (let r = count; r >= 1; r--) {
          ctx.shadowColor = 'rgba(235, 240, 224, 0.52)';
          ctx.shadowBlur = (tc.coastWidth || 18) * (r * 0.65);
          ctx.drawImage(maskAll, 0, 0);
        }
      } else {
        ctx.shadowColor = tc.coastStyle === 'ink' || tc.coastStyle === 'cliff' ? (tc.coastColor || '#625239') : '#d8d8b5';
        ctx.shadowBlur = tc.coastWidth || 20;
        ctx.drawImage(maskAll, 0, 0);
        if (tc.coastStyle === 'ink' || tc.coastStyle === 'cliff') {
          ctx.shadowBlur = 3;
          ctx.drawImage(maskAll, 0, 0);
        }
      }
      ctx.restore();
    }

    ctx.drawImage(maskAll, 0, 0);
    // Recorta a pintura de bioma dentro da máscara terrestre
    pctx.globalCompositeOperation = 'destination-in';
    pctx.drawImage(maskAll, 0, 0);
    ctx.drawImage(paintAll, 0, 0);
  }

  drawObject(ctx, obj) {
    ctx.save();
    if (obj.type === 'path') {
      ctx.globalAlpha = obj.opacity ?? 1;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (obj.dash?.length) ctx.setLineDash(obj.dash);

      const pts = obj.points || [];
      if (obj.preset === 'river' && (obj.taperStart !== obj.taperEnd) && pts.length >= 2) {
        // Desenha rio afinando da nascente até a foz
        for (let i = 0; i < pts.length - 1; i++) {
          const t = (i + 0.5) / Math.max(1, pts.length - 1);
          const factor = (obj.taperStart ?? 0.3) * (1 - t) + (obj.taperEnd ?? 1.4) * t;
          ctx.strokeStyle = obj.strokeColor || '#638f9a';
          ctx.lineWidth = Math.max(1, (obj.width || 6) * factor);
          ctx.beginPath();
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
          ctx.stroke();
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
        drawSmoothCurve(ctx, pts, true);
        ctx.save();
        ctx.globalAlpha = obj.fillOpacity ?? 0.6;
        ctx.fillStyle = obj.fillColor || '#7a5332';
        ctx.fill();
        ctx.restore();
        if ((obj.strokeWidth || 0) > 0) {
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
        ctx.shadowColor = obj.shadow.color || 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = obj.shadow.blur ?? 8;
        ctx.shadowOffsetX = obj.shadow.offsetX ?? 3;
        ctx.shadowOffsetY = obj.shadow.offsetY ?? 4;
      }
      if (sp?.image) {
        const [, , rw, rh] = sp.rect;
        const w = obj.width || 80;
        const h = obj.height || (w * rh) / Math.max(1, rw);
        ctx.drawImage(sp.image, sp.rect[0], sp.rect[1], rw, rh, -w / 2, -h / 2, w, h);
      }
    } else if (obj.type === 'text') {
      ctx.translate(obj.x, obj.y);
      ctx.rotate(((obj.rotation || 0) * Math.PI) / 180);
      ctx.font = `${obj.italic ? 'italic ' : ''}${obj.fontWeight || '500'} ${obj.size || 22}px ${obj.fontFamily || 'Georgia, serif'}`;
      ctx.textAlign = obj.align || 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = obj.color || '#5b4933';
      ctx.strokeStyle = obj.outlineColor || 'rgba(227,211,174,0.65)';
      ctx.lineWidth = obj.outlineWidth ?? 3;
      if (obj.shadow?.on) {
        ctx.shadowColor = obj.shadow.color || 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = obj.shadow.blur ?? 6;
      }
      if (obj.curveRadius && Math.abs(obj.curveRadius) > 10) {
        drawCurvedText(ctx, obj);
      } else {
        const lines = String(obj.text || '').split('\n');
        const lh = (obj.size || 22) * (obj.lineHeight || 1.2);
        const startY = -((lines.length - 1) * lh) / 2;
        lines.forEach((line, idx) => {
          const ly = startY + idx * lh;
          if ((obj.outlineWidth ?? 3) > 0) ctx.strokeText(line, 0, ly);
          ctx.fillText(line, 0, ly);
        });
      }
    } else if (obj.type === 'pin') {
      ctx.translate(obj.x, obj.y);
      ctx.fillStyle = obj.color || '#d94848';
      ctx.strokeStyle = '#1b1512';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -14, 10, 0, Math.PI * 2);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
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
          // Para `secret`, desenha parede contínua normal para não revelar aos jogadores!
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

  exportToCanvas(doc, { scale = 1, maxSide = 0, showGrid = true, showLighting = true, showPins = false, referenceImg = null } = {}) {
    let s = scale;
    const largest = Math.max(doc.width, doc.height);
    if (maxSide > 0 && largest * s > maxSide) {
      s = maxSide / largest;
    }
    const outW = Math.max(1, Math.round(doc.width * s));
    const outH = Math.max(1, Math.round(doc.height * s));
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d');
    ctx.scale(s, s);
    this.render(ctx, doc, {
      isExport: true,
      showGrid,
      showLighting,
      showPins,
      showHiddenWallsOverlay: false,
      referenceImg,
    });
    return c;
  }
}
