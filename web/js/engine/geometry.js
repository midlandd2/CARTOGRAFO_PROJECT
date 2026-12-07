/** Utilitários geométricos puros para limites de mapa, hit-test preciso e distâncias. */

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function clampPoint(pt, doc, pad = 0) {
  const w = doc?.width || 1600;
  const h = doc?.height || 1000;
  const p = Math.max(0, Math.min(pad, Math.min(w, h) * 0.45));
  return {
    x: clamp(pt.x, p, w - p),
    y: clamp(pt.y, p, h - p),
  };
}

export function isInsideMap(pt, doc, margin = 0) {
  if (!doc || !pt) return false;
  return pt.x >= -margin && pt.y >= -margin && pt.x <= doc.width + margin && pt.y <= doc.height + margin;
}

export function distanceToSegment(pt, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-6) return Math.hypot(pt.x - a.x, pt.y - a.y);
  const t = clamp(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / len2, 0, 1);
  return Math.hypot(pt.x - (a.x + dx * t), pt.y - (a.y + dy * t));
}

export function distanceToPolyline(pt, points) {
  if (!points?.length) return Infinity;
  if (points.length === 1) return Math.hypot(pt.x - points[0].x, pt.y - points[0].y);
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const d = distanceToSegment(pt, points[i], points[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

export function pointInPolygon(pt, points) {
  if (!points || points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i].x, yi = points[i].y;
    const xj = points[j].x, yj = points[j].y;
    const intersect = (yi > pt.y) !== (yj > pt.y) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInRotatedBox(pt, cx, cy, w, h, deg = 0) {
  const rad = (-deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2;
}
