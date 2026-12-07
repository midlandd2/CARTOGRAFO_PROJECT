export function createEditorStore(initial = {}) {
  const state = {
    user: null,
    embed: false,
    theme: 'atelier',
    doc: null,
    meta: null,
    canEdit: true,
    isOwner: true,
    activeTool: 'select',
    activeLayerId: 'main',
    selectedIds: new Set(),
    packs: [],
    activePackId: 'core-atlas',
    activeAssetId: 'mountain',
    terrainMode: 'land', // land | water | paint
    terrainPreset: 'grass',
    brushSize: 90,
    brushOpacity: 0.75,
    brushSoftness: 0.65,
    brushRoughness: 0.25,
    scatterMode: false,
    scatterLandOnly: true,
    scatterDensity: 5,
    pathPreset: 'river',
    wallKind: 'wall',
    wallStyle: 'stone',
    zoom: 1,
    panX: 0,
    panY: 0,
    cursors: [],
    statusText: 'Pronto',
    ...initial,
  };
  const listeners = new Set();
  return {
    get: () => state,
    set(patch) {
      Object.assign(state, patch);
      for (const fn of listeners) fn(state);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
