import { mulberry32 } from '../engine/prng.js';

export function scatterAt(center, options, accept = () => true, rand = mulberry32(Date.now())) {
  const {
    packId = 'core-atlas',
    assetId = 'pine',
    size = 64,
    radius = 90,
    count = 6,
    variation = 0.25,
    rotation = 15,
    layerId = 'main',
    groupId = null,
    width = 1600,
    height = 1000,
  } = options;

  const placed = [];
  let attempts = 0;
  while (placed.length < count && attempts < count * 8) {
    attempts++;
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * radius;
    const x = Math.round(center.x + Math.cos(ang) * dist);
    const y = Math.round(center.y + Math.sin(ang) * dist);
    if (x < 0 || y < 0 || x > width || y > height) continue;
    if (!accept(x, y)) continue;
    const scale = 1 + (rand() - 0.5) * 2 * variation;
    const s = Math.max(16, Math.round(size * scale));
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
      width: s,
      height: s,
      rotation: rot,
      flipX: false,
      flipY: false,
      opacity: 1,
      tintStrength: 0,
      blendMode: 'source-over',
      shadow: { on: false, blur: 8, offsetX: 3, offsetY: 4, color: 'rgba(0,0,0,0.45)' },
    });
  }
  return placed;
}
