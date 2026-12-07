# Plano de Implementação Arquitetural: Cartógrafo 1.0

**Branch:** `001-cartografo-rust-web` | **Data:** 2026-12-07 | **Spec:** [`spec.md`](./spec.md)  
**Input:** Especificação de feature em [`specs/001-cartografo-rust-web/spec.md`](./spec.md) e Design aprovado em [`docs/superpowers/specs/2026-12-07-cartografo-rust-web-design.md`](../../docs/superpowers/specs/2026-12-07-cartografo-rust-web-design.md).

---

## Sumário

Redesenhar e expandir o **Cartógrafo** (da versão inicial `0.2.0` em Next/Vinext/Cloudflare para a versão `1.0`) utilizando exatamente a mesma stack leve e offline/LAN-first do **OmniVTT**: servidor **Rust (`axum` + `tokio` + `rust-embed`)** servindo um estúdio Web em **HTML/CSS/JS puro (ES Modules, sem bundler)**. O motor adota **Canvas 2D em chunks `512×512` (`mask.png` + `paint.png`) + Quadtree espacial** e um modelo híbrido único para **Atlas de Mundo/Região/Cidade** e **Battlemaps Táticos**, com sistema aberto de packs, colaboração em tempo real via WebSocket com `undo`/`redo` isolado por usuário e integração nativa `.omniscene` + modo embutido com o OmniVTT.

---

## Contexto Técnico

- **Linguagem / Versão:** Rust `stable-x86_64-pc-windows-gnu` (compilado com `rust-lld` em `.cargo/config.toml`) + JavaScript ES2022 (ES Modules nativos no navegador e Node `>= 22`).
- **Dependências Principais (100% crates Rust puras):** `axum` (com `ws`), `tokio`, `serde`, `serde_json`, `rust-embed`, `png`, `zip` (`deflate` puro), `sha2`, `rand`, `mime_guess`, `local-ip-address`, `futures-util`, `base64`. Zero dependências JS de runtime/bundler no navegador.
- **Armazenamento:** Persistência atômica em `data/` (`users.json`, `maps/<id>/{meta.json, document.json, chunks/*.png, blobs/<sha256>.png, history/rev-<N>.json}`, `assets/`, `packs/`) + rascunho local offline em IndexedDB no navegador.
- **Testes:** `cargo test` para servidor/domínio/persistência/protocolo/migração e `node --test tests/js/*.test.mjs` para motor de chunks, quadtree, curvas, grade, paredes/luz e importação v1.
- **Plataforma Alvo:** Aplicativo web local, LAN / Radmin VPN (`26.0.0.0/8`) ou servidor próprio (Windows/Linux/macOS) e modo embutido em `<iframe>` dentro do OmniVTT.
- **Metas de Desempenho:** Pintura em mapas até `4096×4096` redesenhando apenas chunks `512×512` intersectados; seleção por ponto/caixa via Quadtree; `document.json` livre de arrays gigantes de pinceladas; envio de cursores colaborativos limitado a ~20 Hz.
- **Restrições:** 100% em pt-BR; zero compilador C/MinGW/Visual Studio; zero CDNs externas; compatibilidade total com `.atlas.json` v1 e os 25 símbolos da 0.2.0; repositório `OmniVTT` somente leitura.
- **Escopo:** 4 marcos incrementais sobre uma única arquitetura (`Marco 1` Fundação + Paridade 0.2.0 → `Marco 2` Atlas Profundo + Packs → `Marco 3` Battlemaps + OmniVTT → `Marco 4` Colaboração em Tempo Real).

---

## Verificação da Constituição (Pré e Pós-Design)

| Princípio | Status Pré-Design | Status Pós-Design | Evidência na Arquitetura |
| --- | --- | --- | --- |
| I. Stack Unificada Rust + Web Sem Bundler | PASSA | PASSA | `axum` + `rust-embed` servindo `web/` em ES Modules nativos, zero bundler/React/Next. |
| II. Toolchain Rust Pura (Zero Compilador C) | PASSA | PASSA | Persistência em JSON+PNG (sem `rusqlite`), `zip` deflate puro, `curl` para HTTPS externo, `.cargo/config.toml` com `rust-lld`. |
| III. Liberdade Sem Paywall & Offline/LAN-First | PASSA | PASSA | Fontes OFL em `web/fonts/`, packs em `data/packs/`, upload livre e Radmin/LAN nativos. |
| IV. TDD e Verificação Obrigatória | PASSA | PASSA | Plano de tasks TDD com `cargo test` e `node --test` por unidade de entrega. |
| V. Modularidade Anti-Monólito | PASSA | PASSA | Separação estrita entre `web/js/engine/`, `web/js/state/`, `web/js/tools/` e `web/js/ui/`. |
| VI. Paridade e Fronteira Limpa com OmniVTT | PASSA | PASSA | Repo externo intocado; contratos exatos em `contracts/omnivtt-integration.md`. |
| VII. Idioma pt-BR e Compatibilidade Retroativa | PASSA | PASSA | `src/migrate_v1.rs` + `core-atlas` preservando os 25 símbolos e `.atlas.json` v1. |

---

## Estrutura do Projeto

### Documentação (esta feature)

```text
specs/001-cartografo-rust-web/
├── spec.md                              # Requisitos e histórias de usuário (P1-P4)
├── plan.md                              # Este arquivo
├── research.md                          # Fase 0: decisões e alternativas avaliadas
├── data-model.md                        # Fase 1: entidades, invariantes e layout data/
├── quickstart.md                        # Fase 1: guia executável de validação
└── contracts/
    ├── cartografo-api.md                # Rotas REST + protocolo WebSocket do Cartógrafo
    └── omnivtt-integration.md           # Contrato oficial de integração com o OmniVTT
```

### Código-Fonte (raiz do repositório)

```text
.cargo/config.toml
Cargo.toml
tools/setup-toolchain.ps1
src/
├── main.rs                              # CLI, Axum router, static/rust-embed, rotas REST/WS
├── auth.rs                              # Perfis locais + auth dual Cookie HttpOnly + Bearer/WS token
├── model.rs                             # MapDocument v2, validações, limites e sanitização de IDs
├── migrate_v1.rs                        # Conversor .atlas.json v1 -> v2
├── ops.rs                               # Operações tipadas (op), diff por campo e inverseOp
├── collab.rs                            # Salas WS, strokeTail, cursores e undo/redo por usuário
├── store.rs                             # Persistência atômica em data/, chunks, blobs SHA-256, 30 revisões, GC
├── packs.rs                             # Packs embutidos + data/packs/, upload, .zip pure Rust, curl CC0/CC-BY
└── omnivtt.rs                           # Exportador .omniscene + proxy push LAN/Radmin sem CORS
web/
├── index.html
├── css/
│   ├── tokens.css                       # Temas "atelier" e "noite-indigo"
│   ├── layout.css
│   └── components.css
├── fonts/                               # Fontes SIL OFL locais
├── packs/
│   ├── core-atlas/                      # 25 símbolos da 0.2.0 + molduras/bússolas vetoriais
│   └── core-battlemap/                  # Pisos, paredes, portas, janelas e props base
└── js/
    ├── main.js
    ├── api.js
    ├── bridge.js                        # Ponte postMessage para modo embutido
    ├── state/
    │   ├── store.js
    │   ├── commands.js
    │   └── v1-import.js
    ├── engine/
    │   ├── renderer.js
    │   ├── terrain-chunks.js
    │   ├── spatial-index.js
    │   ├── vector-render.js
    │   ├── lighting.js
    │   ├── grid-frame.js
    │   ├── procedural.js
    │   └── prng.js
    ├── tools/                           # 1 módulo por ferramenta
    └── ui/                              # Painéis desacoplados
tests/
└── js/                                  # Suíte node --test
```

**Decisão de Estrutura:** Projeto único Rust + front-end estático embutido (`src/` + `web/` + `tests/js/`), espelhando exatamente a organização do `OmniVTT` para máxima familiaridade e manutenção conjunta.

---

## Rastreamento de Complexidade

Nenhuma violação à Constituição do Projeto. Não há justificativas de exceção pendentes.
