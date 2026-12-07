# Pesquisa e Decisões Técnicas: Cartógrafo 1.0

**Feature:** `001-cartografo-rust-web` | **Data:** 2026-12-07

---

### 1. Motor Gráfico: Canvas 2D em Chunks + Quadtree vs. WebGL2 vs. Rust+WASM
- **Decision:** Adotar **Canvas 2D nativo com chunks `512×512` em `OffscreenCanvas` + Quadtree 2D** em ES Modules JS puros (`web/js/engine/`), atrás de uma fronteira de módulo `Renderer` isolada.
- **Rationale:** Alinha 100% à stack e filosofia sem bundler do OmniVTT, entrega exportação 4K/8K exatamente idêntica ao viewport (especialmente para texto em curva, traços suavizados e costas cartográficas) e resolve os gargalos da 0.2.0 (`~445 ms` de terreno e busca linear de objetos).
- **Alternatives considered:**
  - *WebGL2 / PixiJS ESM:* maior vazão para 10k+ sprites com shaders, porém exige ponte complexa de Canvas 2D → textura para texto curvo/exportação 4K e sofre risco de `context lost`.
  - *Rust + WASM:* elimina duplicação de lógica de geometria, porém introduz etapa de build `wasm-pack` e quebra a recarga instantânea em `web/`.

### 2. Persistência Rust 100% Pura vs. SQLite (`rusqlite`)
- **Decision:** Persistência atômica (temp + rename) em arquivos JSON (`users.json`, `meta.json`, `document.json`, `history/rev-<N>.json`), chunks PNG (`mask.png` / `paint.png`) e blobs deduplicados por SHA-256 (`blobs/<sha256>.png`) em `data/`.
- **Rationale:** A toolchain alvo do projeto é `stable-x86_64-pc-windows-gnu` com `rust-lld` e **sem MinGW/Visual Studio**, idêntica ao OmniVTT. Crates com código C (`rusqlite` / `libsqlite3-sys`) falhariam sem compilador C instalado. O modelo em arquivos com `RwLock` por mapa e escrita atômica atende perfeitamente grupos de amigos em LAN/Radmin com zero dependência externa.
- **Alternatives considered:**
  - *`rusqlite` (bundled):* exige compilador C (`gcc`/`cl.exe`) no build.
  - *`sqlx` com Postgres externo:* fere o princípio offline/portátil em diretório `data/`.

### 3. Autoridade de Rasterização de Terreno e Sincronização de Chunks
- **Decision:** O **navegador (Canvas 2D)** é autoritativo na rasterização dos chunks `512×512`. Cada camada `"terrain"` armazena `checkpointRev` + `chunks/<layerId>/<cx>_<cy>.{mask,paint}.png` em disco e o servidor mantém uma cauda ordenada (`strokeTail[]`) de pinceladas determinísticas (`seed` PRNG + parâmetros) desde o último checkpoint.
- **Rationale:** Duplicar um rasterizador de pincéis orgânicos em Rust com paridade pixel-a-pixel ao Canvas 2D dobraria o esforço e ainda divergiria por diferenças de anti-aliasing entre Chromium, Firefox e WebKit. Com `checkpointRev + strokeTail`, dois amigos pintando o mesmo chunk nunca se sobrescrevem e o `welcome` inicial usa `checkpointRev` + replay de `strokeTail` em vez de depender de hashes binários idênticos entre navegadores.
- **Alternatives considered:**
  - *Rasterizador duplicado em Rust:* alto custo de manutenção e risco de divergência visual com o navegador.
  - *Upload cego de PNG por pincelada (last-writer-wins):* perderia pinceladas simultâneas de outro usuário no mesmo bloco `512×512`.

### 4. Concorrência Estrutural e `Ctrl+Z` Isolado por Usuário
- **Decision:** Protocolo `op` com **resolução por campo (per-field last-writer-wins)** em memória na sala; `obj.patch` carrega diff `{ before, after }` por campo e cada entidade registra `lastModifiedBy` e `lastModifiedRev` por campo. No `undo` de um usuário, campos alterados posteriormente por outro usuário são preservados com aviso discreto na UI. Para terreno, `beforeRect` fica em memória (teto `64 MiB` no cliente) e pinceladas posteriores alheias sobre o retângulo são reaplicadas via `strokeTail`.
- **Rationale:** Atende diretamente à anti-meta de impedir que o `Ctrl+Z` de um amigo apague o trabalho de outro, mantendo a implementação muito mais simples e previsível que Operational Transformation completo.
- **Alternatives considered:**
  - *Rejeição estrita por `baseRev` global:* frustraria usuários editando objetos diferentes ao mesmo tempo.
  - *CRDT/OT completo para árvore inteira:* complexidade desproporcional para a escala de mesa de RPG.

### 5. HTTP/HTTPS Externo e `.zip` sem Compilador C
- **Decision:** Proxy do OmniVTT (`POST ./api/omnivtt/push`) usa cliente HTTP puro em Tokio/TCP para alvos `http://` em loopback, LAN RFC1918 e Radmin (`26.0.0.0/8`), e invoca `curl.exe`/`curl` para URLs `https://` explicitamente liberadas via `--allow-omnivtt-host` e para baixar packs do catálogo CC0/CC-BY (`POST ./api/packs/install`). Descompactação de `.zip` usa a crate `zip` configurada apenas com `deflate` pure-Rust (`default-features = false, features = ["deflate"]`).
- **Rationale:** Evita `openssl-sys`, `ring` e `aws-lc-rs`, exatamente como o OmniVTT já faz no download de pacotes (`/api/pack/`).
- **Alternatives considered:**
  - *`reqwest` + `rustls`/`native-tls`:* puxa `aws-lc-rs`/`ring`/`openssl-sys` que requerem C/NASM no Windows GNU.

### 6. Autenticação Dual para Suporte a `iframe` Cross-Host HTTP
- **Decision:** `src/auth.rs` aceita sessão tanto por cookie `HttpOnly` (`SameSite=Lax`) quanto por `Authorization: Bearer <token>` (e `?token=<token>` no handshake WebSocket).
- **Rationale:** Em LAN/Radmin sem HTTPS, navegadores bloqueiam cookies `SameSite=Lax` dentro de um `<iframe>` apontando para outro IP/porta (`OmniVTT` em `:7777` embutindo `Cartógrafo` em `:7791`), e rejeitam `SameSite=None` sem TLS. Suportar `Bearer` no `sessionStorage`/URL garante funcionamento imediato do modo embutido em HTTP puro.
- **Alternatives considered:**
  - *Exigir reverse proxy mesma-origem:* complica o uso casual em LAN/Radmin para mestres e jogadores.

### 7. Paredes Acopladas e Sigilo de Portas Secretas no OmniVTT
- **Decision:** Cada segmento na camada `walls` armazena tanto a semântica OmniVTT (`WALL_FIELDS` de `OmniVTT/src/map.rs`) quanto `visual: { style, widthPx, color, textureRef }`. Paredes `invisible`/`ethereal` só aparecem como overlay no editor; `secret` desenha parede contínua normal na imagem final. No contrato com o OmniVTT, `POST /api/import/omniscene` deve emitir `Aud::Gm` (`scene_value(&sc, true)`) e `Aud::Players` (`scene_value(&sc, false)`) separadamente.
- **Rationale:** Garante criação intuitiva estilo Dungeondraft mantendo 100% de compatibilidade com visão dinâmica e sigilo de portas secretas no OmniVTT.
- **Alternatives considered:**
  - *Paredes apenas lógicas invisíveis:* obrigaria desenhar toda parede duas vezes (uma visual e uma lógica).
