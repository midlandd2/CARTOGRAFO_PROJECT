import { api, setToken } from './api.js';
import { detectEmbedConfig, createOmniBridge } from './bridge.js';
import { createEditorStore } from './state/store.js';
import { CommandManager, applyOpLocally } from './state/commands.js';
import { consolidateLegacyTerrain } from './state/v1-import.js';
import { TerrainChunkStore } from './engine/terrain-chunks.js';
import { MapRenderer, PackImageCache, hitHandle } from './engine/renderer.js';
import { snapPoint } from './engine/grid-frame.js';
import { clampPoint, isInsideMap } from './engine/geometry.js';
import { scatterAt } from './tools/scatter.js';
import { sampleStampsAlongPath } from './tools/stamp-path.js';
import { canPlaceOnTerrain } from './tools/water-guard.js';
import { applyAutoGroundFootprint } from './tools/auto-ground.js';
import { computeSymbolSize, shouldPaintAutoGround } from './engine/asset-metrics.js';
import { buildCostGridFromDocument, findSettlementHubs, planRoadNetwork } from './tools/road-planner.js';
import { bakeRiverToTerrainChunks } from './engine/river-renderer.js';
import { bakeRoadToTerrainChunks } from './engine/road-renderer.js';
import { makeWallSegment, makeRoomFloorAndWalls, splitWallWithOpening } from './tools/wall-tool.js';
import { openOmnivttModal } from './ui/omnivtt-modal.js';
import { openProjectsModal } from './ui/projects-modal.js';
import { openNewMapModal } from './ui/new-map-modal.js';
import { openCropRegionModal } from './ui/crop-region-modal.js';
import { openHistoryModal } from './ui/history-modal.js';
import { openExportModal } from './ui/export-modal.js';
import { renderSidebarTab, PATH_PRESETS } from './ui/sidebar-panels.js';
import { escHtml, escAttr } from './ui/escape.js';
import { showToast } from './ui/toast.js';

const { embed, theme } = detectEmbedConfig(location.search);
document.body.className = `theme-${theme}`;

const bridge = createOmniBridge(window);
if (embed) bridge.sendReady();

const store = createEditorStore({ embed, theme });
const chunks = new TerrainChunkStore();
const images = new PackImageCache();
const renderer = new MapRenderer(chunks, images);

const undoTimeline = [];
const redoTimeline = [];

const commands = new CommandManager({
  api,
  onDocChange(doc) {
    store.set({ doc });
    renderer.setDocument(doc);
    requestDraw();
  },
  onNotice(msg) { showToast(msg); },
});

const rawApplyLocal = commands.applyLocal.bind(commands);
commands.applyLocal = async (kind, payload) => {
  const res = await rawApplyLocal(kind, payload);
  if (res?.ok !== false) {
    undoTimeline.push('op');
    redoTimeline.length = 0;
  }
  return res;
};

let ws = null;
let referenceImg = null;
let rafPending = false;
let sidebarTab = 'tools';
let dragState = null;
let pendingPathPoints = [];
let hoverPt = null;

function getToolsForMode(mode) {
  const base = [
    { id: 'select', icon: '➤', label: 'Sel', key: 'V' },
    { id: 'mask', icon: '🗻', label: 'Terra', key: 'M' },
    { id: 'paint', icon: '🎨', label: 'Bioma', key: 'B' },
    { id: 'symbols', icon: '🏰', label: 'Carimbo', key: 'S' },
    { id: 'path', icon: '〰', label: 'Cam.', key: 'P' },
    { id: 'region', icon: '⬠', label: 'Região', key: 'R' },
    { id: 'text', icon: 'T', label: 'Texto', key: 'T' },
    { id: 'pin', icon: '📍', label: 'Pin', key: 'N' },
  ];
  if (mode === 'battlemap') {
    base.push(
      { id: 'wall', icon: '🧱', label: 'Par', key: 'W' },
      { id: 'room', icon: '▢', label: 'Sala', key: 'Q' },
      { id: 'light', icon: '💡', label: 'Luz', key: 'L' }
    );
  } else {
    base.push(
      { id: 'ruler', icon: '📏', label: 'Régua', key: 'G' },
      { id: 'crop', icon: '✂', label: 'Recortar', key: 'K' }
    );
  }
  base.push({ id: 'pan', icon: '✋', label: 'Vista', key: 'H' });
  return base;
}

function requestDraw() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    drawCanvas();
  });
}

renderer.onAsyncAsset = requestDraw;

function getCanvas() { return document.getElementById('map-canvas'); }

function screenToMap(clientX, clientY) {
  const c = getCanvas();
  const rect = c.getBoundingClientRect();
  const st = store.get();
  return {
    x: (clientX - rect.left - st.panX) / st.zoom,
    y: (clientY - rect.top - st.panY) / st.zoom,
  };
}

function fitToViewport(doc) {
  const c = getCanvas();
  if (!c || !doc) return;
  const r = c.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const z = Math.min((r.width - 48) / doc.width, (r.height - 48) / doc.height, 1.15);
  store.set({
    zoom: Math.max(0.18, z),
    panX: Math.round((r.width - doc.width * z) / 2),
    panY: Math.round((r.height - doc.height * z) / 2),
  });
}

function getBrushCursorForState(st) {
  if (!hoverPt) return null;
  if (st.activeTool === 'mask' || st.activeTool === 'paint') {
    return {
      kind: 'ring',
      x: hoverPt.x,
      y: hoverPt.y,
      radius: st.brushSize / 2,
      color: st.activeTool === 'mask' && st.maskOp === 'erode'
        ? '#f59e0b'
        : st.activeTool === 'mask' && st.maskOp !== 'land'
          ? '#ff8e72'
          : '#6cf0d2',
    };
  }
  if (st.activeTool === 'symbols') {
    if (st.symbolStampMode === 'scatter') {
      return { kind: 'ring', x: hoverPt.x, y: hoverPt.y, radius: 95, color: '#ffb547' };
    }
    if (st.symbolStampMode === 'path') {
      return { kind: 'ring', x: hoverPt.x, y: hoverPt.y, radius: 14, color: '#a3e635' };
    }
    return {
      kind: 'symbol',
      x: hoverPt.x,
      y: hoverPt.y,
      packId: st.activePackId,
      assetId: st.activeAssetId,
      size: st.symbolSize,
      rotation: st.symbolRotation,
      flipX: st.symbolFlipX,
      hue: st.symbolHue ?? 0,
      saturation: st.symbolSat ?? 1,
      brightness: st.symbolBri ?? 1,
      contrast: st.symbolCon ?? 1,
      harmonize: st.symbolHarmonize ?? 0.45,
      tint: st.symbolTint,
      tintStrength: st.symbolTintStrength,
      groundBlend: st.symbolGroundBlend,
      baseFeather: st.symbolBaseFeather,
    };
  }
  return null;
}

function drawCanvas() {
  const c = getCanvas();
  const st = store.get();
  if (!c || !st.doc) return;

  const styleFilter = st.doc.mode === 'atlas' && st.doc.atmosphere?.style
    ? `saturate(${st.doc.atmosphere.style.saturation ?? 1}) contrast(${st.doc.atmosphere.style.contrast ?? 1})`
    : 'none';
  if (c.style.filter !== styleFilter) c.style.filter = styleFilter;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.translate(st.panX, st.panY);
  ctx.scale(st.zoom, st.zoom);

  const previewPath = pendingPathPoints.length
    ? {
        kind: st.activeTool === 'region' ? 'region' : 'path',
        points: hoverPt ? [...pendingPathPoints, clampPoint(hoverPt, st.doc)] : pendingPathPoints,
      }
    : dragState?.kind === 'stamp-path'
      ? { kind: 'stamp-path', points: dragState.points }
      : dragState?.kind === 'text-spline'
        ? { kind: 'text-spline', points: dragState.points }
        : null;

  const rulerPreviewPts = st.activeTool === 'ruler' && st.rulerPoints?.length
    ? (hoverPt && isInsideMap(hoverPt, st.doc) ? [...st.rulerPoints, hoverPt] : st.rulerPoints)
    : null;

  renderer.render(ctx, st.doc, {
    selectedIds: st.selectedIds,
    showGrid: st.doc.grid?.type !== 'none',
    showLighting: true,
    showHiddenWallsOverlay: st.doc.mode === 'battlemap' || st.activeTool === 'wall' || st.activeTool === 'room',
    cursors: st.cursors,
    referenceImg,
    zoom: st.zoom,
    brushCursor: getBrushCursorForState(st),
    previewPath,
    rulerPoints: rulerPreviewPts,
    cropRect: dragState?.kind === 'crop' ? dragState.previewRect : st.cropRect,
  });

  if (dragState?.previewRect && dragState.kind !== 'crop') {
    const r = dragState.previewRect;
    ctx.strokeStyle = '#6cf0d2';
    ctx.lineWidth = 2 / st.zoom;
    ctx.setLineDash([6 / st.zoom, 4 / st.zoom]);
    ctx.strokeRect(r.x, r.y, r.w, r.h);
  } else if (dragState?.previewLine) {
    const l = dragState.previewLine;
    ctx.strokeStyle = '#ffb547';
    ctx.lineWidth = 4 / st.zoom;
    ctx.beginPath(); ctx.moveTo(l.x1, l.y1); ctx.lineTo(l.x2, l.y2); ctx.stroke();
  } else if (dragState?.kind === 'path-freehand' && dragState.points?.length > 1) {
    ctx.strokeStyle = st.pathColor || '#568b99';
    ctx.lineWidth = st.pathWidth || 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    dragState.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
  ctx.restore();
}

function updateHudReadout() {
  const st = store.get();
  const zoomEl = document.getElementById('hud-zoom-val');
  if (zoomEl) zoomEl.textContent = `${Math.round(st.zoom * 100)}%`;
  const coordEl = document.getElementById('hud-coords');
  if (coordEl && hoverPt) {
    coordEl.textContent = `${Math.round(hoverPt.x)}, ${Math.round(hoverPt.y)}`;
  }
}

async function openMap(mapId) {
  try {
    const data = await api.getMap(mapId);
    try { localStorage.setItem('cartografo.lastMapId', mapId); } catch { /* ignore */ }
    chunks.clear();
    chunks.resize(data.document.width, data.document.height);
    renderer.terrainCompositor.clear();
    undoTimeline.length = 0;
    redoTimeline.length = 0;
    pendingPathPoints = [];

    for (const ch of data.chunks || []) {
      if (ch.maskHash) {
        const b = await api.getChunk(mapId, ch.layerId, ch.cx, ch.cy, 'mask');
        await chunks.loadChunkImage(ch.layerId, ch.cx, ch.cy, 'mask', b);
      }
      if (ch.paintHash) {
        const b = await api.getChunk(mapId, ch.layerId, ch.cx, ch.cy, 'paint');
        await chunks.loadChunkImage(ch.layerId, ch.cx, ch.cy, 'paint', b);
      }
      if (ch.waterHash) {
        const b = await api.getChunk(mapId, ch.layerId, ch.cx, ch.cy, 'water');
        await chunks.loadChunkImage(ch.layerId, ch.cx, ch.cy, 'water', b);
      }
    }

    if (data.document.legacyTerrain) {
      await consolidateLegacyTerrain(data.document, chunks, api);
      await api.postOp(mapId, { opId: `leg-${Date.now()}`, baseRev: data.meta.revision, kind: 'terrain.clearLegacy', payload: {} });
      delete data.document.legacyTerrain;
    }

    referenceImg = null;
    if (data.document.reference?.assetId) {
      const im = new Image();
      im.onload = () => { referenceImg = im; requestDraw(); };
      im.src = `./api/assets/${encodeURIComponent(data.document.reference.assetId)}`;
    }

    const objLayer = data.document.layers.find((l) => l.kind === 'objects') || data.document.layers[0];
    store.set({
      meta: data.meta,
      canEdit: data.canEdit,
      isOwner: data.isOwner,
      activeLayerId: objLayer?.id || 'main',
      selectedIds: new Set(),
      rulerPoints: [],
      cropRect: null,
      activePackId: data.document.mode === 'battlemap' ? 'core-battlemap' : 'atlas-extended',
      activeAssetId: data.document.mode === 'battlemap' ? 'table-round' : 'imperial-capital',
    });
    commands.load(data.document, data.meta.revision);
    renderUI();
    fitToViewport(data.document);
    connectWs(mapId);
    requestDraw();
  } catch (err) {
    showToast(err.message || 'Erro ao abrir mapa.', 'err');
  }
}

function connectWs(mapId) {
  if (ws) { try { ws.close(); } catch { /* ignore */ } ws = null; }
  try {
    ws = api.openMapWs(mapId);
    commands.attachWs(ws);
    ws.onmessage = async (ev) => {
      const m = JSON.parse(ev.data);
      const st = store.get();
      if (m.t === 'presence') {
        store.set({ cursors: (m.users || []).filter((u) => u.userId !== st.user?.id) });
        requestDraw();
      } else if (m.t === 'op.applied' && m.userId !== st.user?.id && st.doc) {
        if (m.kind === 'terrain.stroke') {
          const tl = st.doc.layers.find((l) => l.kind === 'terrain');
          if (tl) chunks.applyStroke(tl.id, m.payload);
        } else {
          applyOpLocally(st.doc, m);
          renderer.setDocument(st.doc);
        }
        commands.rev = m.rev || commands.rev;
        requestDraw();
      } else if (m.t === 'doc.reset') {
        undoTimeline.length = 0;
        redoTimeline.length = 0;
        commands.load(m.document, m.rev);
        showToast(m.reason || 'Documento sincronizado.');
      }
    };
  } catch { /* fallback sem WS */ }
}

async function flushDirtyTerrain() {
  const st = store.get();
  if (!st.doc) return;
  const tl = st.doc.layers.find((l) => l.kind === 'terrain');
  if (!tl) return;
  const dirty = chunks.getDirtyChunks(tl.id);
  for (const d of dirty) {
    const blob = await chunks.exportChunkBlob(tl.id, d.cx, d.cy, d.kind);
    if (blob) await api.putChunk(st.doc.id, tl.id, d.cx, d.cy, d.kind, blob);
    chunks.markClean(tl.id, d.cx, d.cy, d.kind);
  }
}

async function performUndo() {
  const kind = undoTimeline.pop();
  if (!kind) {
    await commands.undo();
    return;
  }
  redoTimeline.push(kind);
  if (kind === 'op+terrain') {
    chunks.undoTerrain();
    await commands.undo();
    renderSidebar();
    requestDraw();
    await flushDirtyTerrain();
  } else if (kind === 'terrain') {
    chunks.undoTerrain();
    requestDraw();
    await flushDirtyTerrain();
  } else {
    await commands.undo();
    renderSidebar();
  }
}

async function performRedo() {
  const kind = redoTimeline.pop();
  if (!kind) {
    await commands.redo();
    return;
  }
  undoTimeline.push(kind);
  if (kind === 'op+terrain') {
    chunks.redoTerrain();
    await commands.redo();
    renderSidebar();
    requestDraw();
    await flushDirtyTerrain();
  } else if (kind === 'terrain') {
    chunks.redoTerrain();
    requestDraw();
    await flushDirtyTerrain();
  } else {
    await commands.redo();
    renderSidebar();
  }
}

function renderSidebar() {
  const body = document.getElementById('sidebar-body');
  renderSidebarTab(body, sidebarTab, {
    store,
    commands,
    chunks,
    images,
    api,
    renderSidebar,
    requestDraw,
    flushDirtyTerrain,
    setReferenceImg: (im) => { referenceImg = im; },
    openNewMap: (tab) => openNewMapModal({ initialTab: tab, chunks, onOpenMap: openMap }),
    generateAutoRoads: async () => {
      const st = store.get();
      if (!st.doc) return;
      const hubs = findSettlementHubs(st.doc.objects);
      if (hubs.length < 2) {
        showToast('Adicione pelo menos 2 cidades, vilas, castelos ou portos no mapa.', 'err');
        return;
      }
      const tl = st.doc.layers.find((l) => l.kind === 'terrain');
      const gw = 120;
      const gh = Math.max(40, Math.round((gw * st.doc.height) / Math.max(1, st.doc.width)));
      const costGrid = buildCostGridFromDocument(st.doc, chunks, tl?.id, gw, gh);
      const rivers = (st.doc.objects || []).filter((o) => o && !o.hidden && o.type === 'path' && o.preset === 'river');
      const existingBridges = (st.doc.objects || []).filter((o) => o && o.type === 'symbol' && o.assetId === 'stone-bridge');
      const targetLayer = st.doc.layers.find((l) => l.id === st.activeLayerId && l.kind === 'objects')?.id
        || st.doc.layers.find((l) => l.kind === 'objects')?.id
        || st.activeLayerId;
      const { roads, bridges } = planRoadNetwork({
        hubs,
        costGrid,
        gw,
        gh,
        width: st.doc.width,
        height: st.doc.height,
        rivers,
        layerId: targetLayer,
        includeBridges: st.roadAutoBridges !== false,
        existingBridges,
        seed: Date.now() % 100000,
      });
      const added = [...roads, ...bridges];
      if (!added.length) {
        showToast('Nenhum caminho terrestre disponível entre as cidades.', 'err');
        return;
      }
      await commands.applyLocal('obj.batchAdd', { objects: added });
      showToast(`${roads.length} estrada(s) e ${bridges.length} ponte(s) geradas!`);
    },
    bakePathToTerrain: async (obj) => {
      const st = store.get();
      if (!st.doc || !obj || obj.type !== 'path') return;
      const tl = st.doc.layers.find((l) => l.kind === 'terrain');
      if (!tl) {
        showToast('Nenhuma camada de terreno encontrada.', 'err');
        return;
      }
      const isRiver = obj.preset === 'river';
      const baked = isRiver
        ? bakeRiverToTerrainChunks(chunks, tl.id, obj)
        : bakeRoadToTerrainChunks(chunks, tl.id, obj, st.doc);
      if (!baked) {
        showToast('Caminho fora dos limites do terreno.', 'err');
        return;
      }
      await commands.applyLocal('obj.delete', { id: obj.id });
      if (undoTimeline.at(-1) === 'op') undoTimeline[undoTimeline.length - 1] = 'op+terrain';
      await flushDirtyTerrain();
      store.set({ selectedIds: new Set() });
      renderSidebar();
      requestDraw();
      showToast(isRiver ? 'Rio fundido à máscara do terreno!' : 'Estrada fundida ao terreno!');
    },
  });
}

function selectTool(toolId) {
  pendingPathPoints = [];
  store.set({ activeTool: toolId, cropRect: null });
  document.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('active', x.dataset.tool === toolId));
  sidebarTab = 'tools';
  document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x.dataset.tab === 'tools'));
  renderSidebar();
  requestDraw();
}

function renderUI() {
  const st = store.get();
  const root = document.getElementById('app');
  if (!st.user) {
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box" style="width:min(420px,92vw)">
          <div class="modal-head"><h3>🧭 Entrar no Cartógrafo 1.0</h3></div>
          <div class="modal-body">
            <div class="field"><label><span>Criar novo perfil</span></label><input type="text" id="reg-name" placeholder="Seu nome (ex.: Mestre)"></div>
            <div class="row"><button type="button" class="btn portal grow" id="reg-btn">Criar Perfil e Entrar</button></div>
            <div id="prof-list" style="display:flex;flex-direction:column;gap:6px"></div>
          </div>
        </div>
      </div>
    `;
    api.authMe().then((info) => {
      const pl = root.querySelector('#prof-list');
      if (info.profiles?.length) {
        pl.innerHTML = `<div class="section-title"><span>Perfis existentes</span></div>` + info.profiles.map((p) =>
          `<button type="button" class="btn" data-pid="${escAttr(p.id)}">Entrar como ${escHtml(p.name)}</button>`
        ).join('');
        pl.querySelectorAll('[data-pid]').forEach((b) => {
          b.onclick = async () => {
            const pass = info.requirePassword ? prompt('Senha do perfil:') : undefined;
            const res = await api.login({ profileId: b.dataset.pid, password: pass });
            setToken(res.token);
            await bootstrapAfterAuth(res.user);
          };
        });
      }
    });
    root.querySelector('#reg-btn').onclick = async () => {
      try {
        const name = root.querySelector('#reg-name').value.trim();
        const res = await api.register({ name, color: '#6cf0d2' });
        setToken(res.token);
        await bootstrapAfterAuth(res.user);
      } catch (err) { showToast(err.message, 'err'); }
    };
    return;
  }

  const tools = getToolsForMode(st.doc?.mode);
  root.innerHTML = `
    <header class="topbar">
      <div class="brand">🧭 Cartógrafo <small>1.0</small></div>
      <input class="map-title-input" id="map-name-inp" value="${escAttr(st.doc?.name || '')}" placeholder="Nome do mapa">
      <button type="button" class="btn primary" id="btn-new-atlas">✨ Novo Atlas</button>
      <button type="button" class="btn" id="btn-projects">📁 Projetos</button>
      <button type="button" class="btn" id="btn-history">🕒 Histórico</button>
      <div class="spacer"></div>
      <button type="button" class="btn" id="btn-undo" title="Desfazer (Ctrl+Z)">↶</button>
      <button type="button" class="btn" id="btn-redo" title="Refazer (Ctrl+Y)">↷</button>
      <button type="button" class="btn" id="btn-save" title="Salvar Checkpoint (Ctrl+S)">💾 Salvar</button>
      <button type="button" class="btn" id="btn-png">⬇ Exportar</button>
      <button type="button" class="btn portal" id="btn-omni">${st.embed ? '⚔ Exportar para o Omni' : '⚔ OmniVTT'}</button>
    </header>
    <div class="workspace">
      <aside class="toolbar">
        ${tools.map((t) => `<button type="button" class="tool-btn ${st.activeTool === t.id ? 'active' : ''}" data-tool="${escAttr(t.id)}" title="${escAttr(t.label)} (${t.key})">${t.icon}<span>${escHtml(t.label)}</span></button>`).join('')}
      </aside>
      <main class="viewport-wrap">
        <canvas id="map-canvas"></canvas>
        <div class="hud-pill">
          <span>${st.doc?.width || 0}×${st.doc?.height || 0}</span>
          <span>${st.doc?.mode === 'battlemap' ? 'Battlemap' : 'Atlas'}</span>
          <span id="hud-coords">0, 0</span>
          <span class="hud-zoom-group">
            <button type="button" id="zoom-out">−</button>
            <span id="hud-zoom-val">${Math.round(st.zoom * 100)}%</span>
            <button type="button" id="zoom-in">+</button>
            <button type="button" id="zoom-fit">Ajustar</button>
          </span>
        </div>
      </main>
      <aside class="sidebar">
        <div class="sidebar-tabs">
          <button type="button" class="sidebar-tab ${sidebarTab === 'tools' ? 'active' : ''}" data-tab="tools">Ferramenta</button>
          <button type="button" class="sidebar-tab ${sidebarTab === 'style' ? 'active' : ''}" data-tab="style">Estilo</button>
          <button type="button" class="sidebar-tab ${sidebarTab === 'layers' ? 'active' : ''}" data-tab="layers">Camadas</button>
          <button type="button" class="sidebar-tab ${sidebarTab === 'grid' ? 'active' : ''}" data-tab="grid">Grade</button>
        </div>
        <div class="sidebar-body" id="sidebar-body"></div>
      </aside>
    </div>
  `;

  root.querySelectorAll('[data-tool]').forEach((b) => {
    b.onclick = () => selectTool(b.dataset.tool);
  });
  root.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => {
      sidebarTab = b.dataset.tab;
      root.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x.dataset.tab === sidebarTab));
      renderSidebar();
    };
  });

  root.querySelector('#map-name-inp').onchange = (e) => commands.applyLocal('doc.meta', { name: e.target.value });
  root.querySelector('#btn-new-atlas').onclick = () => openNewMapModal({ initialTab: 'atlas', chunks, onOpenMap: openMap });
  root.querySelector('#btn-projects').onclick = () => openProjectsModal({ chunks, onOpenMap: openMap });
  root.querySelector('#btn-history').onclick = () => st.doc && openHistoryModal({
    mapId: st.doc.id,
    onRestored: async () => await openMap(store.get().doc.id),
  });
  root.querySelector('#btn-undo').onclick = () => performUndo();
  root.querySelector('#btn-redo').onclick = () => performRedo();
  root.querySelector('#btn-save').onclick = async () => {
    if (!st.doc) return;
    await flushDirtyTerrain();
    const res = await api.checkpoint(st.doc.id);
    showToast(`Checkpoint rev ${res.rev} salvo!`);
  };
  root.querySelector('#btn-png').onclick = () => st.doc && openExportModal({ doc: st.doc, renderer, referenceImg });
  root.querySelector('#btn-omni').onclick = () => st.doc && openOmnivttModal({
    doc: st.doc, renderer, referenceImg, embed: st.embed, bridge,
  });

  root.querySelector('#zoom-in').onclick = () => { store.set({ zoom: Math.min(4, store.get().zoom * 1.2) }); updateHudReadout(); requestDraw(); };
  root.querySelector('#zoom-out').onclick = () => { store.set({ zoom: Math.max(0.15, store.get().zoom * 0.82) }); updateHudReadout(); requestDraw(); };
  root.querySelector('#zoom-fit').onclick = () => { fitToViewport(store.get().doc); updateHudReadout(); requestDraw(); };

  bindCanvasEvents();
  renderSidebar();
  requestDraw();
}

async function finishPendingPathOrRegion() {
  const st = store.get();
  // Remove pontos consecutivos idênticos ou quase colados (<4px) típicos de duplo-clique
  const pts = [];
  for (const p of pendingPathPoints) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 4) {
      pts.push(clampPoint(p, st.doc));
    }
  }
  pendingPathPoints = [];
  if (!st.doc) return;

  if (st.activeTool === 'region' && pts.length >= 3) {
    await commands.applyLocal('obj.add', {
      object: {
        id: `reg_${Date.now()}`,
        type: 'polygon',
        layerId: st.activeLayerId,
        hidden: false,
        locked: false,
        points: pts,
        smooth: st.regionSmooth,
        fillColor: st.regionFillColor,
        fillPatternRef: st.regionHatch === 'none' ? null : st.regionHatch,
        fillOpacity: st.regionOpacity,
        strokeColor: st.regionStrokeColor,
        strokeWidth: st.regionStrokeWidth,
        dash: [],
        innerGlow: st.regionGlow,
      },
    });
  } else if (st.activeTool === 'path' && pts.length >= 2) {
    const preset = PATH_PRESETS.find((x) => x.id === st.pathPreset) || PATH_PRESETS[0];
    await commands.applyLocal('obj.add', {
      object: {
        id: `pth_${Date.now()}`,
        type: 'path',
        layerId: st.activeLayerId,
        hidden: false,
        locked: false,
        points: pts,
        smooth: st.pathSmooth,
        preset: st.pathPreset,
        width: st.pathWidth,
        taperStart: st.pathTaperStart,
        taperEnd: st.pathTaperEnd,
        strokeColor: st.pathColor,
        outlineColor: st.pathOutlineColor || null,
        outlineWidth: st.pathOutlineWidth || 0,
        dash: (st.pathPreset === 'road' || st.pathPreset === 'trail') && (st.roadTexture || 'dirt_track') !== 'classic_dash'
          ? []
          : (preset.dash || []),
        roadTexture: (st.pathPreset === 'road' || st.pathPreset === 'trail') ? (st.roadTexture || preset.roadTexture || 'dirt_track') : null,
        roadBlend: st.roadBlend ?? 0.7,
        riverStyle: st.pathPreset === 'river' ? (st.riverStyle || 'carved') : null,
        riverBankWidth: st.riverBankWidth ?? 0.55,
        deltaFlare: st.riverDeltaFlare !== false,
        opacity: 1,
      },
    });
  }
  requestDraw();
}

function bindCanvasEvents() {
  const c = getCanvas();
  if (!c) return;
  let spaceDown = false;

  window.onkeydown = async (e) => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (e.code === 'Space' && !typing) spaceDown = true;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); await performUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); await performRedo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      document.getElementById('btn-save')?.click();
      return;
    }
    if (typing) return;

    const st = store.get();
    if (e.key === 'Enter' && pendingPathPoints.length) { e.preventDefault(); await finishPendingPathOrRegion(); return; }
    if (e.key === 'Escape') {
      if (pendingPathPoints.length) { pendingPathPoints = []; requestDraw(); }
      if (st.activeTool === 'ruler' && st.rulerPoints?.length) { store.set({ rulerPoints: [] }); renderSidebar(); requestDraw(); }
      return;
    }

    if ((e.key === 'Delete' || e.key === 'Backspace') && st.selectedIds.size) {
      e.preventDefault();
      await commands.applyLocal('obj.batchDelete', { ids: [...st.selectedIds] });
      store.set({ selectedIds: new Set() });
      renderSidebar();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && st.selectedIds.size) {
      e.preventDefault();
      const clones = (st.doc?.objects || [])
        .filter((o) => st.selectedIds.has(o.id))
        .map((o) => ({
          ...structuredClone(o),
          id: `${o.type.slice(0, 3)}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          ...(o.x != null ? { x: Math.min(st.doc.width, o.x + 28), y: Math.min(st.doc.height, o.y + 28) } : {}),
          ...(o.points ? { points: o.points.map((p) => ({ ...p, x: Math.min(st.doc.width, p.x + 28), y: Math.min(st.doc.height, p.y + 28) })) } : {}),
          ...(o.pathPoints ? { pathPoints: o.pathPoints.map((p) => ({ ...p, x: Math.min(st.doc.width, p.x + 28), y: Math.min(st.doc.height, p.y + 28) })) } : {}),
        }));
      if (clones.length) {
        await commands.applyLocal('obj.batchAdd', { objects: clones });
        store.set({ selectedIds: new Set(clones.map((x) => x.id)) });
        renderSidebar();
      }
      return;
    }
    if (e.key === '[') {
      store.set({ brushSize: Math.max(14, st.brushSize - 12), symbolSize: Math.max(24, st.symbolSize - 8) });
      requestDraw();
      return;
    }
    if (e.key === ']') {
      store.set({ brushSize: Math.min(420, st.brushSize + 12), symbolSize: Math.min(260, st.symbolSize + 8) });
      requestDraw();
      return;
    }

    const tools = getToolsForMode(st.doc?.mode);
    const match = tools.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
    if (match && !e.ctrlKey && !e.altKey) selectTool(match.id);
  };
  window.onkeyup = (e) => { if (e.code === 'Space') spaceDown = false; };

  c.oncontextmenu = (e) => e.preventDefault();

  c.onwheel = (e) => {
    e.preventDefault();
    const st = store.get();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = Math.max(0.15, Math.min(4, st.zoom * factor));
    const rect = c.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const ratio = nextZoom / st.zoom;
    store.set({
      zoom: nextZoom,
      panX: mx - (mx - st.panX) * ratio,
      panY: my - (my - st.panY) * ratio,
    });
    updateHudReadout();
    requestDraw();
  };

  c.ondblclick = async () => {
    if (pendingPathPoints.length) await finishPendingPathOrRegion();
  };

  c.onpointerdown = async (e) => {
    const st = store.get();
    if (!st.doc) return;
    const pt = screenToMap(e.clientX, e.clientY);
    const clampedPt = clampPoint(pt, st.doc);
    const snapped = clampPoint(snapPoint(pt.x, pt.y, st.doc.grid), st.doc);

    c.setPointerCapture?.(e.pointerId);

    if (st.activeTool === 'pan' || spaceDown || e.button === 1) {
      dragState = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: st.panX, oy: st.panY };
      return;
    }

    if (st.activeTool === 'ruler') {
      if (e.button === 2) {
        store.set({ rulerPoints: [] });
        renderSidebar();
        requestDraw();
        return;
      }
      if (!isInsideMap(pt, st.doc)) { showToast('Clique dentro da área do mapa.'); return; }
      const nextPts = [...(st.rulerPoints || []), snapped];
      store.set({ rulerPoints: nextPts });
      renderSidebar();
      requestDraw();
      return;
    }

    if (st.activeTool === 'crop') {
      if (!isInsideMap(pt, st.doc)) { showToast('Arraste dentro da área do mapa.'); return; }
      dragState = { kind: 'crop', sx: clampedPt.x, sy: clampedPt.y, previewRect: { x: clampedPt.x, y: clampedPt.y, w: 0, h: 0 } };
      return;
    }

    if (st.activeTool === 'select') {
      if (st.selectedIds.size === 1) {
        const selId = [...st.selectedIds][0];
        const selObj = (st.doc.objects || []).find((o) => o.id === selId);
        const h = selObj && hitHandle(pt, selObj, st.zoom);
        if (h) {
          const ptsKey = selObj.type === 'text' ? 'pathPoints' : 'points';
          const curPts = selObj[ptsKey] || [];
          const minVerts = selObj.type === 'polygon' ? 3 : 2;
          if (h.type === 'vertex' && e.button === 2 && curPts.length > minVerts) {
            const nextPts = curPts.filter((_, idx) => idx !== h.index);
            const after = { [ptsKey]: nextPts };
            const before = { [ptsKey]: structuredClone(curPts) };
            if (ptsKey === 'pathPoints') {
              before.x = selObj.x;
              before.y = selObj.y;
              after.x = Math.round(nextPts.reduce((s, p) => s + p.x, 0) / nextPts.length);
              after.y = Math.round(nextPts.reduce((s, p) => s + p.y, 0) / nextPts.length);
            }
            await commands.applyLocal('obj.patch', { id: selObj.id, before, after });
            return;
          }
          if (h.type === 'vertex') {
            dragState = { kind: 'vertex', obj: selObj, ptsKey, index: h.index, origPoints: structuredClone(curPts) };
            return;
          }
          if (h.type === 'midpoint') {
            const orig = structuredClone(curPts);
            selObj[ptsKey].splice(h.index, 0, { x: h.x, y: h.y });
            dragState = { kind: 'vertex', obj: selObj, ptsKey, index: h.index, origPoints: orig };
            requestDraw();
            return;
          }
          if (h.type === 'rotate') {
            dragState = { kind: 'rotate', obj: selObj, origRot: selObj.rotation || 0 };
            return;
          }
          if (h.type === 'scale') {
            const baseDist = Math.max(12, Math.hypot(pt.x - selObj.x, pt.y - selObj.y));
            dragState = {
              kind: 'scale',
              obj: selObj,
              baseDist,
              origW: selObj.width || 80,
              origH: selObj.height || 80,
              origSize: selObj.size || 24,
            };
            return;
          }
        }
      }

      const hit = renderer.hitTest(pt);
      if (hit) {
        const sel = e.shiftKey ? new Set(st.selectedIds) : new Set([hit.id]);
        if (e.shiftKey && st.selectedIds.has(hit.id)) sel.delete(hit.id);
        store.set({ selectedIds: sel });
        dragState = {
          kind: 'move',
          obj: hit,
          sx: pt.x,
          sy: pt.y,
          ox: hit.x,
          oy: hit.y,
          origPoints: hit.points ? structuredClone(hit.points) : null,
          origPathPoints: hit.pathPoints ? structuredClone(hit.pathPoints) : null,
        };
        renderSidebar();
      } else {
        store.set({ selectedIds: new Set() });
        dragState = { kind: 'box', sx: clampedPt.x, sy: clampedPt.y, previewRect: { x: clampedPt.x, y: clampedPt.y, w: 0, h: 0 } };
        renderSidebar();
      }
      requestDraw();
      return;
    }

    if (st.activeTool === 'mask' || st.activeTool === 'paint') {
      const tl = st.doc.layers.find((l) => l.kind === 'terrain');
      if (!tl) return;
      const mode = st.activeTool === 'mask' ? st.maskOp : st.paintTarget;
      const stroke = {
        id: `st_${Date.now()}`,
        seed: Date.now() >>> 0,
        mode: mode === 'erode' ? 'erode' : mode === 'river_carve' ? 'water' : mode,
        brushShape: mode === 'river_carve' ? 'river_carve' : st.maskShape,
        erosionBias: st.erosionBias ?? 0,
        textureId: st.paintTextureId,
        terrain: st.paintTextureId,
        textureScale: st.textureScale,
        blendMode: st.textureBlend,
        size: st.brushSize,
        opacity: st.brushOpacity,
        softness: st.brushSoftness,
        roughness: st.brushRoughness,
        points: [clampedPt],
      };
      chunks.beginUndoCapture(tl.id, mode === 'water_paint' ? ['water'] : mode === 'paint' ? ['paint'] : ['mask']);
      chunks.applyStroke(tl.id, stroke);
      dragState = { kind: 'terrain', layerId: tl.id, stroke };
      requestDraw();
      return;
    }

    if (st.activeTool === 'symbols') {
      if (!isInsideMap(pt, st.doc)) { showToast('Carimbos só podem ser colocados dentro do mapa.'); return; }
      const tl = st.doc.layers.find((l) => l.kind === 'terrain');
      const def = images.getAssetDef(st.activePackId, st.activeAssetId);
      const isWaterObj = def?.groundKind === 'water';
      const accept = (x, y) => canPlaceOnTerrain(st.doc, chunks, tl?.id, x, y, {
        landOnly: !isWaterObj && st.scatterLandOnly,
        waterOnly: isWaterObj && st.scatterWaterOnly,
        protectRivers: !isWaterObj && st.protectRivers,
      });

      if (st.symbolStampMode === 'path') {
        dragState = { kind: 'stamp-path', points: [clampedPt], accept, def };
        requestDraw();
        return;
      }

      if (st.symbolStampMode === 'scatter') {
        const sp = images.getSpriteSync(st.activePackId, st.activeAssetId);
        const existingPts = (st.doc.objects || []).filter((o) => o.type === 'symbol').map((o) => ({ x: o.x, y: o.y }));
        const firstBatch = scatterAt(clampedPt, {
          packId: st.activePackId,
          assetId: st.activeAssetId,
          size: st.symbolSize,
          radius: 95,
          count: st.scatterDensity,
          minSpacing: st.scatterSpacing,
          layerId: st.activeLayerId,
          groupId: null,
          width: st.doc.width,
          height: st.doc.height,
          spRect: sp?.rect || null,
          tint: st.symbolTintStrength > 0 ? st.symbolTint : null,
          tintStrength: st.symbolTintStrength,
          groundBlend: st.symbolGroundBlend,
          contactShadow: st.symbolContactShadow,
          baseFeather: st.symbolBaseFeather,
          shadow: { on: st.symbolShadow, blur: 6, offsetX: 2, offsetY: 4, color: 'rgba(28,20,12,0.34)' },
          existingPoints: existingPts,
        }, accept);
        for (const o of firstBatch) {
          o.hue = st.symbolHue ?? 0;
          o.saturation = st.symbolSat ?? 1;
          o.brightness = st.symbolBri ?? 1;
          o.contrast = st.symbolCon ?? 1;
          o.harmonize = st.symbolHarmonize ?? 0.45;
          st.doc.objects.push(o);
          existingPts.push({ x: o.x, y: o.y });
        }
        dragState = { kind: 'scatter-brush', lastX: clampedPt.x, lastY: clampedPt.y, accept, placed: [...firstBatch], existingPts, def, spRect: sp?.rect || null };
        renderer.setDocument(st.doc);
        requestDraw();
      } else {
        if (!accept(snapped.x, snapped.y)) {
          showToast('Posição bloqueada por "Só em Terra" ou "Proteger Rios".', 'err');
          return;
        }
        const sp = images.getSpriteSync(st.activePackId, st.activeAssetId);
        const dim = computeSymbolSize(st.activeAssetId, st.symbolSize, sp?.rect || null);
        const w = dim.width;
        const h = dim.height;
        let appliedGround = false;
        if (st.autoGround && tl && shouldPaintAutoGround(st.activeAssetId, def)) {
          chunks.beginUndoCapture(tl.id, ['paint']);
          applyAutoGroundFootprint(chunks, tl.id, snapped.x, snapped.y, w, def.groundKind, st.activeAssetId);
          chunks.commitUndoCapture();
          await flushDirtyTerrain();
          appliedGround = true;
        }
        await commands.applyLocal('obj.add', {
          object: {
            id: `sym_${Date.now()}`,
            type: 'symbol',
            layerId: st.activeLayerId,
            hidden: false,
            locked: false,
            packId: st.activePackId,
            assetId: st.activeAssetId,
            x: snapped.x,
            y: snapped.y,
            width: w,
            height: h,
            rotation: st.symbolRotation,
            flipX: st.symbolFlipX,
            flipY: false,
            opacity: 1,
            ...(st.symbolTintStrength > 0 ? { tint: st.symbolTint } : {}),
            tintStrength: st.symbolTintStrength,
            groundBlend: st.symbolGroundBlend,
            contactShadow: st.symbolContactShadow,
            baseFeather: st.symbolBaseFeather,
            hue: st.symbolHue ?? 0,
            saturation: st.symbolSat ?? 1,
            brightness: st.symbolBri ?? 1,
            contrast: st.symbolCon ?? 1,
            harmonize: st.symbolHarmonize ?? 0.45,
            blendMode: 'source-over',
            shadow: { on: st.symbolShadow, blur: 6, offsetX: 2, offsetY: 4, color: 'rgba(28,20,12,0.34)' },
          },
        });
        if (appliedGround && undoTimeline.at(-1) === 'op') undoTimeline[undoTimeline.length - 1] = 'op+terrain';
      }
      return;
    }

    if (st.activeTool === 'text') {
      if (!isInsideMap(pt, st.doc)) { showToast('Posicione textos dentro da área do mapa.'); return; }
      if (st.textMode === 'spline') {
        dragState = { kind: 'text-spline', points: [clampedPt] };
        requestDraw();
        return;
      }
      const label = (st.textDraft || '').trim() || 'Nova Região';
      const obj = {
        id: `txt_${Date.now()}`,
        type: 'text',
        layerId: st.activeLayerId,
        hidden: false,
        locked: false,
        text: label,
        x: snapped.x,
        y: snapped.y,
        fontFamily: st.textFont,
        fontWeight: st.textWeight,
        italic: st.textItalic,
        size: st.textSize,
        color: st.textColor,
        outlineColor: st.textOutlineColor,
        outlineWidth: st.textOutlineWidth,
        shadow: { on: st.textShadow, blur: 5, offsetX: 1, offsetY: 2, color: 'rgba(30,20,10,0.35)' },
        letterSpacing: st.textSpacing,
        lineHeight: 1.2,
        align: 'center',
        rotation: 0,
        curveRadius: st.textCurve,
        bannerStyle: st.textBanner,
      };
      await commands.applyLocal('obj.add', { object: obj });
      store.set({ selectedIds: new Set([obj.id]) });
      return;
    }

    if (st.activeTool === 'pin') {
      if (!isInsideMap(pt, st.doc)) { showToast('Posicione pins dentro da área do mapa.'); return; }
      const obj = {
        id: `pin_${Date.now()}`,
        type: 'pin',
        layerId: st.activeLayerId,
        hidden: false,
        locked: false,
        x: snapped.x,
        y: snapped.y,
        icon: st.pinIcon,
        color: st.pinColor,
        title: st.pinTitle,
        notes: st.pinNotes,
        exportInPng: st.pinExport,
      };
      await commands.applyLocal('obj.add', { object: obj });
      store.set({ selectedIds: new Set([obj.id]) });
      return;
    }

    if (st.activeTool === 'path') {
      if (st.pathMode === 'click') {
        if (e.detail >= 2) return;
        if (!isInsideMap(pt, st.doc)) { showToast('Clique dentro do mapa.'); return; }
        pendingPathPoints.push({ x: clampedPt.x, y: clampedPt.y });
        requestDraw();
      } else {
        if (!isInsideMap(pt, st.doc)) { showToast('Trace caminhos dentro do mapa.'); return; }
        dragState = { kind: 'path-freehand', points: [clampedPt] };
      }
      return;
    }

    if (st.activeTool === 'region') {
      if (e.detail >= 2) return;
      if (!isInsideMap(pt, st.doc)) { showToast('Clique dentro do mapa.'); return; }
      pendingPathPoints.push({ x: clampedPt.x, y: clampedPt.y });
      requestDraw();
      return;
    }

    if (st.activeTool === 'wall') {
      if (!isInsideMap(pt, st.doc)) { showToast('Desenhe paredes dentro do mapa.'); return; }
      if (st.wallKind === 'door' || st.wallKind === 'secret' || st.wallKind === 'window') {
        const near = (st.doc.walls || []).find((w) => {
          const dx = w.x2 - w.x1, dy = w.y2 - w.y1, len2 = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((pt.x - w.x1) * dx + (pt.y - w.y1) * dy) / len2));
          return Math.hypot(pt.x - (w.x1 + dx * t), pt.y - (w.y1 + dy * t)) < 18;
        });
        if (near) {
          const split = splitWallWithOpening(near, snapped, st.doc.grid?.cellPx || 70, st.wallKind);
          if (split) {
            await commands.applyLocal('wall.delete', { id: near.id });
            await commands.applyLocal('wall.add', { wall: split.left });
            await commands.applyLocal('wall.add', { wall: split.opening });
            await commands.applyLocal('wall.add', { wall: split.right });
            return;
          }
        }
      }
      dragState = { kind: 'wall', x1: snapped.x, y1: snapped.y, previewLine: { x1: snapped.x, y1: snapped.y, x2: snapped.x, y2: snapped.y } };
      return;
    }

    if (st.activeTool === 'room') {
      if (!isInsideMap(pt, st.doc)) { showToast('Crie salas dentro do mapa.'); return; }
      dragState = { kind: 'room', sx: snapped.x, sy: snapped.y, previewRect: { x: snapped.x, y: snapped.y, w: 0, h: 0 } };
      return;
    }

    if (st.activeTool === 'light') {
      if (!isInsideMap(pt, st.doc)) { showToast('Posicione luzes dentro do mapa.'); return; }
      const ll = st.doc.layers.find((l) => l.kind === 'lighting') || st.doc.layers[0];
      await commands.applyLocal('light.add', {
        light: {
          id: `lt_${Date.now()}`, layerId: ll.id, x: snapped.x, y: snapped.y,
          radius: 320, color: '#ffb454', intensity: 0.85, falloff: 0.7, angle: 0, cone: 360, castShadows: true,
        },
      });
    }
  };

  c.onpointermove = (e) => {
    const st = store.get();
    if (!st.doc) return;
    const pt = screenToMap(e.clientX, e.clientY);
    const clampedPt = clampPoint(pt, st.doc);
    hoverPt = pt;
    updateHudReadout();

    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ t: 'cursor', x: clampedPt.x, y: clampedPt.y, tool: st.activeTool, selection: [...st.selectedIds] }));
    }
    if (!dragState) {
      if (['mask', 'paint', 'symbols', 'ruler'].includes(st.activeTool) || pendingPathPoints.length) requestDraw();
      return;
    }

    if (dragState.kind === 'pan') {
      store.set({ panX: dragState.ox + (e.clientX - dragState.sx), panY: dragState.oy + (e.clientY - dragState.sy) });
    } else if (dragState.kind === 'terrain') {
      const prev = dragState.stroke.points.at(-1);
      dragState.stroke.points.push(clampedPt);
      chunks.applyStroke(dragState.layerId, { ...dragState.stroke, points: [prev, clampedPt] });
    } else if (dragState.kind === 'stamp-path' || dragState.kind === 'text-spline') {
      const prev = dragState.points.at(-1);
      if (Math.hypot(clampedPt.x - prev.x, clampedPt.y - prev.y) > 10) dragState.points.push(clampedPt);
    } else if (dragState.kind === 'scatter-brush') {
      if (Math.hypot(clampedPt.x - dragState.lastX, clampedPt.y - dragState.lastY) >= 42) {
        dragState.lastX = clampedPt.x;
        dragState.lastY = clampedPt.y;
        const more = scatterAt(clampedPt, {
          packId: st.activePackId,
          assetId: st.activeAssetId,
          size: st.symbolSize,
          radius: 95,
          count: Math.max(1, Math.round(st.scatterDensity * 0.7)),
          minSpacing: st.scatterSpacing,
          layerId: st.activeLayerId,
          groupId: null,
          width: st.doc.width,
          height: st.doc.height,
          spRect: dragState.spRect || null,
          tint: st.symbolTintStrength > 0 ? st.symbolTint : null,
          tintStrength: st.symbolTintStrength,
          shadow: { on: st.symbolShadow, blur: 6, offsetX: 2, offsetY: 4, color: 'rgba(28,20,12,0.34)' },
          existingPoints: dragState.existingPts,
        }, dragState.accept);
        for (const o of more) {
          o.groundBlend = st.symbolGroundBlend;
          o.contactShadow = st.symbolContactShadow;
          o.baseFeather = st.symbolBaseFeather;
          o.hue = st.symbolHue ?? 0;
          o.saturation = st.symbolSat ?? 1;
          o.brightness = st.symbolBri ?? 1;
          o.contrast = st.symbolCon ?? 1;
          o.harmonize = st.symbolHarmonize ?? 0.45;
          st.doc.objects.push(o);
          dragState.placed.push(o);
          dragState.existingPts.push({ x: o.x, y: o.y });
        }
        renderer.setDocument(st.doc);
      }
    } else if (dragState.kind === 'box' || dragState.kind === 'crop') {
      dragState.previewRect = {
        x: Math.min(dragState.sx, clampedPt.x), y: Math.min(dragState.sy, clampedPt.y),
        w: Math.abs(clampedPt.x - dragState.sx), h: Math.abs(clampedPt.y - dragState.sy),
      };
    } else if (dragState.kind === 'move') {
      const dx = pt.x - dragState.sx;
      const dy = pt.y - dragState.sy;
      if (dragState.origPoints) {
        dragState.obj.points = dragState.origPoints.map((p) => clampPoint({ x: p.x + dx, y: p.y + dy }, st.doc));
      } else if (dragState.origPathPoints) {
        dragState.obj.pathPoints = dragState.origPathPoints.map((p) => clampPoint({ x: p.x + dx, y: p.y + dy }, st.doc));
        if (dragState.obj.x != null) {
          const clamped = clampPoint({ x: dragState.ox + dx, y: dragState.oy + dy }, st.doc);
          dragState.obj.x = clamped.x;
          dragState.obj.y = clamped.y;
        }
      } else if (dragState.obj.x != null) {
        const clamped = clampPoint({ x: dragState.ox + dx, y: dragState.oy + dy }, st.doc);
        dragState.obj.x = clamped.x;
        dragState.obj.y = clamped.y;
      }
    } else if (dragState.kind === 'vertex') {
      const field = dragState.ptsKey || 'points';
      dragState.obj[field][dragState.index].x = clampedPt.x;
      dragState.obj[field][dragState.index].y = clampedPt.y;
    } else if (dragState.kind === 'rotate') {
      const ang = (Math.atan2(pt.y - dragState.obj.y, pt.x - dragState.obj.x) * 180) / Math.PI + 90;
      dragState.obj.rotation = Math.round(ang);
    } else if (dragState.kind === 'scale') {
      const curDist = Math.max(10, Math.hypot(pt.x - dragState.obj.x, pt.y - dragState.obj.y));
      const f = Math.max(0.2, Math.min(5, curDist / dragState.baseDist));
      if (dragState.obj.type === 'text') {
        dragState.obj.size = Math.round(dragState.origSize * f);
      } else {
        dragState.obj.width = Math.round(dragState.origW * f);
        dragState.obj.height = Math.round(dragState.origH * f);
      }
    } else if (dragState.kind === 'wall') {
      const sn = clampPoint(snapPoint(pt.x, pt.y, st.doc.grid), st.doc);
      dragState.previewLine = { x1: dragState.x1, y1: dragState.y1, x2: sn.x, y2: sn.y };
    } else if (dragState.kind === 'room') {
      const sn = clampPoint(snapPoint(pt.x, pt.y, st.doc.grid), st.doc);
      dragState.previewRect = {
        x: Math.min(dragState.sx, sn.x), y: Math.min(dragState.sy, sn.y),
        w: Math.abs(sn.x - dragState.sx), h: Math.abs(sn.y - dragState.sy),
      };
    } else if (dragState.kind === 'path-freehand') {
      const prev = dragState.points.at(-1);
      if (Math.hypot(clampedPt.x - prev.x, clampedPt.y - prev.y) > 14) dragState.points.push(clampedPt);
    }
    requestDraw();
  };

  const endDrag = async (e) => {
    try { if (e?.pointerId != null) c.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    if (!dragState) return;
    const d = dragState;
    dragState = null;
    const st = store.get();

    if (d.kind === 'terrain') {
      chunks.commitUndoCapture();
      undoTimeline.push('terrain');
      redoTimeline.length = 0;
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'op', opId: d.stroke.id, baseRev: commands.rev, kind: 'terrain.stroke', payload: d.stroke }));
      await flushDirtyTerrain();
    } else if (d.kind === 'scatter-brush') {
      const added = d.placed;
      if (added.length) {
        const idSet = new Set(added.map((x) => x.id));
        st.doc.objects = st.doc.objects.filter((o) => !idSet.has(o.id));
        const tl = st.doc.layers.find((l) => l.kind === 'terrain');
        let appliedGround = false;
        if (st.autoGround && tl && shouldPaintAutoGround(st.activeAssetId, d.def)) {
          chunks.beginUndoCapture(tl.id, ['paint']);
          for (const o of added) applyAutoGroundFootprint(chunks, tl.id, o.x, o.y, o.width, d.def.groundKind, o.assetId);
          chunks.commitUndoCapture();
          await flushDirtyTerrain();
          appliedGround = true;
        }
        await commands.applyLocal('obj.batchAdd', { objects: added });
        if (appliedGround && undoTimeline.at(-1) === 'op') undoTimeline[undoTimeline.length - 1] = 'op+terrain';
      }
    } else if (d.kind === 'stamp-path' && d.points.length >= 2) {
      const sp = images.getSpriteSync(st.activePackId, st.activeAssetId);
      const items = sampleStampsAlongPath(d.points, {
        packId: st.activePackId,
        assetId: st.activeAssetId,
        size: st.symbolSize,
        spacing: st.stampPathSpacing,
        alignToPath: st.stampPathAlign,
        baseRotation: st.symbolRotation,
        jitter: st.stampPathJitter,
        spRect: sp?.rect || null,
        tint: st.symbolTintStrength > 0 ? st.symbolTint : null,
        tintStrength: st.symbolTintStrength,
        groundBlend: st.symbolGroundBlend,
        contactShadow: st.symbolContactShadow,
        baseFeather: st.symbolBaseFeather,
        shadow: { on: st.symbolShadow, blur: 6, offsetX: 2, offsetY: 4, color: 'rgba(28,20,12,0.34)' },
        layerId: st.activeLayerId,
        width: st.doc.width,
        height: st.doc.height,
      }, d.accept);
      if (items.length) {
        const tl = st.doc.layers.find((l) => l.kind === 'terrain');
        for (const o of items) {
          o.hue = st.symbolHue ?? 0;
          o.saturation = st.symbolSat ?? 1;
          o.brightness = st.symbolBri ?? 1;
          o.contrast = st.symbolCon ?? 1;
          o.harmonize = st.symbolHarmonize ?? 0.45;
        }
        let appliedGround = false;
        if (st.autoGround && tl && shouldPaintAutoGround(st.activeAssetId, d.def)) {
          chunks.beginUndoCapture(tl.id, ['paint']);
          for (const o of items) applyAutoGroundFootprint(chunks, tl.id, o.x, o.y, o.width, d.def.groundKind, o.assetId);
          chunks.commitUndoCapture();
          await flushDirtyTerrain();
          appliedGround = true;
        }
        await commands.applyLocal('obj.batchAdd', { objects: items });
        if (appliedGround && undoTimeline.at(-1) === 'op') undoTimeline[undoTimeline.length - 1] = 'op+terrain';
      }
    } else if (d.kind === 'text-spline' && d.points.length >= 2) {
      const raw = d.points;
      const count = Math.min(6, Math.max(3, raw.length));
      const ctrl = [];
      for (let i = 0; i < count; i++) {
        const idx = Math.round((i / (count - 1)) * (raw.length - 1));
        ctrl.push({ x: Math.round(raw[idx].x * 10) / 10, y: Math.round(raw[idx].y * 10) / 10 });
      }
      const cx = Math.round(ctrl.reduce((s, p) => s + p.x, 0) / ctrl.length);
      const cy = Math.round(ctrl.reduce((s, p) => s + p.y, 0) / ctrl.length);
      const label = (st.textDraft || '').trim() || 'Rio / Região';
      const obj = {
        id: `txt_${Date.now()}`,
        type: 'text',
        layerId: st.activeLayerId,
        hidden: false,
        locked: false,
        text: label,
        x: cx,
        y: cy,
        fontFamily: st.textFont,
        fontWeight: st.textWeight,
        italic: st.textItalic,
        size: st.textSize,
        color: st.textColor,
        outlineColor: st.textOutlineColor,
        outlineWidth: st.textOutlineWidth,
        shadow: { on: st.textShadow, blur: 5, offsetX: 1, offsetY: 2, color: 'rgba(30,20,10,0.35)' },
        letterSpacing: st.textSpacing,
        lineHeight: 1.2,
        align: 'center',
        rotation: 0,
        curveRadius: 0,
        bannerStyle: 'none',
        pathPoints: ctrl,
      };
      await commands.applyLocal('obj.add', { object: obj });
      store.set({ selectedIds: new Set([obj.id]) });
    } else if (d.kind === 'crop' && d.previewRect.w >= 48 && d.previewRect.h >= 48) {
      openCropRegionModal({
        doc: st.doc,
        cropRect: d.previewRect,
        chunks,
        onOpenMap: openMap,
      });
    } else if (d.kind === 'box' && d.previewRect.w > 6) {
      const hits = renderer.queryBox(d.previewRect);
      store.set({ selectedIds: new Set(hits.map((h) => h.id)) });
      renderSidebar();
    } else if (d.kind === 'move') {
      if (d.origPoints) {
        await commands.applyLocal('obj.patch', { id: d.obj.id, before: { points: d.origPoints }, after: { points: structuredClone(d.obj.points) } });
      } else if (d.origPathPoints) {
        await commands.applyLocal('obj.patch', {
          id: d.obj.id,
          before: { x: d.ox, y: d.oy, pathPoints: d.origPathPoints },
          after: { x: d.obj.x, y: d.obj.y, pathPoints: structuredClone(d.obj.pathPoints) },
        });
      } else if (d.obj.x != null) {
        await commands.applyLocal('obj.patch', { id: d.obj.id, before: { x: d.ox, y: d.oy }, after: { x: d.obj.x, y: d.obj.y } });
      }
    } else if (d.kind === 'vertex') {
      const field = d.ptsKey || 'points';
      const nextPts = structuredClone(d.obj[field]);
      const before = { [field]: d.origPoints };
      const after = { [field]: nextPts };
      if (field === 'pathPoints' && nextPts.length) {
        before.x = d.obj.x;
        before.y = d.obj.y;
        d.obj.x = Math.round(nextPts.reduce((s, p) => s + p.x, 0) / nextPts.length);
        d.obj.y = Math.round(nextPts.reduce((s, p) => s + p.y, 0) / nextPts.length);
        after.x = d.obj.x;
        after.y = d.obj.y;
      }
      await commands.applyLocal('obj.patch', { id: d.obj.id, before, after });
    } else if (d.kind === 'rotate') {
      await commands.applyLocal('obj.patch', { id: d.obj.id, before: { rotation: d.origRot }, after: { rotation: d.obj.rotation } });
      renderSidebar();
    } else if (d.kind === 'scale') {
      if (d.obj.type === 'text') {
        await commands.applyLocal('obj.patch', { id: d.obj.id, before: { size: d.origSize }, after: { size: d.obj.size } });
      } else {
        await commands.applyLocal('obj.patch', { id: d.obj.id, before: { width: d.origW, height: d.origH }, after: { width: d.obj.width, height: d.obj.height } });
      }
      renderSidebar();
    } else if (d.kind === 'wall') {
      const l = d.previewLine;
      if (Math.hypot(l.x2 - l.x1, l.y2 - l.y1) >= 8) {
        const wl = st.doc.layers.find((x) => x.kind === 'walls') || st.doc.layers[0];
        await commands.applyLocal('wall.add', { wall: makeWallSegment({ ...l, k: st.wallKind, style: st.wallStyle, layerId: wl.id }) });
      }
    } else if (d.kind === 'room' && d.previewRect.w >= 30 && d.previewRect.h >= 30) {
      const wl = st.doc.layers.find((x) => x.kind === 'walls') || st.doc.layers[0];
      const ol = st.doc.layers.find((x) => x.kind === 'objects') || st.doc.layers[0];
      const { floor, walls } = makeRoomFloorAndWalls({ ...d.previewRect, objectLayerId: ol.id, wallLayerId: wl.id, wallStyle: st.wallStyle });
      await commands.applyLocal('obj.add', { object: floor });
      for (const w of walls) await commands.applyLocal('wall.add', { wall: w });
    } else if (d.kind === 'path-freehand' && d.points.length >= 2) {
      const preset = PATH_PRESETS.find((x) => x.id === st.pathPreset) || PATH_PRESETS[0];
      await commands.applyLocal('obj.add', {
        object: {
          id: `pth_${Date.now()}`,
          type: 'path',
          layerId: st.activeLayerId,
          hidden: false,
          locked: false,
          points: d.points,
          smooth: st.pathSmooth,
          preset: st.pathPreset,
          width: st.pathWidth,
          taperStart: st.pathTaperStart,
          taperEnd: st.pathTaperEnd,
          strokeColor: st.pathColor,
          outlineColor: st.pathOutlineColor || null,
          outlineWidth: st.pathOutlineWidth || 0,
          dash: (st.pathPreset === 'road' || st.pathPreset === 'trail') && (st.roadTexture || 'dirt_track') !== 'classic_dash'
            ? []
            : (preset.dash || []),
          roadTexture: (st.pathPreset === 'road' || st.pathPreset === 'trail') ? (st.roadTexture || preset.roadTexture || 'dirt_track') : null,
          roadBlend: st.roadBlend ?? 0.7,
          riverStyle: st.pathPreset === 'river' ? (st.riverStyle || 'carved') : null,
          riverBankWidth: st.riverBankWidth ?? 0.55,
          deltaFlare: st.riverDeltaFlare !== false,
          opacity: 1,
        },
      });
    }
    requestDraw();
  };

  c.onpointerup = endDrag;
  c.onpointercancel = endDrag;
}

async function bootstrapAfterAuth(user) {
  store.set({ user });
  const { packs } = await api.listPacks();
  images.setPacks(packs);
  store.set({ packs });

  const { maps } = await api.listMaps();
  const lastId = (() => { try { return localStorage.getItem('cartografo.lastMapId'); } catch { return null; } })();
  if (lastId && maps.some((m) => m.id === lastId)) {
    await openMap(lastId);
  } else if (maps.length) {
    await openMap(maps[0].id);
  } else {
    const res = await api.createMap({ template: 'eldara' });
    await openMap(res.meta.id);
  }
}

(async function boot() {
  try {
    const info = await api.authMe();
    if (info.user) await bootstrapAfterAuth(info.user);
    else renderUI();
  } catch {
    renderUI();
  }
})();
