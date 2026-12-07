# Constituição do Projeto Cartógrafo 1.0

## Princípios Fundamentais

### I. Stack Unificada Rust + Web Sem Bundler
O backend roda em **Rust** (`axum`, `tokio`, `serde`, `rust-embed`) servindo um aplicativo **Web em HTML, CSS e JavaScript puro (ES Modules nativos em `web/`)**, sem bundler, sem Node em produção, sem React, Next.js ou serviços de nuvem pagos. Em desenvolvimento, mudanças no front-end recarregam direto no navegador; em release, tudo pode ser empacotado em um único binário.

### II. Toolchain Rust Pura (Zero Compilador C)
Todo o código Rust deve compilar com `stable-x86_64-pc-windows-gnu` e `linker = "rust-lld"` (`.cargo/config.toml`) sem exigir MinGW externo ou Visual Studio no Windows, mantendo portabilidade para Linux e macOS. É proibido introduzir crates que dependam de compilador C/C++ (como `rusqlite`, `openssl-sys`, `ring` ou `aws-lc-rs`). Persistência usa arquivos JSON atômicos + PNGs + blobs SHA-256; descompactação `.zip` usa crate Rust pura; downloads HTTPS externos de packs usam `curl.exe`/`curl`.

### III. Liberdade Criativa Sem Paywall e Offline/LAN-First
O editor oferece ferramentas completas, packs abertos em `data/packs/` e upload livre de artes sem restrições artificiais ou contas pagas. Fontes cartográficas e de interface (SIL OFL) ficam embutidas localmente em `web/fonts/`. Nenhuma tela essencial pode depender de CDNs externos ou acesso obrigatório à internet para funcionar em LAN ou Radmin VPN.

### IV. TDD e Verificação Obrigatória
Toda funcionalidade de núcleo segue ciclo Red-Green-Refactor: escrever teste automatizado falhando, confirmar falha, implementar o mínimo para passar e verificar regressão. O backend e regras de domínio usam `cargo test`; módulos puros de motor gráfico, geometria, chunks, quadtree e importação v1 usam `node --test`. Nenhuma tarefa pode ser considerada pronta sem execução real e aprovação dos testes correspondentes.

### V. Modularidade Anti-Monólito
É proibido concentrar estado, renderização e UI em arquivos monolíticos como na versão `0.2.0`. Cada ferramenta fica em seu módulo em `web/js/tools/`, cada painel em `web/js/ui/`, a lógica de estado/comandos em `web/js/state/` e o motor gráfico em `web/js/engine/` atrás de uma fronteira `Renderer` desacoplada.

### VI. Paridade e Fronteira Limpa com o OmniVTT
O repositório externo `https://github.com/EmanuelF3lipe/OmniVTT.git` é tratado estritamente como **somente leitura**. A integração é governada pelo contrato [`docs/contracts/omnivtt-integration.md`](../../docs/contracts/omnivtt-integration.md) (`.omniscene` v1, fórmula `mapcal.js`, paridade 1:1 com `map::clean_wall`, tema *Noite índigo* e `postMessage`).

### VII. Idioma pt-BR e Compatibilidade Retroativa
Toda interface, mensagens de erro, rótulos, logs amigáveis e documentação devem estar em **português do Brasil (pt-BR)**. O pacote legado `Cartografo-v0.2.0-projeto-completo (1).zip` permanece preservado, e mapas `.atlas.json` v1 e os 25 símbolos originais devem abrir sem perda de dados.

## Padrões Técnicos e Segurança
- Toda escrita de arquivo em `data/` deve ser atômica (arquivo temporário + rename) com sanitização rigorosa de IDs para impedir *path traversal*.
- Operações colaborativas (`op`) preservam rastreabilidade por campo para que `undo`/`redo` de um usuário não sobrescreva edições posteriores de outro usuário.
- Credenciais eventuais de Mestre do OmniVTT nunca são persistidas em arquivos de mapa (`.cartografo.json`, `meta.json` ou `.omniscene`).

## Governança
Esta constituição prevalece sobre preferências pontuais de implementação. Qualquer exceção às restrições acima (ex.: adicionar dependência nativa C ou alterar formato `.omniscene` v1) exige registro explícito de justificativa e atualização prévia do contrato correspondente.

**Versão**: 1.0.0 | **Ratificada**: 2026-12-07 | **Última Emenda**: 2026-12-07
