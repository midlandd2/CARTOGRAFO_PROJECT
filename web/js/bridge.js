/** Ponte `window.postMessage` entre o Cartógrafo embutido e o OmniVTT (contrato `omniscene-v1.md`). */
export function detectEmbedConfig(search = '') {
  const params = new URLSearchParams(search);
  const embed = params.get('embed') === 'omnivtt';
  const rawTheme = (params.get('theme') || '').toLowerCase();
  const theme = rawTheme === 'noiteindigo' || rawTheme === 'noite-indigo' ? 'noiteindigo' : 'atelier';
  return { embed, theme };
}

export function createOmniBridge(win = globalThis.window) {
  const pending = new Map();
  let readySent = false;

  const onMessage = (ev) => {
    const d = ev?.data;
    if (!d || typeof d !== 'object' || d.type !== 'omnivtt:import-result') return;
    const entry = pending.get(d.requestId);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(d.requestId);
    if (d.ok) entry.resolve(d);
    else entry.reject(new Error(d.error || 'Falha ao importar no OmniVTT.'));
  };

  if (win?.addEventListener) {
    win.addEventListener('message', onMessage);
  }

  return {
    sendReady() {
      if (readySent || !win?.parent || win.parent === win) return;
      readySent = true;
      win.parent.postMessage({ type: 'cartografo:ready', version: '1.0.0' }, '*');
    },
    exportOmniscene(payload, timeoutMs = 20000) {
      if (!win?.parent || win.parent === win) {
        return Promise.reject(new Error('O Cartógrafo não está aberto dentro do OmniVTT.'));
      }
      const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error('O OmniVTT não respondeu à importação dentro do tempo esperado.'));
        }, timeoutMs);
        pending.set(requestId, { resolve, reject, timer });
        win.parent.postMessage(
          { type: 'cartografo:export-omniscene', requestId, payload },
          '*',
        );
      });
    },
    dispose() {
      if (win?.removeEventListener) win.removeEventListener('message', onMessage);
      for (const p of pending.values()) clearTimeout(p.timer);
      pending.clear();
    },
  };
}
