/** Layout e amostragem de rótulos cartográficos ao longo de splines quadráticas suaves. */

export function orientSplineUpright(points = []) {
  if (!points || points.length < 2) return points ? [...points] : [];
  const first = points[0];
  const last = points[points.length - 1];
  const copy = points.map((p) => ({ x: p.x, y: p.y }));
  return last.x < first.x ? copy.reverse() : copy;
}

export function sampleSmoothSpline(points = [], samplesPerSeg = 18) {
  if (!points || points.length < 2) {
    return { pts: points ? points.map((p) => ({ x: p.x, y: p.y, dist: 0 })) : [], totalLength: 0 };
  }
  const out = [];
  const pushPt = (x, y) => {
    const prev = out[out.length - 1];
    const dist = prev ? prev.dist + Math.hypot(x - prev.x, y - prev.y) : 0;
    out.push({ x, y, dist });
  };

  if (points.length === 2) {
    const [a, b] = points;
    for (let s = 0; s <= samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      pushPt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    }
    return { pts: out, totalLength: out[out.length - 1]?.dist || 0 };
  }

  let sx = points[0].x;
  let sy = points[0].y;
  pushPt(sx, sy);

  for (let i = 1; i < points.length - 1; i++) {
    const cx = points[i].x;
    const cy = points[i].y;
    const ex = (points[i].x + points[i + 1].x) / 2;
    const ey = (points[i].y + points[i + 1].y) / 2;
    for (let s = 1; s <= samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const mt = 1 - t;
      const x = mt * mt * sx + 2 * mt * t * cx + t * t * ex;
      const y = mt * mt * sy + 2 * mt * t * cy + t * t * ey;
      pushPt(x, y);
    }
    sx = ex;
    sy = ey;
  }

  const last = points[points.length - 1];
  for (let s = 1; s <= samplesPerSeg; s++) {
    const t = s / samplesPerSeg;
    pushPt(sx + (last.x - sx) * t, sy + (last.y - sy) * t);
  }

  return { pts: out, totalLength: out[out.length - 1]?.dist || 0 };
}

export function pointAtSplineDistance(sampled, targetDist) {
  const pts = sampled?.pts || [];
  if (!pts.length) return { x: 0, y: 0, angle: 0 };
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, angle: 0 };

  const total = sampled.totalLength || pts[pts.length - 1].dist;
  const d = Math.max(0, Math.min(total, targetDist));

  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].dist <= d) lo = mid;
    else hi = mid;
  }

  const a = pts[lo];
  const b = pts[Math.min(pts.length - 1, lo + 1)];
  const span = Math.max(1e-6, b.dist - a.dist);
  const t = Math.max(0, Math.min(1, (d - a.dist) / span));
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

export function layoutTextAlongSpline(text, charWidths, letterSpacing = 0, points = [], align = 'center') {
  const upright = orientSplineUpright(points);
  const sampled = sampleSmoothSpline(upright, 18);
  const chars = [...String(text || '')];
  const totalLength = sampled.totalLength;
  if (!chars.length || totalLength <= 1e-3) {
    return { glyphs: [], totalLength, textWidth: 0 };
  }

  const widths = chars.map((_, i) => Math.max(0, charWidths?.[i] ?? 10));
  const textWidth = widths.reduce((a, b) => a + b, 0) + Math.max(0, chars.length - 1) * letterSpacing;

  let cursor = align === 'left'
    ? 0
    : align === 'right'
      ? Math.max(0, totalLength - textWidth)
      : (totalLength - textWidth) / 2;

  const glyphs = [];
  for (let i = 0; i < chars.length; i++) {
    const centerDist = cursor + widths[i] * 0.5;
    const pose = pointAtSplineDistance(sampled, centerDist);
    glyphs.push({
      ch: chars[i],
      x: pose.x,
      y: pose.y,
      angle: pose.angle,
    });
    cursor += widths[i] + letterSpacing;
  }

  return { glyphs, totalLength, textWidth };
}

export function makeDefaultTextSpline(x, y, width = 180, arcHeight = -28) {
  const half = Math.max(40, width * 0.5);
  return [
    { x: Math.round((x - half) * 10) / 10, y: Math.round(y * 10) / 10 },
    { x: Math.round(x * 10) / 10, y: Math.round((y + arcHeight) * 10) / 10 },
    { x: Math.round((x + half) * 10) / 10, y: Math.round(y * 10) / 10 },
  ];
}

export function makeRiverLabelSpline(riverPoints = [], offsetPx = -16) {
  if (!riverPoints || riverPoints.length < 2) return null;
  const n = riverPoints.length;
  const startIdx = Math.max(0, Math.floor(n * 0.2));
  const endIdx = Math.min(n - 1, Math.ceil(n * 0.8));
  const slice = riverPoints.slice(startIdx, Math.max(startIdx + 2, endIdx + 1));
  if (slice.length < 2) return orientSplineUpright(riverPoints.slice(0, 2));

  const targetCount = Math.min(5, Math.max(3, slice.length));
  const ctrl = [];
  for (let i = 0; i < targetCount; i++) {
    const idx = Math.round((i / (targetCount - 1)) * (slice.length - 1));
    const prev = slice[Math.max(0, idx - 1)];
    const next = slice[Math.min(slice.length - 1, idx + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    // Mantém o rótulo preferencialmente acima (ny <= 0) quando possível
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    ctrl.push({
      x: Math.round((slice[idx].x + nx * Math.abs(offsetPx)) * 10) / 10,
      y: Math.round((slice[idx].y + ny * Math.abs(offsetPx)) * 10) / 10,
    });
  }
  return orientSplineUpright(ctrl);
}
