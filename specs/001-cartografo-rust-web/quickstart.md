# Guia Rápido de Validação: Cartógrafo 1.0

**Feature:** `001-cartografo-rust-web` | **Referências:** [`data-model.md`](./data-model.md) · [`contracts/cartografo-api.md`](./contracts/cartografo-api.md) · [`contracts/omnivtt-integration.md`](./contracts/omnivtt-integration.md)

---

## 1. Pré-requisitos e Preparação da Toolchain

No diretório raiz do projeto (Windows, sem precisar de Visual Studio ou MinGW):

```powershell
powershell -ExecutionPolicy Bypass -File .\tools\setup-toolchain.ps1
rustc -V
cargo -V
node --version
```

Saída esperada: `rustc` em `stable-x86_64-pc-windows-gnu`, `cargo` disponível e `node >= 22`.

---

## 2. Suítes Automatizadas de Validação

```powershell
# Testes de backend Rust (auth, model v2, store atômico, ops, migrate_v1, packs, omnivtt, collab)
cargo test

# Testes de motor gráfico e geometria em JS puro
node --test tests/js/*.test.mjs
```

Resultado esperado: todos os testes passam sem falhas ou testes ignorados.

---

## 3. Executar Servidor Local de Desenvolvimento

```powershell
cargo run -- --port 7791 --data data-teste --no-open
```

Abrir no navegador `http://127.0.0.1:7791/`. Como em desenvolvimento os arquivos estáticos são servidos diretamente de `web/`, edições em `.html`, `.css` e `.js` aplicam apenas recarregando a página (`F5`).

---

## 4. Cenários Ponta a Ponta por Marco

1. **Marco 1 (Fundação + Paridade 0.2.0):**
   - Criar perfil local -> criar mapa em branco e importar um `.atlas.json` v1 -> conferir que os 25 símbolos de `core-atlas` carregam, pintar terreno em `3200×2400`, criar camada/grupo, salvar checkpoint, restaurar versão e exportar PNG 1× e 2×.
2. **Marco 2 (Atlas Profundo + Packs):**
   - Adicionar texto com `curveRadius > 0`, editar vértice de um rio com afinamento, criar polígono de território, alternar grade para `hex-pointy` com snap, gerar ilha procedural e subir um PNG customizado na aba Packs.
3. **Marco 3 (Battlemap + OmniVTT):**
   - Criar mapa `battlemap` (`2100×1400`, `cellPx=70`), usar assistente de sala, inserir porta e porta secreta, adicionar fonte de luz e exportar `.omniscene`; testar envio para OmniVTT e abertura com `?embed=omnivtt&theme=noite-indigo`.
4. **Marco 4 (Colaboração):**
   - Abrir o mesmo mapa `collab` em duas abas/perfis, mover objetos e pintar o mesmo chunk simultaneamente, acionar `Ctrl+Z` em uma aba e confirmar que a alteração da outra aba é preservada.
