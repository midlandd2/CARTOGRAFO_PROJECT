export function applyOpLocally(doc, op) {
  if (!doc) return doc;
  const p = op.payload || {};
  switch (op.kind) {
    case 'obj.add':
      if (p.object) doc.objects.push(structuredClone(p.object));
      break;
    case 'obj.batchAdd':
      if (Array.isArray(p.objects)) {
        for (const o of p.objects) doc.objects.push(structuredClone(o));
      }
      break;
    case 'obj.batchDelete': {
      const idSet = new Set(p.ids || []);
      doc.objects = doc.objects.filter((o) => !idSet.has(o.id));
      break;
    }
    case 'obj.delete':
      doc.objects = doc.objects.filter((o) => o.id !== p.id);
      break;
    case 'obj.patch': {
      const idx = doc.objects.findIndex((o) => o.id === p.id);
      if (idx >= 0 && p.after) {
        const cur = doc.objects[idx];
        for (const [k, v] of Object.entries(p.after)) {
          if (v === null) delete cur[k];
          else cur[k] = structuredClone(v);
        }
      }
      break;
    }
    case 'obj.reorder': {
      const idx = doc.objects.findIndex((o) => o.id === p.id);
      if (idx >= 0) {
        const [item] = doc.objects.splice(idx, 1);
        const dir = p.direction;
        if (dir === 'front') doc.objects.push(item);
        else if (dir === 'back') doc.objects.unshift(item);
        else if (dir === 'forward') doc.objects.splice(Math.min(doc.objects.length, idx + 1), 0, item);
        else if (dir === 'backward') doc.objects.splice(Math.max(0, idx - 1), 0, item);
      }
      break;
    }
    case 'obj.setOrder': {
      const byId = new Map(doc.objects.map((o) => [o.id, o]));
      const next = [];
      for (const id of p.order || []) {
        if (byId.has(id)) { next.push(byId.get(id)); byId.delete(id); }
      }
      for (const o of byId.values()) next.push(o);
      doc.objects = next;
      break;
    }
    case 'layer.reorder': {
      const byId = new Map(doc.layers.map((l) => [l.id, l]));
      const next = [];
      for (const id of p.order || []) {
        if (byId.has(id)) { next.push(byId.get(id)); byId.delete(id); }
      }
      for (const l of byId.values()) next.push(l);
      doc.layers = next;
      break;
    }
    case 'group.add':
      if (p.group) doc.groups.push(structuredClone(p.group));
      if (Array.isArray(p.memberIds) && p.group?.id) {
        const set = new Set(p.memberIds);
        for (const o of doc.objects) if (set.has(o.id)) o.groupId = p.group.id;
      }
      break;
    case 'group.patch': {
      const g = (doc.groups || []).find((x) => x.id === p.id);
      if (g && p.name != null) g.name = p.name;
      break;
    }
    case 'group.delete':
      doc.groups = (doc.groups || []).filter((g) => g.id !== p.id);
      for (const o of doc.objects) if (o.groupId === p.id) delete o.groupId;
      break;
    case 'layer.add':
      if (p.layer) doc.layers.push(structuredClone(p.layer));
      break;
    case 'layer.patch': {
      const l = doc.layers.find((x) => x.id === p.id);
      if (l && p.patch) Object.assign(l, structuredClone(p.patch));
      break;
    }
    case 'layer.delete': {
      if (doc.layers.length < 2) break;
      const idx = doc.layers.findIndex((x) => x.id === p.id);
      if (idx >= 0) {
        const [rem] = doc.layers.splice(idx, 1);
        const fallback = (doc.layers.find((l) => l.kind === rem.kind) || doc.layers[0]).id;
        for (const o of doc.objects) if (o.layerId === p.id) o.layerId = fallback;
        for (const g of doc.groups) if (g.layerId === p.id) g.layerId = fallback;
      }
      break;
    }
    case 'wall.add':
      if (p.wall) doc.walls.push(structuredClone(p.wall));
      break;
    case 'wall.patch': {
      const w = doc.walls.find((x) => x.id === p.id);
      if (w && p.patch) Object.assign(w, structuredClone(p.patch));
      break;
    }
    case 'wall.delete':
      doc.walls = doc.walls.filter((w) => w.id !== p.id);
      break;
    case 'light.add':
      if (p.light) doc.lights.push(structuredClone(p.light));
      break;
    case 'light.patch': {
      const lt = doc.lights.find((x) => x.id === p.id);
      if (lt && p.patch) Object.assign(lt, structuredClone(p.patch));
      break;
    }
    case 'light.delete':
      doc.lights = doc.lights.filter((l) => l.id !== p.id);
      break;
    case 'doc.meta':
      if (p.name) doc.name = p.name;
      if (p.background) doc.background = structuredClone(p.background);
      if (p.grid) doc.grid = structuredClone(p.grid);
      if (p.frame) doc.frame = structuredClone(p.frame);
      if (p.atmosphere) doc.atmosphere = structuredClone(p.atmosphere);
      if (p.reference === 'remove') doc.reference = null;
      else if (p.reference) doc.reference = structuredClone(p.reference);
      break;
    case 'terrain.clearLegacy':
      delete doc.legacyTerrain;
      break;
  }
  return doc;
}

export class CommandManager {
  constructor({ api, onDocChange, onNotice } = {}) {
    this.api = api;
    this.onDocChange = onDocChange || (() => {});
    this.onNotice = onNotice || (() => {});
    this.doc = null;
    this.rev = 1;
    this.ws = null;
  }

  load(doc, rev) {
    this.doc = structuredClone(doc);
    this.rev = rev;
    this.onDocChange(this.doc);
  }

  attachWs(ws) {
    this.ws = ws;
  }

  async applyLocal(kind, payload) {
    if (!this.doc) return null;
    const op = {
      opId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      baseRev: this.rev,
      kind,
      payload,
    };
    applyOpLocally(this.doc, op);
    this.onDocChange(this.doc);

    if (this.api?.postOp) {
      const res = await this.api.postOp(this.doc.id, op);
      if (res?.rev) this.rev = res.rev;
      if (res?.partialConflictNotice) this.onNotice(res.partialConflictNotice);
      if (res?.document) {
        this.doc = res.document;
        this.onDocChange(this.doc);
      }
      return res;
    }
    return { ok: true, rev: ++this.rev };
  }

  async undo() {
    if (!this.doc || !this.api?.undo) return;
    const res = await this.api.undo(this.doc.id);
    if (res?.ok && res.document) {
      this.doc = res.document;
      this.rev = res.rev;
      if (res.partialConflictNotice) this.onNotice(res.partialConflictNotice);
      this.onDocChange(this.doc);
    }
  }

  async redo() {
    if (!this.doc || !this.api?.redo) return;
    const res = await this.api.redo(this.doc.id);
    if (res?.ok && res.document) {
      this.doc = res.document;
      this.rev = res.rev;
      this.onDocChange(this.doc);
    }
  }
}
