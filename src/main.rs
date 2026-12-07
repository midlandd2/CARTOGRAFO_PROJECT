mod auth;
mod migrate_v1;
mod model;
mod omnivtt;
mod ops;
mod packs;
mod store;

use auth::{AuthStore, UserPublic};
use axum::body::Bytes;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Path as AxumPath, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use migrate_v1::convert_v1_to_v2;
use model::{
    create_blank, create_eldara_example, create_tavern_battlemap_example, uid, validate_safe_id,
    MapDocument, MapMode, MapVisibility,
};
use omnivtt::{push_to_omnivtt, PushRequest};
use ops::{apply_op, FieldAuthorship, OpEnvelope};
use packs::{list_packs, resolve_pack_asset_path, upload_custom_asset};
use rust_embed::RustEmbed;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use store::{ChunkKind, DataStore};
use tokio::sync::broadcast;

#[derive(RustEmbed)]
#[folder = "web/"]
struct WebAssets;

#[derive(Debug, Clone)]
pub struct CliConfig {
    pub port: u16,
    pub host: String,
    pub data_dir: PathBuf,
    pub no_open: bool,
    pub require_password: bool,
    pub embed_origin: Option<String>,
    pub allow_omnivtt_hosts: Vec<String>,
}

impl Default for CliConfig {
    fn default() -> Self {
        Self {
            port: 7791,
            host: "127.0.0.1".into(),
            data_dir: PathBuf::from("data"),
            no_open: false,
            require_password: false,
            embed_origin: None,
            allow_omnivtt_hosts: Vec::new(),
        }
    }
}

fn parse_args() -> CliConfig {
    let mut cfg = CliConfig::default();
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--port" => {
                if let Some(p) = args.next().and_then(|s| s.parse::<u16>().ok()) {
                    cfg.port = p;
                }
            }
            "--host" => {
                if let Some(h) = args.next() {
                    cfg.host = h;
                }
            }
            "--data" => {
                if let Some(d) = args.next() {
                    cfg.data_dir = PathBuf::from(d);
                }
            }
            "--no-open" => cfg.no_open = true,
            "--require-password" => cfg.require_password = true,
            "--embed-origin" => {
                cfg.embed_origin = args.next().filter(|s| !s.trim().is_empty());
            }
            "--allow-omnivtt-host" => {
                if let Some(h) = args.next().filter(|s| !s.trim().is_empty()) {
                    cfg.allow_omnivtt_hosts.push(h);
                }
            }
            "--help" | "-h" => {
                println!("Uso: cartografo [--port 7791] [--host 127.0.0.1] [--data PASTA] [--no-open] [--require-password] [--embed-origin ORIGEM] [--allow-omnivtt-host HOST]");
                std::process::exit(0);
            }
            _ => {}
        }
    }
    cfg
}

#[derive(Clone)]
struct UndoEntry {
    kind: String,
    payload: Value,
}

struct MapRoom {
    tx: broadcast::Sender<String>,
    authorship: FieldAuthorship,
    undo_stacks: HashMap<String, VecDeque<UndoEntry>>,
    redo_stacks: HashMap<String, VecDeque<UndoEntry>>,
    stroke_tail: Vec<Value>,
    online: HashMap<String, Value>,
}

impl MapRoom {
    fn new() -> Self {
        let (tx, _) = broadcast::channel(256);
        Self {
            tx,
            authorship: FieldAuthorship::default(),
            undo_stacks: HashMap::new(),
            redo_stacks: HashMap::new(),
            stroke_tail: Vec::new(),
            online: HashMap::new(),
        }
    }
}

pub struct AppState {
    pub cfg: CliConfig,
    pub auth: Mutex<AuthStore>,
    pub store: DataStore,
    pub map_lock: Mutex<()>,
    rooms: Mutex<HashMap<String, Arc<Mutex<MapRoom>>>>,
}

impl AppState {
    pub fn new(cfg: CliConfig) -> Result<Self, String> {
        let auth = AuthStore::load_or_init(&cfg.data_dir, cfg.require_password)?;
        let store = DataStore::open(&cfg.data_dir)?;
        Ok(Self {
            cfg,
            auth: Mutex::new(auth),
            store,
            map_lock: Mutex::new(()),
            rooms: Mutex::new(HashMap::new()),
        })
    }

    #[cfg(test)]
    pub fn for_test(dir: &std::path::Path) -> Self {
        let cfg = CliConfig {
            data_dir: dir.to_path_buf(),
            no_open: true,
            ..Default::default()
        };
        Self::new(cfg).unwrap()
    }

    fn room_for(&self, map_id: &str) -> Arc<Mutex<MapRoom>> {
        let mut rooms = self.rooms.lock().unwrap();
        rooms
            .entry(map_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(MapRoom::new())))
            .clone()
    }
}

type ApiResult = Result<Response, (StatusCode, Json<Value>)>;

fn api_err(code: u16, msg: impl Into<String>) -> (StatusCode, Json<Value>) {
    let st = StatusCode::from_u16(code).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    (st, Json(json!({ "error": msg.into() })))
}

fn require_user(state: &AppState, headers: &HeaderMap, query_token: Option<&str>) -> Result<UserPublic, (StatusCode, Json<Value>)> {
    state
        .auth
        .lock()
        .unwrap()
        .resolve_request(headers, query_token)
        .ok_or_else(|| api_err(401, "Entre com um perfil para continuar."))
}

fn can_read(meta: &model::MapMeta, user: &UserPublic) -> bool {
    meta.owner_id == user.id || meta.visibility != MapVisibility::Private
}

fn can_edit(meta: &model::MapMeta, user: &UserPublic) -> bool {
    meta.owner_id == user.id || meta.visibility == MapVisibility::Collab
}

pub fn build_router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/me", get(auth_me))
        .route("/api/auth/register", post(auth_register))
        .route("/api/auth/login", post(auth_login))
        .route("/api/auth/logout", post(auth_logout))
        .route("/api/maps", get(maps_list).post(maps_create))
        .route("/api/maps/import-v1", post(maps_import_v1).layer(DefaultBodyLimit::max(16 * 1024 * 1024)))
        .route("/api/maps/:id", get(maps_get).patch(maps_patch).delete(maps_delete))
        .route("/api/maps/:id/clone", post(maps_clone))
        .route("/api/maps/:id/op", post(maps_op))
        .route("/api/maps/:id/undo", post(maps_undo))
        .route("/api/maps/:id/redo", post(maps_redo))
        .route("/api/maps/:id/checkpoint", post(maps_checkpoint))
        .route("/api/maps/:id/history", get(maps_history))
        .route("/api/maps/:id/history/:rev", get(maps_history_rev))
        .route("/api/maps/:id/history/:rev/restore", post(maps_history_restore))
        .route(
            "/api/maps/:id/chunks/:layer_id/:cx/:cy/:kind",
            get(chunk_get)
                .put(chunk_put)
                .layer(DefaultBodyLimit::max(2 * 1024 * 1024)),
        )
        .route("/api/assets", post(asset_upload).layer(DefaultBodyLimit::max(8 * 1024 * 1024)))
        .route("/api/assets/:id", get(asset_get))
        .route("/api/packs", get(packs_list))
        .route("/api/packs/:pack_id/assets/*path", get(packs_asset))
        .route("/api/packs/custom/upload", post(packs_custom_upload).layer(DefaultBodyLimit::max(8 * 1024 * 1024)))
        .route("/api/omnivtt/push", post(omnivtt_push).layer(DefaultBodyLimit::max(80 * 1024 * 1024)))
        .route("/ws/maps/:id", get(ws_map_handler))
        .fallback(serve_static)
        .with_state(state)
}

async fn health() -> Json<Value> {
    Json(json!({ "ok": true, "version": "1.0.0", "name": "Cartógrafo" }))
}

#[derive(Deserialize)]
struct TokenQuery {
    token: Option<String>,
}

async fn auth_me(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<TokenQuery>,
) -> Json<Value> {
    let auth = state.auth.lock().unwrap();
    let user = auth.resolve_request(&headers, q.token.as_deref());
    let profiles = auth.list_profiles();
    Json(json!({
        "user": user,
        "requirePassword": auth.require_password,
        "profiles": profiles
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterBody {
    name: String,
    #[serde(default)]
    color: String,
    password: Option<String>,
}

async fn auth_register(State(state): State<Arc<AppState>>, Json(body): Json<RegisterBody>) -> ApiResult {
    let (user, token) = state
        .auth
        .lock()
        .unwrap()
        .register(&body.name, &body.color, body.password.as_deref())
        .map_err(|(c, m)| api_err(c, m))?;

    let mut resp = (StatusCode::CREATED, Json(json!({ "user": user, "token": token }))).into_response();
    let cookie = format!("cartografo_sid={token}; HttpOnly; SameSite=Lax; Path=/");
    resp.headers_mut().insert(header::SET_COOKIE, HeaderValue::from_str(&cookie).unwrap());
    Ok(resp)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginBody {
    profile_id: String,
    password: Option<String>,
}

async fn auth_login(State(state): State<Arc<AppState>>, Json(body): Json<LoginBody>) -> ApiResult {
    let (user, token) = state
        .auth
        .lock()
        .unwrap()
        .login(&body.profile_id, body.password.as_deref())
        .map_err(|(c, m)| api_err(c, m))?;

    let mut resp = Json(json!({ "user": user, "token": token })).into_response();
    let cookie = format!("cartografo_sid={token}; HttpOnly; SameSite=Lax; Path=/");
    resp.headers_mut().insert(header::SET_COOKIE, HeaderValue::from_str(&cookie).unwrap());
    Ok(resp)
}

async fn auth_logout(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<TokenQuery>,
) -> Response {
    if let Some(tok) = AuthStore::extract_token(&headers, q.token.as_deref()) {
        state.auth.lock().unwrap().logout(tok);
    }
    let mut resp = Json(json!({ "ok": true })).into_response();
    resp.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_static("cartografo_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"),
    );
    resp
}

async fn maps_list(State(state): State<Arc<AppState>>, headers: HeaderMap) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let maps = state.store.list_maps(&user.id).map_err(|e| api_err(500, e))?;
    Ok(Json(json!({ "maps": maps })).into_response())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateMapBody {
    name: Option<String>,
    mode: Option<MapMode>,
    width: Option<u32>,
    height: Option<u32>,
    template: Option<String>,
    visibility: Option<MapVisibility>,
}

async fn maps_create(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<CreateMapBody>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let id = uid();
    let doc = match body.template.as_deref() {
        Some("eldara") => create_eldara_example(id),
        Some("tavern") | Some("battlemap") => create_tavern_battlemap_example(id),
        _ => {
            let mode = body.mode.unwrap_or(MapMode::Atlas);
            let name = body
                .name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(if mode == MapMode::Battlemap { "Nova Cena" } else { "Novo Mundo" });
            create_blank(
                id,
                name.chars().take(80).collect(),
                mode,
                body.width.unwrap_or(if mode == MapMode::Battlemap { 2100 } else { 1600 }),
                body.height.unwrap_or(if mode == MapMode::Battlemap { 1400 } else { 1000 }),
            )
        }
    };
    let vis = body.visibility.unwrap_or(MapVisibility::Private);
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.create_map(&user.id, vis, &doc).map_err(|e| api_err(400, e))?;
    Ok((StatusCode::CREATED, Json(json!({ "meta": meta, "document": doc }))).into_response())
}

async fn maps_import_v1(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(v1): Json<Value>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let _g = state.map_lock.lock().unwrap();
    let doc = convert_v1_to_v2(&v1, &uid(), &state.store).map_err(|e| api_err(400, e))?;
    let meta = state
        .store
        .create_map(&user.id, MapVisibility::Private, &doc)
        .map_err(|e| api_err(400, e))?;
    Ok((StatusCode::CREATED, Json(json!({ "meta": meta, "document": doc }))).into_response())
}

async fn maps_get(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if !can_read(&meta, &user) {
        return Err(api_err(403, "Você não tem acesso a este mapa."));
    }
    let doc = state.store.load_document(&id).map_err(|(c, m)| api_err(c, m))?;
    let chunks = state.store.list_chunks(&id).map_err(|e| api_err(500, e))?;
    Ok(Json(json!({
        "meta": meta,
        "document": doc,
        "chunks": chunks,
        "canEdit": can_edit(&meta, &user),
        "isOwner": meta.owner_id == user.id
    }))
    .into_response())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PatchMapMetaBody {
    name: Option<String>,
    visibility: Option<MapVisibility>,
    tags: Option<Vec<String>>,
}

async fn maps_patch(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(body): Json<PatchMapMetaBody>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let _g = state.map_lock.lock().unwrap();
    let mut meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if meta.owner_id != user.id {
        return Err(api_err(403, "Apenas o dono pode alterar configurações do mapa."));
    }
    if let Some(n) = body.name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        meta.name = n.chars().take(80).collect();
        let mut doc = state.store.load_document(&id).map_err(|(c, m)| api_err(c, m))?;
        doc.name = meta.name.clone();
        state.store.save_document(&id, &doc, false).map_err(|(c, m)| api_err(c, m))?;
    }
    if let Some(v) = body.visibility {
        meta.visibility = v;
    }
    if let Some(tags) = body.tags {
        meta.tags = tags.into_iter().take(16).map(|t| t.trim().chars().take(24).collect()).collect();
    }
    state.store.save_meta(&meta).map_err(|e| api_err(500, e))?;
    Ok(Json(json!({ "meta": meta })).into_response())
}

async fn maps_delete(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if meta.owner_id != user.id {
        return Err(api_err(403, "Apenas o dono pode excluir o mapa."));
    }
    state.store.delete_map(&id).map_err(|(c, m)| api_err(c, m))?;
    Ok(Json(json!({ "ok": true })).into_response())
}

#[derive(Deserialize)]
struct CloneBody {
    name: Option<String>,
}

async fn maps_clone(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    body: Option<Json<CloneBody>>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if !can_read(&meta, &user) {
        return Err(api_err(403, "Você não tem permissão para duplicar este mapa."));
    }
    let name = body.and_then(|b| b.0.name);
    let (new_meta, new_doc) = state
        .store
        .clone_map(&id, &user.id, name.as_deref())
        .map_err(|(c, m)| api_err(c, m))?;
    Ok((StatusCode::CREATED, Json(json!({ "meta": new_meta, "document": new_doc }))).into_response())
}

async fn apply_and_broadcast(
    state: &AppState,
    map_id: &str,
    user: &UserPublic,
    op: OpEnvelope,
    record_undo: bool,
    clear_redo: bool,
) -> Result<(u64, MapDocument, Option<String>, Option<(String, Value)>), (StatusCode, Json<Value>)> {
    let room_arc = state.room_for(map_id);
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.load_meta(map_id).map_err(|(c, m)| api_err(c, m))?;
    if !can_edit(&meta, user) {
        return Err(api_err(403, "Você não tem permissão para editar este mapa."));
    }
    let mut doc = state.store.load_document(map_id).map_err(|(c, m)| api_err(c, m))?;
    let next_rev = meta.revision + 1;

    let (outcome, broadcast_msg) = {
        let mut room = room_arc.lock().unwrap();
        let outcome = apply_op(&mut doc, &mut room.authorship, &user.id, next_rev, &op)
            .map_err(|e| api_err(400, e))?;
        if record_undo {
            if let Some((ik, ip)) = &outcome.inverse_op {
                let stack = room.undo_stacks.entry(user.id.clone()).or_default();
                stack.push_back(UndoEntry { kind: ik.clone(), payload: ip.clone() });
                while stack.len() > 60 {
                    stack.pop_front();
                }
                if clear_redo {
                    room.redo_stacks.entry(user.id.clone()).or_default().clear();
                }
            }
        }
        let msg = json!({
            "t": "op.applied",
            "rev": next_rev,
            "opId": op.op_id,
            "userId": user.id,
            "kind": op.kind,
            "payload": outcome.applied_payload,
            "partialConflictNotice": outcome.partial_conflict_notice
        })
        .to_string();
        (outcome, msg)
    };

    state.store.save_document(map_id, &doc, true).map_err(|(c, m)| api_err(c, m))?;
    let room = room_arc.lock().unwrap();
    let _ = room.tx.send(broadcast_msg);
    Ok((next_rev, doc, outcome.partial_conflict_notice, outcome.inverse_op))
}

async fn maps_op(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Json(op): Json<OpEnvelope>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let (rev, doc, notice, _) = apply_and_broadcast(&state, &id, &user, op, true, true).await?;
    Ok(Json(json!({ "ok": true, "rev": rev, "document": doc, "partialConflictNotice": notice })).into_response())
}

async fn maps_undo(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let room_arc = state.room_for(&id);
    let entry = {
        let mut room = room_arc.lock().unwrap();
        room.undo_stacks.entry(user.id.clone()).or_default().pop_back()
    };
    let Some(entry) = entry else {
        return Ok(Json(json!({ "ok": false, "empty": true })).into_response());
    };
    let op = OpEnvelope::new(&uid(), 0, &entry.kind, entry.payload);
    let (rev, doc, notice, redo_inv) = apply_and_broadcast(&state, &id, &user, op, false, false).await?;
    if let Some((rk, rp)) = redo_inv {
        let mut room = room_arc.lock().unwrap();
        let redo = room.redo_stacks.entry(user.id.clone()).or_default();
        redo.push_back(UndoEntry { kind: rk, payload: rp });
        while redo.len() > 60 {
            redo.pop_front();
        }
    }
    Ok(Json(json!({ "ok": true, "rev": rev, "document": doc, "partialConflictNotice": notice })).into_response())
}

async fn maps_redo(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let room_arc = state.room_for(&id);
    let entry = {
        let mut room = room_arc.lock().unwrap();
        room.redo_stacks.entry(user.id.clone()).or_default().pop_back()
    };
    let Some(entry) = entry else {
        return Ok(Json(json!({ "ok": false, "empty": true })).into_response());
    };
    let op = OpEnvelope::new(&uid(), 0, &entry.kind, entry.payload);
    let (rev, doc, notice, _) = apply_and_broadcast(&state, &id, &user, op, true, false).await?;
    Ok(Json(json!({ "ok": true, "rev": rev, "document": doc, "partialConflictNotice": notice })).into_response())
}

async fn maps_checkpoint(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if !can_edit(&meta, &user) {
        return Err(api_err(403, "Sem permissão para salvar revisão."));
    }
    let rev = state.store.save_checkpoint(&id, &user.name).map_err(|e| api_err(500, e))?;
    Ok(Json(json!({ "ok": true, "rev": rev })).into_response())
}

async fn maps_history(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if !can_read(&meta, &user) {
        return Err(api_err(403, "Sem permissão de leitura."));
    }
    let versions = state.store.list_history(&id).map_err(|e| api_err(500, e))?;
    Ok(Json(json!({ "versions": versions, "limit": store::MAX_HISTORY })).into_response())
}

async fn maps_history_rev(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath((id, rev)): AxumPath<(String, u64)>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if !can_read(&meta, &user) {
        return Err(api_err(403, "Sem permissão de leitura."));
    }
    let snap = state.store.read_history(&id, rev).map_err(|(c, m)| api_err(c, m))?;
    Ok(Json(json!(snap)).into_response())
}

async fn maps_history_restore(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath((id, rev)): AxumPath<(String, u64)>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if meta.owner_id != user.id {
        return Err(api_err(403, "Apenas o dono pode restaurar versões anteriores."));
    }
    let doc = state
        .store
        .restore_checkpoint(&id, rev, &user.name)
        .map_err(|(c, m)| api_err(c, m))?;
    let new_meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;

    let room_arc = state.room_for(&id);
    let room = room_arc.lock().unwrap();
    let _ = room.tx.send(
        json!({ "t": "doc.reset", "rev": new_meta.revision, "document": doc, "reason": format!("Restaurado para rev {rev}") })
            .to_string(),
    );
    Ok(Json(json!({ "meta": new_meta, "document": doc })).into_response())
}

async fn chunk_get(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath((id, layer_id, cx, cy, kind_s)): AxumPath<(String, String, u32, u32, String)>,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let kind = ChunkKind::parse(&kind_s).map_err(|e| api_err(400, e))?;
    let meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if !can_read(&meta, &user) {
        return Err(api_err(403, "Sem permissão de leitura."));
    }
    let bytes = state
        .store
        .read_chunk(&id, &layer_id, cx, cy, kind)
        .map_err(|(c, m)| api_err(c, m))?;
    Ok(([(header::CONTENT_TYPE, "image/png")], bytes).into_response())
}

async fn chunk_put(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    AxumPath((id, layer_id, cx, cy, kind_s)): AxumPath<(String, String, u32, u32, String)>,
    body: Bytes,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let kind = ChunkKind::parse(&kind_s).map_err(|e| api_err(400, e))?;
    let _g = state.map_lock.lock().unwrap();
    let meta = state.store.load_meta(&id).map_err(|(c, m)| api_err(c, m))?;
    if !can_edit(&meta, &user) {
        return Err(api_err(403, "Sem permissão para editar terreno."));
    }
    let sha256 = state
        .store
        .save_chunk(&id, &layer_id, cx, cy, kind, &body)
        .map_err(|(c, m)| api_err(c, m))?;
    Ok(Json(json!({ "sha256": sha256, "checkpointRev": meta.revision })).into_response())
}

async fn asset_upload(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult {
    let _user = require_user(&state, &headers, None)?;
    let mime = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let (asset_id, width, height) = state
        .store
        .save_asset(mime, &body)
        .map_err(|(c, m)| api_err(c, m))?;
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "assetId": asset_id,
            "url": format!("./api/assets/{asset_id}"),
            "width": width,
            "height": height
        })),
    )
        .into_response())
}

async fn asset_get(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<TokenQuery>,
    AxumPath(id): AxumPath<String>,
) -> ApiResult {
    let _user = require_user(&state, &headers, q.token.as_deref())?;
    let bytes = state.store.read_asset(&id).map_err(|(c, m)| api_err(c, m))?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
        ],
        bytes,
    )
        .into_response())
}

async fn packs_list(State(state): State<Arc<AppState>>, headers: HeaderMap) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let packs = list_packs(&state.cfg.data_dir, &user.id).map_err(|e| api_err(500, e))?;
    Ok(Json(json!({ "packs": packs })).into_response())
}

async fn packs_asset(
    State(state): State<Arc<AppState>>,
    AxumPath((pack_id, rel_path)): AxumPath<(String, String)>,
) -> ApiResult {
    let (builtin, target) = resolve_pack_asset_path(&pack_id, &rel_path, &state.cfg.data_dir)
        .map_err(|e| api_err(400, e))?;
    let bytes = if builtin {
        read_web_file(&target).ok_or_else(|| api_err(404, "Asset não encontrado."))?
    } else {
        std::fs::read(&target).map_err(|_| api_err(404, "Asset não encontrado."))?
    };
    let mime = mime_guess::from_path(&target).first_or_octet_stream();
    Ok(([(header::CONTENT_TYPE, mime.as_ref().to_string())], bytes).into_response())
}

async fn packs_custom_upload(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult {
    let user = require_user(&state, &headers, None)?;
    let mime = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let name = headers
        .get("x-asset-name")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("Símbolo personalizado");
    let asset = upload_custom_asset(&state.cfg.data_dir, &user.id, name, mime, &body)
        .map_err(|(c, m)| api_err(c, m))?;
    Ok((StatusCode::CREATED, Json(json!({ "asset": asset }))).into_response())
}

async fn omnivtt_push(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<PushRequest>,
) -> ApiResult {
    let _user = require_user(&state, &headers, None)?;
    let res = push_to_omnivtt(&req, &state.cfg.allow_omnivtt_hosts)
        .await
        .map_err(|(c, m)| api_err(c, m))?;
    let st = StatusCode::from_u16(res.status).unwrap_or(StatusCode::BAD_GATEWAY);
    Ok((st, Json(res.body)).into_response())
}

async fn ws_map_handler(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<TokenQuery>,
    AxumPath(map_id): AxumPath<String>,
) -> Response {
    if let Err((st, j)) = validate_safe_id(&map_id).map_err(|e| api_err(400, e)) {
        return (st, j).into_response();
    }
    let user = match require_user(&state, &headers, q.token.as_deref()) {
        Ok(u) => u,
        Err((st, j)) => return (st, j).into_response(),
    };
    let meta = match state.store.load_meta(&map_id) {
        Ok(m) => m,
        Err((c, msg)) => return api_err(c, msg).into_response(),
    };
    if !can_read(&meta, &user) {
        return api_err(403, "Sem acesso a este mapa.").into_response();
    }
    ws.max_message_size(4 * 1024 * 1024)
        .on_upgrade(move |sock| handle_ws_socket(sock, state, map_id, user))
}

async fn handle_ws_socket(socket: WebSocket, state: Arc<AppState>, map_id: String, user: UserPublic) {
    let (mut sender, mut receiver) = socket.split();
    let room_arc = state.room_for(&map_id);

    let (welcome_json, mut rx, presence_msg) = {
        let meta = match state.store.load_meta(&map_id) {
            Ok(m) => m,
            Err(_) => return,
        };
        let doc = match state.store.load_document(&map_id) {
            Ok(d) => d,
            Err(_) => return,
        };
        let mut room = room_arc.lock().unwrap();
        room.online.insert(
            user.id.clone(),
            json!({ "userId": user.id, "name": user.name, "color": user.color }),
        );
        let users_online: Vec<Value> = room.online.values().cloned().collect();
        let welcome = json!({
            "t": "welcome",
            "rev": meta.revision,
            "document": doc,
            "canEdit": can_edit(&meta, &user),
            "usersOnline": users_online,
            "strokeTail": room.stroke_tail
        })
        .to_string();
        let pres = json!({ "t": "presence", "users": users_online }).to_string();
        let rx = room.tx.subscribe();
        (welcome, rx, pres)
    };

    if sender.send(Message::Text(welcome_json)).await.is_err() {
        return;
    }
    {
        let room = room_arc.lock().unwrap();
        let _ = room.tx.send(presence_msg);
    }

    let send_task = tokio::spawn(async move {
        while let Ok(msg) = rx.recv().await {
            if sender.send(Message::Text(msg)).await.is_err() {
                break;
            }
        }
    });

    while let Some(Ok(Message::Text(txt))) = receiver.next().await {
        let Ok(v) = serde_json::from_str::<Value>(&txt) else { continue; };
        match v["t"].as_str().unwrap_or("") {
            "cursor" => {
                let mut room = room_arc.lock().unwrap();
                room.online.insert(
                    user.id.clone(),
                    json!({
                        "userId": user.id,
                        "name": user.name,
                        "color": user.color,
                        "cursor": { "x": v["x"], "y": v["y"], "tool": v["tool"], "selection": v["selection"] }
                    }),
                );
                let users: Vec<Value> = room.online.values().cloned().collect();
                let _ = room.tx.send(json!({ "t": "presence", "users": users }).to_string());
            }
            "op" => {
                if let Ok(op) = serde_json::from_value::<OpEnvelope>(v.clone()) {
                    if op.kind == "terrain.stroke" {
                        let mut room = room_arc.lock().unwrap();
                        room.stroke_tail.push(json!({ "userId": user.id, "opId": op.op_id, "payload": op.payload }));
                        let _ = room.tx.send(
                            json!({ "t": "op.applied", "rev": op.base_rev, "opId": op.op_id, "userId": user.id, "kind": op.kind, "payload": op.payload })
                                .to_string(),
                        );
                    } else if let Err((_, err_json)) = apply_and_broadcast(&state, &map_id, &user, op.clone(), true, true).await {
                        let room = room_arc.lock().unwrap();
                        let _ = room.tx.send(json!({ "t": "op.rejected", "opId": op.op_id, "userId": user.id, "reason": err_json.0["error"] }).to_string());
                    }
                }
            }
            "terrain.consolidated" => {
                let mut room = room_arc.lock().unwrap();
                room.stroke_tail.clear();
            }
            _ => {}
        }
    }

    send_task.abort();
    let mut room = room_arc.lock().unwrap();
    room.online.remove(&user.id);
    let users: Vec<Value> = room.online.values().cloned().collect();
    let _ = room.tx.send(json!({ "t": "presence", "users": users }).to_string());
}

fn read_web_file(rel: &str) -> Option<Vec<u8>> {
    let clean = rel.trim_start_matches('/');
    if clean.contains("..") {
        return None;
    }
    if cfg!(debug_assertions) {
        let p = std::path::Path::new("web").join(clean);
        if let Ok(b) = std::fs::read(&p) {
            return Some(b);
        }
    }
    WebAssets::get(clean).map(|f| f.data.into_owned())
}

async fn serve_static(State(state): State<Arc<AppState>>, uri: axum::http::Uri) -> Response {
    let raw = uri.path().trim_start_matches('/');
    let rel = if raw.is_empty() { "index.html" } else { raw };
    let (bytes, mime_path) = match read_web_file(rel) {
        Some(b) => (b, rel),
        None => match read_web_file("index.html") {
            Some(b) => (b, "index.html"),
            None => return (StatusCode::NOT_FOUND, "Não encontrado").into_response(),
        },
    };
    let mime = mime_guess::from_path(mime_path).first_or_octet_stream();
    let mut resp = ([(header::CONTENT_TYPE, mime.as_ref().to_string())], bytes).into_response();
    if let Some(ref origin) = state.cfg.embed_origin {
        if let Ok(hv) = HeaderValue::from_str(&format!("frame-ancestors 'self' {origin}")) {
            resp.headers_mut().insert(header::CONTENT_SECURITY_POLICY, hv);
        }
    }
    resp
}

#[tokio::main]
async fn main() {
    let cfg = parse_args();
    let port = cfg.port;
    let host = cfg.host.clone();
    let no_open = cfg.no_open;
    let state = Arc::new(AppState::new(cfg).expect("Falha ao inicializar diretório data"));
    let app = build_router(state);

    let bind_addr = format!("{host}:{port}");
    let listener = tokio::net::TcpListener::bind(&bind_addr)
        .await
        .unwrap_or_else(|e| panic!("Não foi possível abrir {bind_addr}: {e}"));

    println!("============================================");
    println!("  CARTÓGRAFO 1.0  //  Estúdio de Mapas Web");
    println!("  Local:  http://127.0.0.1:{port}/");
    if let Ok(ip) = local_ip_address::local_ip() {
        println!("  Rede:   http://{ip}:{port}/");
    }
    println!("============================================");

    if !no_open {
        let url = format!("http://127.0.0.1:{port}/");
        #[cfg(windows)]
        let _ = std::process::Command::new("cmd").args(["/c", "start", "", &url]).spawn();
        #[cfg(target_os = "linux")]
        let _ = std::process::Command::new("xdg-open").arg(&url).spawn();
        #[cfg(target_os = "macos")]
        let _ = std::process::Command::new("open").arg(&url).spawn();
    }

    axum::serve(listener, app).await.expect("Erro no servidor HTTP");
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{to_bytes, Body};
    use axum::http::Request;
    use tower::ServiceExt;

    #[tokio::test]
    async fn health_endpoint_returns_ok_and_allows_iframe() {
        let tmp = std::env::temp_dir().join(format!("carto-t1-{}", uid()));
        let app = build_router(Arc::new(AppState::for_test(&tmp)));
        let res = app
            .clone()
            .oneshot(Request::get("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body: Value = serde_json::from_slice(&to_bytes(res.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(body["ok"], true);
        assert_eq!(body["version"], "1.0.0");

        let index_res = app
            .oneshot(Request::get("/?embed=omnivtt&theme=noiteindigo").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(index_res.status(), StatusCode::OK);
        assert!(index_res.headers().get(header::X_FRAME_OPTIONS).is_none());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn full_map_crud_chunk_and_path_traversal_guards() {
        let tmp = std::env::temp_dir().join(format!("carto-api-{}", uid()));
        let app = build_router(Arc::new(AppState::for_test(&tmp)));

        // Registrar usuário 1
        let reg = app
            .clone()
            .oneshot(
                Request::post("/api/auth/register")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r##"{"name":"Mestre","color":"#6cf0d2"}"##))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(reg.status(), StatusCode::CREATED);
        let reg_j: Value = serde_json::from_slice(&to_bytes(reg.into_body(), 8192).await.unwrap()).unwrap();
        let tok = reg_j["token"].as_str().unwrap().to_string();

        // Criar battlemap taverna
        let cr = app
            .clone()
            .oneshot(
                Request::post("/api/maps")
                    .header(header::AUTHORIZATION, format!("Bearer {tok}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(r#"{"template":"tavern"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(cr.status(), StatusCode::CREATED);
        let cr_j: Value = serde_json::from_slice(&to_bytes(cr.into_body(), 65536).await.unwrap()).unwrap();
        let map_id = cr_j["meta"]["id"].as_str().unwrap().to_string();

        // Path traversal bloqueado
        let bad_chunk = app
            .clone()
            .oneshot(
                Request::get("/api/maps/..%2Fetc/chunks/terrain/0/0/mask")
                    .header(header::AUTHORIZATION, format!("Bearer {tok}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad_chunk.status(), StatusCode::BAD_REQUEST);

        // Upload de chunk PNG válido
        let png = store::encode_solid_png(512, 512, [120, 140, 100, 255]);
        let put_chunk = app
            .clone()
            .oneshot(
                Request::put(format!("/api/maps/{map_id}/chunks/terrain/0/0/mask"))
                    .header(header::AUTHORIZATION, format!("Bearer {tok}"))
                    .body(Body::from(png))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(put_chunk.status(), StatusCode::OK);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
