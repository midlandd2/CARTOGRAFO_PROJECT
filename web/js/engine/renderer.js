import { SpatialQuadtree } from './spatial-index.js';
import { TerrainCompositor } from './terrain-renderer.js';
import { drawGrid, drawFrameAndCompass } from './grid-frame.js';
import { drawLightingLayer } from './lighting.js';
import { getTextureCanvas, getHatchPattern, getAtlasStyleGrading } from './textures.js';
import { fbm2D } from './noise.js';
import { clamp, distanceToPolyline, pointInPolygon, pointInRotatedBox } from './geometry.js';
import { computeTravelMetrics } from '../tools/ruler.js';
import { layoutTextAlongSpline } from './spline-text.js';
import { drawFlatRiver } from './river-renderer.js';
import { drawTexturedRoad } from './road-renderer.js';
import { isWaterborneAsset } from './asset-metrics.js';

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
    if (obj.pathPoints?.length >= 2) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of obj.pathPoints) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = Math.max(18, (obj.size || 22) * 1.1);
      return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
    }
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
  if (obj.type === 'path' || obj.type === 'polygon' || (obj.type === 'text' && obj.pathPoints?.length >= 2)) {
    const pts = obj.type === 'text' ? obj.pathPoints : (obj.points || []);
    const midpoints = [];
    const count = obj.type === 'polygon' ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      midpoints.push({ index: i + 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    return { kind: 'poly', polyField: obj.type === 'text' ? 'pathPoints' : 'points', bounds: objectBounds(obj), vertices: pts, midpoints };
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
    this.groundedCache = new Map();
    this.shadowCache = new Map();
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
        im.onload = () => { p._img = im; resolve(im); };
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
    const hadEntry = this.cache.has(url);
    const entry = this.loadImage(url);
    if (entry._img) {
      return { image: entry._img, rect: def.rect || [0, 0, entry._img.width, entry._img.height], def };
    }
    if (!hadEntry || !entry._cbAttached) {
      entry._cbAttached = true;
      entry.then((im) => {
        if (im && onReady) onReady();
      });
    }
    return null;
  }

  getCastShadowSprite(packId, assetId, sp) {
    const key = `${packId}|${assetId}`;
    if (this.shadowCache.has(key)) return this.shadowCache.get(key);
    const [rx, ry, rw, rh] = sp.rect;
    const c = document.createElement('canvas');
    c.width = Math.max(1, rw);
    c.height = Math.max(1, rh);
    const g = c.getContext('2d');
    g.drawImage(sp.image, rx, ry, rw, rh, 0, 0, rw, rh);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#18110b';
    g.fillRect(0, 0, rw, rh);
    g.globalCompositeOperation = 'source-over';
    if (this.shadowCache.size > 200) this.shadowCache.clear();
    this.shadowCache.set(key, c);
    return c;
  }

  getGroundedSprite(packId, assetId, sp, {
    tint,
    tintStrength = 0,
    groundRgb = null,
    groundBlend = 0,
    baseFeather = 0,
    hue = 0,
    saturation = 1,
    brightness = 1,
    contrast = 1,
    harmonize = 0,
    styleGrading = null,
  }) {
    const hShift = Math.round(hue || 0);
    const harm = Math.max(0, Math.min(1, harmonize ?? 0));
    const effSat = Math.max(0.1, Math.min(2.2, (saturation ?? 1) * (1 + ((styleGrading?.satMul ?? 1) - 1) * harm)));
    const effBri = Math.max(0.3, Math.min(2.0, (brightness ?? 1) * (1 + ((styleGrading?.briMul ?? 1) - 1) * harm)));
    const effCon = Math.max(0.4, Math.min(2.0, (contrast ?? 1) * (1 + ((styleGrading?.conMul ?? 1) - 1) * harm)));
    const hasHsbc = Math.abs(hShift) >= 2 || Math.abs(effSat - 1) >= 0.03 || Math.abs(effBri - 1) >= 0.03 || Math.abs(effCon - 1) >= 0.03;
    const washAlpha = styleGrading?.washRgb ? Math.min(0.42, (styleGrading.washStrength || 0) * harm) : 0;

    const hasTint = tint && tintStrength > 0.01;
    const hasGround = groundRgb && groundBlend > 0.01;
    const hasFeather = baseFeather > 0.01;
    if (!hasTint && !hasGround && !hasFeather && !hasHsbc && washAlpha <= 0.01) return null;

    const qr = groundRgb ? (Math.round(groundRgb[0] / 16) * 16) : 0;
    const qg = groundRgb ? (Math.round(groundRgb[1] / 16) * 16) : 0;
    const qb = groundRgb ? (Math.round(groundRgb[2] / 16) * 16) : 0;
    const wKey = washAlpha > 0.01 ? `${styleGrading.washRgb.join(',')}:${Math.round(washAlpha * 20)}` : '';
    const key = [
      packId, assetId,
      hasTint ? `${tint}:${Math.round(tintStrength * 20)}` : '',
      hasGround ? `${qr},${qg},${qb}:${Math.round(groundBlend * 12)}` : '',
      hasFeather ? Math.round(baseFeather * 10) : 0,
      hasHsbc ? `${hShift}:${Math.round(effSat * 20)}:${Math.round(effBri * 20)}:${Math.round(effCon * 20)}` : '',
      wKey,
    ].join('|');

    if (this.groundedCache.has(key)) return this.groundedCache.get(key);
    const [rx, ry, rw, rh] = sp.rect;
    const c = document.createElement('canvas');
    c.width = Math.max(1, rw);
    c.height = Math.max(1, rh);
    const g = c.getContext('2d');
    if (hasHsbc && 'filter' in g) {
      g.filter = `hue-rotate(${hShift}deg) saturate(${effSat.toFixed(2)}) brightness(${effBri.toFixed(2)}) contrast(${effCon.toFixed(2)})`;
    }
    g.drawImage(sp.image, rx, ry, rw, rh, 0, 0, rw, rh);
    if ('filter' in g) g.filter = 'none';

    if (washAlpha > 0.01) {
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = washAlpha;
      const [wr, wg, wb] = styleGrading.washRgb;
      g.fillStyle = `rgb(${wr},${wg},${wb})`;
      g.fillRect(0, 0, rw, rh);
      g.globalAlpha = 1;
    }

    if (hasTint) {
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = Math.max(0, Math.min(0.85, tintStrength));
      g.fillStyle = tint;
      g.fillRect(0, 0, rw, rh);
      g.globalAlpha = 1;
    }

    if (hasGround) {
      // Todos os passes de base respeitam estritamente o alfa original ('source-atop'), sem vazar retângulos
      g.globalCompositeOperation = 'source-atop';

      // Estágio A: sombra quente sutil de acomodação dentro da silhueta inferior
      const darkStr = Math.min(0.24, groundBlend * 0.34);
      if (darkStr > 0.01) {
        const aoGrad = g.createLinearGradient(0, rh * 0.58, 0, rh);
        aoGrad.addColorStop(0, 'rgba(32, 22, 12, 0)');
        aoGrad.addColorStop(1, `rgba(32, 22, 12, ${darkStr})`);
        g.globalAlpha = 1;
        g.fillStyle = aoGrad;
        g.fillRect(0, 0, rw, rh);
      }

      // Estágio B: pigmento local do bioma na base para encaixe pictórico contínuo
      const strength = Math.max(0, Math.min(0.62, groundBlend * 0.72));
      const grad = g.createLinearGradient(0, rh * 0.50, 0, rh);
      grad.addColorStop(0, `rgba(${qr},${qg},${qb},0)`);
      grad.addColorStop(1, `rgba(${qr},${qg},${qb},${strength})`);
      g.globalAlpha = 1;
      g.fillStyle = grad;
      g.fillRect(0, 0, rw, rh);
    }

    if (hasFeather) {
      // Dissolução orgânica discreta só na orla inferior sem apagar arquitetura
      const fBase = rh * (1 - Math.min(0.14, baseFeather * 0.11));
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.moveTo(0, rh);
      for (let x = 0; x <= rw; x += Math.max(3, Math.floor(rw / 12))) {
        const wave = Math.sin(x * 0.25) * 2.0;
        g.lineTo(x, fBase + wave);
      }
      g.lineTo(rw, rh);
      g.closePath();
      const fGrad = g.createLinearGradient(0, fBase - 2, 0, rh);
      fGrad.addColorStop(0, 'rgba(0,0,0,0)');
      fGrad.addColorStop(1, 'rgba(0,0,0,0.52)');
      g.fillStyle = fGrad;
      g.fill();
    }

    g.globalCompositeOperation = 'source-over';
    if (this.groundedCache.size > 360) this.groundedCache.clear();
    this.groundedCache.set(key, c);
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

  _preciseHit(pt, obj) {
    if (!obj) return false;
    if (obj.type === 'text' && obj.pathPoints?.length >= 2) {
      return distanceToPolyline(pt, obj.pathPoints) <= Math.max(18, (obj.size || 22) * 0.85);
    }
    if (obj.type === 'symbol' || obj.type === 'text') {
      const b = objectBounds(obj);
      return pointInRotatedBox(pt, obj.x, obj.y, b.w, b.h, obj.rotation || 0);
    }
    if (obj.type === 'path') {
      return distanceToPolyline(pt, obj.points) <= Math.max(11, (obj.width || 6) * 0.65 + 6);
    }
    if (obj.type === 'polygon') {
      return pointInPolygon(pt, obj.points);
    }
    return true;
  }

  hitTest(pt) {
    if (!this.doc) return null;
    const layerMap = new Map(this.doc.layers.map((l, i) => [l.id, { l, rank: i }]));
    const hits = this.quadtree
      .queryPoint(pt.x, pt.y)
      .filter((item) => {
        const linfo = layerMap.get(item.obj.layerId);
        return linfo && linfo.l.visible && !linfo.l.locked && !item.obj.hidden && !item.obj.locked && this._preciseHit(pt, item.obj);
      })
      .sort((a, b) => {
        const ra = layerMap.get(a.obj.layerId)?.rank ?? 0;
        const rb = layerMap.get(b.obj.layerId)?.rank ?? 0;
        if (rb !== ra) return rb - ra;
        // Prioriza objetos sobre polígonos/caminhos de chão quando na mesma camada
        const prio = (o) => (o.type === 'pin' ? 4 : o.type === 'text' ? 3 : o.type === 'symbol' ? 2 : o.type === 'path' ? 1 : 0);
        const pa = prio(a.obj), pb = prio(b.obj);
        if (pb !== pa) return pb - pa;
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
      rulerPoints = null,
      cropRect = null,
      onlyLayerId = null,
      omitBackground = false,
      omitFinishing = false,
      onlyGrid = false,
      onlyFrame = false,
    } = opts;

    const terrainLayer = (doc.layers || []).find((l) => l.kind === 'terrain');
    this._isIsolatedLayer = Boolean(onlyLayerId);

    ctx.save();
    // 1. Recorte estrito nos limites do mapa para nenhum asset vazar para fora da borda
    ctx.beginPath();
    ctx.rect(0, 0, doc.width, doc.height);
    ctx.clip();

    if (onlyGrid) {
      drawGrid(ctx, doc.width, doc.height, doc.grid);
      ctx.restore();
      return;
    }
    if (onlyFrame) {
      drawFrameAndCompass(ctx, doc);
      ctx.restore();
      return;
    }

    if (!omitBackground) {
      const bg = doc.background || {};
      ctx.fillStyle = bg.kind === 'color' && bg.color ? bg.color : (OCEANS[bg.preset] || '#7fa1a8');
      ctx.fillRect(0, 0, doc.width, doc.height);
    }

    const applyPolyClip = (targetCtx, poly, invert) => {
      const pts = poly?.points || [];
      if (pts.length < 3) return;
      const tracePoly = () => {
        if (poly.smooth) {
          const sx = (pts[pts.length - 1].x + pts[0].x) / 2;
          const sy = (pts[pts.length - 1].y + pts[0].y) / 2;
          targetCtx.moveTo(sx, sy);
          for (let i = 0; i < pts.length; i++) {
            const c = pts[i];
            const n = pts[(i + 1) % pts.length];
            targetCtx.quadraticCurveTo(c.x, c.y, (c.x + n.x) / 2, (c.y + n.y) / 2);
          }
          targetCtx.closePath();
        } else {
          targetCtx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) targetCtx.lineTo(pts[i].x, pts[i].y);
          targetCtx.closePath();
        }
      };
      targetCtx.beginPath();
      if (invert) {
        targetCtx.rect(0, 0, doc.width, doc.height);
        tracePoly();
        targetCtx.clip('evenodd');
      } else {
        tracePoly();
        targetCtx.clip();
      }
    };

    const drawLayerContents = (targetCtx, layer) => {
      if (layer.kind === 'terrain') {
        this.drawTerrainLayer(targetCtx, doc, layer);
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
          for (const o of ground) this.drawObject(targetCtx, o, doc, terrainLayer);
          for (const o of symbols) this.drawObject(targetCtx, o, doc, terrainLayer);
          for (const o of top) this.drawObject(targetCtx, o, doc, terrainLayer);
        } else {
          for (const o of list) this.drawObject(targetCtx, o, doc, terrainLayer);
        }
      } else if (layer.kind === 'walls') {
        this.drawWallsLayer(targetCtx, doc, layer, showHiddenWallsOverlay);
      } else if (layer.kind === 'lighting' && showLighting) {
        drawLightingLayer(targetCtx, doc, layer);
      } else if (layer.kind === 'reference' && doc.reference && referenceImg && doc.reference.visible) {
        if (!opts.isExport || doc.reference.exported) {
          this.drawReference(targetCtx, doc.reference, referenceImg);
        }
      }
    };

    // 2. Camadas na ordem (com isolamento offscreen quando blendMode / opacity / clipPolygonId exigirem)
    for (const layer of doc.layers || []) {
      if (!layer.visible) continue;
      if (onlyLayerId && layer.id !== onlyLayerId) continue;

      const clipPoly = layer.clipPolygonId
        ? (doc.objects || []).find((o) => o.id === layer.clipPolygonId && o.type === 'polygon' && o.points?.length >= 3)
        : null;
      const needsOffscreen = !onlyLayerId && typeof document !== 'undefined' && (
        (layer.blendMode && layer.blendMode !== 'source-over')
        || (layer.opacity ?? 1) < 0.99
        || !!clipPoly
      );

      if (needsOffscreen) {
        if (!this._layerWork) this._layerWork = document.createElement('canvas');
        if (this._layerWork.width !== doc.width || this._layerWork.height !== doc.height) {
          this._layerWork.width = doc.width;
          this._layerWork.height = doc.height;
        }
        const lctx = this._layerWork.getContext('2d');
        lctx.clearRect(0, 0, doc.width, doc.height);
        drawLayerContents(lctx, layer);

        ctx.save();
        if (clipPoly) applyPolyClip(ctx, clipPoly, !!layer.clipInvert);
        ctx.globalAlpha = layer.opacity ?? 1;
        ctx.globalCompositeOperation = layer.blendMode || 'source-over';
        ctx.drawImage(this._layerWork, 0, 0);
        ctx.restore();
      } else {
        ctx.save();
        if (clipPoly) applyPolyClip(ctx, clipPoly, !!layer.clipInvert);
        ctx.globalAlpha = onlyLayerId ? 1 : (layer.opacity ?? 1);
        ctx.globalCompositeOperation = onlyLayerId ? 'source-over' : (layer.blendMode || 'source-over');
        drawLayerContents(ctx, layer);
        ctx.restore();
      }
    }

    if (!onlyLayerId && doc.reference && referenceImg && doc.reference.visible && !doc.layers.some((l) => l.kind === 'reference')) {
      if (!opts.isExport || doc.reference.exported) {
        this.drawReference(ctx, doc.reference, referenceImg);
      }
    }

    // 3. Pós-processamento cartográfico (Atlas)
    if (doc.mode === 'atlas' && !omitFinishing && !onlyLayerId) {
      this.drawAtlasFinishingPass(ctx, doc);
    }

    // 4. Grade & Moldura
    if (showGrid && !onlyLayerId) drawGrid(ctx, doc.width, doc.height, doc.grid);
    if (!opts.omitFrame && !onlyLayerId) drawFrameAndCompass(ctx, doc);
    ctx.restore();

    // 5. Seleção, Alças, Régua, Recorte Regional e Cursores (nunca na exportação)
    if (!opts.isExport) {
      ctx.save();
      if (previewPath?.points?.length >= 2) {
        ctx.save();
        ctx.strokeStyle = previewPath.kind === 'region'
          ? '#ffb547'
          : previewPath.kind === 'stamp-path'
            ? '#a3e635'
            : previewPath.kind === 'text-spline'
              ? '#e879f9'
              : '#6cf0d2';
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

      if (rulerPoints?.length) {
        this.drawRulerOverlay(ctx, rulerPoints, doc.grid, zoom, doc.width, doc.height);
      }

      if (cropRect && cropRect.w > 4 && cropRect.h > 4) {
        ctx.save();
        ctx.fillStyle = 'rgba(6, 8, 14, 0.56)';
        ctx.fillRect(0, 0, doc.width, cropRect.y);
        ctx.fillRect(0, cropRect.y + cropRect.h, doc.width, doc.height - (cropRect.y + cropRect.h));
        ctx.fillRect(0, cropRect.y, cropRect.x, cropRect.h);
        ctx.fillRect(cropRect.x + cropRect.w, cropRect.y, doc.width - (cropRect.x + cropRect.w), cropRect.h);
        ctx.strokeStyle = '#ffb547';
        ctx.lineWidth = 2.5 / zoom;
        ctx.setLineDash([8 / zoom, 4 / zoom]);
        ctx.strokeRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
        ctx.restore();
      }

      const selectedList = (doc.objects || []).filter((o) => selectedIds.has(o.id));
      for (const obj of selectedList) {
        this.drawSelectionGizmo(ctx, obj, zoom, selectedList.length === 1);
      }

      if (brushCursor) {
        this.drawBrushCursor(ctx, brushCursor, doc, terrainLayer, zoom);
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
      ctx.restore();
    }
  }

  drawRulerOverlay(ctx, points, grid, zoom, docWidth = 1600, docHeight = 1000) {
    if (!points.length) return;
    const invZ = 1 / Math.max(0.2, zoom);
    const metrics = computeTravelMetrics(points, grid);
    ctx.save();
    ctx.strokeStyle = '#ffb547';
    ctx.lineWidth = 3 * invZ;
    ctx.setLineDash([8 * invZ, 5 * invZ]);
    ctx.beginPath();
    points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `700 ${Math.round(12 * invZ)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < points.length; i++) {
      ctx.fillStyle = '#ffb547';
      ctx.strokeStyle = '#141118';
      ctx.lineWidth = 2 * invZ;
      ctx.beginPath();
      ctx.arc(points[i].x, points[i].y, 5 * invZ, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    for (const seg of metrics.segments) {
      const a = points[seg.index];
      const b = points[seg.index + 1];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const lbl = `${seg.distance >= 10 ? Math.round(seg.distance) : seg.distance.toFixed(1)} ${seg.unit}`;
      const tw = ctx.measureText(lbl).width + 12 * invZ;
      const bh = 20 * invZ;
      ctx.fillStyle = 'rgba(18, 20, 24, 0.88)';
      ctx.strokeStyle = '#ffb547';
      ctx.lineWidth = 1.2 * invZ;
      ctx.fillRect(mx - tw / 2, my - bh / 2, tw, bh);
      ctx.strokeRect(mx - tw / 2, my - bh / 2, tw, bh);
      ctx.fillStyle = '#fff3d1';
      ctx.fillText(lbl, mx, my);
    }

    if (points.length >= 2) {
      const last = points[points.length - 1];
      const totLbl = `Total: ${metrics.totalDistance >= 10 ? Math.round(metrics.totalDistance) : metrics.totalDistance.toFixed(1)} ${metrics.unit} · Pé: ${metrics.travel.foot}`;
      const tw = ctx.measureText(totLbl).width + 16 * invZ;
      const bh = 24 * invZ;
      const pad = 8 * invZ;
      const boxX = clamp(last.x - tw / 2, pad, Math.max(pad, docWidth - tw - pad));
      const wantTop = last.y - 26 * invZ - bh / 2;
      const boxY = wantTop < pad ? Math.min(docHeight - bh - pad, last.y + 18 * invZ) : wantTop;
      ctx.fillStyle = 'rgba(12, 16, 20, 0.94)';
      ctx.strokeStyle = '#6cf0d2';
      ctx.lineWidth = 1.6 * invZ;
      ctx.fillRect(boxX, boxY, tw, bh);
      ctx.strokeRect(boxX, boxY, tw, bh);
      ctx.fillStyle = '#6cf0d2';
      ctx.fillText(totLbl, boxX + tw / 2, boxY + bh / 2);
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
      ctx.globalCompositeOperation = 'color';
      ctx.globalAlpha = Math.min(0.42, Math.abs(st.warmth) * 0.55);
      ctx.fillStyle = st.warmth > 0 ? '#c9974c' : '#476899';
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
      if (obj.type === 'text' && obj.pathPoints?.length >= 2) {
        ctx.strokeStyle = 'rgba(232, 121, 249, 0.85)';
        ctx.lineWidth = 1.6 * invZ;
        ctx.setLineDash([4 * invZ, 4 * invZ]);
        drawSmoothCurve(ctx, obj.pathPoints, false);
        ctx.stroke();
      }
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

  drawBrushCursor(ctx, cursor, doc, terrainLayer, zoom) {
    const invZ = 1 / Math.max(0.2, zoom);
    ctx.save();
    if (cursor.kind === 'symbol' && cursor.packId && cursor.assetId) {
      const sp = this.images.getSpriteSync(cursor.packId, cursor.assetId, this.onAsyncAsset);
      if (sp?.image) {
        const [, , rw, rh] = sp.rect;
        const w = cursor.size || 88;
        const h = (w * rh) / Math.max(1, rw);
        const inside = cursor.x >= 0 && cursor.y >= 0 && cursor.x <= doc.width && cursor.y <= doc.height;
        const waterborne = isWaterborneAsset(cursor.assetId, sp.def);
        const groundRgb = (!waterborne && terrainLayer)
          ? this.terrainCompositor.sampleTerrainColor(terrainLayer.id, cursor.x, cursor.y + h * 0.34, doc.width, doc.height)
          : null;
        const styleGrading = getAtlasStyleGrading(doc?.atmosphere?.style?.preset);
        const grounded = this.images.getGroundedSprite(cursor.packId, cursor.assetId, sp, {
          tint: cursor.tint,
          tintStrength: cursor.tintStrength || 0,
          groundRgb,
          groundBlend: waterborne ? 0 : (cursor.groundBlend ?? 0.38),
          baseFeather: waterborne ? 0 : (cursor.baseFeather ?? 0.25),
          hue: cursor.hue ?? 0,
          saturation: cursor.saturation ?? 1,
          brightness: cursor.brightness ?? 1,
          contrast: cursor.contrast ?? 1,
          harmonize: cursor.harmonize ?? 0.45,
          styleGrading,
        });
        ctx.translate(cursor.x, cursor.y);
        ctx.rotate(((cursor.rotation || 0) * Math.PI) / 180);
        ctx.scale(cursor.flipX ? -1 : 1, cursor.flipY ? -1 : 1);
        ctx.globalAlpha = inside ? 0.62 : 0.25;
        if (grounded) ctx.drawImage(grounded, 0, 0, grounded.width, grounded.height, -w / 2, -h / 2, w, h);
        else ctx.drawImage(sp.image, sp.rect[0], sp.rect[1], rw, rh, -w / 2, -h / 2, w, h);
        if (!inside) {
          ctx.strokeStyle = '#e25f5f';
          ctx.lineWidth = 2 * invZ;
          ctx.strokeRect(-w / 2, -h / 2, w, h);
        }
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

  drawObject(ctx, obj, doc, terrainLayer) {
    ctx.save();
    if (obj.type === 'path') {
      ctx.globalAlpha = obj.opacity ?? 1;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (obj.dash?.length) ctx.setLineDash(obj.dash);

      const pts = obj.points || [];
      if (obj.preset === 'river' && pts.length >= 2) {
        if ((obj.riverStyle || 'carved') !== 'flat' && terrainLayer && !this._isIsolatedLayer && doc?.mode === 'atlas') {
          ctx.restore();
          return;
        }
        drawFlatRiver(ctx, obj);
      } else if ((obj.preset === 'road' || obj.preset === 'trail') && pts.length >= 2) {
        if (!this._roadScratch && typeof document !== 'undefined') this._roadScratch = document.createElement('canvas');
        drawTexturedRoad(ctx, obj, doc, this._roadScratch);
      } else if (obj.preset === 'cliff' && pts.length >= 2) {
        ctx.strokeStyle = obj.strokeColor || '#3b2e21';
        ctx.lineWidth = obj.width || 3.5;
        drawSmoothCurve(ctx, pts);
        ctx.stroke();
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
      const w = obj.width || 80;
      const h = obj.height || (sp?.rect ? (w * sp.rect[3]) / Math.max(1, sp.rect[2]) : w);
      const cShadow = obj.contactShadow ?? 0.55;
      const waterborne = isWaterborneAsset(obj.assetId, sp?.def);
      const gk = sp?.def?.groundKind || 'settlement';

      // Sombra projetada / oclusão adaptada ao tipo de solo ou linha d'água
      if (doc?.mode === 'atlas' && cShadow > 0.02 && (obj.opacity ?? 1) > 0.2) {
        if (waterborne) {
          ctx.save();
          const wg = ctx.createRadialGradient(obj.x, obj.y + h * 0.32, w * 0.06, obj.x, obj.y + h * 0.32, w * 0.42);
          wg.addColorStop(0, `rgba(18, 42, 54, ${0.24 * cShadow * (obj.opacity ?? 1)})`);
          wg.addColorStop(0.65, `rgba(218, 240, 242, ${0.14 * cShadow * (obj.opacity ?? 1)})`);
          wg.addColorStop(1, 'rgba(18, 42, 54, 0)');
          ctx.fillStyle = wg;
          ctx.beginPath();
          ctx.ellipse(obj.x, obj.y + h * 0.32, w * 0.42, Math.max(4, h * 0.13), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          const sunDeg = terrainLayer?.terrainConfig?.hillshadeAngle ?? 315;
          const sunRad = (sunDeg * Math.PI) / 180;
          const lx = Math.cos(sunRad);
          const ly = Math.sin(sunRad);

          if (sp?.image) {
            const castCanvas = this.images.getCastShadowSprite(obj.packId, obj.assetId, sp);
            const skewX = -lx * 0.42;
            const scaleY = (ly <= 0 ? 0.24 : -0.22) * (0.7 + 0.3 * Math.abs(ly));
            ctx.save();
            ctx.translate(obj.x, obj.y + h * 0.36);
            ctx.transform(1, 0, skewX, scaleY, 0, 0);
            ctx.rotate(((obj.rotation || 0) * 0.35 * Math.PI) / 180);
            ctx.scale(obj.flipX ? -1 : 1, 1);
            ctx.globalAlpha = 0.20 * cShadow * (obj.opacity ?? 1);
            ctx.drawImage(castCanvas, -w / 2, -h * 0.88, w, h);
            ctx.restore();
          }

          const spread = gk === 'mountain' || gk === 'snowmountain' || gk === 'forest' ? 0.44 : 0.34;
          const aoAlpha = gk === 'mountain' || gk === 'snowmountain' ? 0.22 : 0.28;
          ctx.save();
          const sg = ctx.createRadialGradient(obj.x, obj.y + h * 0.35, w * 0.04, obj.x, obj.y + h * 0.35, w * spread);
          sg.addColorStop(0, `rgba(24, 17, 10, ${aoAlpha * cShadow * (obj.opacity ?? 1)})`);
          sg.addColorStop(1, 'rgba(24, 17, 10, 0)');
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.ellipse(obj.x, obj.y + h * 0.35, w * spread, Math.max(3, h * 0.11), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      ctx.translate(obj.x, obj.y);
      ctx.rotate(((obj.rotation || 0) * Math.PI) / 180);
      ctx.scale(obj.flipX ? -1 : 1, obj.flipY ? -1 : 1);
      ctx.globalAlpha = obj.opacity ?? 1;
      ctx.globalCompositeOperation = obj.blendMode || 'source-over';
      if (doc?.mode !== 'atlas' && obj.shadow?.on) {
        ctx.shadowColor = obj.shadow.color || 'rgba(0,0,0,0.34)';
        ctx.shadowBlur = obj.shadow.blur ?? 7;
        ctx.shadowOffsetX = obj.shadow.offsetX ?? 2;
        ctx.shadowOffsetY = obj.shadow.offsetY ?? 4;
      }
      if (sp?.image) {
        const [, , rw, rh] = sp.rect;
        const groundRgb = (!waterborne && doc?.mode === 'atlas' && terrainLayer)
          ? this.terrainCompositor.sampleTerrainColor(terrainLayer.id, obj.x, obj.y + h * 0.34, doc.width, doc.height)
          : null;
        const styleGrading = getAtlasStyleGrading(doc?.atmosphere?.style?.preset);
        const grounded = this.images.getGroundedSprite(obj.packId, obj.assetId, sp, {
          tint: obj.tint,
          tintStrength: obj.tintStrength || 0,
          groundRgb,
          groundBlend: waterborne ? 0 : (doc?.mode === 'atlas' ? (obj.groundBlend ?? 0.38) : 0),
          baseFeather: waterborne ? 0 : (doc?.mode === 'atlas' ? (obj.baseFeather ?? 0.25) : 0),
          hue: obj.hue ?? 0,
          saturation: obj.saturation ?? 1,
          brightness: obj.brightness ?? 1,
          contrast: obj.contrast ?? 1,
          harmonize: doc?.mode === 'atlas' ? (obj.harmonize ?? 0.45) : 0,
          styleGrading,
        });
        if (grounded) {
          ctx.drawImage(grounded, 0, 0, grounded.width, grounded.height, -w / 2, -h / 2, w, h);
        } else {
          ctx.drawImage(sp.image, sp.rect[0], sp.rect[1], rw, rh, -w / 2, -h / 2, w, h);
        }
      }
    } else if (obj.type === 'text') {
      ctx.font = `${obj.italic ? 'italic ' : ''}${obj.fontWeight || '500'} ${obj.size || 22}px ${obj.fontFamily || "'Cinzel', Georgia, serif"}`;
      ctx.fillStyle = obj.color || '#3c2b19';
      ctx.strokeStyle = obj.outlineColor || 'rgba(235, 223, 192, 0.8)';
      ctx.lineWidth = obj.outlineWidth ?? 3;
      if (obj.shadow?.on) {
        ctx.shadowColor = obj.shadow.color || 'rgba(0,0,0,0.4)';
        ctx.shadowBlur = obj.shadow.blur ?? 6;
        ctx.shadowOffsetX = obj.shadow.offsetX ?? 1;
        ctx.shadowOffsetY = obj.shadow.offsetY ?? 2;
      }

      if (obj.pathPoints?.length >= 2) {
        const singleLine = String(obj.text || '').replace(/\n+/g, ' ');
        const chars = [...singleLine];
        const charWidths = chars.map((ch) => ctx.measureText(ch).width);
        const laid = layoutTextAlongSpline(singleLine, charWidths, obj.letterSpacing || 0, obj.pathPoints, obj.align || 'center');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const g of laid.glyphs) {
          ctx.save();
          ctx.translate(g.x, g.y);
          ctx.rotate(g.angle);
          if ((obj.outlineWidth ?? 3) > 0) ctx.strokeText(g.ch, 0, 0);
          ctx.fillText(g.ch, 0, 0);
          ctx.restore();
        }
      } else {
        ctx.translate(obj.x, obj.y);
        ctx.rotate(((obj.rotation || 0) * Math.PI) / 180);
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

        if (obj.curveRadius && Math.abs(obj.curveRadius) > 10) {
          drawCurvedText(ctx, obj);
        } else {
          const startY = -((lines.length - 1) * lh) / 2;
          lines.forEach((line, idx) => {
            const ly = startY + idx * lh;
            drawSpacedLine(ctx, line, 0, ly, obj.letterSpacing || 0, (obj.outlineWidth ?? 3) > 0);
          });
        }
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

  exportToCanvas(doc, { scale = 1, maxSide = 0, showGrid = true, showLighting = true, showPins = false, omitFrame = false, referenceImg = null, onlyLayerId = null, omitBackground = false, omitFinishing = false, onlyGrid = false, onlyFrame = false } = {}) {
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
      onlyLayerId,
      omitBackground,
      omitFinishing,
      onlyGrid,
      onlyFrame,
    });

    const st = doc.atmosphere?.style;
    if (!onlyLayerId && !onlyGrid && !onlyFrame && st && ((st.saturation ?? 1) !== 1 || (st.contrast ?? 1) !== 1)) {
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
