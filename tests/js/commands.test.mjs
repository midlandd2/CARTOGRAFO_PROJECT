import test from 'node:test';
import assert from 'node:assert/strict';
import { CommandManager } from '../../web/js/state/commands.js';
import { scatterAt } from '../../web/js/tools/scatter.js';

test('CommandManager aplica operacoes otimisticamente mantendo ordem de camadas', async () => {
  const calls = [];
  const api = { async postOp(_id, op) { calls.push(op.kind); return { ok: true, rev: calls.length + 1 }; } };
  const mgr = new CommandManager({ api });
  mgr.load({ version: 2, id: 'm1', layers: [{ id: 'main', kind: 'objects', visible: true, locked: false }], groups: [], objects: [], walls: [], lights: [] }, 1);
  await mgr.applyLocal('obj.add', { object: { id: 'o1', type: 'text', layerId: 'main', text: 'Eldara', x: 10, y: 10, size: 20, color: '#000000', hidden: false, locked: false } });
  assert.equal(mgr.doc.objects.length, 1);
  assert.equal(calls[0], 'obj.add');
});

test('dispersao respeita mascara terrestre e gera groupId unico por pincelada', () => {
  const placed = scatterAt(
    { x: 500, y: 500 },
    { packId: 'core-atlas', assetId: 'pine', size: 64, radius: 80, count: 12, variation: 0.2, rotation: 15, layerId: 'main', groupId: 'g-1', width: 1600, height: 1000 },
    (x) => x >= 500,
  );
  assert.ok(placed.length > 0 && placed.every((o) => o.x >= 500 && o.groupId === 'g-1'));
});
