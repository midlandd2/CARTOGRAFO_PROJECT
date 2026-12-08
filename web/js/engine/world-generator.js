import { fbm2D, ridged2D, warpedFbm2D } from './noise.js';
import { mulberry32 } from './prng.js';
import { getAtlasStyle, getTextureCanvas, resolveTextureId } from './textures.js';
import { distanceToSegment, clamp } from './geometry.js';
import { buildCostGridFromWorld, findSettlementHubs, planRoadNetwork } from '../tools/road-planner.js';
import { makeRiverLabelSpline } from './spline-text.js';
import { paintAutoGroundOnCanvas } from '../tools/auto-ground.js';
import { computeSymbolSize, shouldPaintAutoGround } from './asset-metrics.js';

export const WORLD_ARCHETYPES = [
  { id: 'continent', name: 'Continente Clássico', desc: 'Grande massa continental com baías, planícies e ilhas costeiras.' },
  { id: 'twin_continents', name: 'Dois Continentes', desc: 'Dois continentes distintos separados por um estreito marítimo navegável.' },
  { id: 'archipelago', name: 'Arquipélago', desc: 'Dezenas de ilhas e ilhotas espalhadas por mares navegáveis.' },
  { id: 'pangea', name: 'Pangeia', desc: 'Supercontinente vasto cobrindo a maior parte do mapa.' },
  { id: 'inland_sea', name: 'Mar Interior', desc: 'Terras férteis ao redor de um grande mar mediterrâneo central.' },
  { id: 'coastal_region', name: 'Costa Ocidental', desc: 'Litoral recortado a oeste abrindo para o grande oceano a leste.' },
];

export const WORLD_CLIMATES = [
  { id: 'temperate', name: 'Temperado Clássico', desc: 'Planícies verdes, bosques temperados e serras sem neve excessiva.', temperature: 0.58, moisture: 0.54, allowSnow: false },
  { id: 'lush', name: 'Verdejante & Esmeralda', desc: 'Campos exuberantes, florestas densas e colinas suaves.', temperature: 0.64, moisture: 0.72, allowSnow: false },
  { id: 'tropical', name: 'Tropical & Selva', desc: 'Calor intenso, selvas úmidas, pântanos e praias extensas.', temperature: 0.84, moisture: 0.76, allowSnow: false },
  { id: 'arid', name: 'Árido & Desértico', desc: 'Dunas douradas, oásis isolados, savanas e cânions.', temperature: 0.86, moisture: 0.22, allowSnow: false },
  { id: 'nordic', name: 'Terras Nórdicas (Com Neve)', desc: 'Taiga fria, fiordes e picos nevados dramáticos.', temperature: 0.28, moisture: 0.58, allowSnow: true },
];

export const MOUNTAIN_PATTERNS = [
  { id: 'tectonic', name: 'Cordilheiras Tectônicas', desc: 'Cadeias sinuosas deslocadas fora do centro do mapa.' },
  { id: 'coastal', name: 'Cadeia Costeira', desc: 'Serras elevadas junto ao litoral, deixando planícies no interior.' },
  { id: 'scattered', name: 'Maciços Espalhados', desc: 'Vários grupos de montanhas e colinas distribuídos pelo reino.' },
  { id: 'rolling', name: 'Colinas Suaves (Sem Picos)', desc: 'Apenas elevações verdes suaves, sem rocha alpina ou neve.' },
  { id: 'none', name: 'Planícies (Sem Montanhas)', desc: 'Relevo plano e aberto para rios largos e grandes reinos.' },
];

export const DEFAULT_WORLD_PARAMS = {
  seed: 14920,
  archetype: 'continent',
  climate: 'temperate',
  temperature: 0.58,
  allowSnow: false,
  mountainPattern: 'tectonic',
  seaLevel: 0.48,
  roughness: 0.55,
  moisture: 0.54,
  relief: 0.58,
  forestDensity: 0.65,
  settlementDensity: 0.60,
  riverCount: 5,
  autoBiomes: true,
  autoRivers: true,
  autoRoads: true,
  autoSymbols: true,
  autoLabels: true,
};

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

const _archipelagoCache = new Map();
function getArchipelagoIslands(seed) {
  const s = Math.round(Number(seed) || 14920);
  if (_archipelagoCache.has(s)) return _archipelagoCache.get(s);
  const rng = mulberry32(s + 9173);
  const islands = [];
  // 3 ilhas principais bem separadas, 6 médias e 10 ilhotas/atóis
  const specs = [
    ...Array.from({ length: 3 }, () => ({ rMin: 0.088, rMax: 0.122, h: 0.42 })),
    ...Array.from({ length: 6 }, () => ({ rMin: 0.052, rMax: 0.082, h: 0.36 })),
    ...Array.from({ length: 11 }, () => ({ rMin: 0.026, rMax: 0.046, h: 0.30 })),
  ];
  for (const sp of specs) {
    for (let tries = 0; tries < 40; tries++) {
      const ix = 0.11 + rng() * 0.78;
      const iy = 0.12 + rng() * 0.76;
      const rx = sp.rMin + rng() * (sp.rMax - sp.rMin);
      const ry = rx * (0.72 + rng() * 0.56);
      const rot = rng() * Math.PI;
      const radMax = Math.max(rx, ry);
      const overlaps = islands.some((o) => {
        const minGap = radMax + Math.max(o.rx, o.ry) + 0.048;
        return Math.hypot(o.x - ix, o.y - iy) < minGap;
      });
      if (!overlaps) {
        islands.push({ x: ix, y: iy, rx, ry, rot, h: sp.h });
        break;
      }
    }
  }
  if (_archipelagoCache.size > 24) _archipelagoCache.clear();
  _archipelagoCache.set(s, islands);
  return islands;
}

function archetypeMask(nx, ny, archetype, seed = 14920) {
  const dx = (nx - 0.5) * 2;
  const dy = (ny - 0.5) * 2;
  const edgeFade = Math.max(0, 1 - Math.pow(Math.max(Math.abs(dx), Math.abs(dy)), 3.0));

  switch (archetype) {
    case 'twin_continents': {
      const sOff = ((Math.abs(seed) % 100) / 100 - 0.5) * 0.04;
      const d1 = Math.hypot((nx - (0.24 + sOff)) / 0.21, (ny - 0.50) / 0.38);
      const d2 = Math.hypot((nx - (0.76 - sOff)) / 0.21, (ny - 0.50) / 0.38);
      const plateau1 = Math.min(0.44, 0.78 - d1 * 0.72);
      const plateau2 = Math.min(0.44, 0.78 - d2 * 0.72);
      // Estreito marítimo sinuoso garantido entre os dois continentes
      const straitCenter = 0.50 + Math.sin(ny * 5.2 + seed * 0.017) * 0.045;
      const straitDist = Math.abs(nx - straitCenter);
      const straitCarve = (1 - smoothstep(0.032, 0.088, straitDist)) * 0.78;
      return Math.max(plateau1, plateau2) * edgeFade - straitCarve;
    }
    case 'archipelago': {
      const islands = getArchipelagoIslands(seed);
      let best = -0.34;
      for (const isl of islands) {
        const vx = nx - isl.x;
        const vy = ny - isl.y;
        const cos = Math.cos(isl.rot);
        const sin = Math.sin(isl.rot);
        const lx = (vx * cos + vy * sin) / isl.rx;
        const ly = (-vx * sin + vy * cos) / isl.ry;
        const d = Math.hypot(lx, ly);
        const v = Math.min(isl.h, 0.48 - d * 0.54);
        if (v > best) best = v;
      }
      return best * edgeFade;
    }
    case 'pangea': {
      const r = Math.hypot(dx * 0.88, dy * 0.92);
      const raw = Math.min(0.42, 0.92 - r * 0.85);
      return raw * Math.min(1, edgeFade * 1.15);
    }
    case 'inland_sea': {
      const r = Math.hypot(dx * 0.95, dy * 1.02);
      const ring = Math.min(0.42, 0.76 - Math.abs(r - 0.55) * 1.95);
      const opening = (nx > 0.44 && nx < 0.56 && ny > 0.58) ? -0.45 : 0;
      return (ring + opening) * Math.min(1, edgeFade * 1.15);
    }
    case 'coastal_region': {
      const east = clamp01(0.92 - nx * 1.32);
      const tb = 1 - Math.pow(Math.abs(dy), 3.0);
      return Math.min(0.42, (east * 0.82 - 0.08)) * tb;
    }
    case 'continent':
    default: {
      const sX = ((Math.abs(seed * 7) % 100) / 100 - 0.5) * 0.07;
      const sY = ((Math.abs(seed * 13) % 100) / 100 - 0.5) * 0.06;
      const r = Math.hypot((nx - (0.5 + sX)) * 2.05, (ny - (0.5 + sY)) * 2.25);
      // Planalto continental suave sem cone central forçado
      const plateau = Math.min(0.36, 0.78 - r * 0.98);
      return plateau * edgeFade;
    }
  }
}

function computeReliefBump(nx, ny, seed, mountainPattern, reliefStrength, rough, landBase) {
  if (mountainPattern === 'none' || landBase <= -0.02 || reliefStrength <= 0.02) return 0;

  // Garante que cordilheiras nunca subam no fundo do oceano nem tampem o estreito
  const landSupport = smoothstep(-0.015, 0.14, landBase);
  const scale = 2.8 + rough * 1.4;
  const ridge = ridged2D(nx * (scale * 0.9) + 7.4, ny * (scale * 0.9) + 5.2, 4, seed + 313);

  if (mountainPattern === 'rolling') {
    const hills = fbm2D(nx * 5.2 + 4.1, ny * 5.2 + 2.3, 3, seed + 211);
    return landSupport * hills * 0.08 * reliefStrength;
  }

  if (mountainPattern === 'scattered') {
    const cluster = Math.max(0, ridged2D(nx * 4.4 + 2.9, ny * 4.4 + 6.7, 4, seed + 449) - 0.38);
    return landSupport * cluster * (0.34 * reliefStrength + 0.06);
  }

  if (mountainPattern === 'coastal') {
    const side = Math.abs(seed) % 4;
    const bandCoord = side === 0 ? nx : side === 1 ? (1 - nx) : side === 2 ? ny : (1 - ny);
    const warp = (fbm2D(nx * 4 + 1.5, ny * 4 + 3.2, 3, seed + 619) - 0.5) * 0.14;
    const spineDist = Math.abs(bandCoord - 0.24 + warp);
    const spine = Math.exp(-Math.pow(spineDist / 0.11, 2));
    return landSupport * spine * (0.14 + ridge * 0.28) * (0.4 + reliefStrength * 0.85);
  }

  // Padrão 'tectonic': cordilheira sinuosa deslocada fora do centro (0.5, 0.5)
  const ang = ((Math.abs(seed * 19) % 360) * Math.PI) / 180;
  const shiftSide = ((Math.abs(seed * 29) % 2 === 0 ? 1 : -1)) * (0.14 + (Math.abs(seed * 37) % 100) / 700);
  const rx = (nx - 0.5) * Math.cos(ang) + (ny - 0.5) * Math.sin(ang);
  const ry = -(nx - 0.5) * Math.sin(ang) + (ny - 0.5) * Math.cos(ang);
  const curve = Math.sin(rx * 5.0 + seed * 0.02) * 0.09 + shiftSide;
  const distToChain = Math.abs(ry - curve);
  const chainMask = Math.exp(-Math.pow(distToChain / 0.115, 2));
  // Evita cruzar o extremo oposto ao cortar em torno do centro
  const extentFade = 1 - smoothstep(0.32, 0.55, Math.abs(rx));
  return landSupport * chainMask * extentFade * (0.13 + ridge * 0.29) * (0.42 + reliefStrength * 0.85);
}

export function classifyBiome(elevation, moisture, temperature, allowSnow = false) {
  if (elevation <= 0) {
    return elevation > -0.10 ? 'ocean_shallow' : 'ocean_deep';
  }
  if (elevation < 0.024 && temperature > 0.26) return 'beach_sand';
  if (allowSnow && (elevation > 0.29 || (elevation > 0.22 && temperature < 0.34))) return 'snow_glacier';
  if (elevation > 0.22) return 'alpine_rock';
  if (temperature < 0.24) return (allowSnow && moisture > 0.58) ? 'snow_glacier' : 'tundra';
  if (moisture < 0.30) return temperature > 0.52 ? 'desert_dunes' : 'badlands';
  if (moisture < 0.43) return temperature > 0.58 ? 'savanna' : 'grass_golden';
  if (moisture > 0.67 && elevation < 0.09 && temperature > 0.42) return 'swamp_mire';
  if (moisture > 0.54) return 'forest_floor';
  return 'grass_lush';
}

export function sampleWorldField(nx, ny, params = {}) {
  const p = { ...DEFAULT_WORLD_PARAMS, ...params };
  const seed = Number(p.seed) || 14920;
  const rough = clamp01(p.roughness ?? 0.55);
  const reliefStrength = clamp01(p.relief ?? 0.58);
  const allowSnow = Boolean(p.allowSnow);
  const pattern = p.mountainPattern || 'tectonic';

  const scale = p.archetype === 'archipelago' ? 5.2 : 2.8 + rough * 1.5;
  const baseNoise = warpedFbm2D(nx * scale + 3.1, ny * scale + 1.7, 5, seed, 0.42 + rough * 0.72);
  const detail = fbm2D(nx * 14, ny * 14, 3, seed + 773) - 0.5;

  const mask = archetypeMask(nx, ny, p.archetype, seed);
  // Base continental suave + ruído costeiro orgânico (sem pico central automático!)
  const landBase = mask * 0.54 + (baseNoise - 0.48) * 0.28 + detail * (0.035 + rough * 0.075);
  const seaCutoff = 0.04 + (p.seaLevel - 0.48) * 0.48;
  const coastBase = landBase - seaCutoff;

  const bump = computeReliefBump(nx, ny, seed, pattern, reliefStrength, rough, coastBase);
  let elevation = coastBase + bump;
  if (pattern === 'none' && elevation > 0.14) elevation = 0.14 + (elevation - 0.14) * 0.15;
  if (pattern === 'rolling' && elevation > 0.18) elevation = 0.18 + (elevation - 0.18) * 0.12;

  const moistNoise = fbm2D(nx * 3.4 + 12.1, ny * 3.4 + 4.9, 4, seed + 509);
  const moisture = clamp01(moistNoise + ((p.moisture ?? 0.54) - 0.5) * 0.72 + (elevation > 0 && elevation < 0.065 ? 0.08 : 0));

  const baseTemp = clamp01(p.temperature ?? 0.58);
  const latFactor = (1 - Math.abs(ny - 0.5) * 0.85);
  const tempNoise = (fbm2D(nx * 2.5 + 2, ny * 2.5 + 9, 2, seed + 911) - 0.5) * 0.20;
  const altitudeCooling = pattern === 'none' ? 0 : Math.max(0, elevation) * 0.52;
  const temperature = clamp01(baseTemp * 0.76 + latFactor * 0.24 - altitudeCooling + tempNoise);

  const biome = classifyBiome(elevation, moisture, temperature, allowSnow);

  return { elevation, moisture, temperature, isLand: elevation > 0, biome };
}

const PREVIEW_BIOME_COLORS = {
  ocean_deep: [62, 102, 118],
  ocean_shallow: [120, 168, 174],
  beach_sand: [224, 206, 158],
  snow_glacier: [236, 241, 244],
  alpine_rock: [138, 129, 116],
  tundra: [158, 168, 148],
  desert_dunes: [215, 178, 112],
  badlands: [168, 108, 76],
  savanna: [194, 170, 102],
  swamp_mire: [96, 116, 86],
  forest_floor: [86, 118, 68],
  grass_lush: [138, 165, 98],
  grass_golden: [182, 168, 102],
};

export function renderWorldPreview(canvas, params, styleId = 'fantasy_classic') {
  if (!canvas) return;
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  const style = getAtlasStyle(styleId);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const elev = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const ny = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const nx = (x + 0.5) / w;
      const f = sampleWorldField(nx, ny, params);
      const idx = y * w + x;
      elev[idx] = f.elevation;
      let col = PREVIEW_BIOME_COLORS[f.biome] || [205, 192, 152];
      if (f.isLand && !params.autoBiomes) {
        col = style.id === 'dark_fantasy' ? [82, 80, 88] : [218, 202, 160];
      } else if (!f.isLand && style.id === 'dark_fantasy') {
        col = f.elevation > -0.1 ? [45, 62, 80] : [26, 36, 52];
      } else if (!f.isLand && style.id === 'vintage_parchment') {
        col = f.elevation > -0.1 ? [196, 182, 146] : [176, 160, 122];
      }
      const p = idx * 4;
      d[p] = col[0];
      d[p + 1] = col[1];
      d[p + 2] = col[2];
      d[p + 3] = 255;
    }
  }

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (elev[idx] > 0) {
        const seaNeighbor = elev[idx - 1] <= 0 || elev[idx + 1] <= 0 || elev[idx - w] <= 0 || elev[idx + w] <= 0;
        if (seaNeighbor) {
          const p = idx * 4;
          d[p] = 58; d[p + 1] = 44; d[p + 2] = 28;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

const BIOME_TO_TEX = {
  beach_sand: 'beach_sand',
  snow_glacier: 'snow_glacier',
  alpine_rock: 'alpine_rock',
  tundra: 'tundra',
  desert_dunes: 'desert_dunes',
  badlands: 'badlands',
  savanna: 'savanna',
  swamp_mire: 'swamp_mire',
  forest_floor: 'forest_floor',
  grass_lush: 'grass_lush',
  grass_golden: 'grass_golden',
};

function generateRiversFromField(grid, gw, gh, width, height, seed, maxRivers = 5) {
  if (maxRivers <= 0) return [];
  const rng = mulberry32(seed + 4091);
  const peaks = [];
  for (let y = 4; y < gh - 4; y += 3) {
    for (let x = 4; x < gw - 4; x += 3) {
      const c = grid[y * gw + x];
      if (c.elevation > 0.11 && c.moisture > 0.30) {
        peaks.push({ x, y, e: c.elevation });
      }
    }
  }
  peaks.sort((a, b) => b.e - a.e);

  const rivers = [];
  const usedStarts = [];
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

  for (const pk of peaks) {
    if (rivers.length >= maxRivers) break;
    if (usedStarts.some((s) => Math.hypot(s.x - pk.x, s.y - pk.y) < gw * 0.13)) continue;
    usedStarts.push(pk);

    let cx = pk.x;
    let cy = pk.y;
    const pts = [];
    const visited = new Set();
    let hitSea = false;

    for (let step = 0; step < 200; step++) {
      const k = `${cx},${cy}`;
      if (visited.has(k)) break;
      visited.add(k);

      if (step % 2 === 0) {
        const wx = ((cx + 0.5) / gw) * width + (rng() - 0.5) * 6;
        const wy = ((cy + 0.5) / gh) * height + (rng() - 0.5) * 6;
        pts.push({ x: Math.round(wx * 10) / 10, y: Math.round(wy * 10) / 10 });
      }

      const curE = grid[cy * gw + cx].elevation;
      if (curE <= -0.032) {
        pts.push({
          x: Math.round(((cx + 0.5) / gw) * width * 10) / 10,
          y: Math.round(((cy + 0.5) / gh) * height * 10) / 10,
        });
        hitSea = true;
        break;
      }

      let best = null;
      let bestScore = Infinity;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 1 || ny < 1 || nx >= gw - 1 || ny >= gh - 1) continue;
        if (visited.has(`${nx},${ny}`)) continue;
        const ne = grid[ny * gw + nx].elevation;
        const score = ne + (rng() - 0.5) * 0.018;
        if (score < bestScore) {
          bestScore = score;
          best = { x: nx, y: ny };
        }
      }
      if (!best) break;
      cx = best.x;
      cy = best.y;
    }

    if (hitSea && pts.length >= 5) {
      rivers.push({
        id: `riv_${seed}_${rivers.length}`,
        type: 'path',
        layerId: 'main',
        name: `Rio ${rivers.length + 1}`,
        hidden: false,
        locked: false,
        points: pts,
        smooth: true,
        preset: 'river',
        width: 9.2,
        taperStart: 0.22,
        taperEnd: 1.55,
        strokeColor: '#568b99',
        outlineColor: '#375862',
        outlineWidth: 1.5,
        dash: [],
        opacity: 0.96,
        riverStyle: 'carved',
        riverBankWidth: 0.55,
        deltaFlare: true,
      });
    }
  }
  return rivers;
}

function findDeepestSeaLabelPos(grid, gw, gh, width, height) {
  let bestCell = null;
  let bestScore = -1;
  const minX = Math.floor(gw * 0.12);
  const maxX = Math.ceil(gw * 0.88);
  const minY = Math.floor(gh * 0.14);
  const maxY = Math.ceil(gh * 0.86);

  for (let y = minY; y < maxY; y += 3) {
    for (let x = minX; x < maxX; x += 3) {
      const c = grid[y * gw + x];
      if (c.isLand || c.elevation > -0.08) continue;
      let minLandDist = 999;
      for (let ry = Math.max(0, y - 16); ry <= Math.min(gh - 1, y + 16); ry += 2) {
        for (let rx = Math.max(0, x - 16); rx <= Math.min(gw - 1, x + 16); rx += 2) {
          if (grid[ry * gw + rx].isLand) {
            const d = Math.hypot(rx - x, ry - y);
            if (d < minLandDist) minLandDist = d;
          }
        }
      }
      const score = Math.min(minLandDist, 16) + Math.min(0.4, -c.elevation) * 8;
      if (score > bestScore) {
        bestScore = score;
        bestCell = { x, y };
      }
    }
  }
  if (!bestCell) return null;
  return {
    x: Math.round(((bestCell.x + 0.5) / gw) * width),
    y: Math.round(((bestCell.y + 0.5) / gh) * height),
  };
}

function isNearAnyRiver(rivers, x, y, pad = 24) {
  const pt = { x, y };
  for (const r of rivers) {
    const pts = r.points || [];
    for (let i = 0; i < pts.length - 1; i++) {
      if (distanceToSegment(pt, pts[i], pts[i + 1]) <= pad) return true;
    }
  }
  return false;
}

function generateSymbolsAndLabels(grid, gw, gh, width, height, params, layerId, rivers = []) {
  const seed = Number(params.seed) || 14920;
  const rng = mulberry32(seed + 8821);
  const objects = [];
  const occupied = [];

  const allowSnow = Boolean(params.allowSnow);
  const pattern = params.mountainPattern || 'tectonic';
  const forestScale = clamp01(params.forestDensity ?? 0.65);
  const settlementScale = clamp01(params.settlementDensity ?? 0.60);

  const cellAt = (wx, wy) => {
    const gx = Math.max(0, Math.min(gw - 1, Math.floor((wx / width) * gw)));
    const gy = Math.max(0, Math.min(gh - 1, Math.floor((wy / height) * gh)));
    return grid[gy * gw + gx];
  };

  const canPlace = (x, y, minDist, allowWater = false, kind = 'nature') => {
    if (!allowWater && rivers.length && isNearAnyRiver(rivers, x, y, 24)) return false;
    for (const o of occupied) {
      const req = (kind === 'settlement' && o.kind !== 'settlement')
        ? Math.min(minDist, 54)
        : Math.max(minDist, o.r);
      if (Math.hypot(o.x - x, o.y - y) < req) return false;
    }
    return true;
  };

  const pushSym = (packId, assetId, x, y, size, minDist, allowWater = false, kind = 'nature') => {
    if (!canPlace(x, y, minDist, allowWater, kind)) return false;
    const dim = computeSymbolSize(assetId, size);
    occupied.push({ x, y, r: minDist, kind });
    objects.push({
      id: `gen_${objects.length}_${Math.floor(rng() * 1e6)}`,
      type: 'symbol',
      layerId,
      hidden: false,
      locked: false,
      packId,
      assetId,
      x: Math.round(x),
      y: Math.round(y),
      width: dim.width,
      height: dim.height,
      rotation: Math.round((rng() - 0.5) * 6),
      flipX: rng() > 0.6,
      flipY: false,
      opacity: 1,
      tintStrength: 0,
      groundBlend: 0.36,
      contactShadow: 0.55,
      baseFeather: 0.22,
      blendMode: 'source-over',
      shadow: { on: true, blur: 6, offsetX: 2, offsetY: 4, color: 'rgba(28,20,12,0.34)' },
    });
    return true;
  };

  if (params.autoSymbols) {
    // 1. Cordilheiras e colinas conforme padrão escolhido
    let mtnCount = 0;
    let hillCount = 0;
    const maxMtns = pattern === 'none' ? 0 : pattern === 'rolling' ? 0 : 28;
    const maxHills = pattern === 'none' ? 4 : pattern === 'rolling' ? 30 : 22;
    for (let i = 0; i < 450 && (mtnCount < maxMtns || hillCount < maxHills); i++) {
      const wx = 85 + rng() * (width - 170);
      const wy = 85 + rng() * (height - 170);
      const c = cellAt(wx, wy);
      if (c.elevation > 0.195 && mtnCount < maxMtns) {
        const useSnow = allowSnow && (c.elevation > 0.27 || c.temperature < 0.34);
        const asset = useSnow ? 'snowmountain' : (rng() > 0.44 ? 'mountain' : 'ridge');
        if (pushSym('core-atlas', asset, wx, wy, Math.round(84 + rng() * 28), 60, false, 'mountain')) mtnCount++;
      } else if (c.elevation > 0.105 && hillCount < maxHills && rng() > 0.34) {
        const asset = c.biome === 'grass_lush' || c.biome === 'forest_floor' ? 'greenhills' : 'hill';
        if (pushSym('core-atlas', asset, wx, wy, Math.round(74 + rng() * 20), 64, false, 'mountain')) hillCount++;
      }
    }

    // 2. Cidades, portos costeiros, vilas e torres proporcionais (antes das florestas para garantir malha urbana A*)
    const maxCapitals = settlementScale >= 0.2 ? 1 : 0;
    const maxHarbors = settlementScale >= 0.25 ? Math.max(1, Math.round(settlementScale * 3)) : 0;
    const maxVillages = Math.round(settlementScale * 7);
    const maxRuins = Math.round(settlementScale * 3);

    let capitals = 0;
    let harbors = 0;
    let villages = 0;
    let ruins = 0;
    for (let i = 0; i < 820 && (capitals < maxCapitals || harbors < maxHarbors || villages < maxVillages || ruins < maxRuins); i++) {
      const wx = 95 + rng() * (width - 190);
      const wy = 95 + rng() * (height - 190);
      const c = cellAt(wx, wy);
      if (!c.isLand || c.elevation > 0.16) continue;
      // Porto estritamente junto à costa (praia baixa)
      if (c.elevation >= 0.004 && c.elevation < 0.032 && harbors < maxHarbors) {
        const useDocks = rng() > 0.55;
        if (pushSym(useDocks ? 'atlas-extended' : 'core-atlas', useDocks ? 'docks' : 'harbor', wx, wy, 82, 130, false, 'settlement')) harbors++;
      } else if (capitals < maxCapitals && c.elevation >= 0.035 && c.elevation < 0.14) {
        if (pushSym('atlas-extended', 'imperial-capital', wx, wy, 108, 150, false, 'settlement')) capitals++;
      } else if (villages < maxVillages && c.elevation >= 0.03 && c.elevation < 0.14) {
        const asset = rng() > 0.72 ? 'castle' : 'village';
        if (pushSym('core-atlas', asset, wx, wy, asset === 'castle' ? 92 : 70, 130, false, 'settlement')) villages++;
      } else if (ruins < maxRuins && c.elevation >= 0.03) {
        const useTower = rng() > 0.52;
        if (pushSym(
          useTower ? 'atlas-extended' : 'core-atlas',
          useTower ? 'wizard-tower' : 'ruin',
          wx,
          wy,
          useTower ? 46 : 74,
          130,
          false,
          'settlement',
        )) ruins++;
      }
    }

    // 3. Florestas, desertos e pântanos conforme densidade configurada
    const maxBio = Math.round(forestScale * 82);
    let bioCount = 0;
    for (let i = 0; i < 650 && bioCount < maxBio; i++) {
      const wx = 80 + rng() * (width - 160);
      const wy = 80 + rng() * (height - 160);
      const c = cellAt(wx, wy);
      if (!c.isLand || c.elevation > 0.18 || c.elevation < 0.022) continue;
      if (c.biome === 'forest_floor' || (c.biome === 'grass_lush' && forestScale > 0.72 && rng() > 0.72)) {
        const asset = (allowSnow && c.temperature < 0.42)
          ? (rng() > 0.4 ? 'snowpine' : 'pine')
          : c.temperature < 0.46
            ? (rng() > 0.45 ? 'pine' : 'forest')
            : (rng() > 0.42 ? 'oak' : 'forest');
        if (pushSym('core-atlas', asset, wx, wy, Math.round(62 + rng() * 24), 48)) bioCount++;
      } else if (c.biome === 'desert_dunes' && rng() > 0.42) {
        if (pushSym('core-atlas', rng() > 0.84 ? 'oasis' : 'dune', wx, wy, Math.round(76 + rng() * 24), 68)) bioCount++;
      } else if (c.biome === 'swamp_mire' && rng() > 0.38) {
        if (pushSym('core-atlas', 'mangrove', wx, wy, Math.round(66 + rng() * 20), 56)) bioCount++;
      }
    }

    // Navio opcional em mar aberto (proporcional e sem fundo branco)
    for (let i = 0; i < 90; i++) {
      const wx = 130 + rng() * (width - 260);
      const wy = 130 + rng() * (height - 260);
      const c = cellAt(wx, wy);
      if (c.elevation < -0.13 && pushSym('atlas-extended', 'sailing-ship', wx, wy, 76, 120, true, 'water')) break;
    }
  }

  if (params.autoLabels) {
    const names = ['Eldoria', 'Valenkor', 'Solária', 'Drakenmar', 'Alveron', 'Khorvath', 'Lyraen', 'Vesperia'];
    const seas = ['Mar de Zéfiro', 'Oceano Áureo', 'Mar das Brumas', 'Golfo Astral', 'Mar de Safira'];
    const mainName = names[Math.abs(seed) % names.length];
    const seaName = seas[Math.abs(seed + 3) % seas.length];

    let lx = 0, ly = 0, lc = 0;
    for (let y = 0; y < gh; y += 2) {
      for (let x = 0; x < gw; x += 2) {
        const c = grid[y * gw + x];
        if (c.isLand) { lx += x; ly += y; lc++; }
      }
    }
    if (lc > 10) {
      const cenX = lx / lc;
      const cenY = ly / lc;
      const halfSpanCells = Math.max(8, Math.round((130 / Math.max(1, width)) * gw));
      let bestPos = { x: Math.round((cenX / gw) * width), y: Math.round((cenY / gh) * height) };
      let bestScore = -Infinity;

      for (let y = Math.floor(gh * 0.18); y < Math.ceil(gh * 0.82); y += 3) {
        for (let x = Math.floor(gw * 0.18); x < Math.ceil(gw * 0.82); x += 3) {
          const c = grid[y * gw + x];
          if (!c.isLand || c.elevation > 0.17) continue;

          // Avalia a faixa horizontal inteira do texto contra montanhas, água e símbolos
          let maxElevSpan = c.elevation;
          let seaCount = 0;
          for (let dx = -halfSpanCells; dx <= halfSpanCells; dx += 4) {
            const sx = clamp(x + dx, 0, gw - 1);
            const sc = grid[y * gw + sx];
            if (!sc.isLand) seaCount++;
            if (sc.elevation > maxElevSpan) maxElevSpan = sc.elevation;
          }
          const wx = (x / gw) * width;
          const wy = (y / gh) * height;
          const symHit = occupied.some((o) => Math.abs(o.x - wx) < 130 && Math.abs(o.y - wy) < 42) ? 1.3 : 0;
          const dCent = Math.hypot(x - cenX, y - cenY) / Math.max(1, gw * 0.35);
          const mtnPenalty = maxElevSpan > 0.14 ? (maxElevSpan - 0.14) * 18 : 0;
          const shorePenalty = (c.elevation < 0.025 ? 0.55 : 0) + seaCount * 0.18;
          const score = 1.4 - dCent * 0.85 - mtnPenalty - shorePenalty - symHit;
          if (score > bestScore) {
            bestScore = score;
            bestPos = {
              x: Math.round(((x + 0.5) / gw) * width),
              y: Math.round(((y + 0.5) / gh) * height),
            };
          }
        }
      }
      objects.push({
        id: `lbl_realm_${seed}`,
        type: 'text',
        layerId,
        hidden: false,
        locked: false,
        text: mainName.toUpperCase(),
        x: bestPos.x,
        y: bestPos.y,
        fontFamily: "'Cinzel', Georgia, serif",
        fontWeight: '700',
        italic: false,
        size: Math.round(Math.max(26, width * 0.022)),
        color: '#3c2b19',
        outlineColor: 'rgba(239, 228, 198, 0.85)',
        outlineWidth: 4,
        shadow: { on: true, blur: 6, offsetX: 0, offsetY: 2, color: 'rgba(40,25,10,0.28)' },
        letterSpacing: 3,
        lineHeight: 1.2,
        align: 'center',
        rotation: 0,
        curveRadius: -320,
        bannerStyle: 'none',
      });
    }
    const seaPos = findDeepestSeaLabelPos(grid, gw, gh, width, height);
    if (seaPos) {
      const seaSpan = Math.min(width * 0.14, 150);
      const seaSpline = [
        { x: clamp(Math.round(seaPos.x - seaSpan), 24, width - 24), y: clamp(Math.round(seaPos.y + 12), 24, height - 24) },
        { x: clamp(seaPos.x, 24, width - 24), y: clamp(Math.round(seaPos.y - 14), 24, height - 24) },
        { x: clamp(Math.round(seaPos.x + seaSpan), 24, width - 24), y: clamp(Math.round(seaPos.y + 8), 24, height - 24) },
      ];
      objects.push({
        id: `lbl_sea_${seed}`,
        type: 'text',
        layerId,
        hidden: false,
        locked: false,
        text: seaName,
        x: seaPos.x,
        y: seaPos.y,
        fontFamily: "'Cormorant Garamond', Georgia, serif",
        fontWeight: '600',
        italic: true,
        size: Math.round(Math.max(20, width * 0.015)),
        color: '#2e4a54',
        outlineColor: 'rgba(225, 238, 240, 0.65)',
        outlineWidth: 2.5,
        shadow: { on: false, blur: 4, offsetX: 0, offsetY: 2, color: 'rgba(0,0,0,0.3)' },
        letterSpacing: 2,
        lineHeight: 1.2,
        align: 'center',
        rotation: 0,
        curveRadius: 0,
        bannerStyle: 'none',
        pathPoints: seaSpline,
      });
    }

    if (rivers.length > 0) {
      const longestRiver = [...rivers].sort((a, b) => (b.points?.length || 0) - (a.points?.length || 0))[0];
      const rawSpline = longestRiver?.points?.length >= 5 ? makeRiverLabelSpline(longestRiver.points, 15) : null;
      if (rawSpline?.length >= 2) {
        const clampedSpline = rawSpline.map((p) => ({
          x: clamp(p.x, 24, width - 24),
          y: clamp(p.y, 24, height - 24),
        }));
        const cx = Math.round(clampedSpline.reduce((s, p) => s + p.x, 0) / clampedSpline.length);
        const cy = Math.round(clampedSpline.reduce((s, p) => s + p.y, 0) / clampedSpline.length);
        const riverNames = ['Rio Prateado', 'Rio Dourado', 'Rio das Névoas', 'Rio Veloz', 'Rio Serpente'];
        objects.push({
          id: `lbl_riv_${seed}`,
          type: 'text',
          layerId,
          hidden: false,
          locked: false,
          text: riverNames[Math.abs(seed) % riverNames.length],
          x: cx,
          y: cy,
          fontFamily: "'Cormorant Garamond', Georgia, serif",
          fontWeight: '600',
          italic: true,
          size: Math.round(Math.max(15, width * 0.0105)),
          color: '#254a56',
          outlineColor: 'rgba(235, 246, 248, 0.78)',
          outlineWidth: 2.5,
          shadow: { on: false, blur: 3, offsetX: 0, offsetY: 1, color: 'rgba(0,0,0,0.22)' },
          letterSpacing: 1.5,
          lineHeight: 1.2,
          align: 'center',
          rotation: 0,
          curveRadius: 0,
          bannerStyle: 'none',
          pathPoints: clampedSpline,
        });
      }
    }
  }

  return objects;
}

function sampleFieldBilinear(grid, gw, gh, u, v) {
  const gx = clamp(u * gw - 0.5, 0, gw - 1.0001);
  const gy = clamp(v * gh - 0.5, 0, gh - 1.0001);
  const x0 = gx | 0;
  const y0 = gy | 0;
  const x1 = Math.min(gw - 1, x0 + 1);
  const y1 = Math.min(gh - 1, y0 + 1);
  const fx = gx - x0;
  const fy = gy - y0;

  const c00 = grid[y0 * gw + x0];
  const c10 = grid[y0 * gw + x1];
  const c01 = grid[y1 * gw + x0];
  const c11 = grid[y1 * gw + x1];

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  return {
    elevation: c00.elevation * w00 + c10.elevation * w10 + c01.elevation * w01 + c11.elevation * w11,
    moisture: c00.moisture * w00 + c10.moisture * w10 + c01.moisture * w01 + c11.moisture * w11,
    temperature: c00.temperature * w00 + c10.temperature * w10 + c01.temperature * w01 + c11.temperature * w11,
  };
}

export function generateWorldData(width, height, params = {}, layerId = 'main', styleId = 'fantasy_classic') {
  const p = { ...DEFAULT_WORLD_PARAMS, ...params };
  const seed = Number(p.seed) || 14920;
  const gw = Math.min(480, Math.max(160, Math.round(width / 4)));
  const gh = Math.max(100, Math.round((gw * height) / width));
  const grid = new Array(gw * gh);

  for (let y = 0; y < gh; y++) {
    const ny = (y + 0.5) / gh;
    for (let x = 0; x < gw; x++) {
      const nx = (x + 0.5) / gw;
      grid[y * gw + x] = sampleWorldField(nx, ny, p);
    }
  }

  const maxRivers = p.autoRivers ? Math.max(0, Math.round(p.riverCount ?? 5)) : 0;
  const rivers = generateRiversFromField(grid, gw, gh, width, height, seed, maxRivers);
  for (const r of rivers) r.layerId = layerId;
  const symAndLabels = generateSymbolsAndLabels(grid, gw, gh, width, height, p, layerId, rivers);
  let roads = [];
  let bridges = [];
  if (p.autoRoads && p.autoSymbols) {
    const hubs = findSettlementHubs(symAndLabels);
    if (hubs.length >= 2) {
      const costGrid = buildCostGridFromWorld(grid, gw, gh, width, height, rivers);
      const elevGrid = Float32Array.from(grid, (c) => c.elevation);
      const planned = planRoadNetwork({
        hubs,
        costGrid,
        gw,
        gh,
        width,
        height,
        rivers,
        elevGrid,
        layerId,
        includeBridges: true,
        seed,
      });
      roads = planned.roads;
      bridges = planned.bridges;
    }
  }
  const objects = [...rivers, ...roads, ...symAndLabels, ...bridges];

  if (typeof document === 'undefined') {
    return { grid, gw, gh, objects, maskCanvas: null, paintCanvas: null, waterCanvas: null };
  }

  // Máscara nítida em alta resolução bilinear (zero degraus pixelados em zoom 200%)
  const rw = Math.min(width, 960);
  const rh = Math.max(160, Math.round((rw * height) / width));

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = width;
  maskCanvas.height = height;
  const mctx = maskCanvas.getContext('2d');
  const maskSmall = document.createElement('canvas');
  maskSmall.width = rw;
  maskSmall.height = rh;
  const msCtx = maskSmall.getContext('2d');
  const mImg = msCtx.createImageData(rw, rh);

  const paintCanvas = document.createElement('canvas');
  paintCanvas.width = width;
  paintCanvas.height = height;
  const paintSmall = document.createElement('canvas');
  paintSmall.width = rw;
  paintSmall.height = rh;
  const psCtx = paintSmall.getContext('2d');
  const pImg = psCtx.createImageData(rw, rh);

  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = width;
  waterCanvas.height = height;
  const waterSmall = document.createElement('canvas');
  waterSmall.width = rw;
  waterSmall.height = rh;
  const wsCtx = waterSmall.getContext('2d');
  const wImg = wsCtx.createImageData(rw, rh);

  const texPixels = {};
  if (p.autoBiomes) {
    for (const [b, texId] of Object.entries(BIOME_TO_TEX)) {
      const tc = getTextureCanvas(resolveTextureId(texId));
      if (tc) {
        texPixels[b] = tc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, 256, 256).data;
      }
    }
  }

  const style = getAtlasStyle(styleId);
  const shallowTint = style.id === 'dark_fantasy' ? [55, 86, 108] : style.id === 'vintage_parchment' ? [208, 194, 156] : [132, 194, 198];
  const deepTint = style.id === 'dark_fantasy' ? [8, 12, 22] : [20, 44, 62];
  const allowSnow = Boolean(p.allowSnow);

  for (let y = 0; y < rh; y++) {
    const ny = (y + 0.5) / rh;
    for (let x = 0; x < rw; x++) {
      const nx = (x + 0.5) / rw;
      const cell = sampleFieldBilinear(grid, gw, gh, nx, ny);
      const pIdx = (y * rw + x) * 4;

      // 1. Máscara costeira anti-aliased por interpolação bilinear contínua
      if (cell.elevation > -0.005) {
        const a = cell.elevation >= 0.005 ? 255 : Math.round(((cell.elevation + 0.005) / 0.010) * 255);
        mImg.data[pIdx] = 215;
        mImg.data[pIdx + 1] = 206;
        mImg.data[pIdx + 2] = 176;
        mImg.data[pIdx + 3] = a;
      }

      // 2. Biomas com splatting suave em aquarela e amostragem 1:1 de textura
      if (p.autoBiomes && cell.elevation > -0.025) {
        const ti = ((y & 255) * 256 + (x & 255)) * 4;
        const bioNoise = (fbm2D(x * 0.035, y * 0.035, 3, seed + 613) - 0.5) * 0.09;
        const wElev = cell.elevation + bioNoise * 0.35;
        const wMoist = clamp01(cell.moisture + bioNoise);
        const wTemp = clamp01(cell.temperature + bioNoise * 0.28);

        const primaryBiome = classifyBiome(wElev, wMoist, wTemp, allowSnow);
        const src = texPixels[primaryBiome] || texPixels.grass_lush;

        // Mistura orgânica suave na fronteira de altitude e umidade (sem degraus duros!)
        const secondBiome = classifyBiome(
          cell.elevation - bioNoise * 0.4,
          clamp01(cell.moisture - bioNoise * 0.7),
          cell.temperature,
          allowSnow,
        );
        const src2 = texPixels[secondBiome];

        if (src) {
          let r = src[ti], g = src[ti + 1], b = src[ti + 2];
          if (src2 && secondBiome !== primaryBiome) {
            const blend = 0.42;
            r = Math.round(r * (1 - blend) + src2[ti] * blend);
            g = Math.round(g * (1 - blend) + src2[ti + 1] * blend);
            b = Math.round(b * (1 - blend) + src2[ti + 2] * blend);
          }
          // Transição suave entre praia -> planície e encosta -> neve sem borda quadrada
          if (primaryBiome === 'beach_sand' && wElev > 0.015) {
            const inner = texPixels[classifyBiome(0.06, wMoist, wTemp, allowSnow)] || texPixels.grass_lush;
            if (inner) {
              const k = smoothstep(0.014, 0.028, wElev);
              r = Math.round(r * (1 - k) + inner[ti] * k);
              g = Math.round(g * (1 - k) + inner[ti + 1] * k);
              b = Math.round(b * (1 - k) + inner[ti + 2] * k);
            }
          } else if (allowSnow && primaryBiome === 'snow_glacier' && texPixels.alpine_rock && wElev < 0.33) {
            const k = smoothstep(0.22, 0.33, wElev);
            const rock = texPixels.alpine_rock;
            r = Math.round(rock[ti] * (1 - k) + r * k);
            g = Math.round(rock[ti + 1] * (1 - k) + g * k);
            b = Math.round(rock[ti + 2] * (1 - k) + b * k);
          }

          pImg.data[pIdx] = r;
          pImg.data[pIdx + 1] = g;
          pImg.data[pIdx + 2] = b;
          pImg.data[pIdx + 3] = primaryBiome === 'beach_sand' ? 205 : 224;
        }
      }

      // 3. Profundidade oceânica suave
      if (cell.elevation <= 0) {
        if (cell.elevation > -0.14) {
          const t = 1 - Math.abs(cell.elevation) / 0.14;
          wImg.data[pIdx] = shallowTint[0];
          wImg.data[pIdx + 1] = shallowTint[1];
          wImg.data[pIdx + 2] = shallowTint[2];
          wImg.data[pIdx + 3] = Math.round(t * 115);
        } else if (cell.elevation < -0.26) {
          const t = Math.min(1, (-cell.elevation - 0.26) / 0.35);
          wImg.data[pIdx] = deepTint[0];
          wImg.data[pIdx + 1] = deepTint[1];
          wImg.data[pIdx + 2] = deepTint[2];
          wImg.data[pIdx + 3] = Math.round(t * 90);
        }
      }
    }
  }

  msCtx.putImageData(mImg, 0, 0);
  mctx.imageSmoothingEnabled = true;
  mctx.drawImage(maskSmall, 0, 0, width, height);

  psCtx.putImageData(pImg, 0, 0);
  const pOutCtx = paintCanvas.getContext('2d');
  pOutCtx.imageSmoothingEnabled = true;
  pOutCtx.drawImage(paintSmall, 0, 0, width, height);

  if (p.autoSymbols) {
    for (const o of symAndLabels) {
      if (o.type !== 'symbol') continue;
      const aid = String(o.assetId || '');
      const gk = /snowmountain|glacier/.test(aid) ? 'snowmountain'
        : /mountain|ridge|hill/.test(aid) ? 'mountain'
        : /forest|oak|pine|tree/.test(aid) ? 'forest'
        : /mangrove/.test(aid) ? 'swamp'
        : /dune|oasis/.test(aid) ? 'desert'
        : 'settlement';
      if (!shouldPaintAutoGround(aid, { groundKind: gk })) continue;
      paintAutoGroundOnCanvas(pOutCtx, o.x, o.y, o.width || 80, gk, aid);
    }
  }

  wsCtx.putImageData(wImg, 0, 0);
  const wOutCtx = waterCanvas.getContext('2d');
  wOutCtx.imageSmoothingEnabled = true;
  wOutCtx.drawImage(waterSmall, 0, 0, width, height);

  return { grid, gw, gh, objects, maskCanvas, paintCanvas, waterCanvas };
}
