import {
  ATLAS_STYLES,
  listAllTextures,
  getTextureSwatchUrl,
  registerCustomTexture,
} from '../engine/textures.js';
import { computeTravelMetrics } from '../tools/ruler.js';
import { makeDefaultTextSpline, makeRiverLabelSpline } from '../engine/spline-text.js';
import { ROAD_TEXTURES } from '../engine/road-renderer.js';
import { clamp } from '../engine/geometry.js';
import { escHtml, escAttr } from './escape.js';
import { showToast } from './toast.js';

export const PATH_PRESETS = [
  { id: 'river', name: 'Rio (Esculpido)', width: 9, taperStart: 0.25, taperEnd: 1.45, color: '#568b99', outlineColor: '#375862', outlineWidth: 1.5, dash: [] },
  { id: 'road', name: 'Estrada Real', width: 7, taperStart: 1, taperEnd: 1, color: '#8f6b48', outlineColor: '#e6d7b2', outlineWidth: 1.2, dash: [], roadTexture: 'dirt_track' },
  { id: 'trail', name: 'Trilha / Caminho', width: 5, taperStart: 1, taperEnd: 1, color: '#6e563b', outlineColor: '', outlineWidth: 0, dash: [], roadTexture: 'sandy_path' },
  { id: 'border', name: 'Fronteira de Reino', width: 4.5, taperStart: 1, taperEnd: 1, color: '#9e3b2e', outlineColor: 'rgba(240,226,192,0.75)', outlineWidth: 1.5, dash: [14, 6, 4, 6] },
  { id: 'sea-route', name: 'Rota Marítima', width: 2.8, taperStart: 1, taperEnd: 1, color: '#334d59', outlineColor: '', outlineWidth: 0, dash: [8, 8] },
  { id: 'cliff', name: 'Penhasco / Escarpa', width: 3.5, taperStart: 1, taperEnd: 1, color: '#3b2e21', outlineColor: '', outlineWidth: 0, dash: [] },
];

export const REGION_PRESETS = [
  { id: 'kingdom', name: 'Reino Imperial', fillColor: '#9f3b2e', strokeColor: '#4e1f18', opacity: 0.30, hatch: 'hatch-diag', glow: 14 },
  { id: 'forest', name: 'Território Élfico', fillColor: '#4c7a44', strokeColor: '#233d1f', opacity: 0.28, hatch: 'dots', glow: 12 },
  { id: 'arcane', name: 'Zona Arcana', fillColor: '#5a459e', strokeColor: '#2b1e54', opacity: 0.34, hatch: 'hatch-cross', glow: 18 },
  { id: 'sand', name: 'Domínio Desértico', fillColor: '#c29248', strokeColor: '#6b4a1c', opacity: 0.30, hatch: 'waves', glow: 10 },
];

export const TEXT_PRESETS = [
  { id: 'kingdom', name: 'Reino', font: "'Cinzel', Georgia, serif", weight: '700', italic: false, size: 30, color: '#3c2b19', outline: 'rgba(239,228,198,0.88)', outlineWidth: 4, spacing: 3, curve: -280, banner: 'none' },
  { id: 'city', name: 'Cidade', font: "'Cinzel', Georgia, serif", weight: '600', italic: false, size: 19, color: '#2b1f13', outline: 'rgba(242,232,205,0.88)', outlineWidth: 3, spacing: 1, curve: 0, banner: 'ribbon' },
  { id: 'sea', name: 'Oceano', font: "'Cormorant Garamond', Georgia, serif", weight: '600', italic: true, size: 24, color: '#2c4a54', outline: 'rgba(224,240,242,0.68)', outlineWidth: 2.5, spacing: 2.5, curve: 360, banner: 'none' },
  { id: 'region', name: 'Região', font: "'IM Fell English', Georgia, serif", weight: '500', italic: false, size: 22, color: '#4d3924', outline: 'rgba(235,222,190,0.75)', outlineWidth: 3, spacing: 1.5, curve: 0, banner: 'none' },
  { id: 'danger', name: 'Perigo', font: "'Pirata One', Georgia, serif", weight: '500', italic: false, size: 26, color: '#7a221c', outline: 'rgba(240,224,194,0.82)', outlineWidth: 3, spacing: 1.5, curve: 0, banner: 'none' },
  { id: 'plaque', name: 'Placa', font: "'Cinzel', Georgia, serif", weight: '700', italic: false, size: 20, color: '#f2e2b6', outline: '#1e160f', outlineWidth: 0, spacing: 2, curve: 0, banner: 'plaque' },
];

function hydrateSymbolThumbnails(container, images) {
  container.querySelectorAll('canvas[data-crop-pack]').forEach((cv) => {
    const packId = cv.dataset.cropPack;
    const assetId = cv.dataset.cropAsset;
    const drawThumb = () => {
      const sp = images.getSpriteSync(packId, assetId, drawThumb);
      if (!sp?.image) return;
      const g = cv.getContext('2d');
      const [rx, ry, rw, rh] = sp.rect;
      g.clearRect(0, 0, cv.width, cv.height);
      const scale = Math.min((cv.width - 4) / Math.max(1, rw), (cv.height - 4) / Math.max(1, rh));
      const dw = rw * scale;
      const dh = rh * scale;
      g.drawImage(sp.image, rx, ry, rw, rh, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
    };
    drawThumb();
  });
}

function renderTextureGrid(allTextures, activeTexId, categories) {
  const list = allTextures.filter((t) => categories.includes(t.category) || t.category === 'custom');
  return `
    <div class="tex-grid">
      ${list.map((t) => {
        const url = getTextureSwatchUrl(t.id);
        return `
          <button type="button" class="tex-swatch ${activeTexId === t.id ? 'active' : ''}" data-texid="${escAttr(t.id)}" title="${escAttr(t.name)}">
            <span class="tex-thumb" style="background-image:url('${url}')"></span>
            <span>${escHtml(t.name)}</span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function renderSelectInspector(body, st, ctx) {
  const { commands, store, renderSidebar, requestDraw } = ctx;
  const selObjs = (st.doc.objects || []).filter((o) => st.selectedIds.has(o.id));
  if (!selObjs.length) {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Selecionar & Transformar</span></div>
        <p style="font-size:12px;color:var(--text-muted);margin:0">
          Clique em qualquer símbolo, texto, estrada, rio, região ou pin dentro do mapa para editar propriedades, mover, redimensionar ou rotacionar pelas alças.<br><br>
          <strong>Atalhos:</strong><br>
          • <strong>Espaço + Arraste</strong>: mover câmera<br>
          • <strong>[ / ]</strong>: tamanho do pincel/carimbo<br>
          • <strong>G</strong>: Régua de Viagem · <strong>K</strong>: Recorte Regional<br>
          • <strong>Ctrl+D</strong>: duplicar · <strong>Del</strong>: excluir
        </p>
      </div>
    `;
    return;
  }

  if (selObjs.length > 1) {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>${selObjs.length} Itens Selecionados</span></div>
        <div class="row wrap">
          <button type="button" class="btn grow" id="ins-dup-multi">⧉ Duplicar</button>
          <button type="button" class="btn danger grow" id="ins-del-multi">🗑 Excluir (${selObjs.length})</button>
        </div>
      </div>
    `;
    body.querySelector('#ins-dup-multi').onclick = async () => {
      const clones = selObjs.map((o) => ({
        ...structuredClone(o),
        id: `${o.type.slice(0, 3)}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        ...(o.x != null ? { x: Math.min(st.doc.width, o.x + 28), y: Math.min(st.doc.height, o.y + 28) } : {}),
        ...(o.points ? { points: o.points.map((p) => ({ ...p, x: Math.min(st.doc.width, p.x + 28), y: Math.min(st.doc.height, p.y + 28) })) } : {}),
      }));
      await commands.applyLocal('obj.batchAdd', { objects: clones });
      store.set({ selectedIds: new Set(clones.map((c) => c.id)) });
      renderSidebar();
    };
    body.querySelector('#ins-del-multi').onclick = async () => {
      await commands.applyLocal('obj.batchDelete', { ids: selObjs.map((o) => o.id) });
      store.set({ selectedIds: new Set() });
      renderSidebar();
    };
    return;
  }

  const obj = selObjs[0];
  const patchObj = async (after) => {
    const before = {};
    for (const k of Object.keys(after)) before[k] = obj[k] === undefined ? null : structuredClone(obj[k]);
    await commands.applyLocal('obj.patch', { id: obj.id, before, after });
    requestDraw();
  };

  let specificHtml = '';
  if (obj.type === 'symbol') {
    specificHtml = `
      <div class="section-card">
        <div class="section-title"><span>Símbolo · ${escHtml(obj.assetId)}</span></div>
        <div class="grid-2col">
          <div class="field"><label><span>Tamanho</span><span>${Math.round(obj.width || 80)}px</span></label>
            <input type="range" id="in-size" min="18" max="420" value="${Math.round(obj.width || 80)}">
          </div>
          <div class="field"><label><span>Rotação</span><span>${Math.round(obj.rotation || 0)}°</span></label>
            <input type="range" id="in-rot" min="-180" max="180" value="${Math.round(obj.rotation || 0)}">
          </div>
          <div class="field"><label><span>Opacidade</span><span>${Math.round((obj.opacity ?? 1) * 100)}%</span></label>
            <input type="range" id="in-op" min="0.1" max="1" step="0.05" value="${obj.opacity ?? 1}">
          </div>
          <div class="field"><label><span>Força da Tinta</span><span>${Math.round((obj.tintStrength || 0) * 100)}%</span></label>
            <input type="range" id="in-tstr" min="0" max="0.85" step="0.05" value="${obj.tintStrength || 0}">
          </div>
          <div class="field"><label><span>Integração Solo</span><span>${Math.round((obj.groundBlend ?? 0.38) * 100)}%</span></label>
            <input type="range" id="in-gblend" min="0" max="1" step="0.05" value="${obj.groundBlend ?? 0.38}">
          </div>
          <div class="field"><label><span>Sombra Direcional</span><span>${Math.round((obj.contactShadow ?? 0.55) * 100)}%</span></label>
            <input type="range" id="in-cshad" min="0" max="1" step="0.05" value="${obj.contactShadow ?? 0.55}">
          </div>
          <div class="field"><label><span>Harmonização</span><span>${Math.round((obj.harmonize ?? 0.45) * 100)}%</span></label>
            <input type="range" id="in-harm" min="0" max="1" step="0.05" value="${obj.harmonize ?? 0.45}">
          </div>
          <div class="field"><label><span>Matiz (Hue)</span><span>${Math.round(obj.hue || 0)}°</span></label>
            <input type="range" id="in-hue" min="-180" max="180" step="5" value="${Math.round(obj.hue || 0)}">
          </div>
          <div class="field"><label><span>Saturação</span><span>${Math.round((obj.saturation ?? 1) * 100)}%</span></label>
            <input type="range" id="in-sat" min="0.2" max="1.8" step="0.05" value="${obj.saturation ?? 1}">
          </div>
          <div class="field"><label><span>Brilho</span><span>${Math.round((obj.brightness ?? 1) * 100)}%</span></label>
            <input type="range" id="in-bri" min="0.5" max="1.6" step="0.05" value="${obj.brightness ?? 1}">
          </div>
        </div>
        <div class="row wrap">
          <label class="row"><span style="font-size:11px;color:var(--text-muted)">Cor tinta</span><input type="color" id="in-tint" value="${escAttr(obj.tint || '#4f7a4a')}"></label>
          <button type="button" class="btn sm ${obj.flipX ? 'portal' : ''}" id="in-fx">⇄ Espelhar H</button>
          <button type="button" class="btn sm ${obj.shadow?.on ? 'portal' : ''}" id="in-sh">🌑 Sombra</button>
        </div>
      </div>
    `;
  } else if (obj.type === 'text') {
    const hasRiver = (st.doc.objects || []).some((o) => o.type === 'path' && o.preset === 'river' && (o.points?.length || 0) >= 2);
    const hasSpline = (obj.pathPoints?.length || 0) >= 2;
    specificHtml = `
      <div class="section-card">
        <div class="section-title"><span>Rótulo Cartográfico</span></div>
        <div class="field"><label><span>Texto</span></label>
          <textarea id="in-txt" rows="2">${escHtml(obj.text || '')}</textarea>
        </div>
        <div class="grid-2col">
          <div class="field"><label><span>Tamanho</span><span>${Math.round(obj.size || 24)}px</span></label>
            <input type="range" id="in-tsize" min="10" max="96" value="${Math.round(obj.size || 24)}">
          </div>
          <div class="field"><label><span>Curvatura</span><span>${Math.round(obj.curveRadius || 0)}</span></label>
            <input type="range" id="in-curve" min="-600" max="600" step="20" value="${Math.round(obj.curveRadius || 0)}" ${hasSpline ? 'disabled' : ''}>
          </div>
          <div class="field"><label><span>Espaçamento</span><span>${obj.letterSpacing || 0}</span></label>
            <input type="range" id="in-ls" min="0" max="12" step="0.5" value="${obj.letterSpacing || 0}">
          </div>
          <div class="field"><label><span>Rotação</span><span>${Math.round(obj.rotation || 0)}°</span></label>
            <input type="range" id="in-rot" min="-180" max="180" value="${Math.round(obj.rotation || 0)}" ${hasSpline ? 'disabled' : ''}>
          </div>
        </div>
        <div class="row wrap">
          <label class="row"><span style="font-size:11px">Texto</span><input type="color" id="in-col" value="${escAttr(obj.color || '#3c2b19')}"></label>
          <select id="in-banner" class="grow" ${hasSpline ? 'disabled' : ''}>
            <option value="none" ${obj.bannerStyle === 'none' ? 'selected' : ''}>Sem faixa</option>
            <option value="ribbon" ${obj.bannerStyle === 'ribbon' ? 'selected' : ''}>Pergaminho</option>
            <option value="plaque" ${obj.bannerStyle === 'plaque' ? 'selected' : ''}>Placa escura</option>
          </select>
          <button type="button" class="btn sm ${obj.italic ? 'portal' : ''}" id="in-ital">I</button>
        </div>
        <div class="row wrap" style="margin-top:6px">
          ${hasSpline
            ? `<button type="button" class="btn sm grow" id="in-spline-off">↩ Voltar para Reto</button>`
            : `<button type="button" class="btn sm grow portal" id="in-spline-on">〰 Converter em Curva Spline</button>`}
          ${hasRiver ? `<button type="button" class="btn sm grow" id="in-spline-river">〰 Acompanhar Rio Próximo</button>` : ''}
        </div>
        ${hasSpline ? `<p style="font-size:11px;color:var(--text-muted);margin:4px 0 0">Arraste os pontos verdes da spline no mapa ou clique nos pontos laranja para adicionar vértices.</p>` : ''}
      </div>
    `;
  } else if (obj.type === 'path') {
    const isRiver = obj.preset === 'river';
    const isRoad = obj.preset === 'road' || obj.preset === 'trail';
    specificHtml = `
      <div class="section-card">
        <div class="section-title"><span>Caminho (${escHtml(obj.preset || 'rio')})</span></div>
        <p style="font-size:11px;color:var(--text-muted);margin:0">Arraste os pontos verdes para moldar, clique nos pontos laranja para inserir vértice ou clique com o botão direito para remover.</p>
        <div class="grid-2col">
          <div class="field"><label><span>Largura</span><span>${obj.width || 6}px</span></label>
            <input type="range" id="in-pw" min="1" max="36" step="0.5" value="${obj.width || 6}">
          </div>
          <div class="field"><label><span>Opacidade</span><span>${Math.round((obj.opacity ?? 1) * 100)}%</span></label>
            <input type="range" id="in-op" min="0.1" max="1" step="0.05" value="${obj.opacity ?? 1}">
          </div>
        </div>
        ${isRiver ? `
          <div class="field"><label><span>Modo do Rio</span></label>
            <select id="in-rivstyle">
              <option value="carved" ${(obj.riverStyle || 'carved') === 'carved' ? 'selected' : ''}>Esculpido no Terreno (Natural)</option>
              <option value="flat" ${obj.riverStyle === 'flat' ? 'selected' : ''}>Traço Plano sobre o Mapa</option>
            </select>
          </div>
          <div class="grid-2col">
            <div class="field"><label><span>Margem / Barranco</span><span>${Math.round((obj.riverBankWidth ?? 0.55) * 100)}%</span></label>
              <input type="range" id="in-rbank" min="0" max="1.4" step="0.05" value="${obj.riverBankWidth ?? 0.55}">
            </div>
            <label class="row" style="align-self:end;padding-bottom:6px"><input type="checkbox" id="in-rdelta" ${obj.deltaFlare !== false ? 'checked' : ''}><span>Alargar Foz (Delta)</span></label>
          </div>
        ` : isRoad ? `
          <div class="field"><label><span>Textura da Estrada</span></label>
            <select id="in-rtex">
              ${ROAD_TEXTURES.map((rt) => `<option value="${escAttr(rt.id)}" ${(obj.roadTexture || (obj.preset === 'trail' ? 'sandy_path' : 'dirt_track')) === rt.id ? 'selected' : ''}>${escHtml(rt.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label><span>Fusão no Terreno</span><span>${Math.round((obj.roadBlend ?? 0.68) * 100)}%</span></label>
            <input type="range" id="in-rblend" min="0" max="1" step="0.05" value="${obj.roadBlend ?? 0.68}">
          </div>
        ` : ''}
        <div class="row wrap">
          <label class="row"><span style="font-size:11px">Cor</span><input type="color" id="in-sc" value="${escAttr(obj.strokeColor || '#568b99')}"></label>
          <label class="row"><input type="checkbox" id="in-sm" ${obj.smooth !== false ? 'checked' : ''}><span>Suavizar curva</span></label>
          <button type="button" class="btn sm" id="in-rev">⇄ Inverter</button>
        </div>
        ${(isRiver || isRoad) ? `
          <button type="button" class="btn sm portal" id="in-bake-path" style="margin-top:6px">
            ${isRiver ? '🌊 Fundir Rio no Terreno (Máscara)' : '🛤 Fundir Estrada no Terreno'}
          </button>
        ` : ''}
      </div>
    `;
  } else if (obj.type === 'polygon') {
    specificHtml = `
      <div class="section-card">
        <div class="section-title"><span>Região / Território</span></div>
        <div class="field"><label><span>Nome da Região (para Máscaras)</span></label>
          <input type="text" id="in-pname" value="${escAttr(obj.name || '')}" placeholder="Ex.: Reino do Norte">
        </div>
        <div class="grid-2col">
          <div class="field"><label><span>Opacidade</span><span>${Math.round((obj.fillOpacity ?? 0.35) * 100)}%</span></label>
            <input type="range" id="in-fo" min="0.05" max="0.9" step="0.05" value="${obj.fillOpacity ?? 0.35}">
          </div>
          <div class="field"><label><span>Borda</span><span>${obj.strokeWidth ?? 2}px</span></label>
            <input type="range" id="in-sw" min="0" max="12" step="0.5" value="${obj.strokeWidth ?? 2}">
          </div>
        </div>
        <div class="row wrap">
          <input type="color" id="in-fc" value="${escAttr(obj.fillColor || '#9f3b2e')}" title="Preenchimento">
          <input type="color" id="in-sc" value="${escAttr(obj.strokeColor || '#4e1f18')}" title="Borda">
          <select id="in-hatch" class="grow">
            <option value="none" ${!obj.fillPatternRef || obj.fillPatternRef === 'none' ? 'selected' : ''}>Sem hachura</option>
            <option value="hatch-diag" ${obj.fillPatternRef === 'hatch-diag' ? 'selected' : ''}>Hachura Diagonal</option>
            <option value="hatch-cross" ${obj.fillPatternRef === 'hatch-cross' ? 'selected' : ''}>Hachura Cruzada</option>
            <option value="dots" ${obj.fillPatternRef === 'dots' ? 'selected' : ''}>Pontilhado</option>
            <option value="waves" ${obj.fillPatternRef === 'waves' ? 'selected' : ''}>Ondas</option>
          </select>
        </div>
      </div>
    `;
  } else if (obj.type === 'pin') {
    specificHtml = `
      <div class="section-card">
        <div class="section-title"><span>Pin de Lore</span></div>
        <div class="field"><label><span>Título visível</span></label><input type="text" id="in-ptitle" value="${escAttr(obj.title || '')}"></div>
        <div class="field"><label><span>Notas do Mestre</span></label><textarea id="in-pnotes" rows="3">${escHtml(obj.notes || '')}</textarea></div>
        <div class="row wrap">
          <input type="color" id="in-pcol" value="${escAttr(obj.color || '#c93c3c')}">
          <label class="row"><input type="checkbox" id="in-pexp" ${obj.exportInPng ? 'checked' : ''}><span>Exportar no PNG</span></label>
        </div>
      </div>
    `;
  }

  const objLayers = st.doc.layers.filter((l) => l.kind === 'objects');
  body.innerHTML = `
    ${specificHtml}
    <div class="section-card">
      <div class="section-title"><span>Ordem, Camada & Ações</span></div>
      <div class="field"><label><span>Camada</span></label>
        <select id="in-layer">
          ${objLayers.map((l) => `<option value="${escAttr(l.id)}" ${l.id === obj.layerId ? 'selected' : ''}>${escHtml(l.name)}</option>`).join('')}
        </select>
      </div>
      <div class="row">
        <button type="button" class="btn sm grow" data-z="back">⤓ Fundo</button>
        <button type="button" class="btn sm grow" data-z="backward">↓ Trás</button>
        <button type="button" class="btn sm grow" data-z="forward">↑ Frente</button>
        <button type="button" class="btn sm grow" data-z="front">⤒ Topo</button>
      </div>
      <div class="row">
        <button type="button" class="btn sm grow" id="in-dup">⧉ Duplicar</button>
        <button type="button" class="btn sm grow" id="in-lock">${obj.locked ? '🔓 Destravar' : '🔒 Travar'}</button>
        <button type="button" class="btn sm danger grow" id="in-del">🗑 Excluir</button>
      </div>
    </div>
  `;

  if (obj.type === 'symbol') {
    const ratio = (obj.height || 80) / Math.max(1, obj.width || 80);
    body.querySelector('#in-size').oninput = (e) => {
      const w = Number(e.target.value);
      obj.width = w; obj.height = Math.round(w * ratio); requestDraw();
    };
    body.querySelector('#in-size').onchange = (e) => {
      const w = Number(e.target.value);
      patchObj({ width: w, height: Math.round(w * ratio) });
    };
    body.querySelector('#in-rot').oninput = (e) => { obj.rotation = Number(e.target.value); requestDraw(); };
    body.querySelector('#in-rot').onchange = (e) => patchObj({ rotation: Number(e.target.value) });
    body.querySelector('#in-op').onchange = (e) => patchObj({ opacity: Number(e.target.value) });
    body.querySelector('#in-tint').onchange = (e) => patchObj({ tint: e.target.value, tintStrength: Math.max(0.35, obj.tintStrength || 0.35) });
    body.querySelector('#in-tstr').onchange = (e) => patchObj({ tintStrength: Number(e.target.value), tint: obj.tint || '#4f7a4a' });
    body.querySelector('#in-gblend').oninput = (e) => {
      obj.groundBlend = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(obj.groundBlend * 100)}%`;
      requestDraw();
    };
    body.querySelector('#in-gblend').onchange = (e) => patchObj({ groundBlend: Number(e.target.value) });
    body.querySelector('#in-cshad').oninput = (e) => {
      obj.contactShadow = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(obj.contactShadow * 100)}%`;
      requestDraw();
    };
    body.querySelector('#in-cshad').onchange = (e) => patchObj({ contactShadow: Number(e.target.value) });
    body.querySelector('#in-harm').oninput = (e) => {
      obj.harmonize = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(obj.harmonize * 100)}%`;
      requestDraw();
    };
    body.querySelector('#in-harm').onchange = (e) => patchObj({ harmonize: Number(e.target.value) });
    body.querySelector('#in-hue').oninput = (e) => {
      obj.hue = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(obj.hue)}°`;
      requestDraw();
    };
    body.querySelector('#in-hue').onchange = (e) => patchObj({ hue: Number(e.target.value) });
    body.querySelector('#in-sat').oninput = (e) => {
      obj.saturation = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(obj.saturation * 100)}%`;
      requestDraw();
    };
    body.querySelector('#in-sat').onchange = (e) => patchObj({ saturation: Number(e.target.value) });
    body.querySelector('#in-bri').oninput = (e) => {
      obj.brightness = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(obj.brightness * 100)}%`;
      requestDraw();
    };
    body.querySelector('#in-bri').onchange = (e) => patchObj({ brightness: Number(e.target.value) });
    body.querySelector('#in-fx').onclick = () => patchObj({ flipX: !obj.flipX }).then(renderSidebar);
    body.querySelector('#in-sh').onclick = () => patchObj({ shadow: { ...(obj.shadow || { blur: 6, offsetX: 2, offsetY: 4, color: 'rgba(28,20,12,0.34)' }), on: !obj.shadow?.on } }).then(renderSidebar);
  } else if (obj.type === 'text') {
    body.querySelector('#in-txt').onchange = (e) => patchObj({ text: e.target.value });
    body.querySelector('#in-tsize').onchange = (e) => patchObj({ size: Number(e.target.value) });
    body.querySelector('#in-curve').onchange = (e) => patchObj({ curveRadius: Number(e.target.value) });
    body.querySelector('#in-ls').onchange = (e) => patchObj({ letterSpacing: Number(e.target.value) });
    body.querySelector('#in-rot').onchange = (e) => patchObj({ rotation: Number(e.target.value) });
    body.querySelector('#in-col').onchange = (e) => patchObj({ color: e.target.value });
    body.querySelector('#in-banner').onchange = (e) => patchObj({ bannerStyle: e.target.value });
    body.querySelector('#in-ital').onclick = () => patchObj({ italic: !obj.italic }).then(renderSidebar);
    body.querySelector('#in-spline-on')?.addEventListener('click', () => {
      const span = Math.max(140, (obj.text?.length || 6) * (obj.size || 22) * 0.72);
      const pts = makeDefaultTextSpline(obj.x, obj.y, span, -26).map((p) => ({
        x: clamp(p.x, 12, st.doc.width - 12),
        y: clamp(p.y, 12, st.doc.height - 12),
      }));
      patchObj({ pathPoints: pts, curveRadius: 0, rotation: 0 }).then(renderSidebar);
    });
    body.querySelector('#in-spline-off')?.addEventListener('click', () => patchObj({ pathPoints: null }).then(renderSidebar));
    body.querySelector('#in-spline-river')?.addEventListener('click', () => {
      const rivers = (st.doc.objects || []).filter((o) => o.type === 'path' && o.preset === 'river' && (o.points?.length || 0) >= 2);
      if (!rivers.length) return;
      let nearest = rivers[0];
      let bestDist = Infinity;
      for (const r of rivers) {
        for (const p of r.points) {
          const d = Math.hypot(p.x - obj.x, p.y - obj.y);
          if (d < bestDist) { bestDist = d; nearest = r; }
        }
      }
      const rawSpline = makeRiverLabelSpline(nearest.points, 16);
      if (!rawSpline?.length) return;
      const pts = rawSpline.map((p) => ({
        x: clamp(p.x, 16, st.doc.width - 16),
        y: clamp(p.y, 16, st.doc.height - 16),
      }));
      const cx = Math.round(pts.reduce((s, p) => s + p.x, 0) / pts.length);
      const cy = Math.round(pts.reduce((s, p) => s + p.y, 0) / pts.length);
      patchObj({ pathPoints: pts, x: cx, y: cy, curveRadius: 0, rotation: 0 }).then(renderSidebar);
    });
  } else if (obj.type === 'path') {
    body.querySelector('#in-pw').oninput = (e) => {
      obj.width = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${obj.width}px`;
      requestDraw();
    };
    body.querySelector('#in-pw').onchange = (e) => patchObj({ width: Number(e.target.value) });
    body.querySelector('#in-op').oninput = (e) => {
      obj.opacity = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(obj.opacity * 100)}%`;
      requestDraw();
    };
    body.querySelector('#in-op').onchange = (e) => patchObj({ opacity: Number(e.target.value) });
    body.querySelector('#in-sc').onchange = (e) => patchObj({ strokeColor: e.target.value });
    body.querySelector('#in-sm').onchange = (e) => patchObj({ smooth: e.target.checked });
    body.querySelector('#in-rev').onclick = () => patchObj({ points: [...(obj.points || [])].reverse() });
    body.querySelector('#in-rivstyle')?.addEventListener('change', (e) => patchObj({ riverStyle: e.target.value }));
    body.querySelector('#in-rbank')?.addEventListener('input', (e) => {
      obj.riverBankWidth = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(obj.riverBankWidth * 100)}%`;
      requestDraw();
    });
    body.querySelector('#in-rbank')?.addEventListener('change', (e) => patchObj({ riverBankWidth: Number(e.target.value) }));
    body.querySelector('#in-rdelta')?.addEventListener('change', (e) => patchObj({ deltaFlare: e.target.checked }));
    body.querySelector('#in-rtex')?.addEventListener('change', (e) => patchObj({ roadTexture: e.target.value, dash: e.target.value === 'classic_dash' ? [8, 5] : [] }));
    body.querySelector('#in-rblend')?.addEventListener('input', (e) => {
      obj.roadBlend = Number(e.target.value);
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(obj.roadBlend * 100)}%`;
      requestDraw();
    });
    body.querySelector('#in-rblend')?.addEventListener('change', (e) => patchObj({ roadBlend: Number(e.target.value) }));
    body.querySelector('#in-bake-path')?.addEventListener('click', () => ctx.bakePathToTerrain?.(obj));
  } else if (obj.type === 'polygon') {
    body.querySelector('#in-pname').onchange = (e) => patchObj({ name: e.target.value.trim() || null });
    body.querySelector('#in-fo').onchange = (e) => patchObj({ fillOpacity: Number(e.target.value) });
    body.querySelector('#in-sw').onchange = (e) => patchObj({ strokeWidth: Number(e.target.value) });
    body.querySelector('#in-fc').onchange = (e) => patchObj({ fillColor: e.target.value });
    body.querySelector('#in-sc').onchange = (e) => patchObj({ strokeColor: e.target.value });
    body.querySelector('#in-hatch').onchange = (e) => patchObj({ fillPatternRef: e.target.value === 'none' ? null : e.target.value });
  } else if (obj.type === 'pin') {
    body.querySelector('#in-ptitle').onchange = (e) => patchObj({ title: e.target.value });
    body.querySelector('#in-pnotes').onchange = (e) => patchObj({ notes: e.target.value });
    body.querySelector('#in-pcol').onchange = (e) => patchObj({ color: e.target.value });
    body.querySelector('#in-pexp').onchange = (e) => patchObj({ exportInPng: e.target.checked });
  }

  body.querySelector('#in-layer').onchange = (e) => patchObj({ layerId: e.target.value });
  body.querySelectorAll('[data-z]').forEach((b) => {
    b.onclick = () => commands.applyLocal('obj.reorder', { id: obj.id, direction: b.dataset.z });
  });
  body.querySelector('#in-dup').onclick = async () => {
    const clone = {
      ...structuredClone(obj),
      id: `${obj.type.slice(0, 3)}_${Date.now()}`,
      ...(obj.x != null ? { x: Math.min(st.doc.width, obj.x + 28), y: Math.min(st.doc.height, obj.y + 28) } : {}),
      ...(obj.points ? { points: obj.points.map((p) => ({ ...p, x: Math.min(st.doc.width, p.x + 28), y: Math.min(st.doc.height, p.y + 28) })) } : {}),
      ...(obj.pathPoints ? { pathPoints: obj.pathPoints.map((p) => ({ ...p, x: Math.min(st.doc.width, p.x + 28), y: Math.min(st.doc.height, p.y + 28) })) } : {}),
    };
    await commands.applyLocal('obj.add', { object: clone });
    store.set({ selectedIds: new Set([clone.id]) });
    renderSidebar();
  };
  body.querySelector('#in-lock').onclick = () => patchObj({ locked: !obj.locked }).then(renderSidebar);
  body.querySelector('#in-del').onclick = async () => {
    await commands.applyLocal('obj.delete', { id: obj.id });
    store.set({ selectedIds: new Set() });
    renderSidebar();
  };
}

export function renderSidebarTab(body, sidebarTab, ctx) {
  const { store, commands, chunks, images, api, renderSidebar, requestDraw, openNewMap, flushDirtyTerrain, setReferenceImg } = ctx;
  const st = store.get();
  if (!body || !st.doc) return;

  if (sidebarTab === 'style') {
    const tl = st.doc.layers.find((l) => l.kind === 'terrain');
    const tc = tl?.terrainConfig || {};
    const f = st.doc.atmosphere?.style || { preset: 'fantasy_classic', paperGrain: 0.28, vignette: 0.24, warmth: 0.14, saturation: 1.04, contrast: 1.04, clouds: 0.1 };
    const fr = st.doc.frame || {};
    const allTex = listAllTextures();
    const oceanTex = allTex.filter((t) => t.category === 'ocean');
    const landTex = allTex.filter((t) => t.category === 'parchment' || t.category === 'biome');

    const patchTc = async (patch) => {
      if (!tl) return;
      await commands.applyLocal('layer.patch', { id: tl.id, patch: { terrainConfig: { ...tc, ...patch } } });
      requestDraw();
    };
    const patchStyle = async (patch) => {
      await commands.applyLocal('doc.meta', { atmosphere: { ...(st.doc.atmosphere || {}), style: { ...f, ...patch } } });
      requestDraw();
    };
    const patchFrame = async (patch) => {
      await commands.applyLocal('doc.meta', { frame: { ...fr, ...patch } });
      requestDraw();
    };

    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Estilos Prontos do Atlas</span></div>
        <div class="style-grid compact">
          ${ATLAS_STYLES.map((s) => `
            <button type="button" class="style-card ${f.preset === s.id ? 'active' : ''}" data-apply-style="${escAttr(s.id)}">
              <div class="style-swatches">${s.previewColors.map((c) => `<span style="background:${c}"></span>`).join('')}</div>
              <strong>${escHtml(s.name)}</strong>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="section-card">
        <div class="section-title"><span>Costa, Oceano e Pergaminho</span></div>
        <div class="field"><label><span>Oceano Base</span></label>
          <select id="st-ocean">
            ${oceanTex.map((t) => `<option value="${escAttr(t.id)}" ${tc.oceanTexture === t.id ? 'selected' : ''}>${escHtml(t.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label><span>Textura Base da Terra</span></label>
          <select id="st-land">
            ${landTex.map((t) => `<option value="${escAttr(t.id)}" ${tc.landBaseTexture === t.id ? 'selected' : ''}>${escHtml(t.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label><span>Estilo da Costa</span></label>
          <select id="st-cstyle">
            <option value="watercolor" ${tc.coastStyle === 'watercolor' ? 'selected' : ''}>Aquarela + Tinta (Padrão)</option>
            <option value="vintage" ${tc.coastStyle === 'vintage' ? 'selected' : ''}>Gravura Antiga</option>
            <option value="ripples" ${tc.coastStyle === 'ripples' ? 'selected' : ''}>Ondas Concêntricas</option>
            <option value="ink" ${tc.coastStyle === 'ink' ? 'selected' : ''}>Contorno Nítido</option>
            <option value="cliff" ${tc.coastStyle === 'cliff' ? 'selected' : ''}>Penhasco Escuro</option>
            <option value="none" ${tc.coastStyle === 'none' ? 'selected' : ''}>Sem contorno</option>
          </select>
        </div>
        <div class="grid-2col">
          <div class="field"><label><span>Espessura Tinta</span><span>${tc.coastWidth ?? 2.6}</span></label>
            <input type="range" id="st-cw" min="0.5" max="6" step="0.2" value="${tc.coastWidth ?? 2.6}">
          </div>
          <div class="field"><label><span>Ondas no Mar</span><span>${tc.rippleCount ?? 3}</span></label>
            <input type="range" id="st-rc" min="0" max="5" step="1" value="${tc.rippleCount ?? 3}">
          </div>
          <div class="field"><label><span>Água Rasa / Recife</span><span>${Math.round((tc.shoreGlow ?? 0.6) * 100)}%</span></label>
            <input type="range" id="st-sg" min="0" max="1" step="0.05" value="${tc.shoreGlow ?? 0.6}">
          </div>
          <div class="field"><label><span>Chanfro da Terra</span><span>${Math.round((tc.innerBevel ?? 0.45) * 100)}%</span></label>
            <input type="range" id="st-ib" min="0" max="1" step="0.05" value="${tc.innerBevel ?? 0.45}">
          </div>
          <div class="field"><label><span>Hachura Costeira</span><span>${Math.round((tc.hatchStrength ?? 0.15) * 100)}%</span></label>
            <input type="range" id="st-hs" min="0" max="1" step="0.05" value="${tc.hatchStrength ?? 0.15}">
          </div>
          <div class="field"><label><span>Relevo Direcional</span><span>${Math.round((tc.hillshadeStrength ?? 0.32) * 100)}%</span></label>
            <input type="range" id="st-hsstr" min="0" max="1" step="0.05" value="${tc.hillshadeStrength ?? 0.32}">
          </div>
          <div class="field"><label><span>Ângulo da Luz</span><span>${Math.round(tc.hillshadeAngle ?? 315)}°</span></label>
            <input type="range" id="st-hsang" min="0" max="360" step="15" value="${Math.round(tc.hillshadeAngle ?? 315)}">
          </div>
          <div class="field"><label><span>Cor da Tinta</span></label>
            <input type="color" id="st-ccol" value="${escAttr(tc.coastColor || '#433422')}">
          </div>
        </div>
        <label class="row"><input type="checkbox" id="st-rhumb" ${tc.rhumbLines ? 'checked' : ''}><span>Linhas de Rumo Náuticas no Oceano</span></label>
      </div>

      <div class="section-card">
        <div class="section-title"><span>Acabamento & Filtros do Mapa</span></div>
        <div class="grid-2col">
          <div class="field"><label><span>Fibra de Papel</span><span>${Math.round((f.paperGrain ?? 0.28) * 100)}%</span></label>
            <input type="range" id="fl-grain" min="0" max="1" step="0.04" value="${f.paperGrain ?? 0.28}">
          </div>
          <div class="field"><label><span>Vinheta</span><span>${Math.round((f.vignette ?? 0.24) * 100)}%</span></label>
            <input type="range" id="fl-vig" min="0" max="1" step="0.04" value="${f.vignette ?? 0.24}">
          </div>
          <div class="field"><label><span>Nuvens / Névoa</span><span>${Math.round((f.clouds ?? 0.1) * 100)}%</span></label>
            <input type="range" id="fl-cld" min="0" max="1" step="0.04" value="${f.clouds ?? 0.1}">
          </div>
          <div class="field"><label><span>Temperatura</span><span>${Math.round((f.warmth ?? 0) * 100)}</span></label>
            <input type="range" id="fl-warm" min="-0.6" max="0.8" step="0.04" value="${f.warmth ?? 0.14}">
          </div>
          <div class="field"><label><span>Saturação</span><span>${Math.round((f.saturation ?? 1) * 100)}%</span></label>
            <input type="range" id="fl-sat" min="0.4" max="1.6" step="0.05" value="${f.saturation ?? 1.04}">
          </div>
          <div class="field"><label><span>Contraste</span><span>${Math.round((f.contrast ?? 1) * 100)}%</span></label>
            <input type="range" id="fl-con" min="0.7" max="1.4" step="0.04" value="${f.contrast ?? 1.04}">
          </div>
        </div>
      </div>

      <div class="section-card">
        <div class="section-title"><span>Moldura, Título & Bússola</span></div>
        <div class="grid-2col">
          <div class="field"><label><span>Moldura</span></label>
            <select id="fr-style">
              <option value="ornate" ${fr.style === 'ornate' ? 'selected' : ''}>Ornamentada</option>
              <option value="parchment" ${fr.style === 'parchment' ? 'selected' : ''}>Pergaminho Duplo</option>
              <option value="minimal" ${fr.style === 'minimal' ? 'selected' : ''}>Minimalista</option>
              <option value="none" ${fr.style === 'none' ? 'selected' : ''}>Sem moldura</option>
            </select>
          </div>
          <div class="field"><label><span>Rosa dos Ventos</span></label>
            <select id="fr-comp">
              <option value="classic" ${fr.compass?.style === 'classic' ? 'selected' : ''}>Clássica 8 pontas</option>
              <option value="nautical" ${fr.compass?.style === 'nautical' ? 'selected' : ''}>Náutica 16 pontas</option>
              <option value="minimal" ${fr.compass?.style === 'minimal' ? 'selected' : ''}>Minimalista</option>
            </select>
          </div>
        </div>
        <div class="field"><label><span>Subtítulo do Cartucho</span></label>
          <input type="text" id="fr-sub" value="${escAttr(fr.subtitle || '')}" placeholder="Ex.: Terceira Era do Reino">
        </div>
        <div class="row wrap">
          <label class="row"><input type="checkbox" id="fr-title" ${fr.showTitle ? 'checked' : ''}><span>Título</span></label>
          <label class="row"><input type="checkbox" id="fr-cvis" ${fr.compass?.visible ? 'checked' : ''}><span>Bússola</span></label>
          <label class="row"><input type="checkbox" id="fr-svis" ${fr.scaleBar?.visible ? 'checked' : ''}><span>Escala</span></label>
        </div>
      </div>

      <div class="section-card">
        <div class="section-title"><span>Mapa de Referência (Tracing)</span>
          <label class="btn sm" style="cursor:pointer">+ Subir PNG<input type="file" id="ref-up" accept="image/png,image/jpeg,image/webp" hidden></label>
        </div>
        ${st.doc.reference ? `
          <div class="grid-2col">
            <div class="field"><label><span>Opacidade</span><span>${Math.round((st.doc.reference.opacity ?? 0.5) * 100)}%</span></label>
              <input type="range" id="ref-op" min="0.05" max="1" step="0.05" value="${st.doc.reference.opacity ?? 0.5}">
            </div>
            <div class="field"><label><span>Rotação</span><span>${Math.round(st.doc.reference.rotation || 0)}°</span></label>
              <input type="range" id="ref-rot" min="-180" max="180" value="${Math.round(st.doc.reference.rotation || 0)}">
            </div>
            <div class="field"><label><span>Pos X</span><span>${Math.round(st.doc.reference.x)}</span></label>
              <input type="range" id="ref-x" min="0" max="${st.doc.width}" value="${Math.round(st.doc.reference.x)}">
            </div>
            <div class="field"><label><span>Pos Y</span><span>${Math.round(st.doc.reference.y)}</span></label>
              <input type="range" id="ref-y" min="0" max="${st.doc.height}" value="${Math.round(st.doc.reference.y)}">
            </div>
          </div>
          <div class="field"><label><span>Largura (px)</span><span>${Math.round(st.doc.reference.width)}</span></label>
            <input type="range" id="ref-w" min="120" max="${st.doc.width * 2}" value="${Math.round(st.doc.reference.width)}">
          </div>
          <div class="row wrap">
            <label class="row"><input type="checkbox" id="ref-vis" ${st.doc.reference.visible ? 'checked' : ''}><span>Visível</span></label>
            <label class="row"><input type="checkbox" id="ref-exp" ${st.doc.reference.exported ? 'checked' : ''}><span>Exportar</span></label>
            <button type="button" class="btn sm danger" id="ref-rem">Remover</button>
          </div>
        ` : `<p style="font-size:11px;color:var(--text-muted);margin:0">Envie um rascunho PNG para desenhar por cima.</p>`}
      </div>
    `;

    body.querySelectorAll('[data-apply-style]').forEach((b) => {
      b.onclick = async () => {
        const s = ATLAS_STYLES.find((x) => x.id === b.dataset.applyStyle);
        if (!s) return;
        if (tl) {
          await patchTc({
            coastStyle: s.coastStyle, coastWidth: s.coastWidth, coastColor: s.coastColor,
            rippleCount: s.rippleCount, innerBevel: s.innerBevel, shoreGlow: s.shoreGlow,
            hatchStrength: s.hatchStrength, rhumbLines: s.rhumbLines,
            landBaseTexture: s.landBaseTexture, oceanTexture: s.oceanTexture,
            hillshadeStrength: s.hillshadeStrength ?? 0.32, hillshadeAngle: s.hillshadeAngle ?? 315,
          });
        }
        await commands.applyLocal('doc.meta', {
          frame: { ...fr, style: s.frameStyle, compass: { ...(fr.compass || {}), style: s.compassStyle } },
          atmosphere: { ...(st.doc.atmosphere || {}), style: { preset: s.id, ...s.filters } },
        });
        renderSidebar();
        requestDraw();
      };
    });

    body.querySelector('#st-ocean').onchange = (e) => patchTc({ oceanTexture: e.target.value });
    body.querySelector('#st-land').onchange = (e) => patchTc({ landBaseTexture: e.target.value });
    body.querySelector('#st-cstyle').onchange = (e) => patchTc({ coastStyle: e.target.value });

    const bindTcRange = (sel, key, fmt) => {
      const el = body.querySelector(sel);
      if (!el) return;
      const updateLbl = (v) => {
        const sp = el.previousElementSibling?.querySelector('span:last-child');
        if (sp) sp.textContent = fmt(v);
      };
      el.oninput = (e) => {
        const v = Number(e.target.value);
        updateLbl(v);
        if (tl) {
          tl.terrainConfig = { ...(tl.terrainConfig || {}), [key]: v };
          requestDraw();
        }
      };
      el.onchange = (e) => {
        const v = Number(e.target.value);
        updateLbl(v);
        patchTc({ [key]: v });
      };
    };

    const bindStyleRange = (sel, key, fmt) => {
      const el = body.querySelector(sel);
      if (!el) return;
      const updateLbl = (v) => {
        const sp = el.previousElementSibling?.querySelector('span:last-child');
        if (sp) sp.textContent = fmt(v);
      };
      el.oninput = (e) => {
        const v = Number(e.target.value);
        updateLbl(v);
        st.doc.atmosphere = { ...(st.doc.atmosphere || {}), style: { ...f, [key]: v } };
        requestDraw();
      };
      el.onchange = (e) => {
        const v = Number(e.target.value);
        updateLbl(v);
        patchStyle({ [key]: v });
      };
    };

    bindTcRange('#st-cw', 'coastWidth', (v) => String(v));
    bindTcRange('#st-rc', 'rippleCount', (v) => String(v));
    bindTcRange('#st-sg', 'shoreGlow', (v) => `${Math.round(v * 100)}%`);
    bindTcRange('#st-ib', 'innerBevel', (v) => `${Math.round(v * 100)}%`);
    bindTcRange('#st-hs', 'hatchStrength', (v) => `${Math.round(v * 100)}%`);
    bindTcRange('#st-hsstr', 'hillshadeStrength', (v) => `${Math.round(v * 100)}%`);
    bindTcRange('#st-hsang', 'hillshadeAngle', (v) => `${Math.round(v)}°`);
    body.querySelector('#st-ccol').onchange = (e) => patchTc({ coastColor: e.target.value });
    body.querySelector('#st-rhumb').onchange = (e) => patchTc({ rhumbLines: e.target.checked });

    bindStyleRange('#fl-grain', 'paperGrain', (v) => `${Math.round(v * 100)}%`);
    bindStyleRange('#fl-vig', 'vignette', (v) => `${Math.round(v * 100)}%`);
    bindStyleRange('#fl-cld', 'clouds', (v) => `${Math.round(v * 100)}%`);
    bindStyleRange('#fl-warm', 'warmth', (v) => String(Math.round(v * 100)));
    bindStyleRange('#fl-sat', 'saturation', (v) => `${Math.round(v * 100)}%`);
    bindStyleRange('#fl-con', 'contrast', (v) => `${Math.round(v * 100)}%`);

    body.querySelector('#fr-style').onchange = (e) => patchFrame({ style: e.target.value });
    body.querySelector('#fr-comp').onchange = (e) => patchFrame({ compass: { ...(fr.compass || {}), style: e.target.value } });
    body.querySelector('#fr-sub').onchange = (e) => patchFrame({ subtitle: e.target.value.trim() || null });
    body.querySelector('#fr-title').onchange = (e) => patchFrame({ showTitle: e.target.checked });
    body.querySelector('#fr-cvis').onchange = (e) => patchFrame({ compass: { ...(fr.compass || {}), visible: e.target.checked } });
    body.querySelector('#fr-svis').onchange = (e) => patchFrame({ scaleBar: { ...(fr.scaleBar || {}), visible: e.target.checked } });

    body.querySelector('#ref-up').onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const bmp = await createImageBitmap(file);
        const cv = document.createElement('canvas');
        cv.width = bmp.width;
        cv.height = bmp.height;
        cv.getContext('2d').drawImage(bmp, 0, 0);
        const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
        const res = await api.uploadReferencePng(await blob.arrayBuffer());
        const im = new Image();
        im.onload = () => { setReferenceImg(im); requestDraw(); };
        im.src = res.url;
        await commands.applyLocal('doc.meta', {
          reference: {
            assetId: res.assetId, x: st.doc.width / 2, y: st.doc.height / 2,
            width: Math.min(st.doc.width, bmp.width), height: Math.min(st.doc.height, bmp.height),
            rotation: 0, opacity: 0.45, visible: true, exported: false,
          },
        });
        renderSidebar();
      } catch (err) { showToast(err.message || 'Erro ao enviar referência', 'err'); }
    };
    if (st.doc.reference) {
      const r = st.doc.reference;
      const ratio = (r.height || 100) / Math.max(1, r.width || 100);
      body.querySelector('#ref-op').onchange = (e) => commands.applyLocal('doc.meta', { reference: { ...r, opacity: Number(e.target.value) } });
      body.querySelector('#ref-rot').onchange = (e) => commands.applyLocal('doc.meta', { reference: { ...r, rotation: Number(e.target.value) } });
      body.querySelector('#ref-x').onchange = (e) => commands.applyLocal('doc.meta', { reference: { ...r, x: Number(e.target.value) } });
      body.querySelector('#ref-y').onchange = (e) => commands.applyLocal('doc.meta', { reference: { ...r, y: Number(e.target.value) } });
      body.querySelector('#ref-w').onchange = (e) => {
        const w = Number(e.target.value);
        commands.applyLocal('doc.meta', { reference: { ...r, width: w, height: Math.round(w * ratio) } });
      };
      body.querySelector('#ref-vis').onchange = (e) => commands.applyLocal('doc.meta', { reference: { ...r, visible: e.target.checked } });
      body.querySelector('#ref-exp').onchange = (e) => commands.applyLocal('doc.meta', { reference: { ...r, exported: e.target.checked } });
      body.querySelector('#ref-rem').onclick = () => { setReferenceImg(null); commands.applyLocal('doc.meta', { reference: 'remove' }).then(renderSidebar); };
    }
    return;
  }

  if (sidebarTab === 'layers') {
    const objCount = st.doc.layers.filter((x) => x.kind === 'objects').length;
    const clipPolys = (st.doc.objects || []).filter((o) => o.type === 'polygon' && (o.points?.length || 0) >= 3);
    const BLEND_MODES = [
      ['source-over', 'Normal'],
      ['multiply', 'Multiplicar (Multiply)'],
      ['screen', 'Tela (Screen)'],
      ['overlay', 'Sobrepor (Overlay)'],
      ['soft-light', 'Luz Suave (Soft Light)'],
      ['hard-light', 'Luz Forte (Hard Light)'],
      ['color-burn', 'Superexposição (Burn)'],
      ['color-dodge', 'Subexposição (Dodge)'],
      ['darken', 'Escurecer (Darken)'],
      ['lighten', 'Clarear (Lighten)'],
      ['color', 'Cor (Color)'],
      ['luminosity', 'Luminosidade'],
    ];
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title">
          <span>Camadas (${st.doc.layers.length}/50)</span>
          <button type="button" class="btn sm portal" id="add-layer-btn">+ Camada</button>
        </div>
        ${[...st.doc.layers].reverse().map((l) => `
          <div class="layer-card ${st.activeLayerId === l.id ? 'active' : ''}" data-lid="${escAttr(l.id)}">
            <div class="row">
              <span class="layer-kind">${escHtml(l.kind)}</span>
              <input class="layer-name-inp grow" data-lname="${escAttr(l.id)}" value="${escAttr(l.name)}">
              <button type="button" class="btn sm" data-up="${escAttr(l.id)}" title="Subir">↑</button>
              <button type="button" class="btn sm" data-dn="${escAttr(l.id)}" title="Descer">↓</button>
              <button type="button" class="btn sm" data-vis="${escAttr(l.id)}" title="Visibilidade">${l.visible ? '👁' : '🚫'}</button>
              <button type="button" class="btn sm" data-lock="${escAttr(l.id)}" title="Bloquear">${l.locked ? '🔒' : '🔓'}</button>
              ${(l.kind !== 'objects' || objCount > 1) && st.doc.layers.length > 1 ? `<button type="button" class="btn sm danger" data-ldel="${escAttr(l.id)}" title="Excluir">✕</button>` : ''}
            </div>
            ${st.activeLayerId === l.id ? `
              <div class="row wrap" style="margin-top:6px;gap:6px">
                <span style="font-size:10.5px;color:var(--text-muted)">Opac.</span>
                <input type="range" class="grow" data-lop="${escAttr(l.id)}" min="0.1" max="1" step="0.05" value="${l.opacity ?? 1}">
                <select data-lbm="${escAttr(l.id)}" style="width:auto;padding:2px 4px;font-size:10.5px">
                  ${BLEND_MODES.map(([val, lbl]) => `<option value="${escAttr(val)}" ${l.blendMode === val ? 'selected' : ''}>${escHtml(lbl)}</option>`).join('')}
                </select>
                ${l.kind === 'objects' ? `<label class="row" style="font-size:10.5px"><input type="checkbox" data-ysort="${escAttr(l.id)}" ${l.ySort ? 'checked' : ''}><span>Y-Sort</span></label>` : ''}
              </div>
              <div class="row wrap" style="margin-top:6px;gap:6px">
                <span style="font-size:10.5px;color:var(--text-muted)">Máscara:</span>
                <select data-lclip="${escAttr(l.id)}" class="grow" style="width:auto;padding:2px 4px;font-size:10.5px">
                  <option value="">Sem máscara</option>
                  ${clipPolys.map((p, idx) => `<option value="${escAttr(p.id)}" ${l.clipPolygonId === p.id ? 'selected' : ''}>${escHtml(p.name || `Região #${idx + 1}`)}</option>`).join('')}
                </select>
                ${l.clipPolygonId ? `<label class="row" style="font-size:10.5px"><input type="checkbox" data-lcinv="${escAttr(l.id)}" ${l.clipInvert ? 'checked' : ''}><span>Inverter</span></label>` : ''}
              </div>
            ` : ''}
          </div>
        `).join('')}
      </div>
      <div class="section-card">
        <div class="section-title"><span>Visibilidade e Tema da UI</span></div>
        <div class="field">
          <label><span>Acesso do Mapa</span></label>
          <select id="vis-select" ${st.isOwner ? '' : 'disabled'}>
            <option value="private" ${st.meta?.visibility === 'private' ? 'selected' : ''}>Privado (só eu)</option>
            <option value="shared" ${st.meta?.visibility === 'shared' ? 'selected' : ''}>Compartilhado (ver/duplicar)</option>
            <option value="collab" ${st.meta?.visibility === 'collab' ? 'selected' : ''}>Colaborativo (editar juntos)</option>
          </select>
        </div>
        <button type="button" class="btn" id="toggle-theme-btn">Alternar Tema (${st.theme === 'noiteindigo' ? 'Noite índigo' : 'Ateliê'})</button>
      </div>
    `;
    body.querySelectorAll('[data-lid]').forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest('button, input, label, select')) return;
        store.set({ activeLayerId: el.dataset.lid });
        renderSidebar();
      };
    });
    body.querySelectorAll('[data-lname]').forEach((inp) => {
      inp.onchange = () => commands.applyLocal('layer.patch', { id: inp.dataset.lname, patch: { name: inp.value.trim() || 'Camada' } });
    });
    body.querySelectorAll('[data-vis]').forEach((b) => {
      b.onclick = () => {
        const l = st.doc.layers.find((x) => x.id === b.dataset.vis);
        commands.applyLocal('layer.patch', { id: l.id, patch: { visible: !l.visible } }).then(renderSidebar);
      };
    });
    body.querySelectorAll('[data-lock]').forEach((b) => {
      b.onclick = () => {
        const l = st.doc.layers.find((x) => x.id === b.dataset.lock);
        commands.applyLocal('layer.patch', { id: l.id, patch: { locked: !l.locked } }).then(renderSidebar);
      };
    });
    body.querySelectorAll('[data-ldel]').forEach((b) => {
      b.onclick = () => {
        if (!confirm('Excluir esta camada? Objetos serão movidos para outra camada do mesmo tipo.')) return;
        commands.applyLocal('layer.delete', { id: b.dataset.ldel }).then(renderSidebar);
      };
    });
    body.querySelectorAll('[data-lop]').forEach((inp) => {
      inp.onchange = () => commands.applyLocal('layer.patch', { id: inp.dataset.lop, patch: { opacity: Number(inp.value) } });
    });
    body.querySelectorAll('[data-lbm]').forEach((sel) => {
      sel.onchange = () => commands.applyLocal('layer.patch', { id: sel.dataset.lbm, patch: { blendMode: sel.value } });
    });
    body.querySelectorAll('[data-ysort]').forEach((chk) => {
      chk.onchange = () => commands.applyLocal('layer.patch', { id: chk.dataset.ysort, patch: { ySort: chk.checked } });
    });
    body.querySelectorAll('[data-lclip]').forEach((sel) => {
      sel.onchange = () => commands.applyLocal('layer.patch', { id: sel.dataset.lclip, patch: { clipPolygonId: sel.value || null } }).then(renderSidebar);
    });
    body.querySelectorAll('[data-lcinv]').forEach((chk) => {
      chk.onchange = () => commands.applyLocal('layer.patch', { id: chk.dataset.lcinv, patch: { clipInvert: chk.checked } });
    });
    body.querySelectorAll('[data-up],[data-dn]').forEach((b) => {
      b.onclick = () => {
        const lid = b.dataset.up || b.dataset.dn;
        const delta = b.dataset.up ? 1 : -1;
        const ids = st.doc.layers.map((x) => x.id);
        const i = ids.indexOf(lid);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        commands.applyLocal('layer.reorder', { order: ids }).then(renderSidebar);
      };
    });
    body.querySelector('#add-layer-btn').onclick = async () => {
      const n = st.doc.layers.length + 1;
      await commands.applyLocal('layer.add', {
        layer: { id: `l_${Date.now()}`, name: `Camada ${n}`, kind: 'objects', visible: true, locked: false, opacity: 1, blendMode: 'source-over', ySort: true },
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
        <div class="grid-2col">
          <div class="field"><label><span>Célula (px)</span><span>${g.cellPx || 70}</span></label>
            <input type="range" id="grid-cell" min="24" max="200" value="${g.cellPx || 70}">
          </div>
          <div class="field"><label><span>Opacidade</span><span>${Math.round((g.opacity ?? 0.25) * 100)}%</span></label>
            <input type="range" id="grid-op" min="0.05" max="0.9" step="0.05" value="${g.opacity ?? 0.25}">
          </div>
        </div>
        <div class="field"><label><span>Alinhamento (Snap)</span></label>
          <select id="grid-snap">
            <option value="off" ${g.snap === 'off' ? 'selected' : ''}>Livre</option>
            <option value="full" ${g.snap === 'full' ? 'selected' : ''}>Célula inteira</option>
            <option value="half" ${g.snap === 'half' ? 'selected' : ''}>Meia célula (OmniVTT)</option>
          </select>
        </div>
        <div class="field"><label><span>Rótulo de Escala (Barra / Régua)</span></label>
          <input type="text" id="grid-scale" value="${escAttr(g.scaleLabel || '50 km')}">
        </div>
      </div>
      <div class="section-card">
        <div class="section-title"><span>OmniVTT</span></div>
        <div class="field"><label><span>Projeção inicial</span></label>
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
    body.querySelector('#grid-op').onchange = (e) => saveGrid({ opacity: Number(e.target.value) });
    body.querySelector('#grid-scale').onchange = (e) => saveGrid({ scaleLabel: e.target.value.trim() || '50 km' });
    body.querySelector('#omni-view').onchange = (e) => commands.applyLocal('doc.meta', {
      atmosphere: { ...st.doc.atmosphere, omniView: e.target.value },
    });
    return;
  }

  const tool = st.activeTool;

  if (tool === 'select') {
    renderSelectInspector(body, st, ctx);
    return;
  }

  if (tool === 'mask') {
    const tl = st.doc.layers.find((l) => l.kind === 'terrain');
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Esculpir Continentes (Máscara)</span></div>
        <div class="grid-2col" style="gap:6px">
          <button type="button" class="btn sm ${st.maskOp === 'land' ? 'portal' : ''}" data-mop="land">+ Terra</button>
          <button type="button" class="btn sm ${st.maskOp === 'water' ? 'portal' : ''}" data-mop="water">− Mar</button>
          <button type="button" class="btn sm ${st.maskOp === 'erode' ? 'portal' : ''}" data-mop="erode">⚡ Erodor</button>
          <button type="button" class="btn sm ${st.maskOp === 'river_carve' ? 'portal' : ''}" data-mop="river_carve">〰 Canal</button>
        </div>
        ${st.maskOp === 'erode' ? `
          <div class="field"><label><span>Tendência Costeira</span><span>${st.erosionBias < -0.15 ? 'Fiordes' : st.erosionBias > 0.15 ? 'Penínsulas' : 'Natural'}</span></label>
            <input type="range" id="br-ebias" min="-1" max="1" step="0.1" value="${st.erosionBias ?? 0}">
          </div>
          <p style="font-size:11px;color:var(--text-muted);margin:0">Arraste sobre qualquer costa existente para esculpir fiordes, enseadas e ilhotas fractais em tempo real.</p>
        ` : ''}
        <div class="row">
          <button type="button" class="btn sm grow ${st.maskShape === 'fractal' ? 'portal' : ''}" data-msh="fractal">Costa Fractal</button>
          <button type="button" class="btn sm grow ${st.maskShape === 'circle' ? 'portal' : ''}" data-msh="circle">Círculo Liso</button>
        </div>
        <div class="field"><label><span>Tamanho do Pincel</span><span>${st.brushSize}px</span></label>
          <input type="range" id="br-size" min="14" max="420" value="${st.brushSize}">
        </div>
        <div class="field"><label><span>Rugosidade Costeira</span><span>${Math.round(st.brushRoughness * 100)}%</span></label>
          <input type="range" id="br-rough" min="0" max="1" step="0.05" value="${st.brushRoughness}">
        </div>
        <div class="row">
          <button type="button" class="btn sm grow" id="mask-fill">🗺 Preencher Tudo</button>
          <button type="button" class="btn sm danger grow" id="mask-clear">🌊 Limpar Terra</button>
        </div>
      </div>
      <div class="section-card">
        <div class="section-title"><span>Gerador Procedural</span></div>
        <button type="button" class="btn primary" id="open-gen-btn">✨ Abrir Estúdio de Geração de Mundo</button>
      </div>
    `;
    body.querySelectorAll('[data-mop]').forEach((b) => {
      b.onclick = () => { store.set({ maskOp: b.dataset.mop, terrainMode: b.dataset.mop === 'land' ? 'land' : 'water' }); renderSidebar(); };
    });
    body.querySelectorAll('[data-msh]').forEach((b) => {
      b.onclick = () => { store.set({ maskShape: b.dataset.msh }); renderSidebar(); };
    });
    body.querySelector('#br-size').oninput = (e) => {
      store.set({ brushSize: Number(e.target.value) });
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}px`;
    };
    body.querySelector('#br-rough').oninput = (e) => {
      store.set({ brushRoughness: Number(e.target.value) });
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`;
    };
    body.querySelector('#br-ebias')?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      store.set({ erosionBias: v });
      e.target.previousElementSibling.querySelector('span:last-child').textContent = v < -0.15 ? 'Fiordes' : v > 0.15 ? 'Penínsulas' : 'Natural';
    });
    body.querySelector('#mask-fill').onclick = async () => {
      if (!tl) return;
      chunks.fillAllLand(tl.id, false);
      await flushDirtyTerrain();
      requestDraw();
    };
    body.querySelector('#mask-clear').onclick = async () => {
      if (!tl || !confirm('Limpar toda a massa terrestre para mar aberto?')) return;
      chunks.clearAllLand(tl.id);
      await flushDirtyTerrain();
      requestDraw();
    };
    body.querySelector('#open-gen-btn').onclick = () => openNewMap('atlas');
    return;
  }

  if (tool === 'paint') {
    const allTex = listAllTextures();
    const cats = st.paintTarget === 'water_paint' ? ['ocean'] : st.doc.mode === 'battlemap' ? ['tactical', 'biome'] : ['biome', 'parchment'];
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Textura de Terreno / Oceano</span>
          <label class="btn sm" style="cursor:pointer">+ Textura<input type="file" id="up-tex" accept=".png,.webp,.jpg" hidden></label>
        </div>
        <div class="row">
          <button type="button" class="btn grow ${st.paintTarget === 'paint' ? 'portal' : ''}" data-pt="paint">⛰ Pintar Terra</button>
          <button type="button" class="btn grow ${st.paintTarget === 'water_paint' ? 'portal' : ''}" data-pt="water_paint">🌊 Pintar Mar</button>
        </div>
        ${renderTextureGrid(allTex, st.paintTextureId, cats)}
        <div class="grid-2col">
          <div class="field"><label><span>Tamanho</span><span>${st.brushSize}px</span></label>
            <input type="range" id="br-size" min="16" max="420" value="${st.brushSize}">
          </div>
          <div class="field"><label><span>Opacidade</span><span>${Math.round(st.brushOpacity * 100)}%</span></label>
            <input type="range" id="br-op" min="0.05" max="1" step="0.05" value="${st.brushOpacity}">
          </div>
          <div class="field"><label><span>Suavidade</span><span>${Math.round(st.brushSoftness * 100)}%</span></label>
            <input type="range" id="br-soft" min="0.05" max="1" step="0.05" value="${st.brushSoftness}">
          </div>
          <div class="field"><label><span>Escala Textura</span><span>${st.textureScale}×</span></label>
            <input type="range" id="br-tsc" min="0.4" max="2.5" step="0.1" value="${st.textureScale}">
          </div>
        </div>
      </div>
    `;
    body.querySelectorAll('[data-pt]').forEach((b) => {
      b.onclick = () => {
        const nextId = b.dataset.pt === 'water_paint' ? 'ocean_turquoise' : 'grass_lush';
        store.set({ paintTarget: b.dataset.pt, paintTextureId: nextId });
        renderSidebar();
      };
    });
    body.querySelectorAll('[data-texid]').forEach((b) => {
      b.onclick = () => { store.set({ paintTextureId: b.dataset.texid, terrainPreset: b.dataset.texid }); renderSidebar(); };
    });
    body.querySelector('#br-size').oninput = (e) => {
      store.set({ brushSize: Number(e.target.value) });
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}px`;
    };
    body.querySelector('#br-op').oninput = (e) => {
      store.set({ brushOpacity: Number(e.target.value) });
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`;
    };
    body.querySelector('#br-soft').oninput = (e) => {
      store.set({ brushSoftness: Number(e.target.value) });
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`;
    };
    body.querySelector('#br-tsc').oninput = (e) => {
      store.set({ textureScale: Number(e.target.value) });
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}×`;
    };
    body.querySelector('#up-tex').onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const bmp = await createImageBitmap(file);
      const id = `tex_usr_${Date.now()}`;
      registerCustomTexture(id, file.name.replace(/\.[^.]+$/, ''), bmp);
      store.set({ paintTextureId: id });
      showToast('Textura personalizada pronta!');
      renderSidebar();
    };
    return;
  }

  if (tool === 'symbols') {
    const pack = st.packs.find((p) => p.id === st.activePackId) || st.packs[0];
    const assets = pack?.assets || [];
    const cats = ['all', ...new Set(assets.map((a) => a.category))];
    const q = (st.symbolSearch || '').trim().toLowerCase();
    const filtered = assets.filter((a) => {
      if (st.symbolCategory !== 'all' && a.category !== st.symbolCategory) return false;
      if (q && !a.name.toLowerCase().includes(q) && !(a.tags || []).some((t) => t.toLowerCase().includes(q))) return false;
      return true;
    });

    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Símbolos e Carimbos</span>
          <label class="btn sm" style="cursor:pointer">+ Subir PNG/SVG<input type="file" id="up-sym" accept=".png,.webp,.svg" hidden></label>
        </div>
        <select id="pack-sel">
          ${st.packs.map((p) => `<option value="${escAttr(p.id)}" ${p.id === pack?.id ? 'selected' : ''}>${escHtml(p.name)} (${p.assets.length})</option>`).join('')}
        </select>
        <input type="text" id="sym-q" value="${escAttr(st.symbolSearch)}" placeholder="Buscar montanha, cidade, dragão…">
        <div class="row wrap">
          ${cats.map((c) => `<button type="button" class="btn sm ${st.symbolCategory === c ? 'portal' : ''}" data-scat="${escAttr(c)}">${c === 'all' ? 'Todos' : escHtml(c)}</button>`).join('')}
        </div>
        <div class="row">
          <button type="button" class="btn sm grow ${st.symbolStampMode === 'single' ? 'portal' : ''}" data-smode="single">1× Único</button>
          <button type="button" class="btn sm grow ${st.symbolStampMode === 'scatter' ? 'portal' : ''}" data-smode="scatter">✦ Dispersão</button>
          <button type="button" class="btn sm grow ${st.symbolStampMode === 'path' ? 'portal' : ''}" data-smode="path">〰 Em Linha</button>
        </div>
        <div class="grid-2col">
          <div class="field"><label><span>Tamanho</span><span>${st.symbolSize}px</span></label>
            <input type="range" id="sym-sz" min="24" max="260" value="${st.symbolSize}">
          </div>
          <div class="field"><label><span>Rotação</span><span>${st.symbolRotation}°</span></label>
            <input type="range" id="sym-rot" min="-180" max="180" value="${st.symbolRotation}">
          </div>
          <div class="field"><label><span>Integração Solo</span><span>${Math.round(st.symbolGroundBlend * 100)}%</span></label>
            <input type="range" id="sym-gb" min="0" max="1" step="0.05" value="${st.symbolGroundBlend}">
          </div>
          <div class="field"><label><span>Força Tinta</span><span>${Math.round(st.symbolTintStrength * 100)}%</span></label>
            <input type="range" id="sym-tstr" min="0" max="0.8" step="0.05" value="${st.symbolTintStrength}">
          </div>
          <div class="field"><label><span>Harmonização</span><span>${Math.round((st.symbolHarmonize ?? 0.45) * 100)}%</span></label>
            <input type="range" id="sym-harm" min="0" max="1" step="0.05" value="${st.symbolHarmonize ?? 0.45}">
          </div>
          <div class="field"><label><span>Saturação</span><span>${Math.round((st.symbolSat ?? 1) * 100)}%</span></label>
            <input type="range" id="sym-sat" min="0.2" max="1.8" step="0.05" value="${st.symbolSat ?? 1}">
          </div>
          <div class="field"><label><span>Brilho</span><span>${Math.round((st.symbolBri ?? 1) * 100)}%</span></label>
            <input type="range" id="sym-bri" min="0.5" max="1.6" step="0.05" value="${st.symbolBri ?? 1}">
          </div>
        </div>
        <div class="row wrap">
          <label class="row"><span style="font-size:11px">Tinta</span><input type="color" id="sym-tint" value="${escAttr(st.symbolTint)}"></label>
          <label class="row"><input type="checkbox" id="chk-ag" ${st.autoGround ? 'checked' : ''}><span>Auto-Terreno</span></label>
          <label class="row"><input type="checkbox" id="chk-pr" ${st.protectRivers ? 'checked' : ''}><span>Proteger Rios</span></label>
          <label class="row"><input type="checkbox" id="chk-land" ${st.scatterLandOnly ? 'checked' : ''}><span>Só em Terra</span></label>
          <label class="row"><input type="checkbox" id="chk-sh" ${st.symbolShadow ? 'checked' : ''}><span>Sombra</span></label>
        </div>
        ${st.symbolStampMode === 'scatter' ? `
          <div class="grid-2col">
            <div class="field"><label><span>Densidade</span><span>${st.scatterDensity}</span></label>
              <input type="range" id="sc-den" min="1" max="16" value="${st.scatterDensity}">
            </div>
            <div class="field"><label><span>Espaçamento</span><span>${st.scatterSpacing}px</span></label>
              <input type="range" id="sc-sp" min="12" max="90" value="${st.scatterSpacing}">
            </div>
          </div>
        ` : st.symbolStampMode === 'path' ? `
          <div class="grid-2col">
            <div class="field"><label><span>Espaçamento</span><span>${st.stampPathSpacing}px</span></label>
              <input type="range" id="sp-spc" min="18" max="140" value="${st.stampPathSpacing}">
            </div>
            <div class="field"><label><span>Variação Pos.</span><span>${st.stampPathJitter}px</span></label>
              <input type="range" id="sp-jit" min="0" max="30" value="${st.stampPathJitter}">
            </div>
          </div>
          <label class="row"><input type="checkbox" id="sp-al" ${st.stampPathAlign ? 'checked' : ''}><span>Rotacionar seguindo o traço</span></label>
        ` : ''}
      </div>
      <div class="symbol-grid">
        ${filtered.map((a) => `
          <div class="symbol-card ${st.activeAssetId === a.id ? 'active' : ''}" data-aid="${escAttr(a.id)}" title="${escAttr(a.name)}">
            <canvas class="sym-thumb" width="52" height="52" data-crop-pack="${escAttr(pack.id)}" data-crop-asset="${escAttr(a.id)}"></canvas>
            <span>${escHtml(a.name)}</span>
          </div>
        `).join('')}
      </div>
    `;
    hydrateSymbolThumbnails(body, images);
    body.querySelector('#pack-sel').onchange = (e) => {
      const p = st.packs.find((x) => x.id === e.target.value);
      store.set({ activePackId: p.id, activeAssetId: p.assets[0]?.id || '', symbolCategory: 'all' });
      renderSidebar();
    };
    body.querySelector('#sym-q').oninput = (e) => {
      store.set({ symbolSearch: e.target.value });
      renderSidebar();
      const qEl = document.getElementById('sym-q');
      qEl?.focus();
      qEl?.setSelectionRange(qEl.value.length, qEl.value.length);
    };
    body.querySelectorAll('[data-scat]').forEach((b) => {
      b.onclick = () => { store.set({ symbolCategory: b.dataset.scat }); renderSidebar(); };
    });
    body.querySelectorAll('[data-smode]').forEach((b) => {
      b.onclick = () => {
        const m = b.dataset.smode;
        store.set({ symbolStampMode: m, scatterMode: m === 'scatter' });
        renderSidebar();
      };
    });
    body.querySelector('#sym-sz').oninput = (e) => { store.set({ symbolSize: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}px`; };
    body.querySelector('#sym-rot').oninput = (e) => { store.set({ symbolRotation: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}°`; };
    body.querySelector('#sym-gb').oninput = (e) => { store.set({ symbolGroundBlend: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`; };
    body.querySelector('#sym-tstr').oninput = (e) => { store.set({ symbolTintStrength: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`; };
    body.querySelector('#sym-harm').oninput = (e) => { store.set({ symbolHarmonize: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`; };
    body.querySelector('#sym-sat').oninput = (e) => { store.set({ symbolSat: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`; };
    body.querySelector('#sym-bri').oninput = (e) => { store.set({ symbolBri: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`; };
    body.querySelector('#sym-tint').onchange = (e) => store.set({ symbolTint: e.target.value, symbolTintStrength: Math.max(0.35, st.symbolTintStrength) });
    body.querySelector('#chk-ag').onchange = (e) => store.set({ autoGround: e.target.checked });
    body.querySelector('#chk-pr').onchange = (e) => store.set({ protectRivers: e.target.checked });
    body.querySelector('#chk-land').onchange = (e) => store.set({ scatterLandOnly: e.target.checked });
    body.querySelector('#chk-sh').onchange = (e) => store.set({ symbolShadow: e.target.checked });
    if (st.symbolStampMode === 'scatter') {
      body.querySelector('#sc-den').oninput = (e) => { store.set({ scatterDensity: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = e.target.value; };
      body.querySelector('#sc-sp').oninput = (e) => { store.set({ scatterSpacing: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}px`; };
    } else if (st.symbolStampMode === 'path') {
      body.querySelector('#sp-spc').oninput = (e) => { store.set({ stampPathSpacing: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}px`; };
      body.querySelector('#sp-jit').oninput = (e) => { store.set({ stampPathJitter: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}px`; };
      body.querySelector('#sp-al').onchange = (e) => store.set({ stampPathAlign: e.target.checked });
    }
    body.querySelectorAll('[data-aid]').forEach((el) => {
      el.onclick = () => {
        const def = images.getAssetDef(pack.id, el.dataset.aid);
        store.set({ activeAssetId: el.dataset.aid, symbolSize: def?.defaultSize || st.symbolSize });
        renderSidebar();
      };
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
    return;
  }

  if (tool === 'ruler') {
    const metrics = computeTravelMetrics(st.rulerPoints || [], st.doc.grid);
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Régua de Viagem RPG</span></div>
        <p style="font-size:11.5px;color:var(--text-muted);margin:0">
          Clique no mapa para marcar pontos da rota. Botão direito ou Esc limpa a régua.
        </p>
        ${(st.rulerPoints?.length || 0) >= 2 ? `
          <div class="layer-card">
            <strong>Distância Total: ${metrics.totalDistance >= 10 ? Math.round(metrics.totalDistance) : metrics.totalDistance.toFixed(1)} ${escHtml(metrics.unit)}</strong>
            <div style="font-size:11px;color:var(--text-muted);margin-top:6px;line-height:1.55">
              🚶 A pé (4 km/h): <strong>${escHtml(metrics.travel.foot)}</strong><br>
              🏃 Marcha forçada: <strong>${escHtml(metrics.travel.forced)}</strong><br>
              🐎 A cavalo: <strong>${escHtml(metrics.travel.mounted)}</strong><br>
              🛒 Carroça / Caravana: <strong>${escHtml(metrics.travel.wagon)}</strong><br>
              ⛵ Navio / Embarcação: <strong>${escHtml(metrics.travel.ship)}</strong>
            </div>
          </div>
          <button type="button" class="btn sm danger" id="ruler-clear">Limpar Medição</button>
        ` : `<p style="font-size:11.5px;color:var(--accent-2);margin:0">Marque pelo menos 2 pontos no mapa.</p>`}
      </div>
    `;
    body.querySelector('#ruler-clear')?.addEventListener('click', () => {
      store.set({ rulerPoints: [] });
      renderSidebar();
      requestDraw();
    });
    return;
  }

  if (tool === 'crop') {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Recorte Regional (Zoom-to-Detail)</span></div>
        <p style="font-size:12px;color:var(--text-muted);margin:0">
          Clique e arraste um retângulo sobre qualquer região do mapa-múndi.<br><br>
          O Cartógrafo cria um novo Atlas ampliado preservando costas, biomas pintados, rios, cidades e recalculando a escala proporcionalmente!
        </p>
      </div>
    `;
    return;
  }

  if (tool === 'path') {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Rios, Estradas & Fronteiras</span></div>
        <div class="row">
          <button type="button" class="btn grow ${st.pathMode === 'freehand' ? 'portal' : ''}" data-pm="freehand">〰 Traço Livre</button>
          <button type="button" class="btn grow ${st.pathMode === 'click' ? 'portal' : ''}" data-pm="click">⌖ Clique-a-Clique</button>
        </div>
        <div class="row wrap">
          ${PATH_PRESETS.map((p) => `<button type="button" class="btn sm ${st.pathPreset === p.id ? 'portal' : ''}" data-pp="${escAttr(p.id)}">${escHtml(p.name)}</button>`).join('')}
        </div>
        <div class="grid-2col">
          <div class="field"><label><span>Largura</span><span>${st.pathWidth}px</span></label>
            <input type="range" id="pa-w" min="1.5" max="28" step="0.5" value="${st.pathWidth}">
          </div>
          <div class="field"><label><span>Cor Principal</span></label>
            <input type="color" id="pa-c" value="${escAttr(st.pathColor)}">
          </div>
        </div>
        ${(st.pathPreset === 'road' || st.pathPreset === 'trail') ? `
          <div class="field"><label><span>Textura da Estrada</span></label>
            <select id="pa-rtex">
              ${ROAD_TEXTURES.map((rt) => `<option value="${escAttr(rt.id)}" ${(st.roadTexture || 'dirt_track') === rt.id ? 'selected' : ''}>${escHtml(rt.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label><span>Fusão no Terreno</span><span>${Math.round((st.roadBlend ?? 0.7) * 100)}%</span></label>
            <input type="range" id="pa-rblend" min="0" max="1" step="0.05" value="${st.roadBlend ?? 0.7}">
          </div>
        ` : st.pathPreset === 'river' ? `
          <div class="field"><label><span>Estilo do Rio</span></label>
            <select id="pa-rivstyle">
              <option value="carved" ${(st.riverStyle || 'carved') === 'carved' ? 'selected' : ''}>Esculpido no Terreno (Natural)</option>
              <option value="flat" ${st.riverStyle === 'flat' ? 'selected' : ''}>Traço Plano</option>
            </select>
          </div>
          <div class="grid-2col">
            <div class="field"><label><span>Margem</span><span>${Math.round((st.riverBankWidth ?? 0.55) * 100)}%</span></label>
              <input type="range" id="pa-rbank" min="0" max="1.4" step="0.05" value="${st.riverBankWidth ?? 0.55}">
            </div>
            <label class="row" style="align-self:end;padding-bottom:6px"><input type="checkbox" id="pa-rdelta" ${st.riverDeltaFlare !== false ? 'checked' : ''}><span>Foz em Delta</span></label>
          </div>
        ` : ''}
        <p style="font-size:11px;color:var(--text-muted);margin:0">
          ${st.pathMode === 'click' ? 'Clique dentro do mapa e dê <strong>duplo-clique</strong> (ou Enter) para finalizar.' : 'Pressione e arraste no mapa para desenhar o caminho suave.'}
        </p>
      </div>
      <div class="section-card">
        <div class="section-title"><span>Estradas Automáticas (A*)</span></div>
        <label class="row"><input type="checkbox" id="road-bridges" ${st.roadAutoBridges !== false ? 'checked' : ''}><span>Pontes automáticas nos rios</span></label>
        <button type="button" class="btn primary" id="gen-roads-btn">🛤 Gerar Estradas A* entre Cidades</button>
        <p style="font-size:11px;color:var(--text-muted);margin:0">Liga cidades, vilas, castelos e portos desviando de montanhas e mares.</p>
      </div>
    `;
    body.querySelectorAll('[data-pm]').forEach((b) => { b.onclick = () => { store.set({ pathMode: b.dataset.pm }); renderSidebar(); }; });
    body.querySelectorAll('[data-pp]').forEach((b) => {
      b.onclick = () => {
        const p = PATH_PRESETS.find((x) => x.id === b.dataset.pp);
        store.set({
          pathPreset: p.id,
          pathWidth: p.width,
          pathTaperStart: p.taperStart,
          pathTaperEnd: p.taperEnd,
          pathColor: p.color,
          pathOutlineColor: p.outlineColor,
          pathOutlineWidth: p.outlineWidth,
          ...(p.roadTexture ? { roadTexture: p.roadTexture } : {}),
        });
        renderSidebar();
      };
    });
    body.querySelector('#pa-w').oninput = (e) => { store.set({ pathWidth: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}px`; };
    body.querySelector('#pa-c').onchange = (e) => store.set({ pathColor: e.target.value });
    body.querySelector('#pa-rtex')?.addEventListener('change', (e) => store.set({ roadTexture: e.target.value }));
    body.querySelector('#pa-rblend')?.addEventListener('input', (e) => {
      store.set({ roadBlend: Number(e.target.value) });
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`;
    });
    body.querySelector('#pa-rivstyle')?.addEventListener('change', (e) => store.set({ riverStyle: e.target.value }));
    body.querySelector('#pa-rbank')?.addEventListener('input', (e) => {
      store.set({ riverBankWidth: Number(e.target.value) });
      e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`;
    });
    body.querySelector('#pa-rdelta')?.addEventListener('change', (e) => store.set({ riverDeltaFlare: e.target.checked }));
    body.querySelector('#road-bridges').onchange = (e) => store.set({ roadAutoBridges: e.target.checked });
    body.querySelector('#gen-roads-btn').onclick = () => ctx.generateAutoRoads?.();
    return;
  }

  if (tool === 'region') {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Regiões & Reinos Políticos</span></div>
        <div class="row wrap">
          ${REGION_PRESETS.map((r) => `<button type="button" class="btn sm ${st.regionPreset === r.id ? 'portal' : ''}" data-rp="${escAttr(r.id)}">${escHtml(r.name)}</button>`).join('')}
        </div>
        <div class="grid-2col">
          <div class="field"><label><span>Preenchimento</span></label><input type="color" id="rg-fc" value="${escAttr(st.regionFillColor)}"></div>
          <div class="field"><label><span>Borda</span></label><input type="color" id="rg-sc" value="${escAttr(st.regionStrokeColor)}"></div>
          <div class="field"><label><span>Opacidade</span><span>${Math.round(st.regionOpacity * 100)}%</span></label>
            <input type="range" id="rg-op" min="0.08" max="0.85" step="0.04" value="${st.regionOpacity}">
          </div>
          <div class="field"><label><span>Hachura</span></label>
            <select id="rg-hat">
              <option value="none" ${st.regionHatch === 'none' ? 'selected' : ''}>Lisa</option>
              <option value="hatch-diag" ${st.regionHatch === 'hatch-diag' ? 'selected' : ''}>Diagonal</option>
              <option value="hatch-cross" ${st.regionHatch === 'hatch-cross' ? 'selected' : ''}>Cruzada</option>
              <option value="dots" ${st.regionHatch === 'dots' ? 'selected' : ''}>Pontos</option>
              <option value="waves" ${st.regionHatch === 'waves' ? 'selected' : ''}>Ondas</option>
            </select>
          </div>
        </div>
        <p style="font-size:11px;color:var(--text-muted);margin:0">Clique pontos dentro do mapa para traçar o contorno do reino e dê <strong>duplo-clique</strong> para fechar.</p>
      </div>
    `;
    body.querySelectorAll('[data-rp]').forEach((b) => {
      b.onclick = () => {
        const r = REGION_PRESETS.find((x) => x.id === b.dataset.rp);
        store.set({ regionPreset: r.id, regionFillColor: r.fillColor, regionStrokeColor: r.strokeColor, regionOpacity: r.opacity, regionHatch: r.hatch, regionGlow: r.glow });
        renderSidebar();
      };
    });
    body.querySelector('#rg-fc').onchange = (e) => store.set({ regionFillColor: e.target.value });
    body.querySelector('#rg-sc').onchange = (e) => store.set({ regionStrokeColor: e.target.value });
    body.querySelector('#rg-op').oninput = (e) => { store.set({ regionOpacity: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(e.target.value * 100)}%`; };
    body.querySelector('#rg-hat').onchange = (e) => store.set({ regionHatch: e.target.value });
    return;
  }

  if (tool === 'text') {
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Tipografia Cartográfica</span></div>
        <div class="row wrap">
          <button type="button" class="btn sm grow ${st.textMode !== 'spline' ? 'portal' : ''}" data-tmode="point">⌖ Ponto / Arco</button>
          <button type="button" class="btn sm grow ${st.textMode === 'spline' ? 'portal' : ''}" data-tmode="spline">〰 Curva Livre</button>
        </div>
        <div class="row wrap">
          ${TEXT_PRESETS.map((tp) => `<button type="button" class="btn sm ${st.textPreset === tp.id ? 'portal' : ''}" data-tp="${escAttr(tp.id)}">${escHtml(tp.name)}</button>`).join('')}
        </div>
        <div class="field"><label><span>Texto a inserir</span></label>
          <textarea id="tx-draft" rows="2">${escHtml(st.textDraft)}</textarea>
        </div>
        <div class="field"><label><span>Fonte</span></label>
          <select id="tx-font">
            <option value="'Cinzel', Georgia, serif" ${st.textFont.includes('Cinzel') ? 'selected' : ''}>Cinzel (Imperial)</option>
            <option value="'Cormorant Garamond', Georgia, serif" ${st.textFont.includes('Cormorant') ? 'selected' : ''}>Cormorant Garamond (Clássica)</option>
            <option value="'IM Fell English', Georgia, serif" ${st.textFont.includes('Fell') ? 'selected' : ''}>IM Fell English (Cartográfica)</option>
            <option value="'Pirata One', Georgia, serif" ${st.textFont.includes('Pirata') ? 'selected' : ''}>Pirata One (Gótica)</option>
            <option value="Georgia, serif" ${st.textFont === 'Georgia, serif' ? 'selected' : ''}>Georgia Serif</option>
          </select>
        </div>
        <div class="grid-2col">
          <div class="field"><label><span>Tamanho</span><span>${st.textSize}px</span></label>
            <input type="range" id="tx-sz" min="12" max="84" value="${st.textSize}">
          </div>
          <div class="field"><label><span>Curvatura</span><span>${st.textCurve}</span></label>
            <input type="range" id="tx-cur" min="-600" max="600" step="20" value="${st.textCurve}">
          </div>
          <div class="field"><label><span>Espaçamento</span><span>${st.textSpacing}</span></label>
            <input type="range" id="tx-ls" min="0" max="10" step="0.5" value="${st.textSpacing}">
          </div>
          <div class="field"><label><span>Faixa</span></label>
            <select id="tx-ban">
              <option value="none" ${st.textBanner === 'none' ? 'selected' : ''}>Nenhuma</option>
              <option value="ribbon" ${st.textBanner === 'ribbon' ? 'selected' : ''}>Pergaminho</option>
              <option value="plaque" ${st.textBanner === 'plaque' ? 'selected' : ''}>Placa escura</option>
            </select>
          </div>
        </div>
        <div class="row wrap">
          <input type="color" id="tx-col" value="${escAttr(st.textColor)}">
          <label class="row"><input type="checkbox" id="tx-it" ${st.textItalic ? 'checked' : ''}><span>Itálico</span></label>
          <label class="row"><input type="checkbox" id="tx-sh" ${st.textShadow ? 'checked' : ''}><span>Sombra</span></label>
        </div>
        <p style="font-size:11px;color:var(--text-muted);margin:0">
          ${st.textMode === 'spline'
            ? 'Arraste uma curva no mapa para dobrar o rótulo ao longo de rios, mares ou cordilheiras.'
            : 'Clique dentro do mapa onde quiser posicionar o rótulo.'}
        </p>
      </div>
    `;
    body.querySelectorAll('[data-tmode]').forEach((b) => {
      b.onclick = () => { store.set({ textMode: b.dataset.tmode }); renderSidebar(); };
    });
    body.querySelectorAll('[data-tp]').forEach((b) => {
      b.onclick = () => {
        const tp = TEXT_PRESETS.find((x) => x.id === b.dataset.tp);
        store.set({ textPreset: tp.id, textFont: tp.font, textWeight: tp.weight, textItalic: tp.italic, textSize: tp.size, textColor: tp.color, textOutlineColor: tp.outline, textOutlineWidth: tp.outlineWidth, textSpacing: tp.spacing, textCurve: tp.curve, textBanner: tp.banner });
        renderSidebar();
      };
    });
    body.querySelector('#tx-draft').oninput = (e) => store.set({ textDraft: e.target.value });
    body.querySelector('#tx-font').onchange = (e) => store.set({ textFont: e.target.value });
    body.querySelector('#tx-sz').oninput = (e) => { store.set({ textSize: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = `${e.target.value}px`; };
    body.querySelector('#tx-cur').oninput = (e) => { store.set({ textCurve: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = e.target.value; };
    body.querySelector('#tx-ls').oninput = (e) => { store.set({ textSpacing: Number(e.target.value) }); e.target.previousElementSibling.querySelector('span:last-child').textContent = e.target.value; };
    body.querySelector('#tx-ban').onchange = (e) => store.set({ textBanner: e.target.value });
    body.querySelector('#tx-col').onchange = (e) => store.set({ textColor: e.target.value });
    body.querySelector('#tx-it').onchange = (e) => store.set({ textItalic: e.target.checked });
    body.querySelector('#tx-sh').onchange = (e) => store.set({ textShadow: e.target.checked });
    return;
  }

  if (tool === 'pin') {
    const icons = ['🏰', '⚔', '💀', '📜', '💎', '⛺', '⚓', '✨'];
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Pin de Lore & Segredos</span></div>
        <div class="row wrap">
          ${icons.map((ic) => `<button type="button" class="btn sm ${st.pinIcon === ic ? 'portal' : ''}" data-pic="${ic}">${ic}</button>`).join('')}
        </div>
        <div class="field"><label><span>Título do Local</span></label><input type="text" id="pin-t" value="${escAttr(st.pinTitle)}"></div>
        <div class="field"><label><span>Notas do Mestre</span></label><textarea id="pin-n" rows="3" placeholder="Segredos, encontros, tesouros…">${escHtml(st.pinNotes)}</textarea></div>
        <div class="row">
          <input type="color" id="pin-c" value="${escAttr(st.pinColor)}">
          <label class="row"><input type="checkbox" id="pin-ex" ${st.pinExport ? 'checked' : ''}><span>Incluir no PNG</span></label>
        </div>
        <p style="font-size:11px;color:var(--text-muted);margin:0">Clique dentro do mapa para fixar o marcador.</p>
      </div>
    `;
    body.querySelectorAll('[data-pic]').forEach((b) => { b.onclick = () => { store.set({ pinIcon: b.dataset.pic }); renderSidebar(); }; });
    body.querySelector('#pin-t').oninput = (e) => store.set({ pinTitle: e.target.value });
    body.querySelector('#pin-n').oninput = (e) => store.set({ pinNotes: e.target.value });
    body.querySelector('#pin-c').onchange = (e) => store.set({ pinColor: e.target.value });
    body.querySelector('#pin-ex').onchange = (e) => store.set({ pinExport: e.target.checked });
    return;
  }

  if (tool === 'wall' || tool === 'room') {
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
    return;
  }

  body.innerHTML = `
    <div class="section-card">
      <div class="section-title"><span>Ferramenta Ativa: ${escHtml(tool)}</span></div>
      <p style="font-size:12px;color:var(--text-muted);margin:0">
        Clique ou arraste dentro do mapa. Use <strong>Espaço + arraste</strong> e <strong>Roda do mouse</strong> para navegar.
      </p>
    </div>
  `;
}
