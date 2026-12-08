import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WORLD_PARAMS,
  classifyBiome,
  sampleWorldField,
  generateWorldData,
} from '../../web/js/engine/world-generator.js';
import { computeSymbolSize, shouldPaintAutoGround, isWaterborneAsset } from '../../web/js/engine/asset-metrics.js';
import { planRoadNetwork } from '../../web/js/tools/road-planner.js';
import { scatterAt } from '../../web/js/tools/scatter.js';

function countLandComponents(grid, gw, gh) {
  const seen = new Uint8Array(gw * gh);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const components = [];
  for (let i = 0; i < gw * gh; i++) {
    if (!grid[i].isLand || seen[i]) continue;
    let size = 0;
    const q = [i];
    seen[i] = 1;
    while (q.length) {
      const cur = q.pop();
      size++;
      const cx = cur % gw;
      const cy = (cur / gw) | 0;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const ni = ny * gw + nx;
        if (grid[ni].isLand && !seen[ni]) {
          seen[ni] = 1;
          q.push(ni);
        }
      }
    }
    if (size >= 6) components.push(size);
  }
  return components;
}

test('twin_continents separates west and east continents with an ocean strait', () => {
  for (const seed of [14920, 41321, 77319]) {
    let westLand = 0;
    let eastLand = 0;
    let maxCenterBand = -Infinity;
    for (let y = 10; y < 90; y += 2) {
      const ny = y / 100;
      for (let x = 10; x < 90; x += 2) {
        const nx = x / 100;
        const f = sampleWorldField(nx, ny, { ...DEFAULT_WORLD_PARAMS, archetype: 'twin_continents', seed });
        if (f.isLand && nx < 0.36) westLand++;
        if (f.isLand && nx > 0.64) eastLand++;
      }
      // Strait meanders slightly around 0.50; check that every horizontal scanline has ocean along the gap
      let rowHasSeaGap = false;
      for (let sx = 0.41; sx <= 0.59; sx += 0.015) {
        const fc = sampleWorldField(sx, ny, { ...DEFAULT_WORLD_PARAMS, archetype: 'twin_continents', seed });
        if (!fc.isLand) rowHasSeaGap = true;
        if (Math.abs(sx - 0.5) < 0.01) maxCenterBand = Math.max(maxCenterBand, fc.elevation);
      }
      assert.equal(rowHasSeaGap, true, `seed ${seed} missing strait gap at ny=${ny}`);
    }
    assert.ok(westLand > 10 && eastLand > 10, `seed ${seed} must have substantial west & east land`);
  }
});

test('archipelago produces multiple separated island components (>= 6 islands)', () => {
  const w = generateWorldData(800, 500, { ...DEFAULT_WORLD_PARAMS, archetype: 'archipelago', seed: 41321, autoSymbols: false, autoRoads: false, autoRivers: false, autoLabels: false });
  const comps = countLandComponents(w.grid, w.gw, w.gh);
  assert.ok(comps.length >= 6, `expected >= 6 separate islands, got ${comps.length}`);
});

test('allowSnow=false prevents snow_glacier biomes and snowmountain symbols', () => {
  assert.equal(classifyBiome(0.45, 0.9, 0.1, false), 'alpine_rock');
  assert.equal(classifyBiome(0.10, 0.8, 0.15, false), 'tundra');
  const w = generateWorldData(1200, 750, {
    ...DEFAULT_WORLD_PARAMS,
    seed: 14920,
    allowSnow: false,
    mountainPattern: 'tectonic',
    relief: 0.9,
  });
  const snowCells = w.grid.filter((c) => c.biome === 'snow_glacier').length;
  assert.equal(snowCells, 0, 'snow_glacier cell count must be 0 when allowSnow=false');
  const snowSyms = w.objects.filter((o) => o.type === 'symbol' && (o.assetId === 'snowmountain' || o.assetId === 'snowpine'));
  assert.equal(snowSyms.length, 0, 'no snowmountain/snowpine should spawn when allowSnow=false');
});

test('mountainPattern=none eliminates alpine_rock/snow_glacier cells and mountain symbols', () => {
  const w = generateWorldData(1000, 625, {
    ...DEFAULT_WORLD_PARAMS,
    seed: 22441,
    mountainPattern: 'none',
    allowSnow: false,
    autoRoads: false,
  });
  const peaks = w.grid.filter((c) => c.biome === 'alpine_rock' || c.biome === 'snow_glacier').length;
  assert.equal(peaks, 0);
  const mtnSyms = w.objects.filter((o) => o.type === 'symbol' && /mountain|ridge|snowmountain/.test(o.assetId));
  assert.equal(mtnSyms.length, 0);
});

test('computeSymbolSize and scatterAt preserve natural sprite aspect ratios', () => {
  const tower = computeSymbolSize('wizard-tower', 50);
  assert.equal(tower.width, 50);
  assert.ok(tower.height > 120, `wizard-tower height should reflect ~2.6 ratio, got ${tower.height}`);

  const bridge = computeSymbolSize('stone-bridge', 100);
  assert.equal(bridge.width, 100);
  assert.ok(bridge.height < 85, `stone-bridge height should be < width, got ${bridge.height}`);

  const scattered = scatterAt({ x: 500, y: 400 }, { assetId: 'wizard-tower', size: 50, count: 3, radius: 40 });
  assert.ok(scattered.length >= 1);
  assert.ok(scattered[0].height > scattered[0].width * 2);
});

test('road-planner skips bridges too close to settlement hubs and sizes bridges proportionally', () => {
  const gw = 40;
  const gh = 25;
  const width = 1600;
  const height = 1000;
  const costGrid = new Float32Array(gw * gh).fill(1);
  const hubs = [
    { x: 500, y: 500, assetId: 'imperial-capital', type: 'symbol' },
    { x: 1000, y: 500, assetId: 'village', type: 'symbol' },
  ];
  const rivers = [
    {
      id: 'r_close',
      points: [{ x: 515, y: 50 }, { x: 515, y: 950 }],
    },
    {
      id: 'r_mid',
      points: [{ x: 750, y: 50 }, { x: 750, y: 950 }],
    },
  ];
  const res = planRoadNetwork({ hubs, costGrid, gw, gh, width, height, rivers, includeBridges: true, seed: 7 });
  for (const b of res.bridges) {
    assert.ok(b.width > b.height, `bridge width (${b.width}) should exceed height (${b.height})`);
    for (const h of hubs) {
      assert.ok(Math.hypot(b.x - h.x, b.y - h.y) >= 64, 'bridge should never overlap settlement hub');
    }
  }
  assert.ok(res.bridges.some((b) => Math.abs(b.x - 750) < 40), 'mid-river bridge should still be placed');
});

test('coastal/water/bridge assets are excluded from terrestrial auto-ground blobs', () => {
  for (const id of ['harbor', 'docks', 'lighthouse', 'stone-bridge', 'sailing-ship', 'longship']) {
    assert.equal(shouldPaintAutoGround(id, { groundKind: 'settlement' }), false, `${id} must not paint brown auto-ground`);
  }
  assert.equal(shouldPaintAutoGround('imperial-capital', { groundKind: 'settlement' }), true);
  assert.equal(isWaterborneAsset('sailing-ship', { groundKind: 'water' }), true);
  assert.equal(isWaterborneAsset('imperial-capital', { groundKind: 'settlement' }), false);
});
