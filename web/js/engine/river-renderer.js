/** Motor de renderização orgânica e escavação não-destrutiva de rios com margens úmidas e foz em delta. */
import { sampleSmoothSpline } from './spline-text.js';
import { fbm2D } from './noise.js';
import { hashString } from './prng.js';
import { affectedChunks, CHUNK_SIZE, strokeBounds } from './terrain-chunks.js';

export function getRiverSignature(doc) {
  const rivers = (doc?.objects || []).filter(
    (o) => !o.hidden && o.type === 'path' && o.preset === 'river' && (o.points?.length || 0) >= 2 && (o.riverStyle || 'carved') !== 'flat',
  );
  if (!rivers.length) return 'no-carved-rivers';
  return rivers
    .map((r) => {
      const pts = r.points.map((p) => `${Math.round(p.x * 10)},${Math.round(p.y * 10)}`).join(';');
      return `${r.id}:${r.width || 7}:${r.taperStart ?? 0.25}:${r.taperEnd ?? 1.45}:${r.riverBankWidth ?? 0.55}:${r.deltaFlare === false ? 0 : 1}:${r.strokeColor || ''}:${pts}`;
    })
    .join('|');
}

export function sampleOrganicRiverRibbon(river, samplesPerSeg = 14) {
  const rawPts = river?.points || [];
  if (rawPts.length < 2) return { pts: [], totalLength: 0 };

  const sampled = river.smooth === false
    ? sampleSmoothSpline(rawPts, 6)
    : sampleSmoothSpline(rawPts, samplesPerSeg);
  const src = sampled.pts;
  const totalLen = Math.max(1, sampled.totalLength);
  const baseWidth = Math.max(1.5, river.width || 7.5);
  const ts = river.taperStart ?? 0.25;
  const te = river.taperEnd ?? 1.45;
  const deltaFlare = river.deltaFlare !== false;
  const seed = hashString(river.id || 'river');

  const pts = [];
  for (let i = 0; i < src.length; i++) {
    const prev = src[Math.max(0, i - 1)];
    const next = src[Math.min(src.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const t = src[i].dist / totalLen;

    const taper = ts * (1 - t) + te * t;
    const wobble = 1 + (fbm2D(src[i].x * 0.032, src[i].y * 0.032, 2, seed) - 0.5) * 0.28;
    const mouthFlare = deltaFlare && t > 0.84
      ? 1 + 0.72 * Math.pow((t - 0.84) / 0.16, 1.45)
      : 1;
    const halfW = Math.max(0.75, 0.5 * baseWidth * taper * wobble * mouthFlare);

    pts.push({ x: src[i].x, y: src[i].y, halfW, nx, ny, t });
  }
  return { pts, totalLength: totalLen };
}

export function buildRiverPolygonPoints(ribbon, widthScale = 1.0, extraPad = 0) {
  const pts = ribbon?.pts || [];
  if (pts.length < 2) return [];
  const left = [];
  const right = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const r = Math.max(0.5, p.halfW * widthScale + extraPad);
    left.push({ x: p.x + p.nx * r, y: p.y + p.ny * r });
    right.push({ x: p.x - p.nx * r, y: p.y - p.ny * r });
  }
  right.reverse();
  return [...left, ...right];
}

export function tracePolygon(ctx, polyPts) {
  if (!polyPts || polyPts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(polyPts[0].x, polyPts[0].y);
  for (let i = 1; i < polyPts.length; i++) {
    ctx.lineTo(polyPts[i].x, polyPts[i].y);
  }
  ctx.closePath();
}

export function carveRiversIntoMask(maskCtx, rivers = []) {
  if (!maskCtx || !rivers.length) return;
  maskCtx.save();
  maskCtx.globalCompositeOperation = 'destination-out';
  maskCtx.fillStyle = '#000000';
  for (const r of rivers) {
    const ribbon = sampleOrganicRiverRibbon(r);
    if (ribbon.pts.length < 2) continue;
    const poly = buildRiverPolygonPoints(ribbon, 1.0, 0);
    tracePolygon(maskCtx, poly);
    maskCtx.fill();

    // Pontas arredondadas na nascente e na foz para transição orgânica com o litoral
    const head = ribbon.pts[0];
    const tail = ribbon.pts[ribbon.pts.length - 1];
    maskCtx.beginPath();
    maskCtx.arc(head.x, head.y, Math.max(1, head.halfW), 0, Math.PI * 2);
    maskCtx.arc(tail.x, tail.y, Math.max(1.5, tail.halfW), 0, Math.PI * 2);
    maskCtx.fill();
  }
  maskCtx.restore();
}

export function paintRiverBanksOnLand(landCtx, rivers = [], coastColor = '#433422') {
  if (!landCtx || !rivers.length) return;
  landCtx.save();
  landCtx.globalCompositeOperation = 'multiply';
  for (const r of rivers) {
    const bw = Math.max(0, Math.min(1.5, r.riverBankWidth ?? 0.55));
    if (bw <= 0.02) continue;
    const ribbon = sampleOrganicRiverRibbon(r);
    if (ribbon.pts.length < 2) continue;

    // Halo externo úmido das margens (barranco suave)
    const outerPoly = buildRiverPolygonPoints(ribbon, 1 + bw * 1.45, 2.5);
    tracePolygon(landCtx, outerPoly);
    landCtx.fillStyle = `rgba(92, 74, 48, ${Math.min(0.24, 0.10 + bw * 0.10)})`;
    landCtx.fill();

    // Margem úmida interna próxima da tinta da costa
    const innerPoly = buildRiverPolygonPoints(ribbon, 1 + bw * 0.68, 1.2);
    tracePolygon(landCtx, innerPoly);
    landCtx.fillStyle = coastColor && coastColor.startsWith('#')
      ? `rgba(74, 58, 38, ${Math.min(0.30, 0.12 + bw * 0.12)})`
      : 'rgba(74, 58, 38, 0.18)';
    landCtx.fill();
  }
  landCtx.restore();
}

export function paintRiverWaterDetails(ctx, rivers = []) {
  if (!ctx || !rivers.length) return;
  ctx.save();
  for (const r of rivers) {
    const ribbon = sampleOrganicRiverRibbon(r);
    if (ribbon.pts.length < 2) continue;

    // Tom de calha d'água sob o canal recortado
    const poly = buildRiverPolygonPoints(ribbon, 1.05, 1);
    tracePolygon(ctx, poly);
    ctx.globalAlpha = Math.min(0.45, (r.opacity ?? 0.96) * 0.36);
    ctx.fillStyle = r.strokeColor || '#4d8794';
    ctx.fill();

    // Brilho sutil de correnteza seguindo o eixo do rio
    ctx.globalAlpha = Math.min(0.42, (r.opacity ?? 0.96) * 0.35);
    ctx.strokeStyle = 'rgba(228, 248, 252, 0.85)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < ribbon.pts.length - 1; i++) {
      const a = ribbon.pts[i];
      const b = ribbon.pts[i + 1];
      ctx.lineWidth = Math.max(0.8, (a.halfW + b.halfW) * 0.24);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawFlatRiver(ctx, river) {
  const ribbon = sampleOrganicRiverRibbon(river);
  if (ribbon.pts.length < 2) return;
  ctx.save();
  ctx.globalAlpha = river.opacity ?? 0.96;

  const pad = Math.max(0.5, river.outlineWidth ?? 1.5);
  if (river.outlineColor && pad > 0) {
    const outPoly = buildRiverPolygonPoints(ribbon, 1.0, pad);
    tracePolygon(ctx, outPoly);
    ctx.fillStyle = river.outlineColor;
    ctx.fill();
  }

  const mainPoly = buildRiverPolygonPoints(ribbon, 1.0, 0);
  tracePolygon(ctx, mainPoly);
  ctx.fillStyle = river.strokeColor || '#568b99';
  ctx.fill();

  ctx.strokeStyle = 'rgba(226, 248, 252, 0.36)';
  ctx.lineCap = 'round';
  for (let i = 0; i < ribbon.pts.length - 1; i++) {
    const a = ribbon.pts[i];
    const b = ribbon.pts[i + 1];
    ctx.lineWidth = Math.max(0.9, (a.halfW + b.halfW) * 0.25);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

export function bakeRiverToTerrainChunks(chunks, terrainLayerId, river) {
  if (!chunks || !terrainLayerId || !river?.points?.length) return false;
  const ribbon = sampleOrganicRiverRibbon(river);
  if (ribbon.pts.length < 2) return false;

  const maxW = Math.max(24, (river.width || 8) * (river.taperEnd ?? 1.45) * 3.2);
  const bounds = strokeBounds(river.points, maxW);
  const coords = affectedChunks(bounds, chunks.width, chunks.height);
  if (!coords.length) return false;

  chunks.beginUndoCapture(terrainLayerId, ['mask', 'paint']);
  chunks._touchUndoCoords(terrainLayerId, coords);
  for (const [cx, cy] of coords) {
    const ch = chunks.ensureChunk(terrainLayerId, cx, cy);
    const ox = cx * CHUNK_SIZE;
    const oy = cy * CHUNK_SIZE;
    if (ch.mask) {
      const mctx = ch.mask.getContext('2d');
      mctx.save();
      mctx.translate(-ox, -oy);
      carveRiversIntoMask(mctx, [river]);
      mctx.restore();
      ch.dirtyMask = true;
    }
    if (ch.paint) {
      const pctx = ch.paint.getContext('2d');
      pctx.save();
      pctx.translate(-ox, -oy);
      paintRiverBanksOnLand(pctx, [river]);
      pctx.restore();
      ch.dirtyPaint = true;
    }
  }
  chunks.commitUndoCapture();
  chunks.version++;
  return true;
}
