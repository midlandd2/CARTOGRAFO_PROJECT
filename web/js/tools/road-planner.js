/** Planejador de estradas A* por campo de custo e detecção automática de pontes sobre rios. */
import { clamp } from '../engine/geometry.js';
import { computeSymbolSize } from '../engine/asset-metrics.js';

const HUB_REGEX = /capital|city|town|village|castle|harbor|citadel|fortress|camp|windmill|farmland|docks/i;
const OBSTACLE_REGEX = /mountain|ridge|crag|volcano|crater|dragon|fortress/i;
const SLOW_REGEX = /forest|oak|pine|tree|swamp|marsh|mangrove/i;

export function findSettlementHubs(objects = []) {
  return (objects || []).filter(
    (o) => o && !o.hidden && o.type === 'symbol' && HUB_REGEX.test(String(o.assetId || '')),
  );
}

const BIOME_COST = {
  grass_lush: 1.0,
  grass_golden: 1.0,
  beach_sand: 1.05,
  farmland: 1.0,
  parchment: 1.0,
  savanna: 1.3,
  tundra: 1.35,
  forest_floor: 1.85,
  autumn_woods: 1.85,
  desert_dunes: 1.9,
  badlands: 2.8,
  swamp_mire: 2.9,
  alpine_rock: 5.5,
  snow_glacier: 8.5,
  volcanic_ash: 4.5,
};

function rasterizeRiversOnCost(costGrid, gw, gh, width, height, rivers = [], penalty = 12) {
  for (const r of rivers || []) {
    const pts = r?.points || [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(dist / Math.max(4, Math.min(width / gw, height / gh) * 0.5)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const wx = a.x + (b.x - a.x) * t;
        const wy = a.y + (b.y - a.y) * t;
        const gx = Math.max(0, Math.min(gw - 1, Math.floor((wx / Math.max(1, width)) * gw)));
        const gy = Math.max(0, Math.min(gh - 1, Math.floor((wy / Math.max(1, height)) * gh)));
        const idx = gy * gw + gx;
        if (Number.isFinite(costGrid[idx])) {
          costGrid[idx] += penalty;
        }
      }
    }
  }
}

export function buildCostGridFromWorld(worldGrid, gw, gh, width, height, rivers = []) {
  const costGrid = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    const c = worldGrid[i];
    if (!c || !c.isLand) {
      costGrid[i] = Infinity;
      continue;
    }
    const base = BIOME_COST[c.biome] ?? 1.2;
    const elevPen = c.elevation > 0.16 ? (c.elevation - 0.16) * 60 : 0;
    costGrid[i] = base + elevPen;
  }
  rasterizeRiversOnCost(costGrid, gw, gh, width, height, rivers, 12);
  return costGrid;
}

export function buildCostGridFromDocument(doc, chunks, terrainLayerId, gw = 120, gh = 75) {
  const width = doc?.width || 1600;
  const height = doc?.height || 1000;
  const costGrid = new Float32Array(gw * gh);
  const canSampleLand = Boolean(chunks && terrainLayerId);

  for (let y = 0; y < gh; y++) {
    const wy = ((y + 0.5) / gh) * height;
    for (let x = 0; x < gw; x++) {
      const wx = ((x + 0.5) / gw) * width;
      const onLand = canSampleLand ? chunks.isLandAt(terrainLayerId, wx, wy) : true;
      costGrid[y * gw + x] = onLand ? 1.0 : Infinity;
    }
  }

  for (const o of doc?.objects || []) {
    if (!o || o.hidden || o.type !== 'symbol') continue;
    const aid = String(o.assetId || '');
    const isObs = OBSTACLE_REGEX.test(aid);
    const isSlow = !isObs && SLOW_REGEX.test(aid);
    if (!isObs && !isSlow) continue;

    const radPx = Math.max(18, Math.max(o.width || 64, o.height || 64) * (isObs ? 0.65 : 0.48));
    const peakPen = isObs ? 18 : 2.2;
    const rxCells = Math.ceil((radPx / width) * gw);
    const ryCells = Math.ceil((radPx / height) * gh);
    const cx = Math.floor((o.x / width) * gw);
    const cy = Math.floor((o.y / height) * gh);

    for (let gy = Math.max(0, cy - ryCells); gy <= Math.min(gh - 1, cy + ryCells); gy++) {
      const wy = ((gy + 0.5) / gh) * height;
      for (let gx = Math.max(0, cx - rxCells); gx <= Math.min(gw - 1, cx + rxCells); gx++) {
        const idx = gy * gw + gx;
        if (!Number.isFinite(costGrid[idx])) continue;
        const wx = ((gx + 0.5) / gw) * width;
        const d = Math.hypot(wx - o.x, wy - o.y);
        if (d <= radPx) {
          const t = 1 - d / radPx;
          costGrid[idx] += peakPen * Math.exp(-((1 - t) * (1 - t) * 2.2)) * t;
        }
      }
    }
  }

  const rivers = (doc?.objects || []).filter((o) => o && !o.hidden && o.type === 'path' && o.preset === 'river');
  rasterizeRiversOnCost(costGrid, gw, gh, width, height, rivers, 12);
  return costGrid;
}

class MinHeap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(node) {
    this.items.push(node);
    this._up(this.items.length - 1);
  }
  pop() {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      this._down(0);
    }
    return top;
  }
  _up(i) {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].f <= this.items[i].f) break;
      [this.items[p], this.items[i]] = [this.items[i], this.items[p]];
      i = p;
    }
  }
  _down(i) {
    const n = this.items.length;
    while (true) {
      let min = i;
      const l = i * 2 + 1;
      const r = l + 1;
      if (l < n && this.items[l].f < this.items[min].f) min = l;
      if (r < n && this.items[r].f < this.items[min].f) min = r;
      if (min === i) break;
      [this.items[i], this.items[min]] = [this.items[min], this.items[i]];
      i = min;
    }
  }
}

function snapToPassable(costGrid, gw, gh, gx, gy, maxRadius = 4) {
  const c0 = gy * gw + gx;
  if (Number.isFinite(costGrid[c0])) return { x: gx, y: gy };
  let best = null;
  let bestDist = Infinity;
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = gx + dx;
        const ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        if (Number.isFinite(costGrid[ny * gw + nx])) {
          const d = dx * dx + dy * dy;
          if (d < bestDist) {
            bestDist = d;
            best = { x: nx, y: ny };
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function simplifyRDP(pts, epsilon = 8) {
  if (pts.length <= 2) return pts;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  let maxDist = -1;
  let idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i].x - dx * pts[i].y + b.x * a.y - b.y * a.x) / len;
    if (d > maxDist) {
      maxDist = d;
      idx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = simplifyRDP(pts.slice(0, idx + 1), epsilon);
    const right = simplifyRDP(pts.slice(idx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

const NEIGHBORS_8 = [
  [-1, 0, 1],
  [1, 0, 1],
  [0, -1, 1],
  [0, 1, 1],
  [-1, -1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [1, 1, Math.SQRT2],
];

export function findAStarRoad(costGrid, gw, gh, startPx, endPx, width, height, elevGrid = null) {
  const sx0 = clamp(Math.floor((startPx.x / Math.max(1, width)) * gw), 0, gw - 1);
  const sy0 = clamp(Math.floor((startPx.y / Math.max(1, height)) * gh), 0, gh - 1);
  const ex0 = clamp(Math.floor((endPx.x / Math.max(1, width)) * gw), 0, gw - 1);
  const ey0 = clamp(Math.floor((endPx.y / Math.max(1, height)) * gh), 0, gh - 1);

  const start = snapToPassable(costGrid, gw, gh, sx0, sy0, 4);
  const goal = snapToPassable(costGrid, gw, gh, ex0, ey0, 4);
  if (!start || !goal) return null;

  const n = gw * gh;
  const startIdx = start.y * gw + start.x;
  const goalIdx = goal.y * gw + goal.x;
  if (startIdx === goalIdx) {
    return [
      { x: Math.round(startPx.x), y: Math.round(startPx.y) },
      { x: Math.round(endPx.x), y: Math.round(endPx.y) },
    ];
  }

  const gScore = new Float32Array(n);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(n);
  cameFrom.fill(-1);
  const closed = new Uint8Array(n);

  const open = new MinHeap();
  gScore[startIdx] = 0;
  open.push({ idx: startIdx, f: Math.hypot(goal.x - start.x, goal.y - start.y) });

  let found = false;
  while (open.size > 0) {
    const cur = open.pop();
    const ci = cur.idx;
    if (closed[ci]) continue;
    if (ci === goalIdx) {
      found = true;
      break;
    }
    closed[ci] = 1;
    const cx = ci % gw;
    const cy = (ci / gw) | 0;
    const curG = gScore[ci];

    for (const [dx, dy, stepLen] of NEIGHBORS_8) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
      const ni = ny * gw + nx;
      if (closed[ni]) continue;
      const cellCost = costGrid[ni];
      if (!Number.isFinite(cellCost)) continue;

      const slopePen = elevGrid ? Math.abs((elevGrid[ni] || 0) - (elevGrid[ci] || 0)) * 40 : 0;
      const tentative = curG + cellCost * stepLen + slopePen;
      if (tentative < gScore[ni]) {
        gScore[ni] = tentative;
        cameFrom[ni] = ci;
        const h = Math.hypot(goal.x - nx, goal.y - ny);
        open.push({ idx: ni, f: tentative + h });
      }
    }
  }

  if (!found) return null;

  const pathIndices = [];
  let cur = goalIdx;
  while (cur !== -1) {
    pathIndices.push(cur);
    if (cur === startIdx) break;
    cur = cameFrom[cur];
  }
  pathIndices.reverse();

  const rawPts = pathIndices.map((idx, i) => {
    if (i === 0) return { x: clamp(Math.round(startPx.x), 8, width - 8), y: clamp(Math.round(startPx.y), 8, height - 8) };
    if (i === pathIndices.length - 1) return { x: clamp(Math.round(endPx.x), 8, width - 8), y: clamp(Math.round(endPx.y), 8, height - 8) };
    const gx = idx % gw;
    const gy = (idx / gw) | 0;
    return {
      x: Math.round(((gx + 0.5) / gw) * width * 10) / 10,
      y: Math.round(((gy + 0.5) / gh) * height * 10) / 10,
    };
  });

  return simplifyRDP(rawPts, 8);
}

function segmentIntersection(a, b, c, d) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const cdx = d.x - c.x;
  const cdy = d.y - c.y;
  const denom = abx * cdy - aby * cdx;
  if (Math.abs(denom) < 1e-6) return null;
  const acx = c.x - a.x;
  const acy = c.y - a.y;
  const t = (acx * cdy - acy * cdx) / denom;
  const u = (acx * aby - acy * abx) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      x: a.x + t * abx,
      y: a.y + t * aby,
      rAngle: (Math.atan2(cdy, cdx) * 180) / Math.PI,
    };
  }
  return null;
}

export function detectRiverCrossings(roadPoints = [], rivers = [], minSpacing = 42) {
  const crossings = [];
  for (let i = 0; i < roadPoints.length - 1; i++) {
    const a = roadPoints[i];
    const b = roadPoints[i + 1];
    for (const r of rivers || []) {
      const rpts = r?.points || [];
      for (let j = 0; j < rpts.length - 1; j++) {
        const hit = segmentIntersection(a, b, rpts[j], rpts[j + 1]);
        if (!hit) continue;
        if (crossings.some((c) => Math.hypot(c.x - hit.x, c.y - hit.y) < minSpacing)) continue;
        crossings.push({
          x: Math.round(hit.x * 10) / 10,
          y: Math.round(hit.y * 10) / 10,
          angle: Math.round(hit.rAngle + 90),
        });
      }
    }
  }
  return crossings;
}

export function planRoadNetwork({
  hubs = [],
  costGrid,
  gw,
  gh,
  width,
  height,
  rivers = [],
  elevGrid = null,
  layerId = 'main',
  includeBridges = true,
  existingBridges = [],
  seed = 1,
}) {
  if (!hubs || hubs.length < 2 || !costGrid) return { roads: [], bridges: [] };
  const n = Math.min(hubs.length, 16);
  const nodes = hubs.slice(0, n);
  const inTree = new Uint8Array(n);
  inTree[0] = 1;
  const mstEdges = [];
  const edgeSet = new Set();
  const roadCache = new Map();

  const getPath = (i, j) => {
    const key = i < j ? `${i}-${j}` : `${j}-${i}`;
    if (!roadCache.has(key)) {
      const pts = findAStarRoad(costGrid, gw, gh, nodes[i], nodes[j], width, height, elevGrid);
      roadCache.set(key, pts);
    }
    return roadCache.get(key);
  };

  for (let step = 0; step < n - 1 && mstEdges.length < 14; step++) {
    let bestU = -1;
    let bestV = -1;
    let bestDist = Infinity;
    for (let u = 0; u < n; u++) {
      if (!inTree[u]) continue;
      for (let v = 0; v < n; v++) {
        if (inTree[v]) continue;
        const d = Math.hypot(nodes[u].x - nodes[v].x, nodes[u].y - nodes[v].y);
        if (d < bestDist && getPath(u, v)) {
          bestDist = d;
          bestU = u;
          bestV = v;
        }
      }
    }
    if (bestU === -1) {
      // Inicia outro componente conexo em outra ilha se houver
      const next = inTree.findIndex((v) => v === 0);
      if (next === -1) break;
      inTree[next] = 1;
      continue;
    }
    inTree[bestV] = 1;
    const key = bestU < bestV ? `${bestU}-${bestV}` : `${bestV}-${bestU}`;
    edgeSet.add(key);
    mstEdges.push([bestU, bestV]);
  }

  // Adiciona no máximo 1 rota comercial extra se houver ciclo curto viável
  if (n >= 4) {
    let extraU = -1;
    let extraV = -1;
    let extraDist = width * 0.42;
    for (let u = 0; u < n; u++) {
      for (let v = u + 1; v < n; v++) {
        const key = `${u}-${v}`;
        if (edgeSet.has(key)) continue;
        const d = Math.hypot(nodes[u].x - nodes[v].x, nodes[u].y - nodes[v].y);
        if (d < extraDist && getPath(u, v)) {
          extraDist = d;
          extraU = u;
          extraV = v;
        }
      }
    }
    if (extraU !== -1) mstEdges.push([extraU, extraV]);
  }

  const roads = [];
  const bridges = [];
  const placedBridges = existingBridges.map((b) => ({ x: b.x, y: b.y }));
  const stampTag = Math.abs(Math.floor(seed)) || 1;

  mstEdges.forEach(([u, v], idx) => {
    const pts = getPath(u, v);
    if (!pts || pts.length < 2) return;
    roads.push({
      id: `road_${stampTag}_${idx}`,
      type: 'path',
      layerId,
      name: idx === 0 ? 'Estrada Real' : `Estrada Comercial ${idx + 1}`,
      hidden: false,
      locked: false,
      points: pts.map((p) => ({ x: p.x, y: p.y })),
      smooth: true,
      preset: 'road',
      width: idx === 0 ? 7.5 : 6.0,
      taperStart: 1,
      taperEnd: 1,
      strokeColor: '#8d6c47',
      outlineColor: '#3f2c1b',
      outlineWidth: 1.2,
      dash: [],
      roadTexture: idx === 0 ? 'cobblestone' : 'dirt_track',
      roadBlend: 0.72,
      opacity: 0.94,
    });

    if (includeBridges && rivers.length) {
      const crossings = detectRiverCrossings(pts, rivers, 42);
      const brDim = computeSymbolSize('stone-bridge', 54);
      for (const cr of crossings) {
        if (placedBridges.some((b) => Math.hypot(b.x - cr.x, b.y - cr.y) < 42)) continue;
        if (nodes.some((h) => Math.hypot(h.x - cr.x, h.y - cr.y) < 64)) continue;
        placedBridges.push({ x: cr.x, y: cr.y });
        bridges.push({
          id: `brg_${stampTag}_${bridges.length}`,
          type: 'symbol',
          layerId,
          hidden: false,
          locked: false,
          packId: 'atlas-extended',
          assetId: 'stone-bridge',
          x: clamp(cr.x, 12, width - 12),
          y: clamp(cr.y, 12, height - 12),
          width: brDim.width,
          height: brDim.height,
          rotation: cr.angle,
          flipX: false,
          flipY: false,
          opacity: 1,
          tintStrength: 0,
          groundBlend: 0.35,
          contactShadow: 0.5,
          baseFeather: 0.2,
          blendMode: 'source-over',
          shadow: { on: true, blur: 5, offsetX: 1, offsetY: 3, color: 'rgba(28,20,12,0.34)' },
        });
      }
    }
  });

  return { roads, bridges };
}
