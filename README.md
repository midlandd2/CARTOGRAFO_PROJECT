# Cartógrafo 1.0

Estúdio cartográfico web para RPG de mesa (**Atlas de Mundos, Regiões e Cidades** + **Battlemaps Táticos**), construído sem paywalls e projetado para trabalhar em parceria direta com o [**OmniVTT**](https://github.com/EmanuelF3lipe/OmniVTT.git).

- **Stack:** servidor **Rust** (`axum` + `tokio` + `serde` + `rust-embed`) + front-end **HTML/CSS/JS puro (ES Modules, sem bundler)**.
- **Compatibilidade 0.2.0:** preserva o pacote legado [`Cartografo-v0.2.0-projeto-completo (1).zip`](./Cartografo-v0.2.0-projeto-completo%20(1).zip) e importa mapas `.atlas.json` v1 e os 25 símbolos originais.
- **Integração OmniVTT:** exportação portátil `.omniscene`, push em 1 clique em rede local / Radmin VPN e modo embutido (`iframe` + `postMessage` + tema *Noite índigo*).

---

## Documentação e Planejamento

| Documento | Finalidade |
| --- | --- |
| [`docs/superpowers/specs/2026-12-07-cartografo-rust-web-design.md`](./docs/superpowers/specs/2026-12-07-cartografo-rust-web-design.md) | Documento de Design completo (arquitetura, modelo de dados, chunks, packs, colaboração e marcos) |
| [`specs/001-cartografo-rust-web/`](./specs/001-cartografo-rust-web/) | Artefatos do **Spec Kit** (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `quickstart.md`, `contracts/`) |
| [`docs/superpowers/plans/2026-12-07-cartografo-marco-1-fundacao.md`](./docs/superpowers/plans/2026-12-07-cartografo-marco-1-fundacao.md) | Plano de implementação TDD granular do **Marco 1** |
| [`CONTRATO-INTEGRACAO-CARTOGRAFO-OMNIVTT.pdf`](./CONTRATO-INTEGRACAO-CARTOGRAFO-OMNIVTT.pdf) | Contrato em PDF pronto para enviar ao desenvolvedor do OmniVTT |
| [`docs/contracts/omnivtt-integration.md`](./docs/contracts/omnivtt-integration.md) | Fonte Markdown canônica do contrato de integração OmniVTT |
| [`GUIA-CARTOGRAFO-0.2.0 (1).md`](./GUIA-CARTOGRAFO-0.2.0%20(1).md) | Referência histórica da versão inicial 0.2.0 (Next/Vinext/Cloudflare) |

---

## Marcos do Projeto

1. **Marco 1 — Fundação Rust + Chunks + Paridade 0.2.0:** servidor Axum, perfis locais (cookie + Bearer), persistência em `data/` com chunks `512×512` e blobs SHA-256, `MapDocument v2`, protocolo `op`, pack `core-atlas` (25 símbolos), importação `.atlas.json` v1, ferramentas da 0.2.0 modularizadas e exportação PNG 1×/2×.
2. **Marco 2 — Atlas Profundo & Packs Abertos:** texto em curva + fontes OFL locais, edição de vértices em caminhos, rios afinando, polígonos preenchidos, costas cartográficas, efeitos de símbolo, grade quadrada/hex com snap, pins de lore, gerador procedural de continentes, upload livre, importação `.zip` e catálogo CC0/CC-BY.
3. **Marco 3 — Modo Battlemap + Integração OmniVTT:** pack `core-battlemap`, assistente de salas/corredores, paredes/portas/janelas/segredos acoplados, iluminação recortada por paredes, `.omniscene`, push 1-clique e modo embutido.
4. **Marco 4 — Colaboração em Tempo Real:** salas WebSocket (`/ws/maps/:id`), cursores ao vivo, `strokeTail` determinístico, `undo`/`redo` isolado por usuário e reconciliação offline em IndexedDB.

---

## Preparação da Toolchain (Windows)

O projeto compila com **Rust GNU (`stable-x86_64-pc-windows-gnu`)** e `rust-lld` (definido em [`.cargo/config.toml`](./.cargo/config.toml)), sem exigir MinGW externo nem Visual Studio:

```powershell
powershell -ExecutionPolicy Bypass -File .\tools\setup-toolchain.ps1
```
