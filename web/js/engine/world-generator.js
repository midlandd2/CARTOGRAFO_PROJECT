import { fbm2D, ridged2D, warpedFbm2D } from './noise.js';
import { mulberry32 } from './prng.js';
import { getAtlasStyle, getTextureCanvas, resolveTextureId } from './textures.js';
import { distanceToSegment, clamp } from './geometry.js';
import { buildCostGridFromWorld, findSettlementHubs, planRoadNetwork } from '../tools/road-planner.js';
import { makeRiverLabelSpline } from './spline-text.js';
import { paintAutoGroundOnCanvas } from '../tools/auto-ground.js';

export const WORLD_ARCHETYPES = [
  { id: 'continent', name: 'Continente Clássico', desc: 'Grande massa continental central com baías e ilhas costeiras.' },
  { id: 'twin_continents', name: 'Dois Continentes', desc: 'Dois grandes reinos divididos por um estreito marítimo.' },
  { id: 'archipelago', name: 'Arquipélago', desc: 'Dezenas de ilhas, atóis e mares navegáveis.' },
  { id: 'pangea', name: 'Pangeia', desc: 'Supercontinente vasto cobrindo quase todo o mapa.' },
  { id: 'inland_sea', name: 'Mar Interior', desc: 'Terras ao redor de um grande mar mediterrâneo central.' },
  { id: 'coastal_region', name: 'Costa Ocidental', desc: 'Litoral detalhado à esquerda abrindo para o oceano a leste.' },
];

export const DEFAULT_WORLD_PARAMS = {
  seed: 14920,
  archetype: 'continent',
  seaLevel: 0.48,
  roughness: 0.55,
  moisture: 0.52,
  relief: 0.62,
  autoBiomes: true,
  autoRivers: true,
  autoRoads: true,
  autoSymbols: true,
  autoLabels: true,
};

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function archetypeMask(nx, ny, archetype) {
  const dx = (nx - 0.5) * 2;
  const dy = (ny - 0.5) * 2;
  const edgeFade = Math.max(0, 1 - Math.pow(Math.max(Math.abs(dx), Math.abs(dy)), 2.5));

  switch (archetype) {
    case 'twin_continents': {
      const d1 = Math.hypot((nx - 0.29) * 1.55, (ny - 0.50) * 1.35);
      const d2 = Math.hypot((nx - 0.71) * 1.55, (ny - 0.50) * 1.35);
      const lobe = Math.max(0.88 - d1 * 1.45, 0.88 - d2 * 1.45);
      return lobe * edgeFade;
    }
    case 'archipelago': {
      const center = 0.88 - Math.hypot(dx * 0.85, dy * 0.9) * 0.78;
      return center * edgeFade - 0.16;
    }
    case 'pangea': {
      const r = Math.hypot(dx * 0.92, dy * 0.96);
      return (1.02 - r * 0.96) * Math.min(1, edgeFade * 1.2);
    }
    case 'inland_sea': {
      const r = Math.hypot(dx * 0.95, dy * 1.02);
      const ring = 0.9 - Math.abs(r - 0.54) * 2.2;
      const opening = (nx > 0.44 && nx < 0.56 && ny > 0.58) ? -0.38 : 0;
      return (ring + opening) * Math.min(1, edgeFade * 1.2);
    }
    case 'coastal_region': {
      const east = clamp01(0.95 - nx * 1.35);
      const tb = 1 - Math.pow(Math.abs(dy), 3.0);
      return (east * 0.9 + 0.04) * tb;
    }
    case 'continent':
    default: {
      const r = Math.hypot(dx * 1.04, dy * 1.12);
      return (0.86 - r * 1.15) * edgeFade;
    }
  }
}

export function classifyBiome(elevation, moisture, temperature) {
  if (elevation <= 0) {
    return elevation > -0.10 ? 'ocean_shallow' : 'ocean_deep';
  }
  if (elevation < 0.025 && temperature > 0.30) return 'beach_sand';
  if (elevation > 0.35 || (elevation > 0.25 && temperature < 0.30)) return 'snow_glacier';
  if (elevation > 0.24) return 'alpine_rock';
  if (temperature < 0.24) return moisture > 0.58 ? 'snow_glacier' : 'tundra';
  if (moisture < 0.30) return temperature > 0.54 ? 'desert_dunes' : 'badlands';
  if (moisture < 0.43) return temperature > 0.58 ? 'savanna' : 'grass_golden';
  if (moisture > 0.67 && elevation < 0.08 && temperature > 0.42) return 'swamp_mire';
  if (moisture > 0.54) return 'forest_floor';
  return 'grass_lush';
}

export function sampleWorldField(nx, ny, params = {}) {
  const p = { ...DEFAULT_WORLD_PARAMS, ...params };
  const seed = Number(p.seed) || 14920;
  const rough = clamp01(p.roughness ?? 0.55);
  const scale = p.archetype === 'archipelago' ? 4.8 : 2.8 + rough * 1.6;
  const baseNoise = warpedFbm2D(nx * scale + 3.1, ny * scale + 1.7, 5, seed, 0.45 + rough * 0.75);
  const ridge = ridged2D(nx * (scale * 0.85) + 7.4, ny * (scale * 0.85) + 5.2, 4, seed + 313);
  const detail = fbm2D(nx * 14, ny * 14, 3, seed + 773) - 0.5;

  const mask = archetypeMask(nx, ny, p.archetype);
  const reliefMix = 0.10 + clamp01(p.relief ?? 0.62) * 0.26;
  const heightRaw = mask * 0.68 + (baseNoise - 0.42) * 0.48 + (ridge - 0.44) * reliefMix + detail * (0.04 + rough * 0.08);
  const seaCutoff = 0.09 + (p.seaLevel - 0.48) * 0.55;
  const elevation = heightRaw - seaCutoff;

  const moistNoise = fbm2D(nx * 3.4 + 12.1, ny * 3.4 + 4.9, 4, seed + 509);
  const moisture = clamp01(moistNoise + (p.moisture - 0.5) * 0.65 + (elevation > 0 && elevation < 0.07 ? 0.08 : 0));
  const latTemp = 1 - Math.abs(ny - 0.5) * 1.75;
  const tempNoise = (fbm2D(nx * 2.5 + 2, ny * 2.5 + 9, 2, seed + 911) - 0.5) * 0.24;
  const temperature = clamp01(latTemp - Math.max(0, elevation) * 0.68 + tempNoise);
  const biome = classifyBiome(elevation, moisture, temperature);

  return { elevation, moisture, temperature, isLand: elevation > 0, biome };
}

const PREVIEW_BIOME_COLORS = {
  ocean_deep: [66, 108, 122],
  ocean_shallow: [122, 168, 174],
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

  // Contorno costeiro rápido na prévia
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

function generateRiversFromField(grid, gw, gh, width, height, seed, maxRivers = 6) {
  const rng = mulberry32(seed + 4091);
  const peaks = [];
  for (let y = 4; y < gh - 4; y += 3) {
    for (let x = 4; x < gw - 4; x += 3) {
      const c = grid[y * gw + x];
      if (c.elevation > 0.16 && c.moisture > 0.38) {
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
    if (usedStarts.some((s) => Math.hypot(s.x - pk.x, s.y - pk.y) < gw * 0.14)) continue;
    usedStarts.push(pk);

    let cx = pk.x;
    let cy = pk.y;
    const pts = [];
    const visited = new Set();
    let hitSea = false;

    for (let step = 0; step < 180; step++) {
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
      // Verifica distância mínima aproximada até a terra em anéis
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

function isNearAnyRiver(rivers, x, y, pad = 22) {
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

  const cellAt = (wx, wy) => {
    const gx = Math.max(0, Math.min(gw - 1, Math.floor((wx / width) * gw)));
    const gy = Math.max(0, Math.min(gh - 1, Math.floor((wy / height) * gh)));
    return grid[gy * gw + gx];
  };

  const canPlace = (x, y, minDist, allowWater = false, kind = 'nature') => {
    if (!allowWater && rivers.length && isNearAnyRiver(rivers, x, y, 22)) return false;
    for (const o of occupied) {
      const req = (kind === 'settlement' && o.kind !== 'settlement')
        ? Math.min(minDist, 52)
        : Math.max(minDist, o.r);
      if (Math.hypot(o.x - x, o.y - y) < req) return false;
    }
    return true;
  };

  const pushSym = (packId, assetId, x, y, size, minDist, allowWater = false, kind = 'nature') => {
    if (!canPlace(x, y, minDist, allowWater, kind)) return false;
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
      width: size,
      height: size,
      rotation: Math.round((rng() - 0.5) * 8),
      flipX: rng() > 0.6,
      flipY: false,
      opacity: 1,
      tintStrength: 0,
      groundBlend: 0.38,
      contactShadow: 0.55,
      baseFeather: 0.25,
      blendMode: 'source-over',
      shadow: { on: true, blur: 6, offsetX: 2, offsetY: 4, color: 'rgba(28,20,12,0.34)' },
    });
    return true;
  };

  if (params.autoSymbols) {
    // 1. Cordilheiras e colinas balanceadas ao longo dos picos
    let mtnCount = 0;
    let hillCount = 0;
    for (let i = 0; i < 420; i++) {
      const wx = 90 + rng() * (width - 180);
      const wy = 90 + rng() * (height - 180);
      const c = cellAt(wx, wy);
      if (c.elevation > 0.21 && mtnCount < 28) {
        const asset = c.elevation > 0.29 || c.temperature < 0.34 ? 'snowmountain' : (rng() > 0.42 ? 'mountain' : 'ridge');
        if (pushSym('core-atlas', asset, wx, wy, Math.round(84 + rng() * 30), 58)) mtnCount++;
      } else if (c.elevation > 0.13 && hillCount < 22 && rng() > 0.35) {
        if (pushSym('core-atlas', c.biome === 'grass_lush' ? 'greenhills' : 'hill', wx, wy, Math.round(74 + rng() * 20), 62)) hillCount++;
      }
    }

    // 2. Cidades, portos, vilas e ruínas estratégicas (antes das florestas para garantir malha urbana e estradas A*)
    let capitals = 0;
    let harbors = 0;
    let villages = 0;
    let ruins = 0;
    for (let i = 0; i < 650 && (capitals < 1 || harbors < 2 || villages < 4 || ruins < 2); i++) {
      const wx = 100 + rng() * (width - 200);
      const wy = 100 + rng() * (height - 200);
      const c = cellAt(wx, wy);
      if (!c.isLand || c.elevation > 0.15) continue;
      if (c.elevation < 0.055 && harbors < 2) {
        if (pushSym('core-atlas', 'harbor', wx, wy, 86, 130, false, 'settlement')) harbors++;
      } else if (capitals < 1 && c.elevation >= 0.04 && c.elevation < 0.145) {
        if (pushSym('atlas-extended', 'imperial-capital', wx, wy, 108, 145, false, 'settlement')) capitals++;
      } else if (villages < 4 && c.elevation < 0.135) {
        const asset = rng() > 0.72 ? 'castle' : 'village';
        if (pushSym('core-atlas', asset, wx, wy, asset === 'castle' ? 92 : 70, 130, false, 'settlement')) villages++;
      } else if (ruins < 2) {
        const ext = rng() > 0.5;
        if (pushSym(ext ? 'atlas-extended' : 'core-atlas', ext ? 'wizard-tower' : 'ruin', wx, wy, 76, 130, false, 'settlement')) ruins++;
      }
    }

    // 3. Florestas, desertos e pântanos por bioma (preenchendo espaços livres em volta das cidades)
    let bioCount = 0;
    for (let i = 0; i < 520 && bioCount < 58; i++) {
      const wx = 80 + rng() * (width - 160);
      const wy = 80 + rng() * (height - 160);
      const c = cellAt(wx, wy);
      if (!c.isLand || c.elevation > 0.18 || c.elevation < 0.022) continue;
      if (c.biome === 'forest_floor') {
        const asset = c.temperature < 0.45 ? (rng() > 0.4 ? 'pine' : 'snowpine') : (rng() > 0.45 ? 'oak' : 'forest');
        if (pushSym('core-atlas', asset, wx, wy, Math.round(62 + rng() * 24), 48)) bioCount++;
      } else if (c.biome === 'desert_dunes' && rng() > 0.45) {
        if (pushSym('core-atlas', rng() > 0.85 ? 'oasis' : 'dune', wx, wy, Math.round(76 + rng() * 26), 68)) bioCount++;
      } else if (c.biome === 'swamp_mire' && rng() > 0.4) {
        if (pushSym('core-atlas', 'mangrove', wx, wy, Math.round(66 + rng() * 20), 56)) bioCount++;
      }
    }

    // Navio opcional em mar aberto
    for (let i = 0; i < 80; i++) {
      const wx = 140 + rng() * (width - 280);
      const wy = 140 + rng() * (height - 280);
      const c = cellAt(wx, wy);
      if (c.elevation < -0.14 && pushSym('atlas-extended', 'sailing-ship', wx, wy, 82, 120, true)) break;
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
      let bestPos = { x: Math.round((cenX / gw) * width), y: Math.round((cenY / gh) * height) };
      let bestScore = -Infinity;
      for (let y = Math.floor(gh * 0.2); y < Math.ceil(gh * 0.8); y += 4) {
        for (let x = Math.floor(gw * 0.2); x < Math.ceil(gw * 0.8); x += 4) {
          const c = grid[y * gw + x];
          if (!c.isLand || c.elevation > 0.18) continue;
          const dCent = Math.hypot(x - cenX, y - cenY) / Math.max(1, gw * 0.35);
          const mtnPenalty = c.elevation > 0.13 ? (c.elevation - 0.13) * 14 : 0;
          const shorePenalty = c.elevation < 0.03 ? 0.55 : 0;
          const score = 1.2 - dCent - mtnPenalty - shorePenalty;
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

  const rivers = p.autoRivers ? generateRiversFromField(grid, gw, gh, width, height, seed, 6) : [];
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

  // Gera máscara nítida em escala 1x via amostragem bilinear do campo de elevação
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = width;
  maskCanvas.height = height;
  const mctx = maskCanvas.getContext('2d');
  const maskSmall = document.createElement('canvas');
  maskSmall.width = gw;
  maskSmall.height = gh;
  const msCtx = maskSmall.getContext('2d');
  const mImg = msCtx.createImageData(gw, gh);

  // Paint & Water em 0.5x para textura rica e suave sem custo excessivo
  const pw = Math.max(256, Math.round(width * 0.5));
  const ph = Math.max(160, Math.round(height * 0.5));
  const paintCanvas = document.createElement('canvas');
  paintCanvas.width = width;
  paintCanvas.height = height;
  const paintSmall = document.createElement('canvas');
  paintSmall.width = pw;
  paintSmall.height = ph;
  const psCtx = paintSmall.getContext('2d');
  const pImg = psCtx.createImageData(pw, ph);

  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = width;
  waterCanvas.height = height;
  const waterSmall = document.createElement('canvas');
  waterSmall.width = pw;
  waterSmall.height = ph;
  const wsCtx = waterSmall.getContext('2d');
  const wImg = wsCtx.createImageData(pw, ph);

  for (let i = 0; i < gw * gh; i++) {
    const e = grid[i].elevation;
    const pIdx = i * 4;
    if (e > -0.008) {
      const a = e >= 0.008 ? 255 : Math.round(((e + 0.008) / 0.016) * 255);
      mImg.data[pIdx] = 215;
      mImg.data[pIdx + 1] = 206;
      mImg.data[pIdx + 2] = 176;
      mImg.data[pIdx + 3] = a;
    }
  }
  msCtx.putImageData(mImg, 0, 0);
  mctx.imageSmoothingEnabled = true;
  mctx.drawImage(maskSmall, 0, 0, width, height);

  // Pre-carrega buffers RGBA 256x256 de cada bioma para mistura texturizada pixel-a-pixel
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

  for (let y = 0; y < ph; y++) {
    const gy = Math.min(gh - 1, Math.floor((y / ph) * gh));
    for (let x = 0; x < pw; x++) {
      const gx = Math.min(gw - 1, Math.floor((x / pw) * gw));
      const cell = grid[gy * gw + gx];
      const idx = (y * pw + x) * 4;
      const ti = (((y * 2) & 255) * 256 + ((x * 2) & 255)) * 4;

      if (p.autoBiomes && cell.elevation > -0.025) {
        const src = texPixels[cell.biome] || texPixels.grass_lush;
        const bioNoise = (fbm2D(x * 0.045, y * 0.045, 3, seed + 613) - 0.5) * 0.11;
        const altBiome = classifyBiome(cell.elevation + bioNoise * 0.5, clamp01(cell.moisture + bioNoise), cell.temperature);
        const srcAlt = texPixels[altBiome];
        if (src) {
          if (srcAlt && altBiome !== cell.biome) {
            const blend = 0.35;
            pImg.data[idx] = Math.round(src[ti] * (1 - blend) + srcAlt[ti] * blend);
            pImg.data[idx + 1] = Math.round(src[ti + 1] * (1 - blend) + srcAlt[ti + 1] * blend);
            pImg.data[idx + 2] = Math.round(src[ti + 2] * (1 - blend) + srcAlt[ti + 2] * blend);
          } else {
            pImg.data[idx] = src[ti];
            pImg.data[idx + 1] = src[ti + 1];
            pImg.data[idx + 2] = src[ti + 2];
          }
          pImg.data[idx + 3] = cell.biome === 'beach_sand' ? 210 : 225;
        }
      }

      if (cell.elevation <= 0) {
        if (cell.elevation > -0.14) {
          const t = 1 - Math.abs(cell.elevation) / 0.14;
          wImg.data[idx] = shallowTint[0];
          wImg.data[idx + 1] = shallowTint[1];
          wImg.data[idx + 2] = shallowTint[2];
          wImg.data[idx + 3] = Math.round(t * 115);
        } else if (cell.elevation < -0.26) {
          const t = Math.min(1, (-cell.elevation - 0.26) / 0.35);
          wImg.data[idx] = deepTint[0];
          wImg.data[idx + 1] = deepTint[1];
          wImg.data[idx + 2] = deepTint[2];
          wImg.data[idx + 3] = Math.round(t * 90);
        }
      }
    }
  }

  psCtx.putImageData(pImg, 0, 0);
  const pOutCtx = paintCanvas.getContext('2d');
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
        : /ship|kraken/.test(aid) ? 'water'
        : 'settlement';
      paintAutoGroundOnCanvas(pOutCtx, o.x, o.y, o.width || 80, gk);
    }
  }

  wsCtx.putImageData(wImg, 0, 0);
  waterCanvas.getContext('2d').drawImage(waterSmall, 0, 0, width, height);

  return { grid, gw, gh, objects, maskCanvas, paintCanvas, waterCanvas };
}
