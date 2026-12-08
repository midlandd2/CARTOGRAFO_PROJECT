/** Renderização de estradas e trilhas texturizadas fundidas organicamente ao terreno. */
import { sampleSmoothSpline } from './spline-text.js';
import { fbm2D } from './noise.js';
import { hashString } from './prng.js';
import { getTextureCanvas } from './textures.js';
import { buildRiverPolygonPoints, tracePolygon } from './river-renderer.js';
import { affectedChunks, CHUNK_SIZE, strokeBounds } from './terrain-chunks.js';

export const ROAD_TEXTURES = [
  { id: 'dirt_track', name: 'Terra Batida (Sulcos)', texId: 'road_dirt', defaultWidth: 6.5 },
  { id: 'cobblestone', name: 'Paralelepípedo Imperial', texId: 'road_cobble', defaultWidth: 7.5 },
  { id: 'flagstone', name: 'Calçamento Antigo', texId: 'road_flagstone', defaultWidth: 7.5 },
  { id: 'sandy_path', name: 'Trilha Arenosa', texId: 'road_sand', defaultWidth: 6.0 },
  { id: 'classic_dash', name: 'Traço Cartográfico Clássico', texId: null, defaultWidth: 4.0 },
];

export function sampleOrganicRoadRibbon(road, samplesPerSeg = 14) {
  const rawPts = road?.points || [];
  if (rawPts.length < 2) return { pts: [], totalLength: 0 };

  const sampled = road.smooth === false
    ? sampleSmoothSpline(rawPts, 5)
    : sampleSmoothSpline(rawPts, samplesPerSeg);
  const src = sampled.pts;
  const totalLen = Math.max(1, sampled.totalLength);
  const halfBase = 0.5 * Math.max(1.5, road.width || 6.5);
  const seed = hashString(road.id || 'road');

  const pts = [];
  for (let i = 0; i < src.length; i++) {
    const prev = src[Math.max(0, i - 1)];
    const next = src[Math.min(src.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const wobble = 1 + (fbm2D(src[i].x * 0.045, src[i].y * 0.045, 2, seed) - 0.5) * 0.24;
    pts.push({
      x: src[i].x,
      y: src[i].y,
      halfW: Math.max(0.8, halfBase * wobble),
      nx,
      ny,
      t: src[i].dist / totalLen,
    });
  }
  return { pts, totalLength: totalLen };
}

function drawClassicDashedRoad(ctx, road) {
  const pts = road.points || [];
  if (pts.length < 2) return;
  const sampled = road.smooth === false ? { pts } : sampleSmoothSpline(pts, 12);
  const strokePts = sampled.pts;

  const traceCenter = () => {
    ctx.beginPath();
    strokePts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  };

  ctx.save();
  ctx.globalAlpha = road.opacity ?? 0.92;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const dash = road.dash?.length ? road.dash : (road.preset === 'trail' ? [5, 5] : [8, 5]);
  ctx.setLineDash(dash);

  if (road.outlineColor && (road.outlineWidth || 0) > 0) {
    ctx.strokeStyle = road.outlineColor;
    ctx.lineWidth = (road.width || 4) + road.outlineWidth * 2;
    traceCenter();
    ctx.stroke();
  }
  ctx.strokeStyle = road.strokeColor || '#8d6c47';
  ctx.lineWidth = road.width || 4;
  traceCenter();
  ctx.stroke();
  ctx.restore();
}

export function drawTexturedRoad(ctx, road, doc, scratchCanvas = null, { offsetX = 0, offsetY = 0 } = {}) {
  const texMode = road.roadTexture || (road.preset === 'trail' ? 'sandy_path' : 'dirt_track');
  const spec = ROAD_TEXTURES.find((r) => r.id === texMode);
  if (!spec || !spec.texId || texMode === 'classic_dash') {
    if (offsetX || offsetY) {
      ctx.save();
      ctx.translate(-offsetX, -offsetY);
      drawClassicDashedRoad(ctx, road);
      ctx.restore();
    } else {
      drawClassicDashedRoad(ctx, road);
    }
    return;
  }

  const ribbon = sampleOrganicRoadRibbon(road);
  if (ribbon.pts.length < 2) return;

  const roadBlend = Math.max(0, Math.min(1, road.roadBlend ?? 0.68));
  const w = Math.max(2, road.width || spec.defaultWidth);

  // 1. Berma esfumada em multiply assentando a estrada no solo
  ctx.save();
  ctx.translate(-offsetX, -offsetY);
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = (road.opacity ?? 0.94) * (0.14 + roadBlend * 0.24);
  const vergePoly = buildRiverPolygonPoints(ribbon, 1.55, 2);
  tracePolygon(ctx, vergePoly);
  ctx.fillStyle = texMode === 'cobblestone' || texMode === 'flagstone' ? '#63594a' : '#6c563a';
  ctx.fill();
  ctx.restore();

  // 2. Superfície texturizada recortada por máscara suave
  const texCanvas = getTextureCanvas(spec.texId);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of ribbon.pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = Math.ceil(w * 1.4 + 10);
  const maxW = doc?.width || 8192;
  const maxH = doc?.height || 8192;
  const bx0 = Math.max(0, Math.floor(minX - pad));
  const by0 = Math.max(0, Math.floor(minY - pad));
  const bx1 = Math.min(maxW, Math.ceil(maxX + pad));
  const by1 = Math.min(maxH, Math.ceil(maxY + pad));
  const bw = Math.max(1, bx1 - bx0);
  const bh = Math.max(1, by1 - by0);

  const work = scratchCanvas || (typeof document !== 'undefined' ? document.createElement('canvas') : null);
  const corePoly = buildRiverPolygonPoints(ribbon, 1.0, 0);

  if (work && texCanvas) {
    if (work.width !== bw || work.height !== bh) {
      work.width = bw;
      work.height = bh;
    }
    const wctx = work.getContext('2d');
    wctx.clearRect(0, 0, bw, bh);
    wctx.save();
    wctx.translate(-bx0, -by0);
    wctx.shadowColor = '#ffffff';
    wctx.shadowBlur = Math.max(1.2, w * (0.16 + roadBlend * 0.22));
    tracePolygon(wctx, corePoly);
    wctx.fillStyle = '#ffffff';
    wctx.fill();
    wctx.restore();

    wctx.save();
    wctx.globalCompositeOperation = 'source-in';
    const pat = wctx.createPattern(texCanvas, 'repeat');
    if (pat && typeof pat.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
      pat.setTransform(new DOMMatrix().translate(-bx0, -by0));
    }
    wctx.fillStyle = pat || '#9e825a';
    wctx.fillRect(0, 0, bw, bh);
    wctx.restore();

    ctx.save();
    ctx.globalAlpha = (road.opacity ?? 0.94) * (0.82 + 0.16 * (1 - roadBlend));
    ctx.drawImage(work, bx0 - offsetX, by0 - offsetY);
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(-offsetX, -offsetY);
    ctx.globalAlpha = road.opacity ?? 0.9;
    tracePolygon(ctx, corePoly);
    ctx.fillStyle = road.strokeColor || '#9e825a';
    ctx.fill();
    ctx.restore();
  }

  // 3. Micro-detalhes cartográficos na superfície da estrada
  ctx.save();
  ctx.translate(-offsetX, -offsetY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (texMode === 'dirt_track') {
    ctx.strokeStyle = 'rgba(58, 42, 24, 0.26)';
    ctx.lineWidth = Math.max(0.9, w * 0.14);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i < ribbon.pts.length; i++) {
        const p = ribbon.pts[i];
        const rx = p.x + p.nx * p.halfW * 0.42 * side;
        const ry = p.y + p.ny * p.halfW * 0.42 * side;
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.stroke();
    }
  } else if (texMode === 'cobblestone' || texMode === 'flagstone') {
    ctx.strokeStyle = 'rgba(46, 36, 26, 0.34)';
    ctx.lineWidth = Math.max(1.0, w * 0.12);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i < ribbon.pts.length; i++) {
        const p = ribbon.pts[i];
        const cx = p.x + p.nx * p.halfW * side;
        const cy = p.y + p.ny * p.halfW * side;
        if (i === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function bakeRoadToTerrainChunks(chunks, terrainLayerId, road, doc) {
  if (!chunks || !terrainLayerId || !road?.points?.length) return false;
  const maxW = Math.max(24, (road.width || 7) * 3);
  const bounds = strokeBounds(road.points, maxW);
  const coords = affectedChunks(bounds, chunks.width, chunks.height);
  if (!coords.length) return false;

  chunks.beginUndoCapture(terrainLayerId, ['paint']);
  chunks._touchUndoCoords(terrainLayerId, coords);
  const scratch = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  for (const [cx, cy] of coords) {
    const ch = chunks.ensureChunk(terrainLayerId, cx, cy);
    if (!ch.paint) continue;
    const ox = cx * CHUNK_SIZE;
    const oy = cy * CHUNK_SIZE;
    drawTexturedRoad(ch.paint.getContext('2d'), road, doc, scratch, { offsetX: ox, offsetY: oy });
    ch.dirtyPaint = true;
  }
  chunks.commitUndoCapture();
  chunks.version++;
  return true;
}
