/** Índice espacial Quadtree 2D para hit-test, seleção por caixa e culling de viewport. */
function rectsOverlap(a, b) {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

export class SpatialQuadtree {
  constructor(bounds, capacity = 12, maxDepth = 7, depth = 0) {
    this.bounds = bounds;
    this.capacity = capacity;
    this.maxDepth = maxDepth;
    this.depth = depth;
    this.items = [];
    this.children = null;
  }

  clear() {
    this.items = [];
    this.children = null;
  }

  subdivide() {
    const { x, y, w, h } = this.bounds;
    const hw = w / 2;
    const hh = h / 2;
    const d = this.depth + 1;
    this.children = [
      new SpatialQuadtree({ x, y, w: hw, h: hh }, this.capacity, this.maxDepth, d),
      new SpatialQuadtree({ x: x + hw, y, w: hw, h: hh }, this.capacity, this.maxDepth, d),
      new SpatialQuadtree({ x, y: y + hh, w: hw, h: hh }, this.capacity, this.maxDepth, d),
      new SpatialQuadtree({ x: x + hw, y: y + hh, w: hw, h: hh }, this.capacity, this.maxDepth, d),
    ];
    const old = this.items;
    this.items = [];
    for (const item of old) this.insert(item);
  }

  insert(item) {
    if (!rectsOverlap(this.bounds, item)) return false;
    if (!this.children) {
      if (this.items.length < this.capacity || this.depth >= this.maxDepth) {
        this.items.push(item);
        return true;
      }
      this.subdivide();
    }
    let inserted = false;
    for (const c of this.children) {
      if (c.insert(item)) inserted = true;
    }
    return inserted;
  }

  remove(id) {
    this.items = this.items.filter((i) => i.id !== id);
    if (this.children) {
      for (const c of this.children) c.remove(id);
    }
  }

  queryRect(rect, seen = new Set(), out = []) {
    if (!rectsOverlap(this.bounds, rect)) return out;
    for (const item of this.items) {
      if (!seen.has(item.id) && rectsOverlap(item, rect)) {
        seen.add(item.id);
        out.push(item);
      }
    }
    if (this.children) {
      for (const c of this.children) c.queryRect(rect, seen, out);
    }
    return out;
  }

  queryPoint(x, y) {
    return this.queryRect({ x, y, w: 0.001, h: 0.001 });
  }
}
