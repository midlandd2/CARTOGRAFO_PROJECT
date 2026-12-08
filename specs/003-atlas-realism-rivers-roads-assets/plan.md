# Plan 003 — Arquitetura Técnica (Abordagem C)

## Camadas de Mudança
- **Backend Rust (`src/model.rs`, `src/migrate_v1.rs`, `src/ops.rs`):**
  - Novos campos com `#[serde(default)]` em `MapObject::Symbol` (`hue`, `saturation`, `brightness`, `contrast`, `harmonize`) e `MapObject::Path` (`roadTexture`, `roadBlend`, `riverStyle`, `riverBankWidth`, `deltaFlare`).
  - `obj.reorder` unificado aceitando `{ id, direction: "front"|"back"|"forward"|"backward" }` e `{ ids, direction: 1|-1 }`.
- **Motores puros ES Modules (`web/js/engine/` & `web/js/tools/`):**
  - `river-renderer.js`: amostragem de fita em spline suave com modulação orgânica e alargamento de foz (`deltaFlare`), escavação no `mask` e pintura de margens/correnteza no `TerrainCompositor`, além de `bakeRiverToTerrainChunks`.
  - `road-renderer.js`: 5 estilos de estrada (`dirt_track`, `cobblestone`, `flagstone`, `sandy_path`, `classic_dash`) com berma em `multiply`, máscara texturizada e micro-detalhes + `bakeRoadToTerrainChunks`.
  - `textures.js`: 4 texturas periódicas de estrada sem emendas + `getAtlasStyleGrading`.
  - `renderer.js`: sombras projetadas direcionais no chão (`getCastShadowSprite`), HSBC + harmonização + base dupla em `getGroundedSprite`, `clamp` importado.
  - `world-generator.js`, `auto-ground.js`, `road-planner.js`, `region-crop.js`: mistura suave de biomas em aquarela, Auto-Terreno completo nos 25 ativos `core-atlas`, remapeamento de `pathPoints` no recorte e algoritmo de posicionamento do título fora de picos nevados.
- **UI e Sincronização (`web/js/state/store.js`, `sidebar-panels.js`, `main.js`):**
  - Controles pré-carimbo e no inspetor para HSBC, texturas de estrada, estilo/margem/foz de rios, "Fundir no Terreno", guarda em carimbo 1× e histórico pareado `op+terrain` no `Ctrl+Z`/`Ctrl+Y`.
