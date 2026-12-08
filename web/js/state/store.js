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
    symbolCategory: 'all',
    symbolSearch: '',
    symbolStampMode: 'single', // single | scatter | path
    symbolSize: 92,
    symbolRotation: 0,
    symbolFlipX: false,
    symbolTint: '#4f7a4a',
    symbolTintStrength: 0,
    symbolGroundBlend: 0.38,
    symbolContactShadow: 0.55,
    symbolBaseFeather: 0.25,
    symbolShadow: true,
    symbolHue: 0,
    symbolSat: 1,
    symbolBri: 1,
    symbolCon: 1,
    symbolHarmonize: 0.45,
    autoGround: true,
    protectRivers: true,

    erosionBias: 0,
    textMode: 'point',
    roadAutoBridges: true,
    roadTexture: 'dirt_track',
    roadBlend: 0.70,
    riverStyle: 'carved',
    riverBankWidth: 0.55,
    riverDeltaFlare: true,

    stampPathSpacing: 54,
    stampPathAlign: false,
    stampPathJitter: 6,

    maskOp: 'land', // land | water | river_carve
    maskShape: 'fractal', // fractal | circle
    paintTarget: 'paint', // paint | water_paint
    terrainMode: 'land',
    terrainPreset: 'grass_lush',
    paintTextureId: 'grass_lush',
    textureScale: 1,
    textureBlend: 'source-over',
    brushSize: 90,
    brushOpacity: 0.78,
    brushSoftness: 0.65,
    brushRoughness: 0.42,

    scatterMode: false,
    scatterLandOnly: true,
    scatterWaterOnly: false,
    scatterDensity: 5,
    scatterSpacing: 26,

    pathPreset: 'river',
    pathMode: 'freehand', // freehand | click
    pathWidth: 8,
    pathTaperStart: 0.25,
    pathTaperEnd: 1.45,
    pathColor: '#568b99',
    pathOutlineColor: '#375862',
    pathOutlineWidth: 1.5,
    pathSmooth: true,

    regionPreset: 'kingdom',
    regionFillColor: '#9f3b2e',
    regionStrokeColor: '#4e1f18',
    regionOpacity: 0.34,
    regionStrokeWidth: 2.5,
    regionHatch: 'hatch-diag',
    regionSmooth: true,
    regionGlow: 14,

    textPreset: 'kingdom',
    textDraft: 'Nova Região',
    textFont: "'Cinzel', Georgia, serif",
    textSize: 28,
    textWeight: '700',
    textItalic: false,
    textColor: '#3c2b19',
    textOutlineColor: 'rgba(239, 228, 198, 0.85)',
    textOutlineWidth: 3.5,
    textCurve: 0,
    textSpacing: 2,
    textBanner: 'none',
    textShadow: true,

    pinIcon: '🏰',
    pinColor: '#c93c3c',
    pinTitle: 'Ponto de Interesse',
    pinNotes: '',
    pinExport: false,

    rulerPoints: [],
    cropRect: null,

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
