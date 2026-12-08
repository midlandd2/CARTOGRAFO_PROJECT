import { mulberry32 } from '../engine/prng.js';
import { computeSymbolSize } from '../engine/asset-metrics.js';

export function scatterAt(center, options, accept = () => true, rand = mulberry32(Date.now())) {
  const {
    packId = 'core-atlas',
    assetId = 'pine',
    size = 64,
    radius = 90,
    count = 6,
    variation = 0.25,
    rotation = 12,
    minSpacing = 22,
    randomFlip = true,
    tint = null,
    tintStrength = 0,
    groundBlend = 0.38,
    contactShadow = 0.55,
    baseFeather = 0.25,
    shadow = null,
    existingPoints = [],
    layerId = 'main',
    groupId = null,
    width = 1600,
    height = 1000,
    spRect = null,
  } = options;

  const placed = [];
  const allPts = [...existingPoints];
  const minDist = Math.max(8, minSpacing);
  let attempts = 0;

  while (placed.length < count && attempts < count * 12) {
    attempts++;
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * radius;
    const x = Math.round(center.x + Math.cos(ang) * dist);
    const y = Math.round(center.y + Math.sin(ang) * dist);
    if (x < 0 || y < 0 || x > width || y > height) continue;
    if (!accept(x, y)) continue;
    if (allPts.some((p) => Math.hypot(p.x - x, p.y - y) < minDist)) continue;

    allPts.push({ x, y });
    const scale = 1 + (rand() - 0.5) * 2 * variation;
    const s = Math.max(16, Math.round(size * scale));
    const dim = computeSymbolSize(assetId, s, spRect);
    const rot = Math.round((rand() - 0.5) * 2 * rotation);
    placed.push({
      id: `sym_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'symbol',
      layerId,
      ...(groupId ? { groupId } : {}),
      hidden: false,
      locked: false,
      packId,
      assetId,
      x,
      y,
      width: dim.width,
      height: dim.height,
      rotation: rot,
      flipX: randomFlip ? rand() > 0.55 : false,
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
  }
  return placed;
}
