import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPoint, isInsideMap, pointInRotatedBox, distanceToPolyline, pointInPolygon } from '../../web/js/engine/geometry.js';
import { isNearRiver, canPlaceOnTerrain } from '../../web/js/tools/water-guard.js';
import { sampleStampsAlongPath } from '../../web/js/tools/stamp-path.js';
import { computeTravelMetrics } from '../../web/js/tools/ruler.js';
import { computeRegionalScale, remapObjectsForCrop } from '../../web/js/tools/region-crop.js';
import { WORLD_ARCHETYPES, sampleWorldField, generateWorldData } from '../../web/js/engine/world-generator.js';
import { escHtml } from '../../web/js/ui/escape.js';

test('geometry limita coordenadas dentro do mapa e faz hitTest preciso', () => {
  const doc = { width: 1600, height: 1000 };
  assert.equal(isInsideMap({ x: -10, y: 500 }, doc), false);
  assert.equal(isInsideMap({ x: 1650, y: 500 }, doc), false);
  assert.equal(isInsideMap({ x: 800, y: 500 }, doc), true);
  assert.deepEqual(clampPoint({ x: -50, y: 1200 }, doc), { x: 0, y: 1000 });

  assert.equal(pointInRotatedBox({ x: 115, y: 100 }, 100, 100, 40, 20, 90), false);
  assert.equal(pointInRotatedBox({ x: 100, y: 115 }, 100, 100, 40, 20, 90), true);
  assert.ok(distanceToPolyline({ x: 50, y: 10 }, [{ x: 0, y: 0 }, { x: 100, y: 0 }]) <= 10.01);
  assert.equal(pointInPolygon({ x: 50, y: 50 }, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]), true);
  assert.equal(pointInPolygon({ x: 150, y: 50 }, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]), false);
});

test('water-guard bloqueia carimbos sobre rios e agua e stamp-path distribui ao longo da curva', () => {
  const doc = {
    width: 1600,
    height: 1000,
    objects: [{
      id: 'riv1', type: 'path', preset: 'river', width: 10, taperStart: 1, taperEnd: 1, hidden: false,
      points: [{ x: 400, y: 100 }, { x: 400, y: 900 }],
    }],
  };
  assert.equal(isNearRiver(doc, 402, 500, 8), true);
  assert.equal(isNearRiver(doc, 500, 500, 8), false);
  assert.equal(canPlaceOnTerrain(doc, null, null, 402, 500, { protectRivers: true }), false);
  assert.equal(canPlaceOnTerrain(doc, null, null, 1800, 500, { protectRivers: true }), false);

  const stamps = sampleStampsAlongPath(
    [{ x: 100, y: 200 }, { x: 500, y: 200 }],
    { packId: 'atlas-extended', assetId: 'crag-peak', spacing: 50, jitter: 0, alignToPath: true, width: 1600, height: 1000 },
    (x, y) => canPlaceOnTerrain(doc, null, null, x, y, { protectRivers: true })
  );
  assert.ok(stamps.length >= 6);
  assert.ok(stamps.every((s) => Math.abs(s.x - 400) > 12));
});

test('regua de viagem RPG e recorte regional calculam escalas e tempos exatos', () => {
  const metrics = computeTravelMetrics(
    [{ x: 0, y: 0 }, { x: 160, y: 0 }],
    { cellPx: 80, scaleLabel: '50 km' }
  );
  assert.equal(metrics.totalDistance, 100);
  assert.equal(metrics.unit, 'km');
  assert.match(metrics.travel.foot, /dias/);

  const regScale = computeRegionalScale('50 km', 400, 1600, 1600);
  assert.equal(regScale, '12.5 km');

  const remapped = remapObjectsForCrop(
    [
      { id: 'inside', type: 'symbol', layerId: 'main', groupId: 'g1', x: 500, y: 300, width: 80, height: 80, hidden: false },
      { id: 'outside', type: 'symbol', layerId: 'main', x: 1500, y: 900, width: 80, height: 80, hidden: false },
    ],
    { x: 400, y: 200, w: 400, h: 250 },
    1600,
    1000
  );
  assert.equal(remapped.length, 1);
  assert.equal(remapped[0].x, 400);
  assert.equal(remapped[0].y, 400);
  assert.equal(remapped[0].groupId, undefined);
});

test('gerador procedural garante rotulo de oceano em agua e escaping HTML funciona', () => {
  const base = { seed: 22250, seaLevel: 0.48, roughness: 0.55, moisture: 0.52, relief: 0.62, autoBiomes: true, autoRivers: true, autoSymbols: true, autoLabels: true };
  for (const arch of WORLD_ARCHETYPES) {
    const world = generateWorldData(800, 500, { ...base, archetype: arch.id }, 'main');
    const seaLbl = world.objects.find((o) => String(o.id).startsWith('lbl_sea_'));
    if (seaLbl) {
      const f = sampleWorldField(seaLbl.x / 800, seaLbl.y / 500, { ...base, archetype: arch.id });
      assert.equal(f.isLand, false, `rotulo de oceano em ${arch.id} nao pode cair em terra`);
    }
  }
  assert.equal(escHtml('<"Teste"&>'), '&lt;&quot;Teste&quot;&amp;&gt;');
});
