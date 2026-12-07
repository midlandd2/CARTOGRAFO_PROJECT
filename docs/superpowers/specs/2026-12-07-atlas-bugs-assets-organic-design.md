# Design Doc — Cartógrafo 1.0 (Correção de 11 Bugs, Assets Pintados Híbridos, Integração Orgânica & Ferramentas P0)

Data: 2026-12-07
Abordagem escolhida: **Abordagem A — Híbrida Pintada** + **Todas as 4 Melhorias de Alta Prioridade**

## 1. Resumo e Objetivos
1. Eliminar todos os 11 bugs encontrados na auditoria (posicionamento fora do mapa, falha 400 do pincel de dispersão, rótulo oceânico em terra, restauração de histórico sem recarregar terreno, primeiro load de sprite, `hitTest` impreciso, falta de `setPointerCapture`, vértice duplicado em duplo-clique, ilhas legadas angulosas, escaping HTML, controles desconectados).
2. Substituir os SVGs geométricos de mundo físico por **4 spritesheets PNG pintados à mão** no mesmo padrão aquarela + nanquim do `core-atlas` (`sheet-nature.png`, `sheet-settlements.png`, `sheet-fantasy.png`, `sheet-nautical.png` -> 33 stamps pintados) mantendo **6 SVGs refinados** para heráldica e marcadores cartográficos (`39` itens no total em `atlas-extended`).
3. Tornar a integração entre carimbos e terreno orgânica:
   - Amostragem de cor do terreno sob a base (`groundBlend`),
   - Sombra de contato direcional (`contactShadow`),
   - Suavização na base (`baseFeather`),
   - *Auto-Grounding* opcional que pinta um halo discreto no terreno/água ao carimbar.
4. Entregar as 4 ferramentas de alta prioridade:
   - **Pincel de Caminho Inteligente (*Stamp-along-Path*)**,
   - **Proteção de Água / Rios (*No-Spray-on-Water*)**,
   - **Régua de Viagem RPG** com tempos em `km`/dias,
   - **Zoom-to-Detail (*Recortar Região -> Novo Mapa Regional*)**.

## 2. Arquitetura e Compatibilidade
- Mantém `Cargo.toml` 100% Pure Rust (`rust-lld`), sem bundler JS e sem alterações no `OmniVTT`.
- Novos campos de `MapObject::Symbol` (`groundBlend`, `contactShadow`, `baseFeather`) e `PackAsset::groundKind` usam `#[serde(default)]` em `src/model.rs` e `src/packs.rs`.
- Todos os arquivos gerados respeitam `web/js/engine/`, `web/js/tools/`, `web/js/ui/` e cobertura por testes (`node --test` + `cargo test`).
