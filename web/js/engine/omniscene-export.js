/**
 * Exportador puro para `.omniscene` v1 (paridade exata com OmniVTT `web/js/mapcal.js` e `src/omniscene.rs`).
 */
const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const WALL_PRESETS = {
  wall: { move: 'normal', sight: 'normal', light: 'normal', door: 'none' },
  terrain: { move: 'normal', sight: 'limited', light: 'limited', door: 'none' },
  invisible: { move: 'normal', sight: 'none', light: 'none', door: 'none' },
  ethereal: { move: 'none', sight: 'normal', light: 'normal', door: 'none' },
  door: { move: 'normal', sight: 'normal', light: 'normal', door: 'door' },
  secret: { move: 'normal', sight: 'normal', light: 'normal', door: 'secret' },
  window: { move: 'normal', sight: 'none', light: 'none', door: 'none' },
};

/** Calcula escala, `img.{cell,x,y}` e dimensões em quadrados `4..=100` seguindo `OmniVTT/web/js/mapcal.js`. */
export function computeOmniCalibration({ width, height, grid, optimizeMaxPx = 2600 }) {
  const W = Math.max(512, Math.round(width || 2100));
  const H = Math.max(512, Math.round(height || 1400));
  const maxSide = Math.max(W, H);
  const scale = optimizeMaxPx > 0 && maxSide > optimizeMaxPx ? optimizeMaxPx / maxSide : 1;

  const outW = Math.round(W * scale);
  const outH = Math.round(H * scale);
  const warnings = [];

  let baseCell = grid?.type === 'square' && grid.cellPx > 0 ? grid.cellPx : 70;
  let baseOx = grid?.type === 'square' ? Math.max(0, grid.offsetX || 0) : 0;
  let baseOy = grid?.type === 'square' ? Math.max(0, grid.offsetY || 0) : 0;

  if (grid?.type !== 'square') {
    warnings.push('Grade convertida para quadrada na exportação para compatibilidade com o OmniVTT.');
  }

  // Se o mapa tiver mais de 100 quadrados em algum lado, sugere ajuste proporcional de baseCell
  let cell = r2(baseCell * scale);
  let x = r2(baseOx * scale);
  let y = r2(baseOy * scale);

  let rawW = Math.floor((outW - x) / cell + 0.01);
  let rawH = Math.floor((outH - y) / cell + 0.01);
  if (rawW > 100 || rawH > 100) {
    warnings.push(`Grade original (${rawW}×${rawH}) excede 100×100 quadrados no OmniVTT; o tamanho foi limitado a 100.`);
  }

  const w = clamp(rawW, 4, 100);
  const h = clamp(rawH, 4, 100);

  return {
    scale,
    outW,
    outH,
    cell,
    x,
    y,
    w,
    h,
    baseCell,
    baseOx,
    baseOy,
    warnings,
  };
}

/** Converte paredes do Cartógrafo (pixels) para quadrados [0..w, 0..h] compatíveis com `OmniVTT/src/map.rs::clean_wall`. */
export function convertWallsForOmni(walls, { baseCell, baseOx, baseOy, w, h }) {
  const wallsMap = {};
  const warnings = [];
  let skippedShort = 0;
  let truncated = 0;
  let count = 0;

  for (const wall of walls || []) {
    if (count >= 1500) {
      truncated++;
      continue;
    }
    const x1 = clamp(r2((wall.x1 - baseOx) / baseCell), 0, w);
    const y1 = clamp(r2((wall.y1 - baseOy) / baseCell), 0, h);
    const x2 = clamp(r2((wall.x2 - baseOx) / baseCell), 0, w);
    const y2 = clamp(r2((wall.y2 - baseOy) / baseCell), 0, h);

    if (Math.hypot(x2 - x1, y2 - y1) < 0.1) {
      skippedShort++;
      continue;
    }

    const k = WALL_PRESETS[wall.k] ? wall.k : 'wall';
    const def = WALL_PRESETS[k];
    const door = ['none', 'door', 'secret'].includes(wall.door) ? wall.door : def.door;
    const ds = door === 'none' ? 'closed' : (['closed', 'open', 'locked'].includes(wall.ds) ? wall.ds : 'closed');
    const dir = ['both', 'left', 'right'].includes(wall.dir) ? wall.dir : 'both';

    wallsMap[wall.id || `w${count + 1}`] = {
      x1,
      y1,
      x2,
      y2,
      k,
      move: ['normal', 'none'].includes(wall.move) ? wall.move : def.move,
      sight: ['normal', 'limited', 'none'].includes(wall.sight) ? wall.sight : def.sight,
      light: ['normal', 'limited', 'none'].includes(wall.light) ? wall.light : def.light,
      door,
      ds,
      dir,
    };
    count++;
  }

  if (skippedShort > 0) {
    warnings.push(`${skippedShort} segmento(s) menor(es) que 0,1 quadrado foi(ram) ignorado(s).`);
  }
  if (truncated > 0) {
    warnings.push(`${truncated} parede(s) excederam o limite de 1500 do OmniVTT.`);
  }

  return { wallsMap, skippedShort, truncated, warnings };
}

export function buildOmniscenePayload({
  doc,
  imageMime,
  imageWidth,
  imageHeight,
  imageBase64,
  calibration,
  wallsMap,
}) {
  const weather = doc.atmosphere?.weather;
  const cleanWeather = weather && weather.k && weather.k !== 'none'
    ? { k: weather.k, i: clamp(Number(weather.i ?? 0.3), 0, 1) }
    : null;
  const vision = doc.atmosphere?.vision;
  const cleanVision = vision && typeof vision === 'object' ? vision : null;

  return {
    format: 'omniscene',
    version: 1,
    source: 'cartografo',
    exportedAt: new Date().toISOString(),
    image: {
      mime: imageMime,
      width: imageWidth,
      height: imageHeight,
      dataBase64: imageBase64,
    },
    scene: {
      name: String(doc.name || 'Nova cena').trim().slice(0, 80) || 'Nova cena',
      w: calibration.w,
      h: calibration.h,
      view: doc.atmosphere?.omniView === 'iso' ? 'iso' : '2d',
      img: {
        cell: calibration.cell,
        x: calibration.x,
        y: calibration.y,
      },
      walls_vis: false,
      vision: cleanVision,
      weather: cleanWeather,
      walls: wallsMap,
    },
  };
}
