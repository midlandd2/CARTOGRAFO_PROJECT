import { computeOmniCalibration, convertWallsForOmni, buildOmniscenePayload } from '../engine/omniscene-export.js';
import { api } from '../api.js';
import { showToast } from './toast.js';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

async function canvasToEncoded(canvas, preferWebp = true) {
  const mime = preferWebp ? 'image/webp' : 'image/png';
  let blob = await new Promise((res) => canvas.toBlob(res, mime, 0.90));
  let finalMime = mime;
  if (!blob && preferWebp) {
    finalMime = 'image/png';
    blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  }
  const b64 = await blobToBase64(blob);
  return { mime: finalMime, base64: b64, bytes: blob.size };
}

export function openOmnivttModal({ doc, renderer, referenceImg, embed, bridge }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  const savedUrl = (() => {
    try { return localStorage.getItem('cartografo.omnivttUrl') || 'http://127.0.0.1:7777'; } catch { return 'http://127.0.0.1:7777'; }
  })();

  const box = document.createElement('div');
  box.className = 'modal-box';
  box.innerHTML = `
    <div class="modal-head">
      <h3>⚔ Exportar para o OmniVTT (.omniscene)</h3>
      <button class="btn sm" data-close="1">✕</button>
    </div>
    <div class="modal-body">
      <div class="section-card">
        <div class="section-title"><span>Calibração e Paredes Detectadas</span><span class="badge">.omniscene v1</span></div>
        <div id="omni-summary" style="font-size:12px;line-height:1.5"></div>
        <div id="omni-warnings" style="font-size:11.5px;color:var(--accent)"></div>
      </div>

      <div class="section-card">
        <div class="section-title"><span>Opções da Imagem</span></div>
        <label class="row"><input type="checkbox" id="omni-opt2600" checked><span>Otimizar para OmniVTT (máx. 2600 px no lado maior)</span></label>
        <label class="row"><input type="checkbox" id="omni-webp" checked><span>WebP 90% (menor tamanho na LAN / Radmin; desmarque para PNG)</span></label>
        <label class="row"><input type="checkbox" id="omni-grid"><span>Desenhar grade sobre a imagem (recomendado deixar desligado)</span></label>
        <label class="row"><input type="checkbox" id="omni-light"><span>Queimar iluminação do Cartógrafo na imagem</span></label>
      </div>

      ${embed ? `
      <div class="section-card">
        <div class="section-title"><span>Modo Embutido Conectado</span><span class="badge">iframe + postMessage</span></div>
        <p style="margin:0;color:var(--text-muted)">A cena será enviada diretamente para a mesa aberta no OmniVTT com grade e paredes calibradas.</p>
      </div>
      ` : `
      <div class="section-card">
        <div class="section-title"><span>Envio Direto pela Rede (LAN / Radmin)</span></div>
        <div class="field">
          <label><span>Endereço do OmniVTT</span><span>Sem CORS via proxy Rust</span></label>
          <input type="text" id="omni-url" value="${savedUrl}" placeholder="http://192.168.0.10:7777">
        </div>
        <div class="row">
          <div class="field grow"><label><span>Conta Mestre (se mesa tiver logins)</span></label><input type="text" id="omni-acc" placeholder="Opcional"></div>
          <div class="field grow"><label><span>Senha</span></label><input type="password" id="omni-pass" placeholder="Só em memória"></div>
        </div>
        <div class="field"><label><span>Senha GM (--gm-password, mesa sem logins fora do anfitrião)</span></label><input type="password" id="omni-gmpass" placeholder="Opcional"></div>
      </div>
      `}
    </div>
    <div class="modal-foot">
      <button class="btn" id="omni-dl">Baixar .omniscene</button>
      ${embed
        ? `<button class="btn portal" id="omni-embed-send">Enviar para a Mesa</button>`
        : `<button class="btn portal" id="omni-push">Enviar para OmniVTT (1 clique)</button>`}
    </div>
  `;

  backdrop.appendChild(box);
  document.body.appendChild(backdrop);

  const elOpt = box.querySelector('#omni-opt2600');
  const elWebp = box.querySelector('#omni-webp');
  const elGrid = box.querySelector('#omni-grid');
  const elLight = box.querySelector('#omni-light');

  const computeMeta = () => {
    const cal = computeOmniCalibration({
      width: doc.width,
      height: doc.height,
      grid: doc.grid,
      optimizeMaxPx: elOpt.checked ? 2600 : 0,
    });
    const wallsRes = convertWallsForOmni(doc.walls, cal);
    const wallCount = Object.keys(wallsRes.wallsMap).length;
    box.querySelector('#omni-summary').innerHTML = `
      Cena: <strong>${doc.name}</strong> · Grade OmniVTT: <strong>${cal.w} × ${cal.h}</strong> quadrados<br>
      Imagem: <strong>${cal.outW} × ${cal.outH} px</strong> · <code>cell=${cal.cell}</code> · <code>x=${cal.x}, y=${cal.y}</code><br>
      Paredes/Portas/Janelas exportadas: <strong>${wallCount}</strong> · Visão: <strong>${doc.atmosphere?.omniView || '2d'}</strong>
    `;
    const warns = [...cal.warnings, ...wallsRes.warnings];
    box.querySelector('#omni-warnings').textContent = warns.join(' ');
    return { cal, wallsRes };
  };

  elOpt.onchange = computeMeta;
  computeMeta();

  const buildPayload = async () => {
    const { cal, wallsRes } = computeMeta();
    const canvas = renderer.exportToCanvas(doc, {
      scale: 1,
      maxSide: elOpt.checked ? 2600 : 0,
      showGrid: elGrid.checked,
      showLighting: elLight.checked,
      showPins: false,
      referenceImg,
    });
    const encoded = await canvasToEncoded(canvas, elWebp.checked);
    return buildOmniscenePayload({
      doc,
      imageMime: encoded.mime,
      imageWidth: canvas.width,
      imageHeight: canvas.height,
      imageBase64: encoded.base64,
      calibration: cal,
      wallsMap: wallsRes.wallsMap,
    });
  };

  box.querySelector('[data-close]').onclick = () => backdrop.remove();
  backdrop.onclick = (e) => { if (e.target === backdrop) backdrop.remove(); };

  box.querySelector('#omni-dl').onclick = async () => {
    try {
      const payload = await buildPayload();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const slug = (doc.name || 'cena').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `${slug}.omniscene`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      showToast('Arquivo .omniscene gerado!');
    } catch (err) {
      showToast(err.message || 'Erro ao gerar .omniscene', 'err');
    }
  };

  const btnPush = box.querySelector('#omni-push');
  if (btnPush) {
    btnPush.onclick = async () => {
      const targetUrl = box.querySelector('#omni-url').value.trim();
      try { localStorage.setItem('cartografo.omnivttUrl', targetUrl); } catch { /* ignore */ }
      btnPush.disabled = true;
      btnPush.textContent = 'Enviando…';
      try {
        const omniscene = await buildPayload();
        const res = await api.pushToOmniVTT({
          targetUrl,
          account: box.querySelector('#omni-acc').value.trim(),
          password: box.querySelector('#omni-pass').value,
          gmPassword: box.querySelector('#omni-gmpass').value,
          omniscene,
        });
        showToast(`Cena "${res.name}" enviada ao OmniVTT (${res.wallCount} paredes)!`);
        backdrop.remove();
      } catch (err) {
        showToast(err.message || 'Falha ao enviar para o OmniVTT.', 'err');
      } finally {
        btnPush.disabled = false;
        btnPush.textContent = 'Enviar para OmniVTT (1 clique)';
      }
    };
  }

  const btnEmbed = box.querySelector('#omni-embed-send');
  if (btnEmbed) {
    btnEmbed.onclick = async () => {
      btnEmbed.disabled = true;
      btnEmbed.textContent = 'Importando na mesa…';
      try {
        const payload = await buildPayload();
        const res = await bridge.exportOmniscene(payload);
        showToast(`Cena "${res.name}" importada na mesa do OmniVTT!`);
        backdrop.remove();
      } catch (err) {
        showToast(err.message || 'Erro no envio ao OmniVTT.', 'err');
      } finally {
        btnEmbed.disabled = false;
        btnEmbed.textContent = 'Enviar para a Mesa';
      }
    };
  }
}
