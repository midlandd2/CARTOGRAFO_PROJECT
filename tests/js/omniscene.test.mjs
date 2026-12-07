import test from 'node:test';
import assert from 'node:assert/strict';
import { computeOmniCalibration, convertWallsForOmni, buildOmniscenePayload } from '../../web/js/engine/omniscene-export.js';
import { detectEmbedConfig, createOmniBridge } from '../../web/js/bridge.js';
import { makeRoomFloorAndWalls, splitWallWithOpening } from '../../web/js/tools/wall-tool.js';

test('calibracao OmniVTT converte battlemap 2100x1400 (70px) em 30x20 exatos e reduz mapas > 2600px', () => {
  const cal1 = computeOmniCalibration({
    width: 2100,
    height: 1400,
    grid: { type: 'square', cellPx: 70, offsetX: 0, offsetY: 0 },
  });
  assert.equal(cal1.w, 30);
  assert.equal(cal1.h, 20);
  assert.equal(cal1.cell, 70);

  const cal2 = computeOmniCalibration({
    width: 4000,
    height: 2000,
    grid: { type: 'square', cellPx: 100, offsetX: 0, offsetY: 0 },
    optimizeMaxPx: 2600,
  });
  assert.equal(cal2.outW, 2600);
  assert.equal(cal2.outH, 1300);
  assert.equal(cal2.cell, 65);
  assert.equal(cal2.w, 40);
  assert.equal(cal2.h, 20);
});

test('convertWallsForOmni filtra segmentos < 0.1 quadrado e gera os 11 campos do OmniVTT', () => {
  const cal = { baseCell: 70, baseOx: 0, baseOy: 0, w: 30, h: 20 };
  const res = convertWallsForOmni([
    { id: 'w_ok', x1: 140, y1: 140, x2: 490, y2: 140, k: 'secret', door: 'secret', ds: 'closed', dir: 'both' },
    { id: 'w_tiny', x1: 100, y1: 100, x2: 102, y2: 101, k: 'wall' },
  ], cal);

  assert.equal(res.skippedShort, 1);
  assert.equal(Object.keys(res.wallsMap).length, 1);
  assert.deepEqual(res.wallsMap.w_ok, {
    x1: 2, y1: 2, x2: 7, y2: 2,
    k: 'secret', move: 'normal', sight: 'normal', light: 'normal',
    door: 'secret', ds: 'closed', dir: 'both',
  });
});

test('assistente de sala cria piso + 4 paredes e porta divide segmento existente', () => {
  const { floor, walls } = makeRoomFloorAndWalls({ x: 70, y: 70, w: 280, h: 210 });
  assert.equal(floor.points.length, 4);
  assert.equal(walls.length, 4);
  const split = splitWallWithOpening(walls[0], { x: 210, y: 70 }, 70, 'door');
  assert.ok(split);
  assert.equal(split.opening.door, 'door');
});

test('detectEmbedConfig aceita noiteindigo e noite-indigo e bridge envia cartografo:ready + export', async () => {
  assert.deepEqual(detectEmbedConfig('?embed=omnivtt&theme=noiteindigo'), { embed: true, theme: 'noiteindigo' });
  assert.deepEqual(detectEmbedConfig('?embed=omnivtt&theme=noite-indigo'), { embed: true, theme: 'noiteindigo' });

  const posted = [];
  const listeners = [];
  const fakeWin = {
    parent: { postMessage(msg) { posted.push(msg); } },
    addEventListener(ev, fn) { if (ev === 'message') listeners.push(fn); },
    removeEventListener() {},
  };
  const bridge = createOmniBridge(fakeWin);
  bridge.sendReady();
  assert.equal(posted[0].type, 'cartografo:ready');

  const payload = buildOmniscenePayload({
    doc: { name: 'Taverna', atmosphere: { omniView: '2d', weather: { k: 'none', i: 0 } } },
    imageMime: 'image/webp',
    imageWidth: 2100,
    imageHeight: 1400,
    imageBase64: 'AAA',
    calibration: { w: 30, h: 20, cell: 70, x: 0, y: 0 },
    wallsMap: {},
  });
  assert.equal(payload.format, 'omniscene');

  const p = bridge.exportOmniscene(payload, 2000);
  const sent = posted[1];
  assert.equal(sent.type, 'cartografo:export-omniscene');
  listeners[0]({ data: { type: 'omnivtt:import-result', requestId: sent.requestId, ok: true, sceneId: 'sc1', name: 'Taverna' } });
  const result = await p;
  assert.equal(result.sceneId, 'sc1');
});
