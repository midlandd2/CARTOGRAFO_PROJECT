const TOKEN_KEY = 'cartografo.token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* ignore */ }
}

async function req(path, opts = {}) {
  const headers = new Headers(opts.headers || {});
  const tok = getToken();
  if (tok && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${tok}`);
  }
  const res = await fetch(path, { ...opts, headers, credentials: 'same-origin' });
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Erro HTTP ${res.status}`);
    return data;
  }
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || `Erro HTTP ${res.status}`);
  }
  return res;
}

export const api = {
  authMe: () => req('./api/auth/me'),
  register: (payload) => req('./api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
  login: (payload) => req('./api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
  logout: () => req('./api/auth/logout', { method: 'POST' }),

  listMaps: () => req('./api/maps'),
  createMap: (payload) => req('./api/maps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
  importV1: (v1Json) => req('./api/maps/import-v1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v1Json) }),
  getMap: (id) => req(`./api/maps/${encodeURIComponent(id)}`),
  patchMap: (id, patch) => req(`./api/maps/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }),
  deleteMap: (id) => req(`./api/maps/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  cloneMap: (id, name) => req(`./api/maps/${encodeURIComponent(id)}/clone`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }),

  postOp: (id, op) => req(`./api/maps/${encodeURIComponent(id)}/op`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(op) }),
  undo: (id) => req(`./api/maps/${encodeURIComponent(id)}/undo`, { method: 'POST' }),
  redo: (id) => req(`./api/maps/${encodeURIComponent(id)}/redo`, { method: 'POST' }),
  checkpoint: (id) => req(`./api/maps/${encodeURIComponent(id)}/checkpoint`, { method: 'POST' }),
  listHistory: (id) => req(`./api/maps/${encodeURIComponent(id)}/history`),
  restoreHistory: (id, rev) => req(`./api/maps/${encodeURIComponent(id)}/history/${rev}/restore`, { method: 'POST' }),

  async getChunk(id, layerId, cx, cy, kind) {
    const res = await req(`./api/maps/${encodeURIComponent(id)}/chunks/${encodeURIComponent(layerId)}/${cx}/${cy}/${kind}`);
    return await res.blob();
  },
  putChunk(id, layerId, cx, cy, kind, blob) {
    return req(`./api/maps/${encodeURIComponent(id)}/chunks/${encodeURIComponent(layerId)}/${cx}/${cy}/${kind}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: blob,
    });
  },

  listPacks: () => req('./api/packs'),
  uploadCustomAsset: (name, mime, bytes) => req('./api/packs/custom/upload', {
    method: 'POST',
    headers: { 'Content-Type': mime, 'X-Asset-Name': name },
    body: bytes,
  }),
  uploadReferencePng: (bytes) => req('./api/assets', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: bytes }),

  pushToOmniVTT: (payload) => req('./api/omnivtt/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }),

  openMapWs(mapId) {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const base = new URL(`./ws/maps/${encodeURIComponent(mapId)}`, location.href);
    base.protocol = proto;
    const tok = getToken();
    if (tok) base.searchParams.set('token', tok);
    return new WebSocket(base.href);
  },
};
