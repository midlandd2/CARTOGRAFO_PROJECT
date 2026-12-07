import { api } from '../api.js';
import { escHtml } from './escape.js';
import { showToast } from './toast.js';

export function openHistoryModal({ mapId, onRestored }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const box = document.createElement('div');
  box.className = 'modal-box';
  box.innerHTML = `
    <div class="modal-head">
      <h3>🕒 Histórico de Versões (até 30 checkpoints)</h3>
      <button class="btn sm" data-close="1">✕</button>
    </div>
    <div class="modal-body">
      <div class="row">
        <button class="btn portal" id="hist-save-now">Salvar Checkpoint Agora</button>
      </div>
      <div id="hist-list" style="display:flex;flex-direction:column;gap:6px">Carregando…</div>
    </div>
  `;
  backdrop.appendChild(box);
  document.body.appendChild(backdrop);

  const close = () => backdrop.remove();
  box.querySelector('[data-close]').onclick = close;
  backdrop.onclick = (e) => { if (e.target === backdrop) close(); };

  const load = async () => {
    const el = box.querySelector('#hist-list');
    try {
      const { versions } = await api.listHistory(mapId);
      if (!versions.length) {
        el.innerHTML = `<p style="color:var(--text-muted);margin:0">Nenhum checkpoint salvo ainda. Clique em "Salvar Checkpoint Agora".</p>`;
        return;
      }
      el.innerHTML = versions.map((v) => `
        <div class="layer-row">
          <div class="grow">
            <strong>Rev ${v.rev} · ${escHtml(v.name)}</strong>
            <div style="font-size:11px;color:var(--text-muted)">${v.objectCount} objetos · por ${escHtml(v.authorName)}</div>
          </div>
          <button class="btn sm primary" data-restore="${v.rev}">Restaurar</button>
        </div>
      `).join('');
      el.querySelectorAll('[data-restore]').forEach((b) => {
        b.onclick = async () => {
          try {
            const res = await api.restoreHistory(mapId, Number(b.dataset.restore));
            showToast(`Versão ${b.dataset.restore} restaurada!`);
            await onRestored(res.document, res.meta.revision);
            close();
          } catch (err) { showToast(err.message, 'err'); }
        };
      });
    } catch (err) { el.textContent = err.message; }
  };

  box.querySelector('#hist-save-now').onclick = async () => {
    try {
      const r = await api.checkpoint(mapId);
      showToast(`Checkpoint rev ${r.rev} salvo.`);
      await load();
    } catch (err) { showToast(err.message, 'err'); }
  };

  load();
}
