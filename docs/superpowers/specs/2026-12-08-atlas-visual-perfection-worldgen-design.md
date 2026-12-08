# Design Doc — Spec 004: Atlas Visual Perfection, Asset Seating & World Studio

**Data:** 2026-12-08  
**Escopo:** Abordagem C aprovada pelo usuário para eliminar artefatos de composição nos assets, reconstruir sprites com água/grama embutidas, elevar as texturas pictóricas + transições suaves de biomas e desacoplar/expandir a geração procedural de mundos.

## 1. Diagnóstico & Arquitetura das Soluções

1. **Remoção do retângulo cinza (`multiply` sem máscara):**
   - Em `web/js/engine/renderer.js` (`getGroundedSprite`), substituir o estágio `'multiply'` com `fillRect` (que preenchia pixels de alfa `0`) por composições estritamente presas ao alfa original (`'source-atop'`) + sombreamento sutil de contato sob os pés/base e detecção automática de símbolos aquáticos (`groundKind === 'water'`) para desenhar marola/sombra na água em vez de pigmento de terra.
2. **Proporções reais (`aspectRatio`) preservadas em todo o pipeline:**
   - Centralizar proporções em `web/js/engine/asset-metrics.js` (`ATLAS_ASSET_ASPECTS`, `computeSymbolSize`) e aplicar em `world-generator.js`, `road-planner.js`, `scatter.js`, `stamp-path.js` e `main.js`.
3. **Limpeza de bolsões brancos internos + reconstrução de assets problemáticos:**
   - Reconstruir `stone-bridge`, `docks`, `lighthouse` e `sunken-ruins` sem água/grama pintada (`sheet-coastal-clean.png`), e atualizar `tools/extract-spritesheet.ps1` com `-CleanInteriorWhite` (preservando `iceberg` via `-SkipInteriorCells`) além de limpar bolsões internos nos 4 sheets existentes preservando exatamente seus `rect`s.
4. **Terreno pictórico contínuo & texturas em alta definição:**
   - Atualizar `textures.js` com granulação de papel aquarelado, micro-tufos e estrias rochosas; trocar o lookup nearest-neighbor de `world-generator.js` por amostragem **bilinear** do campo contínuo `(elevation, moisture, temperature)` e splatting orgânico `1:1` para eliminar degraus pixelados em zoom 200%.
5. **World Studio Procedural (sem montanha/neve travada no centro):**
   - Desacoplar `landMask` de `reliefField` em `world-generator.js`: padrões independentes (`tectonic`, `coastal`, `scattered`, `rolling`, `none`), toggle explícito `allowSnow`, presets climáticos, `twin_continents` com estreito oceânico garantido e `archipelago` multi-ilhas genuíno (`14–22` ilhas independentes). Expor controles completos com prévia ao vivo em `new-map-modal.js`.
