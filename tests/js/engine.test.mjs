import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialQuadtree } from '../../web/js/engine/spatial-index.js';
import { affectedChunks, CHUNK_SIZE } from '../../web/js/engine/terrain-chunks.js';
import { mulberry32 } from '../../web/js/engine/prng.js';
import { snapPoint } from '../../web/js/engine/grid-frame.js';
import { computeLightPolygon } from '../../web/js/engine/lighting.js';

test('quadtree e chunks calculam interseccoes exatas e prng e deterministico', () => {
  const qt = new SpatialQuadtree({ x: 0, y: 0, w: 4096, h: 4096 });
  qt.insert({ id: 'a', x: 100, y: 100, w: 64, h: 64 });
  qt.insert({ id: 'b', x: 3000, y: 3000, w: 64, h: 64 });
  assert.deepEqual(qt.queryRect({ x: 50, y: 50, w: 120, h: 120 }).map((x) => x.id), ['a']);

  const chunks = affectedChunks({ x: 500, y: 500, w: 30, h: 30 }, 4096, 4096);
  assert.equal(CHUNK_SIZE, 512);
  assert.deepEqual(chunks, [[0, 0], [1, 0], [0, 1], [1, 1]]);

  const r1 = mulberry32(42);
  const r2 = mulberry32(42);
  assert.equal(r1(), r2());
  assert.equal(r1(), r2());
});

test('snap de grade e raycast de luz respeitam paredes bloqueadoras', () => {
  assert.deepEqual(snapPoint(138, 212, { type: 'square', cellPx: 70, offsetX: 0, offsetY: 0, snap: 'full' }), { x: 140, y: 210 });
  const poly = computeLightPolygon(
    { x: 100, y: 100, radius: 300, angle: 0, cone: 360, castShadows: true },
    [{ x1: 200, y1: 0, x2: 200, y2: 300, light: 'normal', ds: 'closed' }],
    64,
  );
  assert.ok(poly.some((p) => p.x <= 200.5 && p.x >= 199.5));
});
