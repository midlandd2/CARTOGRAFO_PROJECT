# Cartógrafo 1.0 — Documento de Design (Redesenho Rust + Web Híbrido + OmniVTT)

**Data:** 2026-12-07  
**Status:** Aprovado  
**Base de referência:** [GUIA-CARTOGRAFO-0.2.0 (1).md](../../GUIA-CARTOGRAFO-0.2.0%20(1).md) e `Cartografo-v0.2.0-projeto-completo (1).zip`  
**Integração (somente leitura):** `https://github.com/EmanuelF3lipe/OmniVTT.git`

---

## 1. Intenção e o Porquê

O **Cartógrafo** nasce da frustração com criadores de mapas de RPG (como o Inkarnate) que trancam ferramentas, estilos e bibliotecas atrás de paywalls, limitando a criatividade de mestres e jogadores. O autor é jogador e mestre de RPG de mesa de longa data e está construindo o Cartógrafo inicialmente para uso próprio e de seus amigos, evoluindo a versão inicial (`0.2.0`, ainda "crua") para um estúdio **simples e intuitivo de usar, mas com customização quase infinita e rica em detalhes** para dar vida a mundos de campanha e cenas táticas.

Além de funcionar de forma independente no navegador, o Cartógrafo será parceiro direto do **OmniVTT** (`https://github.com/EmanuelF3lipe/OmniVTT.git`), VTT desenvolvido por um amigo do autor. O repositório do OmniVTT não será modificado por este projeto; todas as mudanças mínimas necessárias lá ficam documentadas no contrato oficial em [`docs/contracts/omnivtt-integration.md`](../../contracts/omnivtt-integration.md) e no PDF [`CONTRATO-INTEGRACAO-CARTOGRAFO-OMNIVTT.pdf`](../../../CONTRATO-INTEGRACAO-CARTOGRAFO-OMNIVTT.pdf).

---

## 2. Metas, Não-Metas e Anti-Metas

### Metas
1. **Unificar a stack com o OmniVTT:** backend em **Rust (`axum` + `tokio` + `serde` + `rust-embed`)** servindo um **aplicativo Web em HTML/CSS/JavaScript puro (ES Modules, sem bundler)**, rodando no navegador localmente, em LAN/Radmin ou em servidor próprio, sem dependência de nuvem paga.
2. **Motor Híbrido (Atlas + Battlemaps):** suportar em uma única arquitetura plugável tanto **Atlas de Mundo, Região e Cidade** quanto **Battlemaps Táticos** (grade exata em pixels/quadrado, pisos, paredes, portas, portas secretas, janelas e iluminação).
3. **Customização rica e aberta (zero paywall):**
   - Reaproveitar os 25 símbolos e importar mapas `.atlas.json` v1 da versão `0.2.0`.
   - Sistema aberto de packs em `data/packs/`, upload livre de PNG/WebP/SVG (símbolos e texturas), importação de `.zip` local e catálogo curado de packs gratuitos CC0/CC-BY.
   - Texto em curva/arco com fontes cartográficas OFL locais, edição de vértices em caminhos, rios com afinamento da nascente à foz, polígonos de território/salas, efeitos de símbolo (flip X/Y, matiz, opacidade, sombra projetada, modos de mesclagem), costas cartográficas (ondas concêntricas e falésias), grade quadrada e hexagonal configurável com snap, marcadores de lore (`pin`) e geradores procedurais (continentes/ilhas e salas/corredores).
4. **Biblioteca pessoal/compartilhada + Colaboração em tempo real:** perfis locais simples; mapas `private`, `shared` (visualizar/exportar/duplicar) ou `collab` (co-edição ao vivo via WebSocket com cursores, operações tipadas `op`, 30 revisões de histórico e `undo`/`redo` isolado por usuário).
5. **Integração fluida com o OmniVTT:** exportação portátil `.omniscene`, envio em 1 clique via proxy server-side na rede/Radmin e suporte a abrir embutido dentro do OmniVTT (`iframe` + caminhos relativos + `postMessage` + tema **Noite índigo** automático).

### Não-Metas (nesta versão 1.0)
- Não é SaaS público multi-tenant para desconhecidos na internet (sem billing, OAuth de terceiros ou moderação).
- Não implementa simulação de mesa de RPG (tokens jogáveis, rolagem de dados, combate, fichas, névoa dinâmica de jogadores) — isso é papel do OmniVTT.
- Não usa WebGL2 nem Rust+WASM nesta versão (mas mantém interface `Renderer` isolada para eventual aceleração GPU futura).
- Não usa geração de imagem por IA dentro do editor e não altera arquivos do repositório `EmanuelF3lipe/OmniVTT`.

### Anti-Metas (o que torna o projeto um fracasso mesmo funcionando)
- Repetir o monólito compactado de `map-editor.tsx` (71 KB / 61 `useState`) da `0.2.0`.
- Impor teto de 900 KB para pinceladas de terreno ou travar durante pintura/arraste em mapas `3200×2400` ou `4096×4096`.
- Obrigar o mestre a recalibrar grade ou redesenhar paredes manualmente depois de exportar um battlemap do Cartógrafo para o OmniVTT.
- Permitir que o `Ctrl+Z` de um usuário apague o trabalho que outro amigo acabou de fazer numa sessão colaborativa.
- Quebrar funcionamento offline/LAN por depender de CDNs externas para fontes, ícones ou scripts.

---

## 3. Restrições Globais

- **Idioma:** toda interface, rótulos, mensagens de erro, documentação e comandos de ajuda em **português do Brasil (pt-BR)**.
- **Toolchain Rust (decisão alinhada ao OmniVTT):** compilar com Rust `stable-x86_64-pc-windows-gnu` usando `.cargo/config.toml` com `linker = "rust-lld"` (sem exigir MinGW nem Visual Studio no Windows, e compatível com Linux/macOS). **Usar apenas crates puramente Rust** (evitar dependências com compilação C/C++ como `rusqlite`, `openssl-sys` ou `ring`).
- **Front-end Web:** ES Modules nativos em `web/` sem bundler nem passo obrigatório de build Node; em desenvolvimento, arquivos servidos direto de `web/` (F5 aplica mudanças); em release, embutidos no binário com `rust-embed`. Fontes cartográficas e de UI (licença SIL OFL) ficam embutidas em `web/fonts/`.
- **Testes automatizados obrigatórios:** `cargo test` para o servidor Rust e `node --test` para módulos puros de front-end (chunks de terreno, quadtree, curvas/texto em arco, geometria de paredes/luz, cálculo de grade e importador v1).
- **Preservação da versão 0.2.0:** o arquivo `Cartografo-v0.2.0-projeto-completo (1).zip` permanece preservado intacto como referência; os 10 PNGs de `public/symbols/` (`atlas-expansion.png` e 9 individuais) e os 16 retângulos exatos de `lib/symbol-atlas.ts` são incorporados ao pack nativo `core-atlas`.
- **Limites do OmniVTT respeitados no perfil de exportação:** `MAX_MAP = 100` quadrados por lado, `MAX_WALLS = 1500` segmentos de parede, upload até `80 MB` e redimensionamento padrão para `<= 2600 px` no lado maior (sem bloquear mapas maiores para uso fora do OmniVTT).

---

## 4. Abordagens Consideradas

### Abordagem A — Canvas 2D em Chunks (`512×512`) + Quadtree + ES Modules puros + Rust `axum` *(Escolhida)*
- **Como funciona:** servidor Rust (`axum` + WebSocket) mantém salas de mapa com protocolo de operações tipadas (`op`) e persistência pura em `data/`. No navegador, ES Modules puros renderizam em Canvas 2D com terreno/pintura armazenados em blocos (`512×512 px` em `OffscreenCanvas`), índice espacial Quadtree para objetos e cache por camada estática.
- **Trade-offs:** alinhamento 100% com a stack e cultura de engenharia do OmniVTT; zero bundler; máxima fidelidade para texto em curva, vetores, costas cartográficas e exportação PNG 4K/8K exatamente igual à prévia. Em mapas extremos (10.000+ objetos com dezenas de luzes dinâmicas simultâneas), fica atrás de WebGL puro — mitigado por cache de chunks/camadas e fronteira `Renderer` desacoplada.

### Abordagem B — Motor WebGL2 / PixiJS ESM + Rust `axum` *(Descartada)*
- Maior teto bruto para shaders em mapas gigantescos, porém complexidade muito superior no front-end, ponte frágil entre texto/vetores Canvas 2D e texturas WebGL para exportação 4K/8K, e risco de `context lost` em GPUs modestas.

### Abordagem C — Núcleo compartilhado Rust + WebAssembly (WASM) + Rust `axum` *(Descartada)*
- Elimina duplicação de validação/geometria entre servidor e cliente, mas quebra o fluxo "zero build step" no front-end, exige toolchain WASM a cada edição e dificulta a depuração direta no navegador.

---

## 5. Arquitetura e Estrutura do Projeto

```text
cartografo/
├── .cargo/config.toml            # linker = "rust-lld" (Windows GNU, padrão OmniVTT)
├── Cargo.toml                    # Crates Rust puras: axum, tokio, serde, serde_json, rust-embed, png, zip (deflate puro), sha2, rand, mime_guess, local-ip-address, futures-util, base64
├── tools/setup-toolchain.ps1     # Script de preparação da toolchain GNU + dlltool.exe
├── src/
│   ├── main.rs                   # CLI (--port 7791, --data, --host, --no-open, --base-path, --require-password, --embed-origin, --allow-omnivtt-host), HTTP/WS Axum, rust-embed/dev
│   ├── auth.rs                   # Perfis locais (id, nome, cor, senha opcional SHA-256+salt); aceita cookie HttpOnly E Bearer/WS ?token (iframe cross-host HTTP)
│   ├── model.rs                  # MapDocument v2, Layer, MapObject, Wall, Light, Grid, PackManifest, validações estritas e sanitização de IDs
│   ├── migrate_v1.rs             # Conversor .atlas.json (v1 da 0.2.0) -> MapDocument v2 (com campo transitório legacyTerrain)
│   ├── ops.rs                    # Operações tipadas (op), diff por campo {before, after}, lastModifiedBy/Rev e geração de inverseOp segura
│   ├── collab.rs                 # Salas WS por mapId, ordem total (rev), strokeTail, presença/cursores (~20 Hz), undo/redo por usuário (profundidade 60)
│   ├── store.rs                  # Persistência atômica em data/: users.json, maps/<id>/{meta.json, document.json, chunks/<layer>/<cx>_<cy>.{mask,paint}.png, blobs/<sha256>.png, history/rev-<N>.json}, assets/ + GC
│   ├── packs.rs                  # Packs embutidos (core-atlas, core-battlemap) + data/packs/, upload PNG/WebP/SVG, importador .zip pure Rust e instalador CC0/CC-BY via curl.exe/curl
│   └── omnivtt.rs                # Exportador/validador .omniscene + proxy POST ./api/omnivtt/push (HTTP em LAN/Radmin 26.0.0.0/8 + allowlist)
├── web/
│   ├── index.html                # Página única com caminhos 100% relativos (./css/..., ./js/...)
│   ├── css/{tokens,layout,components}.css  # Temas: "atelier" (padrão Cartógrafo) e "noite-indigo" (tokens exatos do OmniVTT 3.0)
│   ├── fonts/                    # Fontes OFL embutidas (Cinzel, IM Fell English, Uncial Antiqua, Figtree, Unbounded)
│   ├── packs/{core-atlas,core-battlemap}/  # Packs embutidos + packs-catalog.json
│   └── js/
│       ├── {main,api,bridge}.js  # Boot, HTTP+WS+IndexedDB, ponte postMessage com OmniVTT
│       ├── state/{store,commands,v1-import}.js
│       ├── engine/{renderer,terrain-chunks,spatial-index,vector-render,lighting,grid-frame,procedural,prng}.js
│       ├── tools/                # 1 módulo por ferramenta (select, terrain, stamp-scatter, path, poly-room, text, wall, light, pin, reference, pan)
│       └── ui/                   # Painéis desacoplados (topbar, toolbar, layers, inspector, packs, projects, omnivtt-modal, collab-bar)
├── tests/js/                     # Suíte node --test para engine pura, chunks, quadtree, curvas, paredes/luz, grade e migração v1
└── data/                         # Fora do git: users.json, maps/, assets/, packs/
```

---

## 6. Modelo de Dados Canônico (`MapDocument v2`)

### Documento raiz
- `version`: `2`
- `id`, `name`, `mode`: `"atlas" | "battlemap"`
- `width`, `height`: `512..=8192` px (padrões sugeridos: `2048×1536` para Atlas, `2100×1400` com `cellPx=70` para Battlemap)
- `background`: `{ kind: "ocean" | "color" | "texture", preset?: "teal"|"parchment"|"blue"|"void", color?: "#...", textureRef?: "pack:asset" }`
- `grid`: `{ type: "none" | "square" | "hex-pointy" | "hex-flat", cellPx, offsetX, offsetY, color, opacity, snap: "off" | "full" | "half", scaleLabel? }`
- `frame`: `{ style: "none" | "parchment" | "ornate" | "minimal", showTitle, compass: { visible, style, x, y, size }, scaleBar: { visible, x, y } }`
- `atmosphere`: `{ weather: { k: "none"|"rain"|"snow"|"fog"|"storm"|"sand"|"leaves"|"ash"|"neon", i: number }, vision: { on, dark, wall, range }, omniView: "2d" | "iso" }`
- `legacyTerrain?`: campo transitório presente apenas logo após importar um `.atlas.json` v1 no servidor, removido na primeira abertura quando o navegador consolida os chunks.
- `layers[]` (até 50 camadas): `{ id, name, kind, visible, locked, opacity, blendMode }`:
  - `"terrain"`: `checkpointRev`, chunks `512×512` em dois PNGs separados (`mask.png` + `paint.png`), `coastStyle: "none"|"soft"|"ink"|"ripples"|"cliff"`, `coastWidth`, `coastColor`, `rippleCount`.
  - `"objects"`: contém `symbol`, `path`, `polygon`, `text`, `pin` e `groups[]` (não aninhados, pertencentes a 1 camada).
  - `"walls"`: segmentos `{ id, x1, y1, x2, y2, k, move, sight, light, door, ds, dir, visual: { style: "none"|"stone"|"wood"|"brick"|"iron"|"hedge"|"custom", widthPx, color, textureRef? }, layerId }`.
    - Regra visual/exportação: `visual.style === "none"` ou `k ∈ {invisible, ethereal}` aparecem apenas como overlay no editor; `k === "secret"` desenha textura contínua de parede na imagem final e exporta `door: "secret"` para `Scene.walls`.
  - `"lighting"`: luz ambiente + fontes `{ id, x, y, radius, color, intensity, falloff, angle, cone, castShadows }`.
  - `"reference"`: `{ assetId, name, originalWidth, originalHeight, x, y, width, height, rotation, opacity, exported }`.

### Compatibilidade `v1 → v2` (Cartógrafo 0.2.0)
Importar `.atlas.json` v1 via `src/migrate_v1.rs` mapeia os 25 símbolos para `core-atlas:<id>`, preserva camadas, grupos, textos, caminhos e `reference` (salvando `referenceImage` base64 em `data/assets/`), e grava `islands + strokes` em `legacyTerrain`. Ao abrir o mapa no navegador, `v1-import.js` rasteriza `legacyTerrain` nos chunks `mask.png`/`paint.png`, envia o checkpoint inicial e limpa `legacyTerrain` atomicamente.

---

## 7. Motor de Terreno em Chunks, Ferramentas Criativas e Packs

- **Autoridade de rasterização e chunks `512×512`:** o cliente é autoritativo na rasterização Canvas 2D (evita duplicar motor gráfico 2D em Rust). Cada camada de terreno mantém `checkpointRev` com arquivos `chunks/<layerId>/<cx>_<cy>.mask.png` e `.paint.png` + uma cauda ordenada no servidor (`strokeTail[]`) com as pinceladas determinísticas (`seed` PRNG + parâmetros do pincel) desde o último checkpoint. A cada ~20 pinceladas, 5 s de pausa ou `Ctrl+S`, o editor envia os chunks alterados consolidando novo `checkpointRev` — impedindo que dois usuários se sobrescrevam ou que diferenças de anti-aliasing entre navegadores causem divergência de hash.
- **Geradores procedurais:** (a) *Continentes & Ilhas* (noise + fBm por seed, estilo continente/arquipélago/costa/pangeia, nível do mar, rugosidade, biomas iniciais); (b) *Salas & Corredores* no Battlemap (cria piso + paredes visuais/lógicas em uma operação; ferramenta Porta/Janela divide o segmento clicado e encaixa o vão).
- **Sistema aberto de Packs (`data/packs/`):**
  - Embutidos: `core-atlas` (os 25 PNGs da `0.2.0` com os retângulos de `symbol-atlas.ts` + molduras/bússolas) e `core-battlemap` (pisos, paredes, portas, janelas e props base de fantasia tintáveis).
  - Expansão tripla sem paywall: (1) upload direto de PNG/WebP/SVG (`<= 4096×4096` / `8 MB`) no pack pessoal `custom-<userId>` (assets usados em mapas compartilhados são fixados por hash); (2) importação de `.zip` local via `zip` pure Rust (`POST ./api/packs/import-zip`, aceita `pack.json` ou gera automático para imagens soltas); (3) catálogo curado CC0/CC-BY instalado via `curl.exe`/`curl` para `data/packs/<id>/` (restrito ao anfitrião/admin).

---

## 8. Contas, Permissões, Histórico e Colaboração em Tempo Real

- **Perfis e permissões:** perfis locais (nome, cor de cursor, token aleatório, `--require-password` opcional). O primeiro perfil criado é o anfitrião/admin.
  - `private`: visível e editável apenas pelo dono.
  - `shared`: visível para todos os perfis do servidor (ver, exportar, duplicar para a própria biblioteca).
  - `collab`: visível e editável ao vivo por todos os perfis do servidor; ações destrutivas (excluir mapa, mudar visibilidade, restaurar revisão, limpar mapa) são exclusivas do **dono**.
- **Checkpoints de histórico (até 30 revisões):** gerados em `Ctrl+S`, auto-checkpoint após 5 s parado com alterações, antes de restauração ou antes de gerador procedural/limpeza. Cada `history/rev-<N>.json` fixa `document.json` + hashes SHA-256 dos chunks em `blobs/<sha256>.png`. Restaurar salva o estado atual como revisão `N+1`, grava a restaurada como `N+2` e envia `doc.reset` a todos na sala. Exclusão de mapa remove sua pasta e coleta blobs/assets órfãos.
- **Protocolo WebSocket (`GET ./ws/maps/:id`) e `Ctrl+Z` isolado por usuário:**
  - `op`: `{ opId, baseRev, kind, payload }` com resolução por campo (*per-field last-writer-wins*; rejeita alvos bloqueados ou excluídos). Cursores via `cursor` efêmero (~20 Hz).
  - `undo`/`redo` (até 60 ações por usuário): o servidor checa `lastModifiedBy`/`lastModifiedRev` por `(entidade, campo)`; campos alterados depois por outro usuário são preservados (com aviso discreto). Para `terrain.stroke`, cada pincelada guarda `beforeRect` em memória (`64 MiB` no cliente); havendo pincelada posterior de outro usuário na mesma caixa, restaura `beforeRect` e reaplica as pinceladas alheias posteriores de `strokeTail` pela `seed` determinística.
- **Resiliência offline (IndexedDB):** rascunho local (~300 ms) com `baseRev`. Ao reconectar: se `serverRev == baseRev`, sincroniza silenciosamente; se divergiu, abre diálogo de escolha (carregar servidor / aplicar local como nova revisão / salvar cópia).

---

## 9. Contrato de Integração com o OmniVTT

Especificação completa em [`docs/contracts/omnivtt-integration.md`](../../contracts/omnivtt-integration.md) e [`CONTRATO-INTEGRACAO-CARTOGRAFO-OMNIVTT.pdf`](../../../CONTRATO-INTEGRACAO-CARTOGRAFO-OMNIVTT.pdf). Resumo dos 3 pilares:
1. **Formato `.omniscene` v1:** imagem otimizada (`<= 2600 px` no lado maior por padrão, WebP 0.90 ou PNG), grade oculta, iluminação desligada por padrão, `img.{cell, x, y}` + `w, h` (`4..=100`) na fórmula de `mapcal.js` e `walls` 1:1 com `map::clean_wall` (filtrando segmentos `< 0.1` quadrado).
2. **Push 1-clique (`POST ./api/omnivtt/push`):** proxy server-side Rust encaminha ao `POST /api/import/omniscene` do OmniVTT sem CORS (loopback, LAN RFC1918, Radmin `26.0.0.0/8` e `--allow-omnivtt-host`).
3. **Modo Embutido (`?embed=omnivtt&theme=noite-indigo`):** caminhos relativos `./`, auth `Bearer`/`?token=`, paleta **Noite índigo** automática e protocolo `window.postMessage`.

---

## 10. Marcos de Entrega (Arquitetura Única, Entrega Incremental)

1. **Marco 1 — Fundação Rust + Chunks + Paridade 0.2.0:** toolchain GNU/`rust-lld`, servidor `axum`, auth cookie+Bearer, `data/` com chunks/blobs/30 revisões/GC, CRUD + `private`/`shared`/`collab`, Canvas 2D em chunks `512×512` + Quadtree, `MapDocument v2`, protocolo `op` solo + undo/redo, `core-atlas` (25 símbolos da 0.2.0), importador `.atlas.json` v1, ferramentas da 0.2.0 modularizadas, PNG 1×/2×, `cargo test` + `node --test`.
2. **Marco 2 — Atlas Profundo & Packs Abertos:** texto em curva + fontes OFL, edição de vértices em caminhos, rios afinando, polígonos preenchidos, costas com ondas/falésias, efeitos em símbolos (flip/matiz/opacidade/sombra/blend), grade quadrada/hex + snap, rosa dos ventos/escala, pins de lore, gerador procedural de continentes/ilhas, upload, importação `.zip` e catálogo CC0/CC-BY via `curl`.
3. **Marco 3 — Modo Battlemap + Integração OmniVTT:** pack `core-battlemap`, assistente de salas/corredores, paredes/portas/janelas/segredos acoplados, iluminação recortada por paredes, exportador `.omniscene`, proxy push 1-clique e modo embutido + Noite Índigo.
4. **Marco 4 — Colaboração em Tempo Real:** salas WS (`/ws/maps/:id`), presença/cursores, `strokeTail` determinístico, `undo`/`redo` seguro por usuário e reconciliação offline via IndexedDB.

---

## 11. Decisões do Arquiteto & Liberdades do Construtor

- **Decisões fechadas:** zero dependências C no Rust (`data/` com JSON atômico + PNGs + blobs SHA-256, `curl.exe`/`curl` para HTTPS, `zip` pure Rust); push via proxy server-side; chunks `512×512` (`mask.png` + `paint.png`); ordem de marcos `1 → 2 → 3 → 4`; temas Ateliê e Noite Índigo.
- **Livres para o construtor:** PRNG determinístico (ex.: Mulberry32), algoritmo de noise 2D (Simplex/OpenSimplex), espaçamentos CSS, ícones SVG, nomes internos de helpers e debounce exato de gravação em disco.
