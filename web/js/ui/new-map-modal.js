import { api } from '../api.js';
import { ATLAS_STYLES } from '../engine/textures.js';
import { escHtml } from './escape.js';
import {
  WORLD_ARCHETYPES,
  WORLD_CLIMATES,
  MOUNTAIN_PATTERNS,
  DEFAULT_WORLD_PARAMS,
  renderWorldPreview,
  generateWorldData,
} from '../engine/world-generator.js';
import { showToast } from './toast.js';

export const RESOLUTION_PRESETS = [
  { id: '1600x1000', label: '1600×1000 (Padrão HD)', width: 1600, height: 1000 },
  { id: '2048x1280', label: '2048×1280 (Atlas Grande)', width: 2048, height: 1280 },
  { id: '2560x1600', label: '2560×1600 (2K Panorâmico)', width: 2560, height: 1600 },
  { id: '3200x2000', label: '3200×2000 (Ultra Mundial)', width: 3200, height: 2000 },
  { id: '2048x2048', label: '2048×2048 (Quadrado)', width: 2048, height: 2048 },
];

export async function applyStyleAndWorldToMap(mapId, { styleId, startMode, worldParams, width, height, subtitle }, chunks) {
  const style = ATLAS_STYLES.find((s) => s.id === styleId) || ATLAS_STYLES[0];
  const docRes = await api.getMap(mapId);
  const doc = docRes.document;
  let rev = docRes.meta.revision;

  const terrainLayer = doc.layers.find((l) => l.kind === 'terrain');
  const objLayer = doc.layers.find((l) => l.kind === 'objects') || doc.layers[0];

  if (terrainLayer) {
    const tcPatch = {
      ...(terrainLayer.terrainConfig || {}),
      coastStyle: style.coastStyle,
      coastWidth: style.coastWidth,
      coastColor: style.coastColor,
      rippleCount: style.rippleCount,
      innerBevel: style.innerBevel,
      shoreGlow: style.shoreGlow,
      hatchStrength: style.hatchStrength,
      rhumbLines: style.rhumbLines,
      landBaseTexture: style.landBaseTexture,
      oceanTexture: style.oceanTexture,
      hillshadeStrength: style.hillshadeStrength ?? 0.32,
      hillshadeAngle: style.hillshadeAngle ?? 315,
    };
    const r1 = await api.postOp(mapId, {
      opId: `sty-tl-${Date.now()}`,
      baseRev: rev,
      kind: 'layer.patch',
      payload: { id: terrainLayer.id, patch: { terrainConfig: tcPatch } },
    });
    rev = r1.rev || rev;
  }

  const r2 = await api.postOp(mapId, {
    opId: `sty-meta-${Date.now()}`,
    baseRev: rev,
    kind: 'doc.meta',
    payload: {
      frame: {
        ...doc.frame,
        style: style.frameStyle,
        subtitle: subtitle || null,
        compass: { ...(doc.frame?.compass || {}), style: style.compassStyle, visible: true },
        scaleBar: { ...(doc.frame?.scaleBar || {}), visible: true },
      },
      atmosphere: {
        ...(doc.atmosphere || {}),
        style: { preset: style.id, ...style.filters },
      },
    },
  });
  rev = r2.rev || rev;

  chunks.clear();
  chunks.resize(width, height);

  if (terrainLayer && startMode === 'full') {
    chunks.fillAllLand(terrainLayer.id, false);
  } else if (terrainLayer && startMode === 'procedural') {
    const gen = generateWorldData(width, height, worldParams, objLayer.id, style.id);
    chunks.applyFullCanvases(terrainLayer.id, {
      maskCanvas: gen.maskCanvas,
      paintCanvas: gen.paintCanvas,
      waterCanvas: gen.waterCanvas,
    });
    if (gen.objects.length) {
      await api.postOp(mapId, {
        opId: `gen-obj-${Date.now()}`,
        baseRev: rev,
        kind: 'obj.batchAdd',
        payload: { objects: gen.objects },
      });
    }
  }

  if (terrainLayer) {
    const dirty = chunks.getDirtyChunks(terrainLayer.id);
    for (const d of dirty) {
      const blob = await chunks.exportChunkBlob(terrainLayer.id, d.cx, d.cy, d.kind);
      if (blob) await api.putChunk(mapId, terrainLayer.id, d.cx, d.cy, d.kind, blob);
      chunks.markClean(terrainLayer.id, d.cx, d.cy, d.kind);
    }
  }
}

export function openNewMapModal({ initialTab = 'atlas', chunks, onOpenMap }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const box = document.createElement('div');
  box.className = 'modal-box studio-modal';

  let activeTab = initialTab;
  let selectedStyleId = ATLAS_STYLES[0].id;
  let selectedRes = RESOLUTION_PRESETS[0];
  let startMode = 'procedural';
  const worldParams = { ...DEFAULT_WORLD_PARAMS, seed: Math.floor(10000 + Math.random() * 89999) };

  const renderModal = () => {
    box.innerHTML = `
      <div class="modal-head">
        <h3>🧭 Estúdio de Criação e Projetos</h3>
        <div class="row">
          <button class="btn sm ${activeTab === 'atlas' ? 'portal' : ''}" data-mtab="atlas">🗺 Novo Atlas</button>
          <button class="btn sm ${activeTab === 'battlemap' ? 'portal' : ''}" data-mtab="battlemap">⚔ Battlemap</button>
          <button class="btn sm ${activeTab === 'projects' ? 'portal' : ''}" data-mtab="projects">📁 Meus Mapas</button>
          <button class="btn sm" data-close="1">✕</button>
        </div>
      </div>
      <div class="modal-body" id="studio-modal-body"></div>
    `;

    box.querySelector('[data-close]').onclick = () => backdrop.remove();
    box.querySelectorAll('[data-mtab]').forEach((b) => {
      b.onclick = () => { activeTab = b.dataset.mtab; renderModal(); };
    });

    const body = box.querySelector('#studio-modal-body');

    if (activeTab === 'atlas') {
      body.innerHTML = `
        <div class="studio-two-col">
          <div class="studio-col">
            <div class="section-card">
              <div class="section-title"><span>1. Identidade & Escala</span></div>
              <div class="field"><label><span>Nome do Mundo / Atlas</span></label>
                <input type="text" id="nm-name" value="Reino de Valória" maxlength="80">
              </div>
              <div class="field"><label><span>Subtítulo do Cartucho (opcional)</span></label>
                <input type="text" id="nm-sub" placeholder="Ex.: Terceira Era · Costa de Prata" maxlength="80">
              </div>
              <div class="field"><label><span>Resolução do Mapa</span></label>
                <select id="nm-res">
                  ${RESOLUTION_PRESETS.map((r) => `<option value="${r.id}" ${r.id === selectedRes.id ? 'selected' : ''}>${r.label}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="section-card">
              <div class="section-title"><span>2. Estilo Cartográfico</span></div>
              <div class="style-grid">
                ${ATLAS_STYLES.map((st) => `
                  <button type="button" class="style-card ${selectedStyleId === st.id ? 'active' : ''}" data-stid="${st.id}">
                    <div class="style-swatches">
                      ${st.previewColors.map((c) => `<span style="background:${c}"></span>`).join('')}
                    </div>
                    <strong>${st.name}</strong>
                    <small>${st.desc}</small>
                  </button>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="studio-col">
            <div class="section-card">
              <div class="section-title"><span>3. Ponto de Partida</span></div>
              <div class="row">
                <button type="button" class="btn grow ${startMode === 'procedural' ? 'portal' : ''}" data-sm="procedural">✨ Mundo Procedural</button>
                <button type="button" class="btn grow ${startMode === 'blank' ? 'portal' : ''}" data-sm="blank">🌊 Oceano</button>
                <button type="button" class="btn grow ${startMode === 'full' ? 'portal' : ''}" data-sm="full">🗺 Terra Cheia</button>
              </div>
              ${startMode === 'procedural' ? `
                <div class="preview-wrap">
                  <canvas id="wg-preview" width="320" height="200"></canvas>
                </div>
                <div class="row">
                  <div class="field grow"><label><span>Arquétipo Geográfico</span></label>
                    <select id="wg-arch">
                      ${WORLD_ARCHETYPES.map((a) => `<option value="${a.id}" ${worldParams.archetype === a.id ? 'selected' : ''}>${a.name}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field" style="width:128px"><label><span>Semente</span></label>
                    <div class="row">
                      <input type="number" id="wg-seed" value="${worldParams.seed}" style="width:80px">
                      <button type="button" class="btn sm" id="wg-rand" title="Nova semente">🎲</button>
                    </div>
                  </div>
                </div>
                <div class="row">
                  <div class="field grow"><label><span>Clima do Mundo</span></label>
                    <select id="wg-clim">
                      ${WORLD_CLIMATES.map((c) => `<option value="${c.id}" ${worldParams.climate === c.id ? 'selected' : ''}>${c.name}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field grow"><label><span>Padrão de Montanhas</span></label>
                    <select id="wg-mtn">
                      ${MOUNTAIN_PATTERNS.map((m) => `<option value="${m.id}" ${worldParams.mountainPattern === m.id ? 'selected' : ''}>${m.name}</option>`).join('')}
                    </select>
                  </div>
                </div>
                <div class="row wrap" style="gap:10px;align-items:center">
                  <label class="row"><input type="checkbox" id="wg-snow" ${worldParams.allowSnow ? 'checked' : ''}><span>❄️ Neve nos Picos</span></label>
                  <label class="row"><input type="checkbox" id="wg-bio" ${worldParams.autoBiomes ? 'checked' : ''}><span>Biomas</span></label>
                  <label class="row"><input type="checkbox" id="wg-riv" ${worldParams.autoRivers ? 'checked' : ''}><span>Rios</span></label>
                  <label class="row"><input type="checkbox" id="wg-road" ${worldParams.autoRoads ? 'checked' : ''}><span>Estradas A*</span></label>
                  <label class="row"><input type="checkbox" id="wg-sym" ${worldParams.autoSymbols ? 'checked' : ''}><span>Cidades & Mata</span></label>
                  <label class="row"><input type="checkbox" id="wg-lbl" ${worldParams.autoLabels ? 'checked' : ''}><span>Rótulos</span></label>
                </div>
                <div class="grid-2col">
                  <div class="field"><label><span>Temperatura</span><span>${Math.round(worldParams.temperature * 100)}%</span></label>
                    <input type="range" id="wg-temp" min="0.10" max="0.95" step="0.02" value="${worldParams.temperature}">
                  </div>
                  <div class="field"><label><span>Nível do Mar</span><span>${Math.round(worldParams.seaLevel * 100)}%</span></label>
                    <input type="range" id="wg-sea" min="0.25" max="0.72" step="0.02" value="${worldParams.seaLevel}">
                  </div>
                  <div class="field"><label><span>Rugosidade Costeira</span><span>${Math.round(worldParams.roughness * 100)}%</span></label>
                    <input type="range" id="wg-rough" min="0.1" max="1" step="0.05" value="${worldParams.roughness}">
                  </div>
                  <div class="field"><label><span>Umidade Geral</span><span>${Math.round(worldParams.moisture * 100)}%</span></label>
                    <input type="range" id="wg-moist" min="0.1" max="0.95" step="0.05" value="${worldParams.moisture}">
                  </div>
                  <div class="field"><label><span>Intensidade do Relevo</span><span>${Math.round(worldParams.relief * 100)}%</span></label>
                    <input type="range" id="wg-relief" min="0.0" max="1" step="0.05" value="${worldParams.relief}">
                  </div>
                  <div class="field"><label><span>Densidade de Florestas</span><span>${Math.round(worldParams.forestDensity * 100)}%</span></label>
                    <input type="range" id="wg-forest" min="0.0" max="1" step="0.05" value="${worldParams.forestDensity}">
                  </div>
                  <div class="field"><label><span>Cidades & Vilas</span><span>${Math.round(worldParams.settlementDensity * 100)}%</span></label>
                    <input type="range" id="wg-settle" min="0.0" max="1" step="0.05" value="${worldParams.settlementDensity}">
                  </div>
                  <div class="field"><label><span>Quantidade de Rios</span><span>${worldParams.riverCount}</span></label>
                    <input type="range" id="wg-rivcnt" min="0" max="10" step="1" value="${worldParams.riverCount}">
                  </div>
                </div>
              ` : `
                <p style="color:var(--text-muted);font-size:12px;margin:4px 0">
                  ${startMode === 'full'
                    ? 'Inicia com todo o canvas preenchido em pergaminho terrestre pronto para esculpir lagos/mares e pintar biomas.'
                    : 'Inicia em mar aberto texturizado para você esculpir continentes e ilhas do zero.'}
                </p>
              `}
            </div>
            <button type="button" class="btn primary" id="nm-create-btn" style="padding:10px 14px;font-size:13px">
              ✨ Criar Atlas Agora
            </button>
          </div>
        </div>
      `;

      const updatePrev = () => {
        const cv = body.querySelector('#wg-preview');
        if (cv) renderWorldPreview(cv, worldParams, selectedStyleId);
      };

      body.querySelector('#nm-res').onchange = (e) => {
        selectedRes = RESOLUTION_PRESETS.find((r) => r.id === e.target.value) || RESOLUTION_PRESETS[0];
      };
      body.querySelectorAll('[data-stid]').forEach((b) => {
        b.onclick = () => { selectedStyleId = b.dataset.stid; renderModal(); };
      });
      body.querySelectorAll('[data-sm]').forEach((b) => {
        b.onclick = () => { startMode = b.dataset.sm; renderModal(); };
      });

      if (startMode === 'procedural') {
        updatePrev();
        body.querySelector('#wg-arch').onchange = (e) => { worldParams.archetype = e.target.value; updatePrev(); };
        body.querySelector('#wg-clim').onchange = (e) => {
          const preset = WORLD_CLIMATES.find((c) => c.id === e.target.value);
          worldParams.climate = e.target.value;
          if (preset) {
            worldParams.temperature = preset.temperature;
            worldParams.moisture = preset.moisture;
            worldParams.allowSnow = preset.allowSnow;
            const tEl = body.querySelector('#wg-temp');
            const mEl = body.querySelector('#wg-moist');
            const sEl = body.querySelector('#wg-snow');
            if (tEl) { tEl.value = preset.temperature; tEl.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(preset.temperature * 100)}%`; }
            if (mEl) { mEl.value = preset.moisture; mEl.previousElementSibling.querySelector('span:last-child').textContent = `${Math.round(preset.moisture * 100)}%`; }
            if (sEl) sEl.checked = preset.allowSnow;
          }
          updatePrev();
        };
        body.querySelector('#wg-mtn').onchange = (e) => { worldParams.mountainPattern = e.target.value; updatePrev(); };
        body.querySelector('#wg-seed').onchange = (e) => { worldParams.seed = Number(e.target.value) || 1; updatePrev(); };
        body.querySelector('#wg-rand').onclick = () => {
          worldParams.seed = Math.floor(10000 + Math.random() * 89999);
          body.querySelector('#wg-seed').value = worldParams.seed;
          updatePrev();
        };
        const bindSlider = (sel, key, fmt = (v) => `${Math.round(v * 100)}%`) => {
          const el = body.querySelector(sel);
          if (!el) return;
          el.oninput = () => {
            worldParams[key] = Number(el.value);
            const lbl = el.previousElementSibling?.querySelector('span:last-child');
            if (lbl) lbl.textContent = fmt(worldParams[key]);
            updatePrev();
          };
        };
        bindSlider('#wg-temp', 'temperature');
        bindSlider('#wg-sea', 'seaLevel');
        bindSlider('#wg-rough', 'roughness');
        bindSlider('#wg-moist', 'moisture');
        bindSlider('#wg-relief', 'relief');
        bindSlider('#wg-forest', 'forestDensity');
        bindSlider('#wg-settle', 'settlementDensity');
        bindSlider('#wg-rivcnt', 'riverCount', (v) => String(Math.round(v)));
        body.querySelector('#wg-snow').onchange = (e) => { worldParams.allowSnow = e.target.checked; updatePrev(); };
        body.querySelector('#wg-bio').onchange = (e) => { worldParams.autoBiomes = e.target.checked; updatePrev(); };
        body.querySelector('#wg-riv').onchange = (e) => { worldParams.autoRivers = e.target.checked; };
        body.querySelector('#wg-road').onchange = (e) => { worldParams.autoRoads = e.target.checked; };
        body.querySelector('#wg-sym').onchange = (e) => { worldParams.autoSymbols = e.target.checked; };
        body.querySelector('#wg-lbl').onchange = (e) => { worldParams.autoLabels = e.target.checked; };
      }

      body.querySelector('#nm-create-btn').onclick = async () => {
        const btn = body.querySelector('#nm-create-btn');
        btn.disabled = true;
        btn.textContent = 'Gerando mapa…';
        try {
          const name = body.querySelector('#nm-name').value.trim() || 'Novo Mundo';
          const subtitle = body.querySelector('#nm-sub').value.trim();
          const res = await api.createMap({
            name,
            mode: 'atlas',
            width: selectedRes.width,
            height: selectedRes.height,
          });
          await applyStyleAndWorldToMap(
            res.meta.id,
            { styleId: selectedStyleId, startMode, worldParams, width: selectedRes.width, height: selectedRes.height, subtitle },
            chunks
          );
          await onOpenMap(res.meta.id);
          backdrop.remove();
          showToast(startMode === 'procedural' ? `Mundo "${name}" gerado!` : `Atlas "${name}" criado!`);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = '✨ Criar Atlas Agora';
          showToast(err.message || 'Erro ao criar Atlas', 'err');
        }
      };
      return;
    }

    if (activeTab === 'battlemap') {
      body.innerHTML = `
        <div class="section-card">
          <div class="section-title"><span>Battlemap Tático (Integração OmniVTT 70px)</span></div>
          <div class="field"><label><span>Nome da Cena</span></label>
            <input type="text" id="bm-name" value="Cripta Antiga" maxlength="80">
          </div>
          <div class="row">
            <div class="field grow"><label><span>Largura (px)</span></label><input type="number" id="bm-w" value="2100" min="512" max="8192"></div>
            <div class="field grow"><label><span>Altura (px)</span></label><input type="number" id="bm-h" value="1400" min="512" max="8192"></div>
          </div>
          <div class="row wrap">
            <button type="button" class="btn portal" id="bm-create">⚔ Criar Battlemap (70px)</button>
            <button type="button" class="btn" id="bm-tavern">🍺 Exemplo: Taverna do Javali</button>
          </div>
        </div>
      `;
      body.querySelector('#bm-create').onclick = async () => {
        try {
          const name = body.querySelector('#bm-name').value.trim() || 'Nova Cena';
          const width = Number(body.querySelector('#bm-w').value) || 2100;
          const height = Number(body.querySelector('#bm-h').value) || 1400;
          const res = await api.createMap({ name, mode: 'battlemap', width, height });
          await onOpenMap(res.meta.id);
          backdrop.remove();
        } catch (e) { showToast(e.message, 'err'); }
      };
      body.querySelector('#bm-tavern').onclick = async () => {
        try {
          const res = await api.createMap({ template: 'tavern' });
          await onOpenMap(res.meta.id);
          backdrop.remove();
        } catch (e) { showToast(e.message, 'err'); }
      };
      return;
    }

    // Aba Projetos & Exemplos
    body.innerHTML = `
      <div class="section-card">
        <div class="section-title"><span>Exemplos & Importação Legada</span></div>
        <div class="row wrap">
          <button type="button" class="btn" id="ex-eldara">🗺 Exemplo: Terras de Eldara</button>
          <button type="button" class="btn" id="ex-tavern">🍺 Exemplo: Taverna do Javali</button>
          <label class="btn" style="cursor:pointer">📥 Importar .atlas.json (0.2.0)<input type="file" id="imp-v1" accept=".json,.atlas.json" hidden></label>
        </div>
      </div>
      <div class="section-card">
        <div class="section-title"><span>Seus Mapas e Compartilhados</span></div>
        <div id="proj-list" style="display:flex;flex-direction:column;gap:6px">Carregando…</div>
      </div>
    `;

    body.querySelector('#ex-eldara').onclick = async () => {
      try {
        const res = await api.createMap({ template: 'eldara' });
        await onOpenMap(res.meta.id);
        backdrop.remove();
      } catch (e) { showToast(e.message, 'err'); }
    };
    body.querySelector('#ex-tavern').onclick = async () => {
      try {
        const res = await api.createMap({ template: 'tavern' });
        await onOpenMap(res.meta.id);
        backdrop.remove();
      } catch (e) { showToast(e.message, 'err'); }
    };
    body.querySelector('#imp-v1').onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const v1 = JSON.parse(await file.text());
        const res = await api.importV1(v1);
        showToast(`Mapa "${res.meta.name}" importado da versão 0.2.0!`);
        await onOpenMap(res.meta.id);
        backdrop.remove();
      } catch (err) {
        showToast(err.message || 'Falha ao importar .atlas.json', 'err');
      }
    };

    const refresh = async () => {
      const listEl = body.querySelector('#proj-list');
      try {
        const { maps } = await api.listMaps();
        if (!maps.length) {
          listEl.innerHTML = `<p style="color:var(--text-muted);margin:0">Nenhum mapa ainda.</p>`;
          return;
        }
        listEl.innerHTML = maps.map((m) => `
          <div class="layer-row">
            <div class="grow">
              <strong>${escHtml(m.name)}</strong>
              <div style="font-size:11px;color:var(--text-muted)">${m.mode === 'battlemap' ? 'Battlemap' : 'Atlas'} · ${m.visibility} · rev ${m.revision}</div>
            </div>
            <button class="btn sm portal" data-open="${m.id}">Abrir</button>
            <button class="btn sm" data-clone="${m.id}">Duplicar</button>
            <button class="btn sm danger" data-del="${m.id}">Excluir</button>
          </div>
        `).join('');
        listEl.querySelectorAll('[data-open]').forEach((b) => {
          b.onclick = async () => { await onOpenMap(b.dataset.open); backdrop.remove(); };
        });
        listEl.querySelectorAll('[data-clone]').forEach((b) => {
          b.onclick = async () => {
            const res = await api.cloneMap(b.dataset.clone);
            showToast(`Mapa duplicado: ${res.meta.name}`);
            await refresh();
          };
        });
        listEl.querySelectorAll('[data-del]').forEach((b) => {
          b.onclick = async () => {
            if (!confirm('Excluir este mapa permanentemente?')) return;
            await api.deleteMap(b.dataset.del);
            showToast('Mapa excluído.');
            await refresh();
          };
        });
      } catch (e) { listEl.textContent = e.message; }
    };
    refresh();
  };

  backdrop.appendChild(box);
  document.body.appendChild(backdrop);
  backdrop.onclick = (e) => { if (e.target === backdrop) backdrop.remove(); };
  renderModal();
}
