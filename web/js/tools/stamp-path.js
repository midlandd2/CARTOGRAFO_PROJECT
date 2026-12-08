import { mulberry32 } from '../engine/prng.js';
import { computeSymbolSize } from '../engine/asset-metrics.js';

/** Distribui carimbos uniformemente ao longo de uma polilinha suavizada por comprimento de arco. */
export function sampleStampsAlongPath(points, options = {}, accept = () => true, rand = mulberry32(Date.now())) {
  if (!points || points.length < 2) return [];
  const {
    packId = 'core-atlas',
    assetId = 'pine',
    size = 68,
    spacing = 48,
    variation = 0.16,
    jitter = 6,
    alignToPath = false,
    baseRotation = 0,
    randomFlip = true,
    tint = null,
    tintStrength = 0,
    groundBlend = 0.38,
    contactShadow = 0.55,
    baseFeather = 0.25,
    shadow = null,
    layerId = 'main',
    width = 1600,
    height = 1000,
    spRect = null,
  } = options;

  const step = Math.max(14, spacing);
  const placed = [];
  let accum = 0;

  const pushSample = (x, y, angDeg) => {
    const jx = x + (rand() - 0.5) * 2 * jitter;
    const jy = y + (rand() - 0.5) * 2 * jitter;
    if (jx < 0 || jy < 0 || jx > width || jy > height) return;
    if (!accept(jx, jy)) return;
    const scale = 1 + (rand() - 0.5) * 2 * variation;
    const s = Math.max(16, Math.round(size * scale));
    const dim = computeSymbolSize(assetId, s, spRect);
    const rot = alignToPath ? Math.round(angDeg + baseRotation) : Math.round(baseRotation + (rand() - 0.5) * 10);
    placed.push({
      id: `sym_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'symbol',
      layerId,
      hidden: false,
      locked: false,
      packId,
      assetId,
      x: Math.round(jx),
      y: Math.round(jy),
      width: dim.width,
      height: dim.height,
      rotation: rot,
      flipX: randomFlip ? rand() > 0.5 : false,
      flipY: false,
      opacity: 1,
      ...(tint ? { tint } : {}),
      tintStrength: tint ? tintStrength : 0,
      groundBlend,
      contactShadow,
      baseFeather,
      blendMode: 'source-over',
      shadow: shadow || { on: true, blur: 6, offsetX: 2, offsetY: 4, color: 'rgba(28,20,12,0.34)' },
    });
  };

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1) continue;
    const angDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

    let dist = i === 0 && placed.length === 0 ? 0 : step - accum;
    while (dist <= segLen) {
      const t = dist / segLen;
      pushSample(a.x + dx * t, a.y + dy * t, angDeg);
      dist += step;
    }
    accum = segLen - (dist - step);
  }
  return placed;
}
