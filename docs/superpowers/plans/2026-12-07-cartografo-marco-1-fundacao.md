# Cartógrafo 1.0 (Marco 1 — Fundação Rust + Chunks + Paridade 0.2.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir a fundação completa em Rust + Web ES Modules do Cartógrafo 1.0 com motor de terreno em chunks `512×512`, Quadtree espacial, protocolo `op`, pack `core-atlas` (25 símbolos da 0.2.0), importação `.atlas.json` v1 e paridade funcional com o Cartógrafo 0.2.0.

**Architecture:** Servidor `axum` em Rust puro (`data/` com escrita atômica JSON + chunks `mask.png`/`paint.png` + blobs SHA-256 + 30 revisões) servindo arquivos estáticos em `web/` (dev) ou `rust-embed` (release). No navegador, ES Modules nativos (sem bundler) separam engine (`web/js/engine/`), estado/comandos (`web/js/state/`), ferramentas (`web/js/tools/`) e painéis (`web/js/ui/`).

**Tech Stack:** Rust `stable-x86_64-pc-windows-gnu` (`rust-lld`), `axum` (ws), `tokio`, `serde`, `serde_json`, `rust-embed`, `png`, `sha2`, `rand`, `mime_guess`, `local-ip-address`, `base64`; HTML5 Canvas 2D / `OffscreenCanvas`; ES2022 Modules; `cargo test` + `node --test`.

**Spec:** [`docs/superpowers/specs/2026-12-07-cartografo-rust-web-design.md`](../specs/2026-12-07-cartografo-rust-web-design.md) e [`specs/001-cartografo-rust-web/plan.md`](../../../specs/001-cartografo-rust-web/plan.md)

## Global Constraints

- Toda interface, mensagens de erro, rótulos e documentação em **português do Brasil (pt-BR)**.
- Compilar com `stable-x86_64-pc-windows-gnu` e `linker = "rust-lld"` (`.cargo/config.toml`), sem MinGW nem Visual Studio; **somente crates Rust puras** (proibido `rusqlite`, `openssl-sys`, `ring`, `aws-lc-rs`).
- Front-end 100% em ES Modules nativos em `web/` sem bundler e sem CDNs externas; caminhos relativos (`./`).
- Preservar `Cartografo-v0.2.0-projeto-completo (1).zip` intacto e incorporar os 10 PNGs de `public/symbols/` e os 16 retângulos de `lib/symbol-atlas.ts` ao pack `core-atlas`.
- Executar e aprovar `cargo test` e `node --test` antes de marcar qualquer tarefa como concluída.

## Review Focus

1. **Path traversal e IDs maliciosos:** `mapId`, `layerId`, `assetId`, `packId` ou coordenadas de chunk contendo `../`, barras ou caracteres fora de `[a-zA-Z0-9_-]` devem falhar com `400` antes de tocar o disco (coberto em **Task 3** e **Task 6**).
2. **Chunks PNG corrompidos ou fora de `512×512`:** upload `PUT .../chunks/...` com bytes inválidos ou dimensões `> 512×512` deve retornar `400` preservando intacto o chunk anterior em disco via escrita atômica temp+rename (coberto em **Task 4** e **Task 6**).
3. **Importação `.atlas.json` v1 inconsistente:** camadas/grupos inexistentes, IDs duplicados, símbolo desconhecido ou `referenceImage` > 8 MB devem retornar `400`/`413` em pt-BR sem deixar pasta órfã em `data/maps/` (coberto em **Task 6**).
4. **Invariantes de organização e bloqueio:** tentar excluir a última camada, criar grupo cruzando camadas ou aplicar `op` sobre objeto/camada bloqueado deve falhar deterministicamente mantendo o documento inalterado (coberto em **Task 5**).
5. **Auth cross-host em `<iframe>` e restauração não-destrutiva:** requisições com `Authorization: Bearer <token>` sem cookie devem autenticar normalmente, e restaurar uma revisão `R` deve gravar o estado atual como `N+1` e o restaurado como `N+2` (coberto em **Task 2** e **Task 4**).

---

### Task 1: Bootstrap Cargo + CLI + Servidor Axum + Assets Estáticos

**Files:**
- Create: `Cargo.toml`
- Create: `src/main.rs`
- Create: `web/index.html`
- Test: `src/main.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: `.cargo/config.toml` (`rust-lld`)
- Produces: `struct CliConfig { port: u16, host: String, data_dir: PathBuf, no_open: bool, base_path: String, require_password: bool, embed_origin: Option<String>, allow_omnivtt_hosts: Vec<String> }`, `pub fn build_router(state: Arc<AppState>) -> Router`, rota `GET /api/health` → `200 { ok: true, version: "1.0.0" }`, fallback estático servindo `web/` em debug ou `rust-embed` em release.

- [ ] **Step 1: Write the failing test**

```rust
#[tokio::test]
async fn health_endpoint_returns_ok_in_pt_br_app() {
    let tmp = std::env::temp_dir().join(format!("carto-t1-{}", std::process::id()));
    let app = build_router(Arc::new(AppState::for_test(&tmp)));
    let res = app.oneshot(Request::get("/api/health").body(Body::empty()).unwrap()).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value = serde_json::from_slice(&to_bytes(res.into_body(), 4096).await.unwrap()).unwrap();
    assert_eq!(body["ok"], true);
    assert_eq!(body["version"], "1.0.0");
}
```

- [ ] **Step 2: Run test to verify it fails**
Run: `cargo test health_endpoint_returns_ok_in_pt_br_app`
Expected: FAIL (sem `Cargo.toml` / `src/main.rs`).

- [ ] **Step 3: Implement `Cargo.toml`, `web/index.html` e `src/main.rs`**
Adicionar apenas crates Rust puras (`axum = { version = "0.7", features = ["ws"] }`, `tokio`, `serde`, `serde_json`, `rust-embed`, `png`, `sha2`, `rand`, `mime_guess`, `local-ip-address`, `futures-util`, `base64`, `tower` dev-dep para `ServiceExt::oneshot`). Implementar `parse_args()` em `src/main.rs` suportando `--port` (padrão `7791`), `--host` (`127.0.0.1`), `--data` (`data`), `--no-open`, `--base-path`, `--require-password`, `--embed-origin`, `--allow-omnivtt-host`, e entrega de `web/` em dev / `#[derive(RustEmbed)] #[folder = "web/"]` em release.

- [ ] **Step 4: Run test to verify it passes**
Run: `cargo test`
Expected: PASS (`1 passed`).

- [ ] **Step 5: Commit**
```bash
git add Cargo.toml src/main.rs web/index.html
git commit -m "feat(m1): bootstrap servidor Rust Axum, CLI e entrega estatica"
```

---

### Task 2: Perfis Locais e Autenticação Dual (Cookie HttpOnly + Bearer)

**Files:**
- Create: `src/auth.rs`
- Modify: `src/main.rs` (rotas `./api/auth/{me,register,login,logout}` e extrator `AuthUser`)
- Test: `src/auth.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: `sha2`, `rand`, escrita atômica de `data/users.json`
- Produces: `pub struct UserPublic { pub id: String, pub name: String, pub color: String, pub is_admin: bool }`, `pub struct AuthStore`, `pub fn register(&mut self, name: &str, color: &str, password: Option<&str>) -> Result<(UserPublic, String), AuthError>`, `pub fn login(&mut self, profile_id: &str, password: Option<&str>) -> Result<(UserPublic, String), AuthError>`, `pub fn resolve_request(&self, headers: &HeaderMap, query_token: Option<&str>) -> Option<UserPublic>`.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn bearer_token_authenticates_cross_host_and_first_user_is_admin() {
    let dir = temp_dir("auth");
    let mut store = AuthStore::load_or_init(&dir, true).unwrap();
    let (u1, tok1) = store.register("Mestre", "#6cf0d2", Some("segredo")).unwrap();
    let (u2, _) = store.register("Jogador", "#ffb547", Some("1234")).unwrap();
    assert!(u1.is_admin && !u2.is_admin);
    assert!(store.login(&u1.id, Some("errada")).is_err());

    let mut headers = HeaderMap::new();
    headers.insert(header::AUTHORIZATION, format!("Bearer {tok1}").parse().unwrap());
    let resolved = store.resolve_request(&headers, None).unwrap();
    assert_eq!(resolved.id, u1.id);
}
```

- [ ] **Step 2: Run test to verify it fails**
Run: `cargo test bearer_token_authenticates_cross_host_and_first_user_is_admin`
Expected: FAIL (`auth` module not found).

- [ ] **Step 3: Implement `src/auth.rs` e rotas de auth em `src/main.rs`**
Persistir `users.json` atomicamente (sem expor `passwordHash`/`salt` em `GET /api/auth/me`); gerar token aleatório de 32 bytes em hex; extrair sessão nessa ordem: `Authorization: Bearer`, query `?token=`, cookie `cartografo_sid`. Definir cookie `HttpOnly; SameSite=Lax; Path=/` no login/registro.

- [ ] **Step 4: Run test to verify it passes**
Run: `cargo test`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/auth.rs src/main.rs
git commit -m "feat(m1): perfis locais e autenticacao dual cookie e bearer"
```

---

### Task 3: Modelo Canônico `MapDocument v2` e Sanitização de IDs

**Files:**
- Create: `src/model.rs`
- Test: `src/model.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: `serde`, `serde_json`
- Produces: `pub fn validate_safe_id(id: &str) -> Result<(), String>`, `pub struct MapMeta`, `pub struct MapDocument`, `pub struct Layer`, `pub enum MapObject`, `pub struct Group`, `pub struct WallSegment`, `pub struct LightSource`, `pub struct MapReference`, `pub fn validate_document(doc: &MapDocument) -> Result<(), String>`, `pub fn create_blank(id: String, name: String, mode: MapMode, width: u32, height: u32) -> MapDocument`, `pub fn create_eldara_example() -> MapDocument`.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn rejects_unsafe_ids_and_cross_layer_groups() {
    assert!(validate_safe_id("../etc/passwd").is_err());
    assert!(validate_safe_id("a/b").is_err());
    assert!(validate_safe_id("layer-main_1").is_ok());

    let mut doc = create_blank("m1".into(), "Teste".into(), MapMode::Atlas, 1600, 1000);
    doc.groups.push(Group { id: "g1".into(), name: "Grupo".into(), layer_id: "main".into() });
    // Objeto na camada "l2" apontando para grupo da camada "main" deve falhar
    doc.layers.push(Layer::objects("l2", "Topo"));
    doc.objects.push(MapObject::sample_symbol("o1", "l2", Some("g1")));
    assert!(validate_document(&doc).is_err());
}
```

- [ ] **Step 2: Run test to verify it fails**
Run: `cargo test rejects_unsafe_ids_and_cross_layer_groups`
Expected: FAIL (`model` module not found).

- [ ] **Step 3: Implement `src/model.rs`**
Validar dimensões `512..=8192`, máximo `50` camadas, `10000` objetos, `3000` paredes, `500` luzes, unicidade de IDs em camadas/grupos/objetos/paredes/luzes e pertinência de cada grupo a uma única camada existente.

- [ ] **Step 4: Run test to verify it passes**
Run: `cargo test`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/model.rs
git commit -m "feat(m1): modelo canonico MapDocument v2 e validacoes estritas"
```

---

### Task 4: Persistência Atômica em `data/`, Chunks `512×512`, Blobs e Histórico (30 Revisões)

**Files:**
- Create: `src/store.rs`
- Test: `src/store.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: `src/model.rs`, `png`, `sha2`
- Produces: `pub struct DataStore`, `pub fn create_map(...)`, `pub fn list_maps(&self, user_id: &str) -> Result<Vec<MapSummary>, StoreError>`, `pub fn load_map(&self, map_id: &str) -> Result<(MapMeta, MapDocument, Vec<ChunkInfo>), StoreError>`, `pub fn save_chunk(&self, map_id: &str, layer_id: &str, cx: u32, cy: u32, kind: ChunkKind, png_bytes: &[u8]) -> Result<String, StoreError>`, `pub fn save_checkpoint(&self, map_id: &str, author: &str) -> Result<u64, StoreError>`, `pub fn restore_checkpoint(&self, map_id: &str, target_rev: u64, author: &str) -> Result<MapDocument, StoreError>`, `pub fn delete_map(&self, map_id: &str) -> Result<(), StoreError>`.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn chunk_validation_atomic_write_and_non_destructive_restore_with_gc() {
    let dir = temp_dir("store");
    let store = DataStore::open(&dir).unwrap();
    let doc = create_blank("map1".into(), "Eldara".into(), MapMode::Atlas, 1024, 1024);
    store.create_map("u1", MapVisibility::Private, &doc).unwrap();

    // Chunk inválido não sobrescreve chunk bom e oversized (>512x512) falha
    let good_png = encode_solid_png(512, 512, [255, 0, 0, 255]);
    store.save_chunk("map1", "terrain", 0, 0, ChunkKind::Mask, &good_png).unwrap();
    assert!(store.save_chunk("map1", "terrain", 0, 0, ChunkKind::Mask, b"lixo").is_err());
    let oversized = encode_solid_png(513, 512, [0, 0, 0, 255]);
    assert!(store.save_chunk("map1", "terrain", 0, 0, ChunkKind::Mask, &oversized).is_err());
    assert_eq!(store.read_chunk("map1", "terrain", 0, 0, ChunkKind::Mask).unwrap(), good_png);

    // Checkpoint 1 -> altera nome -> Checkpoint 2 -> Restaura 1 cria rev 3 (estado atual) e rev 4 (restaurado)
    let r1 = store.save_checkpoint("map1", "Mestre").unwrap();
    store.update_document_name("map1", "Eldara Alterada").unwrap();
    let _r2 = store.save_checkpoint("map1", "Mestre").unwrap();
    let restored = store.restore_checkpoint("map1", r1, "Mestre").unwrap();
    assert_eq!(restored.name, "Eldara");
    assert!(store.list_history("map1").unwrap().len() >= 3);
}
```

- [ ] **Step 2: Run test to verify it fails**
Run: `cargo test chunk_validation_atomic_write_and_non_destructive_restore_with_gc`
Expected: FAIL (`store` module not found).

- [ ] **Step 3: Implement `src/store.rs`**
Validar dimensões PNG (`<= 512×512`) usando `png::Decoder::read_info()` antes de gravar; usar escrita atômica (arquivo `.tmp` no mesmo diretório + `fs::rename`); deduplicar chunks em `blobs/<sha256>.png` ao criar checkpoint; podar histórico acima de 30 revisões e executar GC de blobs/assets ao excluir mapa.

- [ ] **Step 4: Run test to verify it passes**
Run: `cargo test`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/store.rs
git commit -m "feat(m1): persistencia atomica em data, chunks PNG e historico de 30 revisoes"
```

---

### Task 5: Motor de Operações Tipadas (`op`) e `inverseOp` por Campo

**Files:**
- Create: `src/ops.rs`
- Test: `src/ops.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: `src/model.rs`
- Produces: `pub struct OpEnvelope { pub op_id: String, pub base_rev: u64, pub kind: String, pub payload: Value }`, `pub struct FieldAuthorship` (mapa `(entityId, field) -> (userId, rev)`), `pub struct OpOutcome { pub applied_payload: Value, pub inverse_op: Option<(String, Value)>, pub partial_conflict_notice: Option<String> }`, `pub fn apply_op(doc: &mut MapDocument, auth: &mut FieldAuthorship, user_id: &str, rev: u64, op: &OpEnvelope) -> Result<OpOutcome, String>`.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn per_field_undo_preserves_other_users_later_edits_and_rejects_locked_targets() {
    let mut doc = create_blank("m1".into(), "Mundo".into(), MapMode::Atlas, 1600, 1000);
    doc.objects.push(MapObject::sample_text("t1", "main", "Norte", 100.0, 100.0));
    let mut auth = FieldAuthorship::default();

    // Alice move x=100->300 e muda texto="Norte"->"Sul"
    let patch_alice = OpEnvelope::patch("op1", 1, "t1", json!({"x":100.0,"text":"Norte"}), json!({"x":300.0,"text":"Sul"}));
    let out_alice = apply_op(&mut doc, &mut auth, "alice", 2, &patch_alice).unwrap();

    // Bob altera apenas texto="Sul"->"Leste"
    let patch_bob = OpEnvelope::patch("op2", 2, "t1", json!({"text":"Sul"}), json!({"text":"Leste"}));
    apply_op(&mut doc, &mut auth, "bob", 3, &patch_bob).unwrap();

    // Alice desfaz: x volta para 100.0, mas text ("Leste") de Bob é preservado com aviso
    let (inv_kind, inv_payload) = out_alice.inverse_op.unwrap();
    let undo_out = apply_op(&mut doc, &mut auth, "alice", 4, &OpEnvelope::new("op3", 3, &inv_kind, inv_payload)).unwrap();
    let txt = doc.find_text("t1").unwrap();
    assert_eq!(txt.x, 100.0);
    assert_eq!(txt.text, "Leste");
    assert!(undo_out.partial_conflict_notice.is_some());

    // Objeto bloqueado ou excluir última camada deve falhar
    doc.objects[0].set_locked(true);
    let blocked = OpEnvelope::patch("op4", 4, "t1", json!({"x":100.0}), json!({"x":150.0}));
    assert!(apply_op(&mut doc, &mut auth, "alice", 5, &blocked).is_err());
    assert!(apply_op(&mut doc, &mut auth, "alice", 5, &OpEnvelope::layer_delete("op5", 4, "main")).is_err());
}
```

- [ ] **Step 2: Run test to verify it fails**
Run: `cargo test per_field_undo_preserves_other_users_later_edits_and_rejects_locked_targets`
Expected: FAIL (`ops` module not found).

- [ ] **Step 3: Implement `src/ops.rs`**
Suportar todas as operações do Marco 1 (`obj.add`, `obj.patch`, `obj.delete`, `obj.reorder`, `layer.add`, `layer.patch`, `layer.delete`, `layer.reorder`, `group.add`, `group.patch`, `group.delete`, `doc.meta`), respeitando bloqueio de objeto/camada e revalidação via `validate_document` em rollback se inválido.

- [ ] **Step 4: Run test to verify it passes**
Run: `cargo test`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/ops.rs
git commit -m "feat(m1): protocolo de operacoes tipadas e undo seguro por campo"
```

---

### Task 6: Migração `v1 → v2` e Rotas HTTP REST de Mapas, Chunks, Histórico e Assets

**Files:**
- Create: `src/migrate_v1.rs`
- Modify: `src/main.rs` (rotas `/api/maps*`, `/api/assets*`, `/api/maps/:id/op`, `/api/maps/:id/{undo,redo}`)
- Test: `src/migrate_v1.rs` e `src/main.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: `src/model.rs`, `src/store.rs`, `src/ops.rs`, `src/auth.rs`
- Produces: `pub fn convert_v1_to_v2(v1_json: &Value, new_map_id: &str, store: &DataStore) -> Result<MapDocument, String>`, rotas REST exatas especificadas em `specs/001-cartografo-rust-web/contracts/cartografo-api.md`.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn migrates_v1_atlas_json_and_rejects_broken_v1_without_orphans() {
    let dir = temp_dir("mig");
    let store = DataStore::open(&dir).unwrap();
    let v1 = json!({
      "version": 1, "id": "old-1", "name": "Eldara V1", "width": 1600, "height": 1000,
      "islands": [[{ "x": 100, "y": 100 }, { "x": 300, "y": 100 }, { "x": 200, "y": 300 }]],
      "strokes": [], "ocean": "teal", "frame": true, "grid": false,
      "objects": [
        { "id": "s1", "type": "symbol", "symbol": "mountaincity", "x": 500, "y": 400, "size": 100, "rotation": 0, "hidden": false }
      ]
    });
    let doc = convert_v1_to_v2(&v1, "new-m1", &store).unwrap();
    assert_eq!(doc.version, 2);
    assert!(doc.legacy_terrain.is_some());
    assert_eq!(doc.objects[0].pack_asset(), Some(("core-atlas", "mountaincity")));

    // Símbolo inexistente ou camada inválida deve falhar sem deixar pasta em data/maps/
    let bad = json!({ "version": 1, "id": "x", "name": "Ruim", "width": 1600, "height": 1000, "islands": [], "strokes": [], "ocean": "teal", "frame": true, "grid": false, "objects": [{ "id": "s1", "type": "symbol", "symbol": "naoexiste", "x": 10, "y": 10, "size": 50, "rotation": 0, "hidden": false }] });
    assert!(convert_v1_to_v2(&bad, "bad-m1", &store).is_err());
    assert!(!dir.join("maps").join("bad-m1").exists());
}
```

- [ ] **Step 2: Run test to verify it fails**
Run: `cargo test migrates_v1_atlas_json_and_rejects_broken_v1_without_orphans`
Expected: FAIL (`migrate_v1` module not found).

- [ ] **Step 3: Implement `src/migrate_v1.rs` e endpoints HTTP em `src/main.rs`**
Validar `format`/`version: 1`, os 25 IDs de símbolo da 0.2.0, `referenceImage` data URL base64 (`<= 8 MB`, `<= 4096×4096`), permissões `private`/`shared`/`collab` (ações destrutivas somente para o dono) e limites HTTP (`400`/`401`/`403`/`404`/`413`).

- [ ] **Step 4: Run test to verify it passes**
Run: `cargo test`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/migrate_v1.rs src/main.rs
git commit -m "feat(m1): migracao v1->v2 e rotas REST de mapas, chunks, historico e assets"
```

---

### Task 7: Pack Nativo `core-atlas` (25 Símbolos da 0.2.0) e Catálogo de Packs (`src/packs.rs`)

**Files:**
- Create: `web/packs/core-atlas/pack.json` e extrair os 10 PNGs de `Cartografo-v0.2.0-projeto-completo (1).zip` (`projeto/public/symbols/*.png`) para `web/packs/core-atlas/`
- Create: `src/packs.rs`
- Modify: `src/main.rs` (rotas `GET ./api/packs` e `GET ./api/packs/:packId/assets/*path`)
- Test: `src/packs.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- Consumes: `Cartografo-v0.2.0-projeto-completo (1).zip` (somente leitura na preparação dos assets), `rust-embed`
- Produces: `pub struct PackManifest`, `pub fn list_packs(data_dir: &Path, user_id: &str) -> Result<Vec<PackManifest>, String>`, `pub fn read_pack_asset(...)` com bloqueio de `..`/path traversal.

- [ ] **Step 1: Write the failing test**

```rust
#[test]
fn core_atlas_pack_exposes_all_25_v020_symbols_and_blocks_traversal() {
    let manifest = load_builtin_pack("core-atlas").unwrap();
    assert_eq!(manifest.assets.len(), 25);
    assert!(manifest.assets.iter().any(|a| a.id == "mountaincity" && a.rect == Some([631, 897, 309, 329])));
    assert!(resolve_pack_asset("core-atlas", "../secrets.txt", Path::new("data")).is_err());
}
```

- [ ] **Step 2: Run test to verify it fails**
Run: `cargo test core_atlas_pack_exposes_all_25_v020_symbols_and_blocks_traversal`
Expected: FAIL (`packs` module / `core-atlas` assets not found).

- [ ] **Step 3: Extrair os 10 PNGs para `web/packs/core-atlas/`, criar `pack.json` e implementar `src/packs.rs`**
Garantir os 16 retângulos exatos de `lib/symbol-atlas.ts` (documentados em `specs/001-cartografo-rust-web/data-model.md`) e servir via `rust-embed` em release / `web/packs/` em dev.

- [ ] **Step 4: Run test to verify it passes**
Run: `cargo test`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add web/packs/core-atlas src/packs.rs src/main.rs
git commit -m "feat(m1): pack nativo core-atlas com os 25 simbolos da 0.2.0"
```

---

### Task 8: Núcleo JS Puro (PRNG, Quadtree, Chunks de Terreno `512×512` e Importador v1)

**Files:**
- Create: `web/js/engine/prng.js`
- Create: `web/js/engine/spatial-index.js`
- Create: `web/js/engine/terrain-chunks.js`
- Create: `web/js/state/v1-import.js`
- Test: `tests/js/engine.test.mjs`

**Interfaces:**
- Consumes: Nenhum módulo externo (Canvas 2D opcional/mockável para `terrain-chunks.js`)
- Produces: `mulberry32(seed)`, `class SpatialQuadtree { insert(item); remove(id); queryPoint(x, y); queryRect(rect); clear(); }`, `CHUNK_SIZE = 512`, `affectedChunks(bounds, width, height)`, `class TerrainChunkStore`, `rasterizeLegacyTerrain(v1Terrain, chunkStore)`.

- [ ] **Step 1: Write the failing test**

```js
import test from "node:test";
import assert from "node:assert/strict";
import { SpatialQuadtree } from "../../web/js/engine/spatial-index.js";
import { affectedChunks, CHUNK_SIZE } from "../../web/js/engine/terrain-chunks.js";
import { mulberry32 } from "../../web/js/engine/prng.js";

test("quadtree e chunks calculam interseccoes exatas e prng e deterministico", () => {
  const qt = new SpatialQuadtree({ x: 0, y: 0, w: 4096, h: 4096 });
  qt.insert({ id: "a", x: 100, y: 100, w: 64, h: 64 });
  qt.insert({ id: "b", x: 3000, y: 3000, w: 64, h: 64 });
  assert.deepEqual(qt.queryRect({ x: 50, y: 50, w: 120, h: 120 }).map(x => x.id), ["a"]);

  const chunks = affectedChunks({ x: 500, y: 500, w: 30, h: 30 }, 4096, 4096);
  assert.equal(CHUNK_SIZE, 512);
  assert.deepEqual(chunks, [[0,0], [1,0], [0,1], [1,1]]);

  const r1 = mulberry32(42), r2 = mulberry32(42);
  assert.equal(r1(), r2());
  assert.equal(r1(), r2());
});
```

- [ ] **Step 2: Run test to verify it fails**
Run: `node --test tests/js/engine.test.mjs`
Expected: FAIL (`Cannot find module`).

- [ ] **Step 3: Implement `prng.js`, `spatial-index.js`, `terrain-chunks.js` e `v1-import.js`**
Implementar Quadtree com subdivisão adaptativa, cálculo de chunks `512×512` em `OffscreenCanvas`/`HTMLCanvasElement`, pincéis orgânicos (`land`/`water`/`paint` com `softness`, `texture`, `roughness` usando `prng.js`) e conversão de `legacyTerrain` (ilhas + traçados v1) para `mask` + `paint`.

- [ ] **Step 4: Run test to verify it passes**
Run: `node --test tests/js/engine.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add web/js/engine/prng.js web/js/engine/spatial-index.js web/js/engine/terrain-chunks.js web/js/state/v1-import.js tests/js/engine.test.mjs
git commit -m "feat(m1): nucleo JS puro com Quadtree, PRNG e chunks de terreno 512x512"
```

---

### Task 9: Renderizador Multi-Camadas (`Renderer`), Estado Reativo e Cliente API + IndexedDB

**Files:**
- Create: `web/js/engine/grid-frame.js`
- Create: `web/js/engine/renderer.js`
- Create: `web/js/state/store.js`
- Create: `web/js/state/commands.js`
- Create: `web/js/api.js`
- Test: `tests/js/commands.test.mjs`

**Interfaces:**
- Consumes: `terrain-chunks.js`, `spatial-index.js`, rotas de `contracts/cartografo-api.md`
- Produces: `class MapRenderer { setDocument(doc); markTerrainDirty(rect); hitTest(pt); queryBox(rect); render(ctx, viewport, selection); exportPng(scale); }`, `createEditorStore()`, `CommandManager` (aplica `op` localmente, chama `POST ./api/maps/:id/op`, gerencia `undo`/`redo` e salva rascunho IndexedDB ~300 ms).

- [ ] **Step 1: Write the failing test**

```js
import test from "node:test";
import assert from "node:assert/strict";
import { CommandManager } from "../../web/js/state/commands.js";

test("CommandManager aplica e desfaz operacoes otimisticamente mantendo ordem de camadas", async () => {
  const calls = [];
  const api = { async postOp(id, op) { calls.push(op.kind); return { ok: true, rev: calls.length + 1 }; } };
  const mgr = new CommandManager({ api });
  mgr.load({ version: 2, id: "m1", layers: [{ id: "main", kind: "objects", hidden: false, locked: false }], groups: [], objects: [] }, 1);
  await mgr.applyLocal("obj.add", { object: { id: "o1", type: "text", layerId: "main", text: "Eldara", x: 10, y: 10, size: 20, color: "#000000", hidden: false, locked: false } });
  assert.equal(mgr.doc.objects.length, 1);
  assert.equal(calls[0], "obj.add");
});
```

- [ ] **Step 2: Run test to verify it fails**
Run: `node --test tests/js/commands.test.mjs`
Expected: FAIL.

- [ ] **Step 3: Implement `grid-frame.js`, `renderer.js`, `store.js`, `commands.js` e `api.js`**
Manter interface `MapRenderer` limpa e isolada do DOM, preservando caches por camada e recorte ao viewport na prévia enquanto `exportPng(1 | 2)` renderiza em resolução total sem UI de seleção.

- [ ] **Step 4: Run test to verify it passes**
Run: `node --test tests/js/*.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add web/js/engine/grid-frame.js web/js/engine/renderer.js web/js/state/store.js web/js/state/commands.js web/js/api.js tests/js/commands.test.mjs
git commit -m "feat(m1): renderizador Canvas 2D multi-camadas, estado reativo e cliente API"
```

---

### Task 10: Interface Modular do Estúdio (Temas, Ferramentas 0.2.0, Projetos e Exportação PNG)

**Files:**
- Create: `web/css/tokens.css`, `web/css/layout.css`, `web/css/components.css`
- Create: `web/js/tools/{select,terrain,stamp-scatter,path,text,reference,pan}.js`
- Create: `web/js/ui/{topbar,toolbar,layers-panel,inspector,projects-modal,history-modal}.js`
- Create: `web/js/main.js`
- Modify: `web/index.html`

**Interfaces:**
- Consumes: `renderer.js`, `store.js`, `commands.js`, `api.js`, `v1-import.js`
- Produces: Aplicação web completa em pt-BR com temas `atelier` (padrão) e `noite-indigo` (`?theme=noite-indigo`), 9 ferramentas da 0.2.0 (seleção por caixa/Shift+clique, terra, água, biomas, símbolos + dispersão com *Apenas em terra*, caminhos rio/estrada/fronteira, texto, referência e pan/zoom), painel paginado de camadas/grupos, biblioteca com CRUD + visibilidade `private/shared/collab`, histórico de 30 revisões, importação `.atlas.json` v1 e exportação PNG 1×/2×.

- [ ] **Step 1: Write the failing test**

```js
import test from "node:test";
import assert from "node:assert/strict";
import { scatterAt } from "../../web/js/tools/stamp-scatter.js";

test("dispersao respeita mascara terrestre e gera groupId unico por pincelada", () => {
  const placed = scatterAt({ x: 500, y: 500 }, { symbol: "pine", size: 64, radius: 80, count: 12, variation: 0.2, rotation: 15, layerId: "main", groupId: "g-1", width: 1600, height: 1000 }, (x) => x >= 500);
  assert.ok(placed.length > 0 && placed.every(o => o.x >= 500 && o.groupId === "g-1"));
});
```

- [ ] **Step 2: Run test to verify it fails**
Run: `node --test tests/js/scatter.test.mjs` (adicionar em `tests/js/scatter.test.mjs`)
Expected: FAIL.

- [ ] **Step 3: Implementar CSS modular, ferramentas em `web/js/tools/`, painéis em `web/js/ui/` e `web/js/main.js`**
Garantir zero dependência de CDN, atalhos da 0.2.0 (`Ctrl+Z/Y`, `Ctrl+S`, `Ctrl+D`, `Ctrl+A`, `Ctrl+G`, `Ctrl+Shift+G`, setas, `Space`+arraste, `Esc`), e subida completa via `cargo run -- --port 7791 --data data-teste --no-open`.

- [ ] **Step 4: Run all tests & release embed check**
Run:
`cargo test`
`cargo build --release`
`node --test tests/js/*.test.mjs`
Expected: Todos os testes Rust e JS PASS, e binário release compilando com `rust-embed` via `rust-lld`.

- [ ] **Step 5: Commit**
```bash
git add web/ tests/js/
git commit -m "feat(m1): interface modular completa com paridade 0.2.0 e temas"
```
