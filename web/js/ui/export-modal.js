import { showToast } from './toast.js';

export function openExportModal({ doc, renderer, referenceImg }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const box = document.createElement('div');
  box.className = 'modal-box';

  let scale = 1;
  let showFrame = doc.frame?.style !== 'none';
  let showGrid = doc.grid?.type !== 'none';
  let showPins = false;
  let showLighting = doc.mode === 'battlemap';

  const render = () => {
    const outW = Math.round(doc.width * scale);
    const outH = Math.round(doc.height * scale);
    box.innerHTML = `
      <div class="modal-head">
        <h3>⬇ Exportar Imagem PNG</h3>
        <button class="btn sm" data-close="1">✕</button>
      </div>
      <div class="modal-body">
        <div class="section-card">
          <div class="section-title"><span>Qualidade e Resolução</span></div>
          <div class="row">
            <button type="button" class="btn grow ${scale === 1 ? 'portal' : ''}" data-sc="1">1× Padrão</button>
            <button type="button" class="btn grow ${scale === 2 ? 'portal' : ''}" data-sc="2">2× Alta Definição</button>
            <button type="button" class="btn grow ${scale === 4 ? 'portal' : ''}" data-sc="4">4× Impressão Ultra</button>
          </div>
          <p style="margin:2px 0 0;font-size:12px;color:var(--text-muted)">
            Saída final: <strong style="color:var(--accent-2)">${outW} × ${outH} px</strong>
          </p>
        </div>
        <div class="section-card">
          <div class="section-title"><span>Camadas na Exportação</span></div>
          <label class="row"><input type="checkbox" id="exp-frame" ${showFrame ? 'checked' : ''}><span>Incluir Moldura, Título e Rosa dos Ventos</span></label>
          <label class="row"><input type="checkbox" id="exp-grid" ${showGrid ? 'checked' : ''}><span>Incluir Grade (Quadrada / Hexagonal)</span></label>
          <label class="row"><input type="checkbox" id="exp-pins" ${showPins ? 'checked' : ''}><span>Incluir Todos os Pins de Lore</span></label>
          <label class="row"><input type="checkbox" id="exp-light" ${showLighting ? 'checked' : ''}><span>Incluir Iluminação / Sombras Táticas</span></label>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn" data-close="1">Cancelar</button>
        <button type="button" class="btn primary" id="exp-go">⬇ Baixar PNG (${outW}×${outH})</button>
      </div>
    `;

    box.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => backdrop.remove(); });
    box.querySelectorAll('[data-sc]').forEach((b) => {
      b.onclick = () => { scale = Number(b.dataset.sc); render(); };
    });
    box.querySelector('#exp-frame').onchange = (e) => { showFrame = e.target.checked; };
    box.querySelector('#exp-grid').onchange = (e) => { showGrid = e.target.checked; };
    box.querySelector('#exp-pins').onchange = (e) => { showPins = e.target.checked; };
    box.querySelector('#exp-light').onchange = (e) => { showLighting = e.target.checked; };

    box.querySelector('#exp-go').onclick = () => {
      const btn = box.querySelector('#exp-go');
      btn.disabled = true;
      btn.textContent = 'Renderizando PNG…';
      setTimeout(() => {
        try {
          const out = renderer.exportToCanvas(doc, {
            scale,
            showGrid,
            showLighting,
            showPins,
            omitFrame: !showFrame,
            referenceImg,
          });
          out.toBlob((blob) => {
            if (!blob) {
              showToast('Falha ao gerar PNG (resolução excedeu o limite do navegador).', 'err');
              btn.disabled = false;
              render();
              return;
            }
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `${(doc.name || 'mapa').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${scale}x.png`;
            a.click();
            showToast(`PNG ${outW}×${outH} exportado!`);
            backdrop.remove();
          }, 'image/png');
        } catch (err) {
          showToast(err.message || 'Erro ao exportar PNG', 'err');
          btn.disabled = false;
          render();
        }
      }, 20);
    };
  };

  backdrop.appendChild(box);
  document.body.appendChild(backdrop);
  backdrop.onclick = (e) => { if (e.target === backdrop) backdrop.remove(); };
  render();
}
