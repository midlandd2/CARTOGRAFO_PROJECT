import { api } from '../api.js';
import { computeRegionalScale, remapObjectsForCrop, cropTerrainCanvases } from '../tools/region-crop.js';
import { RESOLUTION_PRESETS } from './new-map-modal.js';
import { escAttr } from './escape.js';
import { showToast } from './toast.js';

export function openCropRegionModal({ doc, cropRect, chunks, onOpenMap }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const box = document.createElement('div');
  box.className = 'modal-box';

  let selectedRes = RESOLUTION_PRESETS[0];
  let includeObjects = true;
  const regScale = () => computeRegionalScale(doc.grid?.scaleLabel || '50 km', cropRect.w, doc.width, selectedRes.width);

  const render = () => {
    box.innerHTML = `
      <div class="modal-head">
        <h3>✂ Criar Mapa Regional (Zoom-to-Detail)</h3>
        <button type="button" class="btn sm" data-close="1">✕</button>
      </div>
      <div class="modal-body">
        <div class="section-card">
          <div class="section-title"><span>Região Selecionada: ${Math.round(cropRect.w)}×${Math.round(cropRect.h)} px</span></div>
          <div class="field"><label><span>Nome do Novo Mapa Regional</span></label>
            <input type="text" id="cr-name" value="${escAttr((doc.name || 'Mundo') + ' · Região')}" maxlength="80">
          </div>
          <div class="field"><label><span>Resolução do Mapa Regional</span></label>
            <select id="cr-res">
              ${RESOLUTION_PRESETS.map((r) => `<option value="${r.id}" ${r.id === selectedRes.id ? 'selected' : ''}>${r.label}</option>`).join('')}
            </select>
          </div>
          <p style="margin:2px 0;font-size:12px;color:var(--text-muted)">
            Nova escala calculada automaticamente: <strong style="color:var(--accent-2)">${regScale()}</strong> por célula
          </p>
          <label class="row"><input type="checkbox" id="cr-objs" ${includeObjects ? 'checked' : ''}><span>Importar cidades, rios e caminhos dentro do recorte</span></label>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn" data-close="1">Cancelar</button>
        <button type="button" class="btn primary" id="cr-go">✨ Gerar Mapa Regional</button>
      </div>
    `;

    box.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => backdrop.remove(); });
    box.querySelector('#cr-res').onchange = (e) => {
      selectedRes = RESOLUTION_PRESETS.find((r) => r.id === e.target.value) || RESOLUTION_PRESETS[0];
      render();
    };
    box.querySelector('#cr-objs').onchange = (e) => { includeObjects = e.target.checked; };

    box.querySelector('#cr-go').onclick = async () => {
      const btn = box.querySelector('#cr-go');
      btn.disabled = true;
      btn.textContent = 'Recortando região…';
      try {
        const name = box.querySelector('#cr-name').value.trim() || 'Região';
        const res = await api.createMap({
          name,
          mode: 'atlas',
          width: selectedRes.width,
          height: selectedRes.height,
        });
        const newId = res.meta.id;
        let rev = res.meta.revision;
        const srcTerrain = doc.layers.find((l) => l.kind === 'terrain');
        const dstDocRes = await api.getMap(newId);
        const dstTerrain = dstDocRes.document.layers.find((l) => l.kind === 'terrain');
        const dstObj = dstDocRes.document.layers.find((l) => l.kind === 'objects') || dstDocRes.document.layers[0];

        if (srcTerrain?.terrainConfig && dstTerrain) {
          const r1 = await api.postOp(newId, {
            opId: `cr-tl-${Date.now()}`,
            baseRev: rev,
            kind: 'layer.patch',
            payload: { id: dstTerrain.id, patch: { terrainConfig: structuredClone(srcTerrain.terrainConfig) } },
          });
          rev = r1.rev || rev;
        }

        const r2 = await api.postOp(newId, {
          opId: `cr-meta-${Date.now()}`,
          baseRev: rev,
          kind: 'doc.meta',
          payload: {
            grid: { ...dstDocRes.document.grid, scaleLabel: regScale() },
            atmosphere: structuredClone(doc.atmosphere),
            frame: {
              ...dstDocRes.document.frame,
              style: doc.frame?.style || 'ornate',
              subtitle: `Recorte regional de ${doc.name}`,
            },
          },
        });
        rev = r2.rev || rev;

        if (srcTerrain && dstTerrain) {
          const cropped = cropTerrainCanvases(chunks, srcTerrain.id, cropRect, selectedRes.width, selectedRes.height, doc.width, doc.height);
          if (cropped) {
            chunks.clear();
            chunks.resize(selectedRes.width, selectedRes.height);
            chunks.applyFullCanvases(dstTerrain.id, cropped);
            const dirty = chunks.getDirtyChunks(dstTerrain.id);
            for (const d of dirty) {
              const blob = await chunks.exportChunkBlob(dstTerrain.id, d.cx, d.cy, d.kind);
              if (blob) await api.putChunk(newId, dstTerrain.id, d.cx, d.cy, d.kind, blob);
              chunks.markClean(dstTerrain.id, d.cx, d.cy, d.kind);
            }
          }
        }

        if (includeObjects) {
          const objs = remapObjectsForCrop(doc.objects || [], cropRect, selectedRes.width, selectedRes.height, dstObj.id);
          if (objs.length) {
            await api.postOp(newId, {
              opId: `cr-obj-${Date.now()}`,
              baseRev: rev,
              kind: 'obj.batchAdd',
              payload: { objects: objs },
            });
          }
        }

        await onOpenMap(newId);
        backdrop.remove();
        showToast(`Mapa regional "${name}" criado!`);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = '✨ Gerar Mapa Regional';
        showToast(err.message || 'Erro ao criar mapa regional', 'err');
      }
    };
  };

  backdrop.appendChild(box);
  document.body.appendChild(backdrop);
  backdrop.onclick = (e) => { if (e.target === backdrop) backdrop.remove(); };
  render();
}
