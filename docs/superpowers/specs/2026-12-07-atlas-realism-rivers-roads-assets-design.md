# Abordagem C — Realismo Cartográfico (Rios Esculpidos, Estradas Texturizadas, Encaixe Inkarnate+ e Caça a Bugs)

**Data:** 2026-12-07  
**Escopo:** Evolução do motor de renderização de Atlas do Cartógrafo 1.0 para superar o padrão visual do Inkarnate em rios vivos, estradas texturizadas, integração orgânica de assets e correção de 8 bugs estruturais.

---

## 1. Problema Atual & Bugs Encontrados

1. **`ReferenceError` na Régua (`renderer.js`):** `clamp` usado no badge flutuante de distância sem importação.
2. **`obj.reorder` quebrado no backend (`sidebar-panels.js` × `ops.rs`):** UI envia `{ id, direction: 'front'|'back'|'forward'|'backward' }`, mas Rust exigia `{ ids: [...], direction: 1|-1 }`.
3. **`core-atlas` sem `groundKind`:** os 25 ativos clássicos não acionavam `Auto-Terreno`.
4. **Carimbo 1× ignorava `Proteger Rios` e `Só em Terra`** (só ativos em Dispersão e Em Linha).
5. **Recorte Regional (`region-crop.js`)** não remapeava `pathPoints` de rótulos em spline.
6. **`Ctrl+Z` dessincronizado com `Auto-Terreno`:** desfazer o carimbo mantinha a mancha no terreno.
7. **Título de reino sobre montanhas e biomas com borda seca** no gerador procedural (`world-generator.js`).
8. **Rios e estradas planos/colados:** rios usavam segmentos retos ignorando `smooth` sem esculpir margens nem foz; estradas eram apenas traços tracejados sem textura; símbolos usavam `shadowBlur` flutuante em vez de sombra projetada no plano do solo alinhada ao `hillshadeAngle`.

---

## 2. Abordagem Escolhida (Abordagem C — Híbrida Não-Destrutiva + Bake Opcional)

1. **Rios Esculpidos no Compositor (`river-renderer.js` + `terrain-renderer.js`):**
   - Mantêm edição não-destrutiva por vértices/splines, mas o `TerrainCompositor` escava a calha na máscara do continente (`destination-out`), pinta margens úmidas (`multiply`) e exibe o oceano texturizado + correnteza brilhante + foz alargada (`deltaFlare`) sob o contorno contínuo de tinta das margens.
   - Botão opcional **`Fundir Rio no Terreno (Máscara)`** grava o rio definitivamente nos chunks para escultura livre posterior com o *Erodor Costeiro*.
2. **Estradas Reais Texturizadas (`road-renderer.js` + `textures.js`):**
   - 4 texturas procedurais sem emendas (`road_dirt`, `road_cobble`, `road_flagstone`, `road_sand`) + opção `classic_dash`.
   - Renderizadas com berma externa esfumada em `multiply`, faixa texturizada recortada com borda suave orgânica e detalhes de sulcos/meio-fio.
   - Botão opcional **`Fundir Estrada no Terreno`** assa a estrada nos chunks `paint`.
3. **Encaixe de Assets nível Inkarnate+ (`renderer.js` + `auto-ground.js`):**
   - **Sombra projetada direcional no chão** (silhueta achatada orientada por `hillshadeAngle`) + oclusão de base, removendo `shadowBlur` flutuante no modo Atlas.
   - **Controles HSBC + Harmonização automática** com a paleta do estilo ativo do Atlas (`getAtlasStyleGrading`), além de fusão de solo em 2 estágios + feather orgânico ondulado na base.
   - **Saia de terreno em 2 passes** no `Auto-Terreno` + mistura suave de biomas em aquarela e posicionamento inteligente do título do reino em vales abertos no `world-generator.js`.

---

## 3. Verificação
- Suíte Rust (`cargo test`): backward-compatibility de `Symbol`, `Path`, e testes de `obj.reorder` (string e numérico).
- Suíte JS (`node --test tests/js/*.test.mjs`): testes unitários dos motores de rios, estradas, texturas, `core-atlas` `groundKind`, `region-crop` com `pathPoints`, e `world-generator`.
- Build `--release` + QA visual com zoom em navegador real verificando rios esculpidos, estradas texturizadas, sombras direcionais, HSBC, `obj.reorder` HTTP 200, régua sem erros e "Fundir no Terreno" + `Ctrl+Z`.
