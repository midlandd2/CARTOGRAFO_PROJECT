import { api, setToken } from './api.js';
import { detectEmbedConfig, createOmniBridge } from './bridge.js';
import { createEditorStore } from './state/store.js';
import { CommandManager, applyOpLocally } from './state/commands.js';
import { consolidateLegacyTerrain } from './state/v1-import.js';
import { TerrainChunkStore, TERRAIN_PALETTE } from './engine/terrain-chunks.js';
import { MapRenderer, PackImageCache } from './engine/renderer.js';
import { snapPoint } from './engine/grid-frame.js';
import { scatterAt } from './tools/scatter.js';
import { makeWallSegment, makeRoomFloorAndWalls, splitWallWithOpening } from './tools/wall-tool.js';
import { openOmnivttModal } from './ui/omnivtt-modal.js';
import { openProjectsModal } from './ui/projects-modal.js';
import { openHistoryModal } from './ui/history-modal.js';
import { showToast } from './ui/toast.js';

const { embed, theme } = detectEmbedConfig(location.search);
document.body.className = `theme-${theme}`;

const bridge = createOmniBridge(window);
if (embed) bridge.sendReady();

const store = createEditorStore({ embed, theme });
const chunks = new TerrainChunkStore();
const images = new PackImageCache();
const renderer = new MapRenderer(chunks, images);
const commands = new CommandManager({
  api,
  onDocChange(doc) {
    store.set({ doc });
    renderer.setDocument(doc);
    requestDraw();
  },
  onNotice(msg) { showToast(msg); },
});

let ws = null;
let referenceImg = null;
let rafPending = false;
let sidebarTab = 'tools';
let dragState = null;

const TOOLS = [
  { id: 'select', icon: '➤', label: 'Sel' },
  { id: 'terrain', icon: '⛰', label: 'Terra' },
  { id: 'symbols', icon: '🌲', label: 'Símb' },
  { id: 'path', icon: '〰', label: 'Cam' },
  { id: 'text', icon: 'T', label: 'Texto' },
  { id: 'wall', icon: '🧱', label: 'Par' },
  { id: 'room', icon: '▢', label: 'Sala' },
  { id: 'light', icon: '💡', label: 'Luz' },
  { id: 'pan', icon: '✋', label: 'Vista' },
];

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
  const z = Math.min((r.width - 48) / doc.width, (r.height - 48) / doc.height, 1);
  store.set({
    zoom: Math.max(0.2, z),
    panX: Math.round((r.width - doc.width * z) / 2),
    panY: Math.round((r.height - doc.height * z) / 2),
  });
}

function drawCanvas() {
  const c = getCanvas();
  const st = store.get();
  if (!c || !st.doc) return;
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
  renderer.render(ctx, st.doc, {
    selectedIds: st.selectedIds,
    showGrid: st.doc.grid?.type !== 'none',
    showLighting: true,
    showHiddenWallsOverlay: st.doc.mode === 'battlemap' || st.activeTool === 'wall' || st.activeTool === 'room',
    cursors: st.cursors,
    referenceImg,
  });

  if (dragState?.previewRect) {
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
  }
  ctx.restore();
}

async function openMap(mapId) {
  try {
    const data = await api.getMap(mapId);
    try { localStorage.setItem('cartografo.lastMapId', mapId); } catch { /* ignore */ }
    chunks.clear();
    chunks.resize(data.document.width, data.document.height);

    // Baixa chunks existentes
    for (const ch of data.chunks || []) {
      if (ch.maskHash) {
        const b = await api.getChunk(mapId, ch.layerId, ch.cx, ch.cy, 'mask');
        await chunks.loadChunkImage(ch.layerId, ch.cx, ch.cy, 'mask', b);
      }
      if (ch.paintHash) {
        const b = await api.getChunk(mapId, ch.layerId, ch.cx, ch.cy, 'paint');
        await chunks.loadChunkImage(ch.layerId, ch.cx, ch.cy, 'paint', b);
      }
    }

    // Consolida terreno v1 na primeira abertura, se houver
    if (data.document.legacyTerrain) {
      await consolidateLegacyTerrain(data.document, chunks, api);
      await api.postOp(mapId, { opId: `leg-${Date.now()}`, baseRev: data.meta.revision, kind: 'terrain.clearLegacy', payload: {} });
      delete data.document.legacyTerrain;
    }

    const objLayer = data.document.layers.find((l) => l.kind === 'objects') || data.document.layers[0];
    store.set({
      meta: data.meta,
      canEdit: data.canEdit,
      isOwner: data.isOwner,
      activeLayerId: objLayer?.id || 'main',
      selectedIds: new Set(),
      activePackId: data.document.mode === 'battlemap' ? 'core-battlemap' : 'core-atlas',
      activeAssetId: data.document.mode === 'battlemap' ? 'table-round' : 'mountain',
    });
    commands.load(data.document, data.meta.revision);
    fitToViewport(data.document);
    connectWs(mapId);
    renderUI();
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

function renderSidebar() {
  const body = document.getElementById('sidebar-body');
  const st = store.get();
  if (!body || !st.doc) return;

  if (sidebarTab === 'layers') {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title">
          <span>Camadas (${st.doc.layers.length}/50)</span>
          <button class="btn sm portal" id="add-layer-btn">+ Camada</button>
        </div>
        ${[...st.doc.layers].reverse().map((l) => `
          <div class="layer-row ${st.activeLayerId === l.id ? 'active' : ''}" data-lid="${l.id}">
            <span class="layer-kind">${l.kind}</span>
            <span class="grow">${l.name}</span>
            <button class="btn sm" data-vis="${l.id}" title="Visibilidade">${l.visible ? '👁' : '🚫'}</button>
            <button class="btn sm" data-lock="${l.id}" title="Bloquear">${l.locked ? '🔒' : '🔓'}</button>
          </div>
        `).join('')}
      </div>
      <div class="section-card">
        <div class="section-title"><span>Visibilidade e Tema</span></div>
        <div class="field">
          <label><span>Acesso do Mapa</span></label>
          <select id="vis-select" ${st.isOwner ? '' : 'disabled'}>
            <option value="private" ${st.meta?.visibility === 'private' ? 'selected' : ''}>Privado (só eu)</option>
            <option value="shared" ${st.meta?.visibility === 'shared' ? 'selected' : ''}>Compartilhado (ver/duplicar)</option>
            <option value="collab" ${st.meta?.visibility === 'collab' ? 'selected' : ''}>Colaborativo (editar juntos)</option>
          </select>
        </div>
        <button class="btn" id="toggle-theme-btn">Alternar Tema (${st.theme === 'noiteindigo' ? 'Noite índigo' : 'Ateliê'})</button>
      </div>
    `;
    body.querySelectorAll('[data-lid]').forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest('button')) return;
        store.set({ activeLayerId: el.dataset.lid });
        renderSidebar();
      };
    });
    body.querySelectorAll('[data-vis]').forEach((b) => {
      b.onclick = async () => {
        const l = st.doc.layers.find((x) => x.id === b.dataset.vis);
        await commands.applyLocal('layer.patch', { id: l.id, patch: { visible: !l.visible } });
        renderSidebar();
      };
    });
    body.querySelectorAll('[data-lock]').forEach((b) => {
      b.onclick = async () => {
        const l = st.doc.layers.find((x) => x.id === b.dataset.lock);
        await commands.applyLocal('layer.patch', { id: l.id, patch: { locked: !l.locked } });
        renderSidebar();
      };
    });
    body.querySelector('#add-layer-btn').onclick = async () => {
      const name = prompt('Nome da nova camada de objetos:', 'Nova camada');
      if (!name) return;
      await commands.applyLocal('layer.add', {
        layer: { id: `l_${Date.now()}`, name, kind: 'objects', visible: true, locked: false, opacity: 1, blendMode: 'source-over' },
      });
      renderSidebar();
    };
    body.querySelector('#vis-select').onchange = async (e) => {
      try {
        const res = await api.patchMap(st.doc.id, { visibility: e.target.value });
        store.set({ meta: res.meta });
        showToast('Visibilidade atualizada.');
      } catch (err) { showToast(err.message, 'err'); }
    };
    body.querySelector('#toggle-theme-btn').onclick = () => {
      const next = st.theme === 'noiteindigo' ? 'atelier' : 'noiteindigo';
      document.body.className = `theme-${next}`;
      store.set({ theme: next });
      renderSidebar();
    };
    return;
  }

  if (sidebarTab === 'grid') {
    const g = st.doc.grid || {};
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Grade e Snap</span></div>
        <div class="field"><label><span>Tipo de Grade</span></label>
          <select id="grid-type">
            <option value="none" ${g.type === 'none' ? 'selected' : ''}>Sem grade</option>
            <option value="square" ${g.type === 'square' ? 'selected' : ''}>Quadrada (OmniVTT)</option>
            <option value="hex-pointy" ${g.type === 'hex-pointy' ? 'selected' : ''}>Hexagonal (vertical)</option>
            <option value="hex-flat" ${g.type === 'hex-flat' ? 'selected' : ''}>Hexagonal (horizontal)</option>
          </select>
        </div>
        <div class="field"><label><span>Tamanho da Célula (px)</span><span>${g.cellPx || 70}</span></label>
          <input type="range" id="grid-cell" min="24" max="200" value="${g.cellPx || 70}">
        </div>
        <div class="field"><label><span>Alinhamento (Snap)</span></label>
          <select id="grid-snap">
            <option value="off" ${g.snap === 'off' ? 'selected' : ''}>Livre</option>
            <option value="full" ${g.snap === 'full' ? 'selected' : ''}>Célula inteira</option>
            <option value="half" ${g.snap === 'half' ? 'selected' : ''}>Meia célula (OmniVTT)</option>
          </select>
        </div>
      </div>
      <div class="section-card">
        <div class="section-title"><span>Fundo e OmniVTT</span></div>
        <div class="field"><label><span>Projeção inicial no OmniVTT</span></label>
          <select id="omni-view">
            <option value="2d" ${st.doc.atmosphere?.omniView === '2d' ? 'selected' : ''}>2D (Vista de cima)</option>
            <option value="iso" ${st.doc.atmosphere?.omniView === 'iso' ? 'selected' : ''}>Isométrica</option>
          </select>
        </div>
      </div>
    `;
    const saveGrid = (patch) => commands.applyLocal('doc.meta', { grid: { ...st.doc.grid, ...patch } });
    body.querySelector('#grid-type').onchange = (e) => saveGrid({ type: e.target.value });
    body.querySelector('#grid-snap').onchange = (e) => saveGrid({ snap: e.target.value });
    body.querySelector('#grid-cell').onchange = (e) => saveGrid({ cellPx: Number(e.target.value) });
    body.querySelector('#omni-view').onchange = (e) => commands.applyLocal('doc.meta', {
      atmosphere: { ...st.doc.atmosphere, omniView: e.target.value },
    });
    return;
  }

  // Aba principal: Ferramentas & Packs
  const tool = st.activeTool;
  if (tool === 'terrain') {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Pincel de Terreno (Chunks 512px)</span></div>
        <div class="row">
          <button class="btn grow ${st.terrainMode === 'land' ? 'portal' : ''}" data-tm="land">Terra</button>
          <button class="btn grow ${st.terrainMode === 'water' ? 'portal' : ''}" data-tm="water">Água</button>
          <button class="btn grow ${st.terrainMode === 'paint' ? 'portal' : ''}" data-tm="paint">Pintar</button>
        </div>
        <div class="field"><label><span>Tamanho</span><span>${st.brushSize}px</span></label>
          <input type="range" id="br-size" min="12" max="400" value="${st.brushSize}">
        </div>
        <div class="field"><label><span>Bioma / Piso</span></label>
          <select id="br-preset">${TERRAIN_PALETTE.map((t) => `<option value="${t.id}" ${st.terrainPreset === t.id ? 'selected' : ''}>${t.name}</option>`).join('')}</select>
        </div>
      </div>
    `;
    body.querySelectorAll('[data-tm]').forEach((b) => {
      b.onclick = () => { store.set({ terrainMode: b.dataset.tm }); renderSidebar(); };
    });
    body.querySelector('#br-size').oninput = (e) => store.set({ brushSize: Number(e.target.value) });
    body.querySelector('#br-preset').onchange = (e) => store.set({ terrainPreset: e.target.value });
  } else if (tool === 'symbols') {
    const pack = st.packs.find((p) => p.id === st.activePackId) || st.packs[0];
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Packs Abertos</span>
          <label class="btn sm" style="cursor:pointer">+ Subir PNG/SVG<input type="file" id="up-sym" accept=".png,.webp,.svg" hidden></label>
        </div>
        <select id="pack-sel" style="width:100%;padding:5px;border-radius:6px;background:var(--bg-deep);color:var(--text);border:1px solid var(--border)">
          ${st.packs.map((p) => `<option value="${p.id}" ${p.id === pack?.id ? 'selected' : ''}>${p.name} (${p.assets.length})</option>`).join('')}
        </select>
        <label class="row"><input type="checkbox" id="chk-scatter" ${st.scatterMode ? 'checked' : ''}><span>Modo Dispersar</span></label>
        <label class="row"><input type="checkbox" id="chk-land" ${st.scatterLandOnly ? 'checked' : ''}><span>Apenas em terra</span></label>
      </div>
      <div class="symbol-grid">
        ${(pack?.assets || []).map((a) => `
          <div class="symbol-card ${st.activeAssetId === a.id ? 'active' : ''}" data-aid="${a.id}">
            <img src="./api/packs/${encodeURIComponent(pack.id)}/assets/${a.file}" alt="${a.name}">
            <span>${a.name}</span>
          </div>
        `).join('')}
      </div>
    `;
    body.querySelector('#pack-sel').onchange = (e) => {
      const p = st.packs.find((x) => x.id === e.target.value);
      store.set({ activePackId: p.id, activeAssetId: p.assets[0]?.id || '' });
      renderSidebar();
    };
    body.querySelector('#chk-scatter').onchange = (e) => store.set({ scatterMode: e.target.checked });
    body.querySelector('#chk-land').onchange = (e) => store.set({ scatterLandOnly: e.target.checked });
    body.querySelectorAll('[data-aid]').forEach((el) => {
      el.onclick = () => { store.set({ activeAssetId: el.dataset.aid }); renderSidebar(); };
    });
    body.querySelector('#up-sym').onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const res = await api.uploadCustomAsset(f.name.replace(/\.[^.]+$/, ''), f.type || 'image/png', await f.arrayBuffer());
        const { packs } = await api.listPacks();
        images.setPacks(packs);
        store.set({ packs, activePackId: `custom-${st.user.id}`, activeAssetId: res.asset.id });
        showToast('Símbolo personalizado adicionado!');
        renderSidebar();
      } catch (err) { showToast(err.message, 'err'); }
    };
  } else if (tool === 'wall' || tool === 'room') {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>${tool === 'room' ? 'Assistente de Sala (Piso + Paredes)' : 'Paredes & Portas (OmniVTT)'}</span></div>
        <div class="field"><label><span>Tipo no OmniVTT</span></label>
          <select id="wall-kind">
            <option value="wall" ${st.wallKind === 'wall' ? 'selected' : ''}>Parede sólida (wall)</option>
            <option value="door" ${st.wallKind === 'door' ? 'selected' : ''}>Porta (door)</option>
            <option value="secret" ${st.wallKind === 'secret' ? 'selected' : ''}>Porta secreta (secret)</option>
            <option value="window" ${st.wallKind === 'window' ? 'selected' : ''}>Janela (window)</option>
            <option value="terrain" ${st.wallKind === 'terrain' ? 'selected' : ''}>Terreno limitado (terrain)</option>
            <option value="invisible" ${st.wallKind === 'invisible' ? 'selected' : ''}>Invisível (invisible)</option>
            <option value="ethereal" ${st.wallKind === 'ethereal' ? 'selected' : ''}>Etérea (ethereal)</option>
          </select>
        </div>
        <p style="font-size:11.5px;color:var(--text-muted);margin:0">
          ${tool === 'room'
            ? 'Arraste no mapa para criar piso + 4 paredes alinhadas ao snap da grade.'
            : 'Arraste para traçar paredes. Ao clicar numa parede existente com Porta/Janela, ela é dividida automaticamente!'}
        </p>
      </div>
    `;
    body.querySelector('#wall-kind').onchange = (e) => store.set({ wallKind: e.target.value });
  } else {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Ferramenta Ativa: ${tool}</span></div>
        <p style="font-size:12px;color:var(--text-muted);margin:0">
          Clique no mapa para usar a ferramenta selecionada. Use <strong>Espaço + arraste</strong> (ou Roda do mouse) para navegar e zoom, e <strong>Ctrl+Z</strong> para desfazer.
        </p>
        ${st.selectedIds.size ? `<button class="btn danger" id="del-sel-btn">Excluir seleção (${st.selectedIds.size})</button>` : ''}
      </div>
    `;
    const delBtn = body.querySelector('#del-sel-btn');
    if (delBtn) {
      delBtn.onclick = async () => {
        for (const id of st.selectedIds) {
          await commands.applyLocal('obj.delete', { id });
        }
        store.set({ selectedIds: new Set() });
        renderSidebar();
      };
    }
  }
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
            <div class="row"><button class="btn portal grow" id="reg-btn">Criar Perfil e Entrar</button></div>
            <div id="prof-list" style="display:flex;flex-direction:column;gap:6px"></div>
          </div>
        </div>
      </div>
    `;
    api.authMe().then((info) => {
      const pl = root.querySelector('#prof-list');
      if (info.profiles?.length) {
        pl.innerHTML = `<div class="section-title"><span>Perfis existentes</span></div>` + info.profiles.map((p) =>
          `<button class="btn" data-pid="${p.id}">Entrar como ${p.name}</button>`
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

  root.innerHTML = `
    <header class="topbar">
      <div class="brand">🧭 Cartógrafo <small>1.0</small></div>
      <input class="map-title-input" id="map-name-inp" value="${st.doc?.name || ''}" placeholder="Nome do mapa">
      <button class="btn" id="btn-projects">📁 Projetos</button>
      <button class="btn" id="btn-history">🕒 Histórico</button>
      <div class="spacer"></div>
      <button class="btn" id="btn-undo" title="Desfazer (Ctrl+Z)">↶</button>
      <button class="btn" id="btn-redo" title="Refazer (Ctrl+Y)">↷</button>
      <button class="btn" id="btn-save" title="Salvar Checkpoint (Ctrl+S)">💾 Salvar</button>
      <button class="btn" id="btn-png">⬇ PNG</button>
      <button class="btn portal" id="btn-omni">${st.embed ? '⚔ Exportar para o Omni' : '⚔ OmniVTT'}</button>
    </header>
    <div class="workspace">
      <aside class="toolbar">
        ${TOOLS.map((t) => `<button class="tool-btn ${st.activeTool === t.id ? 'active' : ''}" data-tool="${t.id}" title="${t.label}">${t.icon}<span>${t.label}</span></button>`).join('')}
      </aside>
      <main class="viewport-wrap">
        <canvas id="map-canvas"></canvas>
        <div class="hud-pill">
          <span>${st.doc?.width || 0}×${st.doc?.height || 0} px</span>
          <span>${st.doc?.mode === 'battlemap' ? 'Battlemap' : 'Atlas'}</span>
          <span>${st.doc?.walls?.length || 0} paredes</span>
        </div>
      </main>
      <aside class="sidebar">
        <div class="sidebar-tabs">
          <button class="sidebar-tab ${sidebarTab === 'tools' ? 'active' : ''}" data-tab="tools">Ferramentas</button>
          <button class="sidebar-tab ${sidebarTab === 'layers' ? 'active' : ''}" data-tab="layers">Camadas</button>
          <button class="sidebar-tab ${sidebarTab === 'grid' ? 'active' : ''}" data-tab="grid">Grade / VTT</button>
        </div>
        <div class="sidebar-body" id="sidebar-body"></div>
      </aside>
    </div>
  `;

  root.querySelectorAll('[data-tool]').forEach((b) => {
    b.onclick = () => {
      store.set({ activeTool: b.dataset.tool });
      root.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('active', x.dataset.tool === b.dataset.tool));
      renderSidebar();
      requestDraw();
    };
  });
  root.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => {
      sidebarTab = b.dataset.tab;
      root.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x.dataset.tab === sidebarTab));
      renderSidebar();
    };
  });

  root.querySelector('#map-name-inp').onchange = (e) => commands.applyLocal('doc.meta', { name: e.target.value });
  root.querySelector('#btn-projects').onclick = () => openProjectsModal({ onOpenMap: openMap });
  root.querySelector('#btn-history').onclick = () => st.doc && openHistoryModal({ mapId: st.doc.id, onRestored: (d, r) => commands.load(d, r) });
  root.querySelector('#btn-undo').onclick = () => commands.undo();
  root.querySelector('#btn-redo').onclick = () => commands.redo();
  root.querySelector('#btn-save').onclick = async () => {
    if (!st.doc) return;
    await flushDirtyTerrain();
    const res = await api.checkpoint(st.doc.id);
    showToast(`Checkpoint rev ${res.rev} salvo!`);
  };
  root.querySelector('#btn-png').onclick = () => {
    if (!st.doc) return;
    const out = renderer.exportToCanvas(st.doc, { scale: 1, showGrid: st.doc.grid?.type !== 'none', showLighting: true, referenceImg });
    out.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(st.doc.name || 'mapa').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
      a.click();
    }, 'image/png');
  };
  root.querySelector('#btn-omni').onclick = () => st.doc && openOmnivttModal({
    doc: st.doc, renderer, referenceImg, embed: st.embed, bridge,
  });

  bindCanvasEvents();
  renderSidebar();
  requestDraw();
}

function bindCanvasEvents() {
  const c = getCanvas();
  if (!c) return;
  let spaceDown = false;
  window.onkeydown = (e) => {
    if (e.code === 'Space' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) spaceDown = true;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); commands.undo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); commands.redo(); }
  };
  window.onkeyup = (e) => { if (e.code === 'Space') spaceDown = false; };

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
    requestDraw();
  };

  c.onpointerdown = async (e) => {
    const st = store.get();
    if (!st.doc) return;
    const pt = screenToMap(e.clientX, e.clientY);
    const snapped = snapPoint(pt.x, pt.y, st.doc.grid);

    if (st.activeTool === 'pan' || spaceDown || e.button === 1) {
      dragState = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: st.panX, oy: st.panY };
      return;
    }

    if (st.activeTool === 'select') {
      const hit = renderer.hitTest(pt);
      if (hit) {
        const sel = e.shiftKey ? new Set(st.selectedIds) : new Set([hit.id]);
        if (e.shiftKey && st.selectedIds.has(hit.id)) sel.delete(hit.id);
        store.set({ selectedIds: sel });
        dragState = { kind: 'move', obj: hit, sx: pt.x, sy: pt.y, ox: hit.x, oy: hit.y };
        renderSidebar();
      } else {
        store.set({ selectedIds: new Set() });
        dragState = { kind: 'box', sx: pt.x, sy: pt.y, previewRect: { x: pt.x, y: pt.y, w: 0, h: 0 } };
      }
      requestDraw();
      return;
    }

    if (st.activeTool === 'terrain') {
      const tl = st.doc.layers.find((l) => l.kind === 'terrain');
      if (!tl) return;
      const stroke = {
        id: `st_${Date.now()}`,
        seed: Date.now() >>> 0,
        mode: st.terrainMode,
        terrain: st.terrainPreset,
        size: st.brushSize,
        opacity: st.brushOpacity,
        softness: st.brushSoftness,
        roughness: st.brushRoughness,
        points: [pt],
      };
      chunks.applyStroke(tl.id, stroke);
      dragState = { kind: 'terrain', layerId: tl.id, stroke };
      requestDraw();
      return;
    }

    if (st.activeTool === 'symbols') {
      const tl = st.doc.layers.find((l) => l.kind === 'terrain');
      const accept = (x, y) => (!st.scatterLandOnly || !tl || chunks.isLandAt(tl.id, x, y));
      if (st.scatterMode) {
        const groupId = `grp_${Date.now()}`;
        const items = scatterAt(pt, {
          packId: st.activePackId,
          assetId: st.activeAssetId,
          size: 72,
          radius: 100,
          count: st.scatterDensity,
          layerId: st.activeLayerId,
          groupId,
          width: st.doc.width,
          height: st.doc.height,
        }, accept);
        if (items.length) {
          await commands.applyLocal('group.add', { group: { id: groupId, name: 'Dispersão', layerId: st.activeLayerId }, memberIds: [] });
          for (const obj of items) await commands.applyLocal('obj.add', { object: obj });
        }
      } else {
        const def = images.getAssetDef(st.activePackId, st.activeAssetId);
        const sz = def?.defaultSize || 88;
        await commands.applyLocal('obj.add', {
          object: {
            id: `sym_${Date.now()}`, type: 'symbol', layerId: st.activeLayerId, hidden: false, locked: false,
            packId: st.activePackId, assetId: st.activeAssetId, x: snapped.x, y: snapped.y,
            width: sz, height: sz, rotation: 0, flipX: false, flipY: false, opacity: 1, tintStrength: 0, blendMode: 'source-over',
          },
        });
      }
      return;
    }

    if (st.activeTool === 'text') {
      const label = prompt('Texto no mapa:', 'Nova Região');
      if (!label) return;
      await commands.applyLocal('obj.add', {
        object: {
          id: `txt_${Date.now()}`, type: 'text', layerId: st.activeLayerId, hidden: false, locked: false,
          text: label, x: snapped.x, y: snapped.y, fontFamily: 'Georgia, serif', fontWeight: '500',
          italic: false, size: 24, color: '#5b4933', outlineColor: 'rgba(227,211,174,0.7)', outlineWidth: 3, rotation: 0, curveRadius: 0,
        },
      });
      return;
    }

    if (st.activeTool === 'path') {
      dragState = { kind: 'path', points: [pt] };
      return;
    }

    if (st.activeTool === 'wall') {
      // Se clicar em uma parede existente com Porta/Janela, divide o segmento e insere o vão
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
      dragState = { kind: 'room', sx: snapped.x, sy: snapped.y, previewRect: { x: snapped.x, y: snapped.y, w: 0, h: 0 } };
      return;
    }

    if (st.activeTool === 'light') {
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
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ t: 'cursor', x: pt.x, y: pt.y, tool: st.activeTool, selection: [...st.selectedIds] }));
    }
    if (!dragState) return;
    if (dragState.kind === 'pan') {
      store.set({ panX: dragState.ox + (e.clientX - dragState.sx), panY: dragState.oy + (e.clientY - dragState.sy) });
      requestDraw();
    } else if (dragState.kind === 'terrain') {
      const prev = dragState.stroke.points.at(-1);
      dragState.stroke.points.push(pt);
      chunks.applyStroke(dragState.layerId, { ...dragState.stroke, points: [prev, pt] });
      requestDraw();
    } else if (dragState.kind === 'box') {
      dragState.previewRect = {
        x: Math.min(dragState.sx, pt.x), y: Math.min(dragState.sy, pt.y),
        w: Math.abs(pt.x - dragState.sx), h: Math.abs(pt.y - dragState.sy),
      };
      requestDraw();
    } else if (dragState.kind === 'move' && dragState.obj.x != null) {
      dragState.obj.x = dragState.ox + (pt.x - dragState.sx);
      dragState.obj.y = dragState.oy + (pt.y - dragState.sy);
      requestDraw();
    } else if (dragState.kind === 'wall') {
      const sn = snapPoint(pt.x, pt.y, st.doc.grid);
      dragState.previewLine = { x1: dragState.x1, y1: dragState.y1, x2: sn.x, y2: sn.y };
      requestDraw();
    } else if (dragState.kind === 'room') {
      const sn = snapPoint(pt.x, pt.y, st.doc.grid);
      dragState.previewRect = {
        x: Math.min(dragState.sx, sn.x), y: Math.min(dragState.sy, sn.y),
        w: Math.abs(sn.x - dragState.sx), h: Math.abs(sn.y - dragState.sy),
      };
      requestDraw();
    } else if (dragState.kind === 'path') {
      const prev = dragState.points.at(-1);
      if (Math.hypot(pt.x - prev.x, pt.y - prev.y) > 12) dragState.points.push(pt);
    }
  };

  c.onpointerup = async () => {
    if (!dragState) return;
    const d = dragState;
    dragState = null;
    const st = store.get();

    if (d.kind === 'terrain') {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'op', opId: d.stroke.id, baseRev: commands.rev, kind: 'terrain.stroke', payload: d.stroke }));
      await flushDirtyTerrain();
    } else if (d.kind === 'box' && d.previewRect.w > 6) {
      const hits = renderer.queryBox(d.previewRect);
      store.set({ selectedIds: new Set(hits.map((h) => h.id)) });
      renderSidebar();
    } else if (d.kind === 'move' && d.obj.x != null) {
      await commands.applyLocal('obj.patch', { id: d.obj.id, before: { x: d.ox, y: d.oy }, after: { x: d.obj.x, y: d.obj.y } });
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
    } else if (d.kind === 'path' && d.points.length >= 2) {
      await commands.applyLocal('obj.add', {
        object: {
          id: `pth_${Date.now()}`, type: 'path', layerId: st.activeLayerId, hidden: false, locked: false,
          points: d.points, smooth: true, preset: 'river', width: 8, taperStart: 0.3, taperEnd: 1.4,
          strokeColor: '#638f9a', outlineColor: '#4a6b74', outlineWidth: 1.5, dash: [], opacity: 1,
        },
      });
    }
    requestDraw();
  };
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
    const res = await api.createMap({ template: 'tavern' });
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
