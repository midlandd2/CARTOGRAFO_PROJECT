import test from 'node:test';
import assert from 'node:assert/strict';

import {
  findSettlementHubs,
  buildCostGridFromWorld,
  findAStarRoad,
  detectRiverCrossings,
  planRoadNetwork,
} from '../../web/js/tools/road-planner.js';
import {
  sampleSmoothSpline,
  orientSplineUpright,
  layoutTextAlongSpline,
  makeRiverLabelSpline,
} from '../../web/js/engine/spline-text.js';
import { computeHillshadeRgba } from '../../web/js/engine/hillshade.js';
import { erodeMaskBuffer } from '../../web/js/engine/coast-erosion.js';
import { crc32, buildZipBytes, buildPrintPdfBytes } from '../../web/js/engine/export-formats.js';
import { generateWorldData } from '../../web/js/engine/world-generator.js';

test('road-planner A* desvia de barreiras de montanha/agua, detecta pontes e conecta hubs via MST', () => {
  const gw = 40;
  const gh = 25;
  const width = 1600;
  const height = 1000;
  const costGrid = new Float32Array(gw * gh);
  costGrid.fill(1.0);

  // Barreira vertical de montanha alta/água no centro com passagem aberta ao sul (y >= 20)
  for (let y = 0; y < 20; y++) {
    costGrid[y * gw + 20] = 120;
  }
  costGrid[10 * gw + 10] = Infinity; // lago pequeno

  const start = { x: 200, y: 200 };
  const end = { x: 1400, y: 200 };
  const road = findAStarRoad(costGrid, gw, gh, start, end, width, height);
  assert.ok(road && road.length >= 3);
  // A rota deve descer para contornar a barreira de custo 120 em vez de cortar reto em y=200
  const maxY = Math.max(...road.map((p) => p.y));
  assert.ok(maxY > 650, `Estrada deveria contornar barreira ao sul (maxY=${maxY})`);

  const rivers = [
    {
      id: 'r1',
      type: 'path',
      preset: 'river',
      points: [
        { x: 800, y: 0 },
        { x: 800, y: 1000 },
      ],
    },
  ];
  const crossings = detectRiverCrossings(
    [
      { x: 300, y: 500 },
      { x: 1200, y: 500 },
    ],
    rivers,
  );
  assert.equal(crossings.length, 1);
  assert.ok(Math.abs(crossings[0].x - 800) < 2);
  assert.ok(Math.abs(crossings[0].y - 500) < 2);

  const flatWorld = Array.from({ length: gw * gh }, () => ({ isLand: true, biome: 'grass_lush', elevation: 0.1 }));
  const worldCost = buildCostGridFromWorld(flatWorld, gw, gh, width, height, rivers);
  assert.ok(worldCost[Math.floor(gh / 2) * gw + 20] >= 12);

  const hubs = findSettlementHubs([
    { id: 'c1', type: 'symbol', assetId: 'imperial-capital', x: 250, y: 300, hidden: false },
    { id: 'c2', type: 'symbol', assetId: 'village', x: 1100, y: 320, hidden: false },
    { id: 'c3', type: 'symbol', assetId: 'harbor', x: 1300, y: 760, hidden: false },
    { id: 'm1', type: 'symbol', assetId: 'mountain', x: 600, y: 600, hidden: false },
  ]);
  assert.equal(hubs.length, 3);

  const network = planRoadNetwork({
    hubs,
    costGrid: worldCost,
    gw,
    gh,
    width,
    height,
    rivers,
    includeBridges: true,
    seed: 99,
  });
  assert.equal(network.roads.length, 2);
  assert.ok(network.bridges.length >= 1);
  assert.equal(network.bridges[0].assetId, 'stone-bridge');
});

test('spline-text orienta texto da esquerda para a direita e distribui glifos ao longo da curva', () => {
  const rtl = [
    { x: 600, y: 200 },
    { x: 400, y: 140 },
    { x: 200, y: 220 },
  ];
  const upright = orientSplineUpright(rtl);
  assert.ok(upright[0].x < upright[upright.length - 1].x);

  const sampled = sampleSmoothSpline(upright, 16);
  assert.ok(sampled.totalLength > 380);

  const text = 'Rio Prata';
  const charWidths = [...text].map(() => 11);
  const layout = layoutTextAlongSpline(text, charWidths, 1.5, rtl, 'center');
  assert.equal(layout.glyphs.length, text.length);
  for (let i = 1; i < layout.glyphs.length; i++) {
    assert.ok(layout.glyphs[i].x > layout.glyphs[i - 1].x, 'Glifos devem avançar da esquerda para a direita');
    assert.ok(Math.abs(layout.glyphs[i].angle) < Math.PI / 2, 'Angulo do glifo deve manter leitura normal');
  }

  const rivSpline = makeRiverLabelSpline([
    { x: 500, y: 100 },
    { x: 470, y: 220 },
    { x: 520, y: 360 },
    { x: 490, y: 500 },
  ], 15);
  assert.ok(rivSpline && rivSpline.length >= 3);
});

test('hillshade produz iluminacao assimetrica conforme angulo de luz e mantem agua transparente', () => {
  const dw = 48;
  const dh = 48;
  const signedDist = new Float32Array(dw * dh);
  const paintRgba = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const i = y * dw + x;
      const distEdge = Math.min(x - 6, dw - 7 - x, y - 6, dh - 7 - y);
      signedDist[i] = distEdge > 0 ? -distEdge : 4;
      paintRgba[i * 4] = 110;
      paintRgba[i * 4 + 1] = 100;
      paintRgba[i * 4 + 2] = 92;
      paintRgba[i * 4 + 3] = distEdge > 0 ? 255 : 0;
    }
  }

  const nwLit = computeHillshadeRgba(signedDist, paintRgba, dw, dh, { strength: 0.65, angleDeg: 315, seed: 77 });
  const seLit = computeHillshadeRgba(signedDist, paintRgba, dw, dh, { strength: 0.65, angleDeg: 135, seed: 77 });

  // Borda externa (agua) deve continuar com alfa 0
  assert.equal(nwLit[3], 0);
  assert.equal(nwLit[(2 * dw + 2) * 4 + 3], 0);

  // Encosta NW (8,8) deve ser mais iluminada (canal R mais claro ou diferente de sombra) sob 315° do que sob 135°
  let diffSum = 0;
  for (let y = 8; y < 40; y++) {
    for (let x = 8; x < 40; x++) {
      const p = (y * dw + x) * 4;
      if (nwLit[p + 3] > 0 || seLit[p + 3] > 0) {
        if (nwLit[p] !== seLit[p]) diffSum++;
      }
    }
  }
  assert.ok(diffSum > 20, 'Inverter o ângulo de luz deve inverter faces iluminadas e sombreadas');
});

test('coast-erosion esculpe apenas a faixa litoranea e preserva miolo de terra e mar aberto', () => {
  const w = 80;
  const h = 80;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Metade esquerda x < 40 = terra (alpha 255), metade direita x >= 40 = agua (alpha 0)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (x < 40) {
        rgba[p] = 215;
        rgba[p + 1] = 206;
        rgba[p + 2] = 176;
        rgba[p + 3] = 255;
      }
    }
  }

  const changed = erodeMaskBuffer(rgba, w, h, 40, 40, { radius: 22, roughness: 0.7, bias: 0, seed: 123 });
  assert.ok(changed > 10, 'Faixa costeira deve sofrer erosaõ fractal');
  // Miolo profundo da terra (x=5, y=40) e mar aberto (x=75, y=40) intactos
  assert.equal(rgba[(40 * w + 5) * 4 + 3], 255);
  assert.equal(rgba[(40 * w + 75) * 4 + 3], 0);
});

test('export-formats gera ZIP STORE valido com CRC32 e PDF 1.4 valido em A4 e Poster 2x2', () => {
  const textBytes = new TextEncoder().encode('hello cartografo');
  assert.equal(crc32(textBytes), crc32(new TextEncoder().encode('hello cartografo')));

  const zip = buildZipBytes([
    { name: '01-terreno.png', data: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) },
    { name: 'manifest.json', data: new TextEncoder().encode('{"ok":true}') },
  ]);
  // Assinatura PK\x03\x04 no inicio e PK\x05\x06 (EOCD) no final
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);
  const zipStr = new TextDecoder('latin1').decode(zip);
  assert.ok(zipStr.includes('01-terreno.png'));
  assert.ok(zipStr.includes('manifest.json'));
  assert.ok(zipStr.includes('PK\x05\x06'));

  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdfSingle = buildPrintPdfBytes({
    jpegBytes: fakeJpeg,
    imgWidth: 1600,
    imgHeight: 1000,
    title: 'Reino de Eldara',
    subtitle: 'Terceira Era',
    scaleLabel: '50 km',
    paperId: 'a4',
    cropMarks: true,
    includeFooter: true,
  });
  const pdfStr = new TextDecoder('latin1').decode(pdfSingle);
  assert.ok(pdfStr.startsWith('%PDF-1.4'));
  assert.ok(pdfStr.includes('/Type /Catalog'));
  assert.ok(pdfStr.includes('/Count 1'));
  assert.ok(pdfStr.trimEnd().endsWith('%%EOF'));

  const pdfPoster = buildPrintPdfBytes({
    jpegBytes: fakeJpeg,
    imgWidth: 1600,
    imgHeight: 1000,
    title: 'Pangeia',
    paperId: 'poster_2x2_a4',
    tileJpegs: [
      { col: 0, row: 0, width: 820, height: 520, jpegBytes: fakeJpeg },
      { col: 1, row: 0, width: 820, height: 520, jpegBytes: fakeJpeg },
      { col: 0, row: 1, width: 820, height: 520, jpegBytes: fakeJpeg },
      { col: 1, row: 1, width: 820, height: 520, jpegBytes: fakeJpeg },
    ],
  });
  const posterStr = new TextDecoder('latin1').decode(pdfPoster);
  assert.ok(posterStr.includes('/Count 4'));
  assert.ok(posterStr.includes('Folha 4/4'));
  assert.ok(posterStr.trimEnd().endsWith('%%EOF'));
});

test('world-generator cria estradas A* e rotulos em spline dentro dos limites do mapa', () => {
  const res = generateWorldData(1600, 1000, { seed: 4412, archetype: 'continent', autoRoads: true }, 'main');
  const roads = res.objects.filter((o) => o.type === 'path' && o.preset === 'road');
  const splineTexts = res.objects.filter((o) => o.type === 'text' && Array.isArray(o.pathPoints) && o.pathPoints.length >= 2);

  assert.ok(roads.length >= 1, 'Deve gerar ao menos 1 estrada A* conectando assentamentos');
  assert.ok(splineTexts.length >= 1, 'Deve gerar rótulos curvos em spline');

  for (const t of splineTexts) {
    for (const p of t.pathPoints) {
      assert.ok(p.x >= 0 && p.x <= 1600 && p.y >= 0 && p.y <= 1000, 'Ponto spline deve ficar dentro do mapa');
    }
  }
});
