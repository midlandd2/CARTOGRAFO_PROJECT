import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  getRiverSignature,
  sampleOrganicRiverRibbon,
  buildRiverPolygonPoints,
} from '../../web/js/engine/river-renderer.js';
import { ROAD_TEXTURES, sampleOrganicRoadRibbon } from '../../web/js/engine/road-renderer.js';
import { computeTexturePixel, getTextureDef, getAtlasStyleGrading } from '../../web/js/engine/textures.js';
import { remapObjectsForCrop } from '../../web/js/tools/region-crop.js';
import { generateWorldData } from '../../web/js/engine/world-generator.js';

test('river-renderer amostra fita suave, alarga na foz (deltaFlare) e gera assinatura de cache', () => {
  const river = {
    id: 'riv_test',
    type: 'path',
    preset: 'river',
    hidden: false,
    width: 10,
    taperStart: 0.25,
    taperEnd: 1.4,
    riverStyle: 'carved',
    riverBankWidth: 0.6,
    deltaFlare: true,
    points: [
      { x: 400, y: 200 },
      { x: 430, y: 340 },
      { x: 390, y: 480 },
      { x: 450, y: 650 },
    ],
  };

  const ribbon = sampleOrganicRiverRibbon(river, 10);
  assert.ok(ribbon.pts.length >= 20);
  const headW = ribbon.pts[0].halfW;
  const mouthW = ribbon.pts[ribbon.pts.length - 1].halfW;
  assert.ok(mouthW > headW * 3, `Foz em delta (${mouthW}) deve ser bem mais larga que nascente (${headW})`);

  const poly = buildRiverPolygonPoints(ribbon, 1.0, 0);
  assert.equal(poly.length, ribbon.pts.length * 2);

  const sig1 = getRiverSignature({ objects: [river] });
  const sig2 = getRiverSignature({ objects: [{ ...river, deltaFlare: false }] });
  assert.notEqual(sig1, sig2);
});

test('road-renderer expoe 5 estilos de estrada e amostra fita organica com normais unitarias', () => {
  assert.ok(ROAD_TEXTURES.some((r) => r.id === 'dirt_track'));
  assert.ok(ROAD_TEXTURES.some((r) => r.id === 'cobblestone'));
  assert.ok(ROAD_TEXTURES.some((r) => r.id === 'flagstone'));
  assert.ok(ROAD_TEXTURES.some((r) => r.id === 'sandy_path'));
  assert.ok(ROAD_TEXTURES.some((r) => r.id === 'classic_dash'));

  const road = {
    id: 'rd_1',
    type: 'path',
    preset: 'road',
    width: 8,
    smooth: true,
    points: [
      { x: 100, y: 100 },
      { x: 260, y: 180 },
      { x: 420, y: 150 },
    ],
  };
  const ribbon = sampleOrganicRoadRibbon(road, 8);
  assert.ok(ribbon.pts.length >= 10);
  for (const p of ribbon.pts) {
    const nLen = Math.hypot(p.nx, p.ny);
    assert.ok(Math.abs(nLen - 1) < 1e-4);
    assert.ok(p.halfW > 1.5 && p.halfW < 8);
  }
});

test('textures.js gera 4 texturas de estrada periodicas sem costura e grading de estilos', () => {
  for (const id of ['road_dirt', 'road_cobble', 'road_flagstone', 'road_sand']) {
    const def = getTextureDef(id);
    assert.equal(def.id, id);
    assert.equal(def.category, 'road');
    const a = computeTexturePixel(def, 0, 0.37);
    const b = computeTexturePixel(def, 1, 0.37);
    assert.deepEqual(a, b, `Textura ${id} deve costurar perfeitamente em u=0 e u=1`);
  }

  const dark = getAtlasStyleGrading('dark_fantasy');
  const vintage = getAtlasStyleGrading('vintage_parchment');
  assert.ok(dark.briMul < 0.95);
  assert.ok(vintage.satMul < 0.8);
});

test('core-atlas pack.json define groundKind em todos os 25 ativos', () => {
  const raw = fs.readFileSync(path.resolve('web/packs/core-atlas/pack.json'), 'utf8');
  const pack = JSON.parse(raw);
  assert.equal(pack.assets.length, 25);
  for (const asset of pack.assets) {
    assert.ok(typeof asset.groundKind === 'string' && asset.groundKind.length > 0, `Ativo ${asset.id} precisa de groundKind`);
  }
});

test('region-crop remapeia e limita pathPoints de rotulos em spline dentro do novo mapa', () => {
  const txt = {
    id: 'txt_riv',
    type: 'text',
    layerId: 'main',
    hidden: false,
    text: 'Rio Prata',
    x: 500,
    y: 400,
    size: 20,
    pathPoints: [
      { x: 420, y: 360 },
      { x: 500, y: 400 },
      { x: 590, y: 440 },
    ],
  };
  const out = remapObjectsForCrop([txt], { x: 400, y: 350, w: 400, h: 250 }, 1600, 1000, 'main');
  assert.equal(out.length, 1);
  assert.equal(out[0].pathPoints.length, 3);
  assert.ok(out[0].pathPoints[1].x > 300 && out[0].pathPoints[1].x < 500);
  for (const p of out[0].pathPoints) {
    assert.ok(p.x >= 0 && p.x <= 1600 && p.y >= 0 && p.y <= 1000);
  }
});

test('world-generator gera rios esculpidos, estradas A* texturizadas e evita colocar titulo sobre picos extremos', () => {
  const res = generateWorldData(1600, 1000, { seed: 87128, archetype: 'continent', autoRoads: true }, 'main');
  const rivers = res.objects.filter((o) => o.type === 'path' && o.preset === 'river');
  const roads = res.objects.filter((o) => o.type === 'path' && o.preset === 'road');
  const realm = res.objects.find((o) => String(o.id || '').startsWith('lbl_realm_'));

  assert.ok(rivers.length >= 1);
  assert.equal(rivers[0].riverStyle, 'carved');
  assert.equal(rivers[0].deltaFlare, true);
  assert.ok(roads.length >= 1);
  assert.ok(['cobblestone', 'dirt_track'].includes(roads[0].roadTexture));

  assert.ok(realm);
  const gx = Math.max(0, Math.min(res.gw - 1, Math.floor((realm.x / 1600) * res.gw)));
  const gy = Math.max(0, Math.min(res.gh - 1, Math.floor((realm.y / 1000) * res.gh)));
  const cell = res.grid[gy * res.gw + gx];
  assert.ok(cell.isLand && cell.elevation <= 0.19, `Titulo do reino deve ficar em terra abaixo de picos extremos (elev=${cell.elevation})`);
});
