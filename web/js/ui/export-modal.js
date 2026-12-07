import { PAPER_PRESETS, buildZipBlob, buildPrintPdfBlob } from '../engine/export-formats.js';
import { escHtml, escAttr } from './escape.js';
import { showToast } from './toast.js';

function canvasToBytes(canvas, mime = 'image/png', quality = 0.94) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('Falha ao codificar imagem (resolução excedeu o limite do navegador).'));
        return;
      }
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, mime, quality);
  });
}

function triggerDownload(blob, filename) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function openExportModal({ doc, renderer, referenceImg }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const box = document.createElement('div');
  box.className = 'modal-box';

  let activeTab = 'png'; // png | layers | pdf
  let scale = 1;
  let showFrame = doc.frame?.style !== 'none';
  let showGrid = doc.grid?.type !== 'none';
  let showPins = false;
  let showLighting = doc.mode === 'battlemap';
  let layerScale = 1;
  let paperId = 'a4';
  let pdfScale = 2;
  let cropMarks = true;
  let includeFooter = true;

  const slug = (doc.name || 'mapa').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mapa';

  const render = () => {
    const outW = Math.round(doc.width * scale);
    const outH = Math.round(doc.height * scale);
    const layerOutW = Math.round(doc.width * layerScale);
    const layerOutH = Math.round(doc.height * layerScale);
    const pdfOutW = Math.round(doc.width * pdfScale);
    const pdfOutH = Math.round(doc.height * pdfScale);

    box.innerHTML = `
      <div class="modal-head">
        <h3>⬇ Exportar Mapa (${escHtml(doc.name || 'Atlas')})</h3>
        <button type="button" class="btn sm" data-close="1">✕</button>
      </div>
      <div class="modal-body">
        <div class="row">
          <button type="button" class="btn sm grow ${activeTab === 'png' ? 'portal' : ''}" data-etab="png">🖼 PNG</button>
          <button type="button" class="btn sm grow ${activeTab === 'layers' ? 'portal' : ''}" data-etab="layers">📚 Camadas (ZIP)</button>
          <button type="button" class="btn sm grow ${activeTab === 'pdf' ? 'portal' : ''}" data-etab="pdf">🖨 PDF Impressão</button>
        </div>

        ${activeTab === 'png' ? `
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
            <div class="section-title"><span>Elementos Visíveis</span></div>
            <label class="row"><input type="checkbox" id="exp-frame" ${showFrame ? 'checked' : ''}><span>Incluir Moldura, Título e Rosa dos Ventos</span></label>
            <label class="row"><input type="checkbox" id="exp-grid" ${showGrid ? 'checked' : ''}><span>Incluir Grade (Quadrada / Hexagonal)</span></label>
            <label class="row"><input type="checkbox" id="exp-pins" ${showPins ? 'checked' : ''}><span>Incluir Todos os Pins de Lore</span></label>
            <label class="row"><input type="checkbox" id="exp-light" ${showLighting ? 'checked' : ''}><span>Incluir Iluminação / Sombras Táticas</span></label>
          </div>
        ` : activeTab === 'layers' ? `
          <div class="section-card">
            <div class="section-title"><span>Exportação em Camadas Separadas (.ZIP)</span></div>
            <p style="margin:0;font-size:12px;color:var(--text-muted)">
              Gera um arquivo PNG transparente para cada camada visível + grade e moldura separadas, ideal para GIMP/Photoshop/Krita.
            </p>
            <div class="row" style="margin-top:6px">
              <button type="button" class="btn grow ${layerScale === 1 ? 'portal' : ''}" data-lsc="1">1× (${doc.width}×${doc.height})</button>
              <button type="button" class="btn grow ${layerScale === 2 ? 'portal' : ''}" data-lsc="2">2× (${doc.width * 2}×${doc.height * 2})</button>
            </div>
            <p style="margin:2px 0 0;font-size:11.5px;color:var(--text-muted)">
              Resolução por camada: <strong style="color:var(--accent-2)">${layerOutW} × ${layerOutH} px</strong> · ${(doc.layers || []).filter((l) => l.visible).length} camada(s) visível(is)
            </p>
          </div>
          <div class="section-card">
            <div class="section-title"><span>Camadas Extras no ZIP</span></div>
            <label class="row"><input type="checkbox" id="exp-frame" ${showFrame ? 'checked' : ''}><span>Incluir PNG de Moldura, Título e Bússola</span></label>
            <label class="row"><input type="checkbox" id="exp-grid" ${showGrid ? 'checked' : ''}><span>Incluir PNG da Grade</span></label>
            <label class="row"><input type="checkbox" id="exp-pins" ${showPins ? 'checked' : ''}><span>Incluir Pins de Lore nas camadas de objetos</span></label>
          </div>
        ` : `
          <div class="section-card">
            <div class="section-title"><span>Formato e Qualidade do PDF para Impressão</span></div>
            <div class="field"><label><span>Papel / Pôster</span></label>
              <select id="pdf-paper">
                ${PAPER_PRESETS.map((p) => `<option value="${escAttr(p.id)}" ${paperId === p.id ? 'selected' : ''}>${escHtml(p.name)}</option>`).join('')}
              </select>
            </div>
            <div class="row">
              <button type="button" class="btn grow ${pdfScale === 1 ? 'portal' : ''}" data-psc="1">1× Rascunho</button>
              <button type="button" class="btn grow ${pdfScale === 2 ? 'portal' : ''}" data-psc="2">2× Alta Qualidade</button>
              <button type="button" class="btn grow ${pdfScale === 3 ? 'portal' : ''}" data-psc="3">3× Gráfica</button>
            </div>
            <p style="margin:2px 0 0;font-size:11.5px;color:var(--text-muted)">
              Matriz renderizada: <strong style="color:var(--accent-2)">${pdfOutW} × ${pdfOutH} px</strong>
            </p>
          </div>
          <div class="section-card">
            <div class="section-title"><span>Acabamento Gráfico</span></div>
            <label class="row"><input type="checkbox" id="pdf-marks" ${cropMarks ? 'checked' : ''}><span>Marcas de corte e registro</span></label>
            <label class="row"><input type="checkbox" id="pdf-foot" ${includeFooter ? 'checked' : ''}><span>Rodapé editorial com título e escala</span></label>
            <label class="row"><input type="checkbox" id="exp-frame" ${showFrame ? 'checked' : ''}><span>Incluir Moldura, Título e Rosa dos Ventos</span></label>
            <label class="row"><input type="checkbox" id="exp-grid" ${showGrid ? 'checked' : ''}><span>Incluir Grade</span></label>
            <label class="row"><input type="checkbox" id="exp-pins" ${showPins ? 'checked' : ''}><span>Incluir Pins de Lore</span></label>
          </div>
        `}
      </div>
      <div class="modal-foot">
        <button type="button" class="btn" data-close="1">Cancelar</button>
        ${activeTab === 'png'
          ? `<button type="button" class="btn primary" id="exp-go">⬇ Baixar PNG (${outW}×${outH})</button>`
          : activeTab === 'layers'
            ? `<button type="button" class="btn primary" id="exp-go">📦 Baixar ZIP por Camadas</button>`
            : `<button type="button" class="btn primary" id="exp-go">🖨 Baixar PDF para Impressão</button>`}
      </div>
    `;

    box.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => backdrop.remove(); });
    box.querySelectorAll('[data-etab]').forEach((b) => {
      b.onclick = () => { activeTab = b.dataset.etab; render(); };
    });
    box.querySelectorAll('[data-sc]').forEach((b) => {
      b.onclick = () => { scale = Number(b.dataset.sc); render(); };
    });
    box.querySelectorAll('[data-lsc]').forEach((b) => {
      b.onclick = () => { layerScale = Number(b.dataset.lsc); render(); };
    });
    box.querySelectorAll('[data-psc]').forEach((b) => {
      b.onclick = () => { pdfScale = Number(b.dataset.psc); render(); };
    });
    box.querySelector('#exp-frame')?.addEventListener('change', (e) => { showFrame = e.target.checked; });
    box.querySelector('#exp-grid')?.addEventListener('change', (e) => { showGrid = e.target.checked; });
    box.querySelector('#exp-pins')?.addEventListener('change', (e) => { showPins = e.target.checked; });
    box.querySelector('#exp-light')?.addEventListener('change', (e) => { showLighting = e.target.checked; });
    box.querySelector('#pdf-paper')?.addEventListener('change', (e) => { paperId = e.target.value; });
    box.querySelector('#pdf-marks')?.addEventListener('change', (e) => { cropMarks = e.target.checked; });
    box.querySelector('#pdf-foot')?.addEventListener('change', (e) => { includeFooter = e.target.checked; });

    box.querySelector('#exp-go').onclick = () => {
      const btn = box.querySelector('#exp-go');
      btn.disabled = true;
      btn.textContent = activeTab === 'layers' ? 'Compactando ZIP…' : activeTab === 'pdf' ? 'Gerando PDF…' : 'Renderizando PNG…';

      setTimeout(async () => {
        try {
          if (activeTab === 'png') {
            const out = renderer.exportToCanvas(doc, {
              scale, showGrid, showLighting, showPins, omitFrame: !showFrame, referenceImg,
            });
            const bytes = await canvasToBytes(out, 'image/png');
            triggerDownload(new Blob([bytes], { type: 'image/png' }), `${slug}-${scale}x.png`);
            showToast(`PNG ${outW}×${outH} exportado!`);
            backdrop.remove();
            return;
          }

          if (activeTab === 'layers') {
            const entries = [];
            const visibleLayers = (doc.layers || []).filter((l) => l.visible);
            for (let i = 0; i < visibleLayers.length; i++) {
              const l = visibleLayers[i];
              const safeName = (l.name || l.kind || l.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `camada-${i}`;
              const cv = renderer.exportToCanvas(doc, {
                scale: layerScale,
                onlyLayerId: l.id,
                omitBackground: l.kind !== 'terrain',
                omitFinishing: true,
                omitFrame: true,
                showGrid: false,
                showPins,
                showLighting,
                referenceImg,
              });
              const data = await canvasToBytes(cv, 'image/png');
              entries.push({ name: `${String(i + 1).padStart(2, '0')}-${safeName}.png`, data });
            }
            if (showGrid) {
              const gcv = renderer.exportToCanvas(doc, { scale: layerScale, onlyGrid: true });
              entries.push({ name: '90-grade.png', data: await canvasToBytes(gcv, 'image/png') });
            }
            if (showFrame) {
              const fcv = renderer.exportToCanvas(doc, { scale: layerScale, onlyFrame: true });
              entries.push({ name: '95-moldura-bussola.png', data: await canvasToBytes(fcv, 'image/png') });
            }
            const manifest = {
              name: doc.name,
              width: layerOutW,
              height: layerOutH,
              scale: layerScale,
              layers: visibleLayers.map((l) => ({
                id: l.id,
                name: l.name,
                kind: l.kind,
                opacity: l.opacity,
                blendMode: l.blendMode,
                clipPolygonId: l.clipPolygonId || null,
              })),
            };
            entries.push({ name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });
            const zipBlob = buildZipBlob(entries);
            triggerDownload(zipBlob, `${slug}-camadas.zip`);
            showToast(`ZIP com ${entries.length} arquivos exportado!`);
            backdrop.remove();
            return;
          }

          // PDF Impressão
          const full = renderer.exportToCanvas(doc, {
            scale: pdfScale, showGrid, showLighting, showPins, omitFrame: !showFrame, referenceImg,
          });
          const preset = PAPER_PRESETS.find((p) => p.id === paperId) || PAPER_PRESETS[0];
          let tileJpegs = null;
          let fullJpeg = null;

          if (preset.cols > 1 || preset.rows > 1) {
            tileJpegs = [];
            const overlapFrac = 0.04;
            const tileWFrac = 1 / preset.cols;
            const tileHFrac = 1 / preset.rows;
            for (let r = 0; r < preset.rows; r++) {
              for (let c = 0; c < preset.cols; c++) {
                const sx0 = Math.max(0, Math.floor((c * tileWFrac - (c > 0 ? overlapFrac : 0)) * full.width));
                const sy0 = Math.max(0, Math.floor((r * tileHFrac - (r > 0 ? overlapFrac : 0)) * full.height));
                const sx1 = Math.min(full.width, Math.ceil(((c + 1) * tileWFrac + (c < preset.cols - 1 ? overlapFrac : 0)) * full.width));
                const sy1 = Math.min(full.height, Math.ceil(((r + 1) * tileHFrac + (r < preset.rows - 1 ? overlapFrac : 0)) * full.height));
                const tw = Math.max(1, sx1 - sx0);
                const th = Math.max(1, sy1 - sy0);
                const tc = document.createElement('canvas');
                tc.width = tw;
                tc.height = th;
                tc.getContext('2d').drawImage(full, sx0, sy0, tw, th, 0, 0, tw, th);
                tileJpegs.push({
                  col: c,
                  row: r,
                  width: tw,
                  height: th,
                  jpegBytes: await canvasToBytes(tc, 'image/jpeg', 0.94),
                });
              }
            }
          } else {
            fullJpeg = await canvasToBytes(full, 'image/jpeg', 0.94);
          }

          const pdfBlob = buildPrintPdfBlob({
            jpegBytes: fullJpeg,
            imgWidth: full.width,
            imgHeight: full.height,
            title: doc.name || 'Atlas',
            subtitle: doc.frame?.subtitle || '',
            scaleLabel: doc.grid?.scaleLabel || '',
            paperId,
            cropMarks,
            includeFooter,
            tileJpegs,
          });
          triggerDownload(pdfBlob, `${slug}-${paperId}.pdf`);
          showToast(`PDF (${preset.name}) pronto para impressão!`);
          backdrop.remove();
        } catch (err) {
          showToast(err.message || 'Erro ao exportar mapa', 'err');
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
