import test from 'node:test';
import assert from 'node:assert/strict';
import { periodicNoise2D, fbmPeriodic, ridgedPeriodic, warpedFbmPeriodic } from '../../web/js/engine/noise.js';
import { ATLAS_STYLES, ATLAS_TEXTURES, computeTexturePixel, getTextureDef, resolveTextureId } from '../../web/js/engine/textures.js';
import { WORLD_ARCHETYPES, sampleWorldField, generateWorldData } from '../../web/js/engine/world-generator.js';
import { TerrainChunkStore } from '../../web/js/engine/terrain-chunks.js';
import { getSelectionHandles, hitHandle } from '../../web/js/engine/renderer.js';
import { scatterAt } from '../../web/js/tools/scatter.js';

test('ruido periodico fecha perfeitamente nas bordas para texturas sem emendas', () => {
  for (let i = 0; i < 10; i++) {
    const v = i / 10;
    assert.equal(periodicNoise2D(0, v * 8, 8, 8, 77), periodicNoise2D(8, v * 8, 8, 8, 77));
    assert.equal(periodicNoise2D(v * 8, 0, 8, 8, 77), periodicNoise2D(v * 8, 8, 8, 8, 77));
  }
  const n1 = fbmPeriodic(0.25, 0.5, 6, 6, 4, 101);
  const n2 = fbmPeriodic(1.25, 1.5, 6, 6, 4, 101);
  assert.ok(Math.abs(n1 - n2) < 1e-6);
  assert.ok(ridgedPeriodic(0.3, 0.7, 6, 6, 4, 9) >= 0);
  assert.ok(warpedFbmPeriodic(0.4, 0.6, 5, 4, 12) <= 1);
});

test('catalogo de texturas (24+) e estilos de Atlas mantem compatibilidade legada e costura exata', () => {
  assert.equal(ATLAS_STYLES.length, 6);
  assert.ok(ATLAS_TEXTURES.length >= 24);
  assert.equal(resolveTextureId('grass'), 'grass_lush');
  assert.equal(resolveTextureId('sand'), 'desert_dunes');
  assert.equal(resolveTextureId('snow'), 'snow_glacier');

  for (const def of ATLAS_TEXTURES) {
    const pLeft = computeTexturePixel(def, 0, 0.35);
    const pRight = computeTexturePixel(def, 1, 0.35);
    assert.deepEqual(pLeft, pRight, `textura ${def.id} deve fechar horizontalmente`);
    assert.equal(getTextureDef(def.id).id, def.id);
  }
});

test('gerador procedural de mundos e deterministico e gera rios, simbolos e rotulos', () => {
  assert.equal(WORLD_ARCHETYPES.length, 6);
  const p = { seed: 4242, archetype: 'continent', seaLevel: 0.48, roughness: 0.55, moisture: 0.55, relief: 0.65, autoBiomes: true, autoRivers: true, autoSymbols: true, autoLabels: true };
  const a = sampleWorldField(0.5, 0.5, p);
  const b = sampleWorldField(0.5, 0.5, p);
  assert.deepEqual(a, b);

  const world = generateWorldData(1600, 1000, p, 'main', 'fantasy_classic');
  assert.ok(world.objects.some((o) => o.type === 'path' && o.preset === 'river'));
  assert.ok(world.objects.some((o) => o.type === 'symbol'));
  assert.ok(world.objects.some((o) => o.type === 'text'));

  for (const arch of WORLD_ARCHETYPES) {
    const res = generateWorldData(800, 500, { ...p, archetype: arch.id }, 'main');
    assert.ok(res.grid.some((c) => c.isLand) && res.grid.some((c) => !c.isLand), `arquetipo ${arch.id} precisa ter terra e mar`);
  }
});

test('TerrainChunkStore suporta chunks de agua e gizmos de selecao acertam alcas', () => {
  const prevOff = globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext() {
      const noop = () => {};
      return {
        save: noop, restore: noop, clearRect: noop, fillRect: noop, drawImage: noop,
        beginPath: noop, moveTo: noop, lineTo: noop, arc: noop, closePath: noop, fill: noop,
        createRadialGradient: () => ({ addColorStop: noop }),
      };
    }
  };
  try {
    const store = new TerrainChunkStore(1600, 1000);
    store.beginUndoCapture('terrain', ['water']);
    store.applyStroke('terrain', { id: 'w1', mode: 'water_paint', textureId: 'ocean_turquoise', size: 80, points: [{ x: 200, y: 200 }] });
    store.commitUndoCapture();
    const dirty = store.getDirtyChunks('terrain');
    assert.ok(dirty.some((d) => d.kind === 'water'));
    assert.equal(store.canUndoTerrain(), true);
    store.undoTerrain();
    assert.equal(store.canRedoTerrain(), true);
  } finally {
    globalThis.OffscreenCanvas = prevOff;
  }

  const sym = { id: 's1', type: 'symbol', x: 400, y: 300, width: 100, height: 100, rotation: 0 };
  const h = getSelectionHandles(sym, 1);
  assert.equal(h.corners.length, 4);
  assert.equal(hitHandle(h.rotateHandle, sym, 1).type, 'rotate');
  assert.equal(hitHandle(h.corners[0], sym, 1).type, 'scale');

  const placed = scatterAt(
    { x: 500, y: 500 },
    { packId: 'core-atlas', assetId: 'pine', size: 60, radius: 90, count: 10, minSpacing: 32, layerId: 'main' }
  );
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      assert.ok(Math.hypot(placed[i].x - placed[j].x, placed[i].y - placed[j].y) >= 31.9);
    }
  }
});
