# Contrato de API HTTP e WebSocket: Cartógrafo 1.0

**Feature:** `001-cartografo-rust-web` | **Data:** 2026-12-07  
*(Contrato complementar ao contrato OmniVTT em [`omnivtt-integration.md`](./omnivtt-integration.md).)*

Todas as rotas do front-end devem ser chamadas com prefixo relativo `./` para suportar `--base-path` e modo embutido. Erros retornam JSON `{ "error": "mensagem em pt-BR" }`.

---

## 1. Autenticação e Perfis (`src/auth.rs`)

O servidor aceita autenticação tanto por cookie `HttpOnly` (`cartografo_sid`) quanto por cabeçalho `Authorization: Bearer <token>` (usado automaticamente no modo `<iframe>` HTTP cross-host).

| Método e Rota | Entrada | Sucesso |
| --- | --- | --- |
| `GET ./api/auth/me` | Cookie ou `Bearer` | `200 { user: { id, name, color, isAdmin }, requirePassword: bool, token? }` ou `200 { user: null, requirePassword, profiles: [...] }` (sem hashes) |
| `POST ./api/auth/register` | `{ name, color, password? }` | `201 { user, token }` + Set-Cookie `HttpOnly` |
| `POST ./api/auth/login` | `{ profileId, password? }` | `200 { user, token }` + Set-Cookie `HttpOnly` (`401` se senha inválida) |
| `POST ./api/auth/logout` | Sessão ativa | `200 { ok: true }` |

---

## 2. Biblioteca de Mapas e Histórico (`src/main.rs` + `src/store.rs`)

| Método e Rota | Autorização | Entrada / Comportamento | Sucesso |
| --- | --- | --- | --- |
| `GET ./api/maps` | Autenticado | Lista mapas onde `ownerId == user.id` ou `visibility ∈ {shared, collab}` | `200 { maps: [MapSummary] }` |
| `POST ./api/maps` | Autenticado | `{ name, mode, width, height, template?: "blank"\|"eldara"\|"battlemap", visibility? }` | `201 { meta, document }` |
| `GET ./api/maps/:id` | Leitura permitida | Retorna documento atual + lista de chunks existentes | `200 { meta, document, chunks: [{ layerId, cx, cy, maskHash, paintHash }], canEdit: bool }` |
| `PATCH ./api/maps/:id` | Somente **dono** | Atualiza `name`, `visibility` (`private\|shared\|collab`) ou `tags` | `200 { meta }` |
| `DELETE ./api/maps/:id` | Somente **dono** | Remove pasta do mapa e coleta `assets/` / `blobs/` órfãos | `200 { ok: true }` |
| `POST ./api/maps/:id/clone` | Leitura permitida | Cria cópia independente (`ownerId = user.id`, novo ID, copia chunks e document) | `201 { meta, document }` |
| `POST ./api/maps/import-v1` | Autenticado | Payload `.atlas.json` v1 (máx. 16 MiB) -> `migrate_v1` | `201 { meta, document }` |
| `GET ./api/maps/:id/history` | Leitura permitida | Lista até 30 checkpoints salvos | `200 { versions: [{ rev, name, objectCount, createdAt, authorName }], limit: 30 }` |
| `GET ./api/maps/:id/history/:rev` | Leitura permitida | Lê snapshot histórico + hashes dos chunks | `200 { rev, document, chunkBlobs }` |
| `POST ./api/maps/:id/history/:rev/restore` | Somente **dono** | Salva estado atual como `N+1`, aplica revisão `rev` como `N+2` e emite `doc.reset` na sala WS | `200 { meta, document }` |
| `POST ./api/maps/:id/checkpoint` | Editor (`owner` ou `collab`) | Grava snapshot manual/auto na fila de 30 revisões | `200 { rev, createdAt }` |

---

## 3. Chunks de Terreno e Assets Privados

| Método e Rota | Entrada / Saída | Validações |
| --- | --- | --- |
| `GET ./api/maps/:id/chunks/:layerId/:cx/:cy/:kind` | `kind ∈ {mask, paint}` → bytes `image/png` (`404` se chunk vazio) | `validate_safe_id` + autorização de leitura |
| `PUT ./api/maps/:id/chunks/:layerId/:cx/:cy/:kind` | Body `image/png` (máx. 2 MiB, dimensões `<= 512×512`); opcional header `X-Checkpoint-Rev` | Assinatura PNG válida + dimensões exatas `<= 512×512`; escrita atômica; retorna `200 { sha256, checkpointRev }` |
| `POST ./api/assets` | Bytes `image/png`, `image/webp` ou `image/jpeg` (máx. 8 MiB, `<= 4096×4096`) | Retorna `201 { assetId, url: "./api/assets/<id>", width, height }` |
| `GET ./api/assets/:id` | Bytes da imagem (`Cache-Control: immutable`) | `validate_safe_id` |

---

## 4. Sistema Aberto de Packs

| Método e Rota | Acesso | Comportamento |
| --- | --- | --- |
| `GET ./api/packs` | Autenticado | Lista packs embutidos (`core-atlas`, `core-battlemap`), packs em `data/packs/` e pack pessoal `custom-<userId>` |
| `GET ./api/packs/:packId/assets/*path` | Autenticado | Entrega PNG/WebP/SVG do pack (com bloqueio contra path traversal) |
| `POST ./api/packs/custom/upload` | Autenticado | Envia PNG/WebP/SVG (`<= 8 MB`, `<= 4096×4096`) para `custom-<userId>` |
| `DELETE ./api/packs/custom/:assetId` | Dono do pack pessoal | Remove asset não fixado do catálogo pessoal |
| `POST ./api/packs/import-zip` | Autenticado (admin para pack global; usuário para pessoal) | Extrai `.zip` em Rust puro, lê `pack.json` ou gera automático para imagens soltas |
| `GET ./api/packs/catalog` | Autenticado | Lista catálogo curado CC0/CC-BY (`packs-catalog.json`) + status instalado |
| `POST ./api/packs/install` | Somente **admin** | Baixa pack CC0/CC-BY via `curl.exe`/`curl` para `data/packs/<id>/` |

---

## 5. Proxy OmniVTT

- **`POST ./api/omnivtt/push`**
  - Entrada JSON: `{ targetUrl: "http://192.168.0.10:7777", account?: "...", password?: "...", gmPassword?: "...", omniscene: <objeto .omniscene v1> }`
  - Valida `targetUrl` contra loopback, RFC1918 (`10/8`, `172.16/12`, `192.168/16`), Radmin (`26.0.0.0/8`) ou `--allow-omnivtt-host`.
  - Encaminha para `<targetUrl>/api/import/omniscene` com headers `X-Omni-Account`, `X-Omni-Password` ou `X-Omni-Gm-Password` e devolve status + JSON do OmniVTT.

---

## 6. WebSocket Colaborativo (`GET ./ws/maps/:id?token=...`)

### Mensagens Cliente → Servidor
- `op`: `{ t: "op", opId: string, baseRev: number, kind: string, payload: object }`
  - `kind`: `obj.add`, `obj.patch` (`{ id, before, after }` por campo), `obj.delete`, `obj.reorder`, `layer.add`, `layer.patch`, `layer.delete`, `layer.reorder`, `group.add`, `group.patch`, `group.delete`, `wall.add`, `wall.patch`, `wall.delete`, `light.add`, `light.patch`, `light.delete`, `terrain.stroke` (`{ layerId, seed, mode, terrain, color, textureRef, size, opacity, softness, texture, roughness, points }`), `terrain.chunkPatch`, `doc.meta`.
- `cursor`: `{ t: "cursor", x: number, y: number, tool: string, selection: string[] }` (~20 Hz)
- `undo` / `redo`: `{ t: "undo" }` / `{ t: "redo" }`
- `terrain.consolidated`: `{ t: "terrain.consolidated", layerId: string, checkpointRev: number }`

### Mensagens Servidor → Cliente
- `welcome`: `{ t: "welcome", rev, document, canEdit, usersOnline: [...], strokeTail: [...] }`
- `op.applied`: `{ t: "op.applied", rev, opId, userId, kind, payload, partialConflictNotice?: string }`
- `op.rejected`: `{ t: "op.rejected", opId, reason }`
- `presence`: `{ t: "presence", users: [{ userId, name, color, cursor? }] }`
- `doc.reset`: `{ t: "doc.reset", rev, document, reason }` (disparado ao restaurar histórico)
