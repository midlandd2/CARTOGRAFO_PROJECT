import { api } from '../api.js';
import { showToast } from './toast.js';

export function openProjectsModal({ onOpenMap }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const box = document.createElement('div');
  box.className = 'modal-box';
  box.innerHTML = `
    <div class="modal-head">
      <h3>📁 Projetos e Novos Mapas</h3>
      <button class="btn sm" data-close="1">✕</button>
    </div>
    <div class="modal-body">
      <div class="section-card">
        <div class="section-title"><span>Criar Novo Mapa</span></div>
        <div class="row wrap">
          <button class="btn primary" data-tpl="atlas-blank">+ Atlas em branco</button>
          <button class="btn portal" data-tpl="battlemap-blank">+ Battlemap tático (70px)</button>
          <button class="btn" data-tpl="eldara">Exemplo: Terras de Eldara</button>
          <button class="btn" data-tpl="tavern">Exemplo: Taverna do Javali</button>
          <label class="btn" style="cursor:pointer">Importar .atlas.json (0.2.0)<input type="file" id="imp-v1" accept=".json,.atlas.json" hidden></label>
        </div>
      </div>
      <div class="section-card">
        <div class="section-title"><span>Seus Mapas e Compartilhados</span></div>
        <div id="proj-list" style="display:flex;flex-direction:column;gap:6px">Carregando…</div>
      </div>
    </div>
  `;
  backdrop.appendChild(box);
  document.body.appendChild(backdrop);

  const close = () => backdrop.remove();
  box.querySelector('[data-close]').onclick = close;
  backdrop.onclick = (e) => { if (e.target === backdrop) close(); };

  const refresh = async () => {
    const listEl = box.querySelector('#proj-list');
    try {
      const { maps } = await api.listMaps();
      if (!maps.length) {
        listEl.innerHTML = `<p style="color:var(--text-muted);margin:0">Nenhum mapa ainda. Crie um acima!</p>`;
        return;
      }
      listEl.innerHTML = maps.map((m) => `
        <div class="layer-row">
          <div class="grow">
            <strong>${m.name}</strong>
            <div style="font-size:11px;color:var(--text-muted)">${m.mode === 'battlemap' ? 'Battlemap' : 'Atlas'} · ${m.visibility} · rev ${m.revision}</div>
          </div>
          <button class="btn sm portal" data-open="${m.id}">Abrir</button>
          <button class="btn sm" data-clone="${m.id}">Duplicar</button>
          <button class="btn sm danger" data-del="${m.id}">Excluir</button>
        </div>
      `).join('');

      listEl.querySelectorAll('[data-open]').forEach((b) => {
        b.onclick = async () => { await onOpenMap(b.dataset.open); close(); };
      });
      listEl.querySelectorAll('[data-clone]').forEach((b) => {
        b.onclick = async () => {
          try {
            const res = await api.cloneMap(b.dataset.clone);
            showToast(`Mapa duplicado: ${res.meta.name}`);
            await refresh();
          } catch (e) { showToast(e.message, 'err'); }
        };
      });
      listEl.querySelectorAll('[data-del]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('Excluir este mapa permanentemente?')) return;
          try {
            await api.deleteMap(b.dataset.del);
            showToast('Mapa excluído.');
            await refresh();
          } catch (e) { showToast(e.message, 'err'); }
        };
      });
    } catch (e) {
      listEl.textContent = e.message;
    }
  };

  box.querySelectorAll('[data-tpl]').forEach((b) => {
    b.onclick = async () => {
      try {
        const tpl = b.dataset.tpl;
        const payload = tpl === 'eldara'
          ? { template: 'eldara' }
          : tpl === 'tavern'
            ? { template: 'tavern' }
            : tpl === 'battlemap-blank'
              ? { name: 'Novo Battlemap', mode: 'battlemap', width: 2100, height: 1400 }
              : { name: 'Novo Mundo', mode: 'atlas', width: 1600, height: 1000 };
        const res = await api.createMap(payload);
        await onOpenMap(res.meta.id);
        close();
      } catch (e) { showToast(e.message, 'err'); }
    };
  });

  box.querySelector('#imp-v1').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const v1 = JSON.parse(await file.text());
      const res = await api.importV1(v1);
      showToast(`Mapa "${res.meta.name}" importado da versão 0.2.0!`);
      await onOpenMap(res.meta.id);
      close();
    } catch (err) {
      showToast(err.message || 'Falha ao importar .atlas.json', 'err');
    }
  };

  refresh();
}
