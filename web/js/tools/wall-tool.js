/** Helpers para paredes acopladas (OmniVTT `Scene.walls`), assistente de sala e corte de porta/janela. */
const WALL_PRESETS = {
  wall: { move: 'normal', sight: 'normal', light: 'normal', door: 'none' },
  terrain: { move: 'normal', sight: 'limited', light: 'limited', door: 'none' },
  invisible: { move: 'normal', sight: 'none', light: 'none', door: 'none' },
  ethereal: { move: 'none', sight: 'normal', light: 'normal', door: 'none' },
  door: { move: 'normal', sight: 'normal', light: 'normal', door: 'door' },
  secret: { move: 'normal', sight: 'normal', light: 'normal', door: 'secret' },
  window: { move: 'normal', sight: 'none', light: 'none', door: 'none' },
};

export function makeWallSegment({ x1, y1, x2, y2, k = 'wall', style = 'stone', layerId = 'walls', widthPx = 12, color = '#3d3946' }) {
  const def = WALL_PRESETS[k] || WALL_PRESETS.wall;
  return {
    id: `w_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    layerId,
    x1,
    y1,
    x2,
    y2,
    k,
    move: def.move,
    sight: def.sight,
    light: def.light,
    door: def.door,
    ds: 'closed',
    dir: 'both',
    visual: { style, widthPx, color },
  };
}

export function makeRoomFloorAndWalls({ x, y, w, h, objectLayerId = 'main', wallLayerId = 'walls', fillColor = '#7a5332', wallStyle = 'stone' }) {
  const x1 = Math.min(x, x + w);
  const y1 = Math.min(y, y + h);
  const x2 = Math.max(x, x + w);
  const y2 = Math.max(y, y + h);
  const floor = {
    id: `room_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type: 'polygon',
    layerId: objectLayerId,
    hidden: false,
    locked: false,
    points: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }],
    smooth: false,
    fillColor,
    fillOpacity: 0.92,
    strokeColor: '#3b2412',
    strokeWidth: 3,
    dash: [],
    innerGlow: 14,
  };
  const walls = [
    makeWallSegment({ x1, y1, x2, y2: y1, k: 'wall', style: wallStyle, layerId: wallLayerId }),
    makeWallSegment({ x1: x2, y1, x2, y2, k: 'wall', style: wallStyle, layerId: wallLayerId }),
    makeWallSegment({ x1: x2, y1: y2, x2: x1, y2, k: 'wall', style: wallStyle, layerId: wallLayerId }),
    makeWallSegment({ x1, y1: y2, x2: x1, y2: y1, k: 'wall', style: wallStyle, layerId: wallLayerId }),
  ];
  return { floor, walls };
}

/** Divide um segmento de parede existente para encaixar uma porta/janela de largura `spanPx` no ponto clicado. */
export function splitWallWithOpening(wall, pt, spanPx = 70, openingKind = 'door') {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy);
  if (len < spanPx * 1.1) return null;
  const t = Math.max(0, Math.min(1, ((pt.x - wall.x1) * dx + (pt.y - wall.y1) * dy) / (len * len)));
  const halfT = (spanPx / 2) / len;
  const tA = Math.max(0.05, Math.min(0.95 - halfT * 2, t - halfT));
  const tB = Math.min(0.95, tA + halfT * 2);
  const ax = Math.round(wall.x1 + dx * tA);
  const ay = Math.round(wall.y1 + dy * tA);
  const bx = Math.round(wall.x1 + dx * tB);
  const by = Math.round(wall.y1 + dy * tB);
  return {
    left: makeWallSegment({ x1: wall.x1, y1: wall.y1, x2: ax, y2: ay, k: wall.k, style: wall.visual?.style || 'stone', layerId: wall.layerId }),
    opening: makeWallSegment({ x1: ax, y1: ay, x2: bx, y2: by, k: openingKind, style: wall.visual?.style || 'stone', layerId: wall.layerId }),
    right: makeWallSegment({ x1: bx, y1: by, x2: wall.x2, y2: wall.y2, k: wall.k, style: wall.visual?.style || 'stone', layerId: wall.layerId }),
  };
}
