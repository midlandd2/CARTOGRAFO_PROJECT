# Especificação de Feature: Cartógrafo 1.0 (Rust + Web Híbrido + OmniVTT)

**Branch:** `001-cartografo-rust-web` | **Criado em:** 2026-12-07 | **Status:** Aprovado para Planejamento  
**Design Doc:** [`docs/superpowers/specs/2026-12-07-cartografo-rust-web-design.md`](../../docs/superpowers/specs/2026-12-07-cartografo-rust-web-design.md)

---

## Cenários de Usuário e Testes

### User Story 1 — Fundação Rust, Terreno em Chunks e Paridade 0.2.0 (Prioridade: P1 · Marco 1)
Como mestre ou jogador de RPG, quero rodar o Cartógrafo localmente ou em LAN com um servidor Rust leve e abrir/editar meus mapas no navegador com desempenho fluido, mantendo compatibilidade com mapas `.atlas.json` v1 e os 25 símbolos da versão 0.2.0.

**Por que é P1:** entrega a nova arquitetura completa funcionando de ponta a ponta (sem Next/Vinext/Cloudflare) e remove o teto de 900 KB / 445 ms de terreno da versão anterior.

**Teste Independente:** iniciar o servidor Rust em `data-teste`, autenticar perfil local, importar um `.atlas.json` v1 da 0.2.0 (incluindo *Terras de Eldara*), pintar terreno em mapa `3200×2400`, criar camadas/grupos, salvar checkpoint, restaurar uma versão anterior e exportar PNG 1×/2×.

**Critérios de Aceite:**
1. **Dado** um arquivo `.atlas.json` v1 com ilhas, pinceladas, símbolos Alberon, camadas, grupos e `referenceImage`, **Quando** o usuário o importa no Cartógrafo 1.0, **Então** o mapa converte para `MapDocument v2` preservando todos os elementos, a primeira abertura consolida chunks `512×512` (`mask.png` + `paint.png`) e limpa o campo transitório `legacyTerrain`.
2. **Dado** um mapa `3200×2400` ou `4096×4096`, **Quando** o usuário pinta terreno/biomas continuamente, **Então** apenas os chunks `512×512` intersectados são redesenhados e salvos via PUT de chunk, sem limite de 900 KB para pinceladas.
3. **Dado** um mapa com histórico de revisões, **Quando** o usuário restaura a revisão `R`, **Então** o servidor salva o estado atual como revisão `N+1` e grava o conteúdo restaurado como revisão `N+2` (sem apagar a história recente, mantendo até 30 checkpoints).

---

### User Story 2 — Atlas Profundo e Sistema Aberto de Packs (Prioridade: P2 · Marco 2)
Como criador de mundos sem querer pagar paywalls, quero ferramentas cartográficas detalhadas (texto em curva, edição de vértices, rios afinando, polígonos, costas com ondas/falésias, grade quadrada/hexagonal, pins de lore, gerador procedural de continentes) e liberdade para subir minhas próprias artes ou instalar packs comunitários.

**Critérios de Aceite:**
1. **Dado** um texto com `curveRadius != 0`, **Quando** renderizado no Canvas e exportado em PNG 2×, **Então** os glifos acompanham o arco suavemente com as fontes OFL locais embutidas.
2. **Dado** uma imagem PNG/WebP/SVG (`<= 4096×4096`, `<= 8 MB`) ou um arquivo `.zip` com artes, **Quando** o usuário envia pela aba Packs, **Então** o servidor valida e indexa no pack correspondente (`custom-<userId>` ou `data/packs/<id>`) com busca imediata no catálogo.
3. **Dado** o gerador procedural de continentes com uma `seed`, **Quando** o usuário aplica ao mapa, **Então** o estado anterior vira checkpoint de histórico antes de aplicar os novos chunks de ilha/biomas.

---

### User Story 3 — Battlemaps Táticos e Integração Nativa com o OmniVTT (Prioridade: P3 · Marco 3)
Como mestre que usa o OmniVTT, quero criar battlemaps com assistente de salas, paredes/portas/janelas/portas secretas acopladas à camada de bloqueio e luzes dinâmicas, e enviar a cena pronta para o OmniVTT em 1 clique (ou via `.omniscene` / modo embutido) sem recalibrar grade na mão.

**Critérios de Aceite:**
1. **Dado** uma parede com `k = "secret"`, **Quando** o Cartógrafo exporta o PNG/WebP do `.omniscene`, **Então** a imagem desenha parede contínua (sem revelar a porta aos jogadores) e `scene.walls` exporta `k: "secret", door: "secret", ds: "closed"`.
2. **Dado** um battlemap `2100×1400` com `cellPx = 70` e paredes em pixels, **Quando** exportado como `.omniscene` no preset *OmniVTT Otimizado*, **Então** `w = 30`, `h = 20`, `img.cell = 70`, segmentos `< 0.1` quadrado são descartados/fundidos e todos os pontos caem dentro de `0..=30, 0..=20`.
3. **Dado** o Cartógrafo aberto com `?embed=omnivtt&theme=noite-indigo`, **Quando** carregado, **Então** ativa automaticamente os tokens visuais **Noite índigo** e envia `cartografo:ready` / `cartografo:export-omniscene` via `postMessage`.

---

### User Story 4 — Biblioteca Compartilhada e Colaboração em Tempo Real (Prioridade: P4 · Marco 4)
Como grupo de amigos que constrói mundos juntos, queremos compartilhar mapas no mesmo servidor e editar mapas `collab` simultaneamente em tempo real vendo os cursores uns dos outros, sem que o `Ctrl+Z` de um apague o trabalho do outro.

**Critérios de Aceite:**
1. **Dado** dois usuários editando o mesmo mapa `collab` via WebSocket, **Quando** Alice cria o objeto X e Bob modifica o texto de X, e Alice pressiona `Ctrl+Z`, **Então** campos alterados posteriormente por Bob são preservados com aviso claro para Alice.
2. **Dado** dois usuários pintando terreno simultaneamente no mesmo chunk `512×512`, **Quando** Alice desfaz sua última pincelada, **Então** o retângulo `beforeRect` é restaurado e as pinceladas posteriores de Bob naquela região são reaplicadas de forma determinística usando a `seed` salva em `strokeTail`.
3. **Dado** desconexão temporária durante edição, **Quando** o navegador reconecta e a revisão do servidor divergiu da `baseRev` do IndexedDB, **Então** o usuário escolhe explicitamente entre carregar servidor, aplicar local como nova revisão ou salvar cópia.

---

### Casos de Borda Críticos
- IDs maliciosos (`../`, `\`, barras ou caracteres fora de `[a-zA-Z0-9_-]`) em `mapId`, `layerId`, `assetId` ou nomes de chunk devem ser rejeitados com `400 Bad Request` antes de tocar o disco.
- Chunks inválidos (PNG corrompido ou dimensões `> 512×512`) devem ser rejeitados com `400` sem corromper o chunk anterior gravado em disco.
- Excluir a última camada ou mover grupo entre camadas diferentes deve ser recusado com mensagem clara em pt-BR.
- Sessão em `<iframe>` HTTP entre hosts diferentes na LAN/Radmin não pode falhar por bloqueio de cookie `SameSite` — deve aceitar `Authorization: Bearer` e `?token=` no WebSocket.
- Ações destrutivas (`DELETE /api/maps/:id`, alterar visibilidade, restaurar revisão) em mapas `collab` ou `shared` devem retornar `403` para não-donos.

---

## Requisitos Funcionais

- **FR-001:** Servidor Rust `axum` com CLI (`--port`, `--data`, `--host`, `--no-open`, `--base-path`, `--require-password`, `--embed-origin`, `--allow-omnivtt-host`) servindo `web/` em dev e `rust-embed` em release.
- **FR-002:** Autenticação local por perfil com suporte simultâneo a cookie `HttpOnly` e token `Bearer` / query `?token=` no WS.
- **FR-003:** CRUD completo de mapas com visibilidade `private | shared | collab`, clonagem, exclusão e coleta de chunks/blobs/assets órfãos.
- **FR-004:** Persistência atômica em `data/` sem dependências C (`users.json`, `maps/<id>/`, `blobs/<sha256>.png`, `history/rev-<N>.json` até 30 revisões, `assets/`).
- **FR-005:** `MapDocument v2` com 5 tipos de camada (`terrain`, `objects`, `walls`, `lighting`, `reference`), até 50 camadas, grupos não aninhados por camada e validação estrita no servidor.
- **FR-006:** Terreno em chunks `512×512` separados em `mask.png` + `paint.png` com `checkpointRev` e `strokeTail`.
- **FR-007:** Quadtree espacial em JS puro para seleção por ponto, seleção por caixa e culling de viewport.
- **FR-008:** Importador `.atlas.json` v1 (`src/migrate_v1.rs` + `web/js/state/v1-import.js`) preservando todos os dados e os 25 símbolos da 0.2.0.
- **FR-009:** Pack nativo `core-atlas` extraído dos PNGs originais com os 16 retângulos exatos de `symbol-atlas.ts`.
- **FR-010:** Protocolo determinístico de operações (`op`) com diff por campo (`before`/`after`) e cálculo de operação inversa.
- **FR-011:** Paridade completa da 0.2.0 no Marco 1 (9 ferramentas, dispersão com proteção de oceano, histórico, rascunho IndexedDB, exportação PNG 1×/2×).
- **FR-012 (Marco 2):** Texto em curva + fontes OFL locais, edição de vértices em caminhos, rios com afinamento, polígonos preenchidos, costas `ripples`/`cliff`, efeitos em símbolos, grade quadrada/hex + snap, rosa dos ventos/escala, pins de lore e gerador procedural de continentes.
- **FR-013 (Marco 2):** Sistema aberto de packs (`data/packs/`), upload livre PNG/WebP/SVG (`<= 4096×4096` / `8 MB`), importação `.zip` pure Rust e instalador CC0/CC-BY via `curl.exe`/`curl`.
- **FR-014 (Marco 3):** Pack `core-battlemap`, assistente de salas/corredores, paredes acopladas (visual + OmniVTT `Scene.walls`), portas/janelas/segredos e camada `lighting` com raycast 2D.
- **FR-015 (Marco 3):** Exportação `.omniscene` v1, proxy push `POST ./api/omnivtt/push` (loopback, LAN RFC1918, Radmin `26.0.0.0/8`), modo embutido `?embed=omnivtt&theme=noite-indigo` + `postMessage`.
- **FR-016 (Marco 4):** Salas WebSocket (`GET ./ws/maps/:id`), cursores ao vivo, `undo`/`redo` isolado por usuário e reconciliação de rascunho IndexedDB.

## Critérios de Sucesso Mensuráveis

- **SC-001:** Compilação completa com `cargo build` e `cargo test` passando em máquina Windows GNU sem MinGW nem Visual Studio.
- **SC-002:** 100% dos testes unitários JS em `node --test` passando para chunks, quadtree, curvas, grade, paredes e migração v1.
- **SC-003:** Pintura em mapa `4096×4096` redesenha e envia apenas os chunks `512×512` tocados, sem teto de 900 KB no `document.json`.
- **SC-004:** Mapas `.atlas.json` v1 da 0.2.0 abrem sem erro e renderizam os 25 símbolos corretamente.
- **SC-005:** Battlemap exportado em `.omniscene` valida 100% contra as regras de `mapcal.js` e `OmniVTT/src/map.rs::clean_wall` sem ajuste manual de grade.
