use crate::model::{
    now_iso, uid, validate_document, validate_safe_id, MapDocument, MapMeta, MapSummary,
    MapVisibility,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::io::Cursor;
use std::path::{Path, PathBuf};

pub const MAX_HISTORY: usize = 30;
pub const MAX_CHUNK_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_ASSET_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChunkKind {
    Mask,
    Paint,
    Water,
}

impl ChunkKind {
    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "mask" => Ok(Self::Mask),
            "paint" => Ok(Self::Paint),
            "water" => Ok(Self::Water),
            _ => Err("Tipo de chunk deve ser 'mask', 'paint' ou 'water'.".into()),
        }
    }
    pub fn ext(self) -> &'static str {
        match self {
            Self::Mask => "mask.png",
            Self::Paint => "paint.png",
            Self::Water => "water.png",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChunkInfo {
    pub layer_id: String,
    pub cx: u32,
    pub cy: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mask_hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paint_hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub water_hash: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub rev: u64,
    pub name: String,
    pub object_count: usize,
    pub created_at: String,
    pub author_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistorySnapshot {
    pub rev: u64,
    pub author_name: String,
    pub created_at: String,
    pub document: MapDocument,
    pub chunk_blobs: HashMap<String, String>,
}

pub struct DataStore {
    pub root: PathBuf,
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension(format!("tmp-{}", uid()));
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    format!("{:x}", h.finalize())
}

pub fn validate_png_dimensions(bytes: &[u8], max_w: u32, max_h: u32) -> Result<(u32, u32), String> {
    if bytes.len() < 24 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Arquivo não é um PNG válido.".into());
    }
    let dec = png::Decoder::new(Cursor::new(bytes));
    let reader = dec.read_info().map_err(|_| "Cabeçalho PNG corrompido.".to_string())?;
    let info = reader.info();
    if info.width == 0 || info.height == 0 || info.width > max_w || info.height > max_h {
        return Err(format!("Dimensões PNG inválidas (máx. {max_w}×{max_h})."));
    }
    Ok((info.width, info.height))
}

impl DataStore {
    pub fn open(root: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(root.join("maps")).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(root.join("assets")).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(root.join("packs")).map_err(|e| e.to_string())?;
        Ok(Self { root: root.to_path_buf() })
    }

    fn map_dir(&self, map_id: &str) -> Result<PathBuf, String> {
        validate_safe_id(map_id)?;
        Ok(self.root.join("maps").join(map_id))
    }

    pub fn create_map(
        &self,
        owner_id: &str,
        visibility: MapVisibility,
        doc: &MapDocument,
    ) -> Result<MapMeta, String> {
        validate_safe_id(owner_id)?;
        validate_document(doc)?;
        let dir = self.map_dir(&doc.id)?;
        if dir.exists() {
            return Err("Já existe um mapa com esse ID.".into());
        }
        let now = now_iso();
        let meta = MapMeta {
            id: doc.id.clone(),
            name: doc.name.clone(),
            mode: doc.mode,
            owner_id: owner_id.to_string(),
            visibility,
            revision: 1,
            tags: Vec::new(),
            created_at: now.clone(),
            updated_at: now,
        };
        std::fs::create_dir_all(dir.join("chunks")).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(dir.join("blobs")).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(dir.join("history")).map_err(|e| e.to_string())?;
        atomic_write(&dir.join("meta.json"), &serde_json::to_vec_pretty(&meta).map_err(|e| e.to_string())?)?;
        atomic_write(&dir.join("document.json"), &serde_json::to_vec_pretty(doc).map_err(|e| e.to_string())?)?;
        Ok(meta)
    }

    pub fn list_maps(&self, user_id: &str) -> Result<Vec<MapSummary>, String> {
        let mut out = Vec::new();
        let maps_dir = self.root.join("maps");
        if !maps_dir.exists() {
            return Ok(out);
        }
        for entry in std::fs::read_dir(&maps_dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let meta_path = entry.path().join("meta.json");
            if let Ok(txt) = std::fs::read_to_string(&meta_path) {
                if let Ok(meta) = serde_json::from_str::<MapMeta>(&txt) {
                    if meta.owner_id == user_id || meta.visibility != MapVisibility::Private {
                        out.push(MapSummary::from(&meta));
                    }
                }
            }
        }
        out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        Ok(out)
    }

    pub fn load_meta(&self, map_id: &str) -> Result<MapMeta, (u16, String)> {
        let dir = self.map_dir(map_id).map_err(|e| (400, e))?;
        let path = dir.join("meta.json");
        if !path.exists() {
            return Err((404, "Mapa não encontrado.".into()));
        }
        let txt = std::fs::read_to_string(&path).map_err(|e| (500, e.to_string()))?;
        serde_json::from_str(&txt).map_err(|e| (500, e.to_string()))
    }

    pub fn save_meta(&self, meta: &MapMeta) -> Result<(), String> {
        let dir = self.map_dir(&meta.id)?;
        atomic_write(&dir.join("meta.json"), &serde_json::to_vec_pretty(meta).map_err(|e| e.to_string())?)
    }

    pub fn load_document(&self, map_id: &str) -> Result<MapDocument, (u16, String)> {
        let dir = self.map_dir(map_id).map_err(|e| (400, e))?;
        let path = dir.join("document.json");
        if !path.exists() {
            return Err((404, "Mapa não encontrado.".into()));
        }
        let txt = std::fs::read_to_string(&path).map_err(|e| (500, e.to_string()))?;
        serde_json::from_str(&txt).map_err(|e| (500, e.to_string()))
    }

    pub fn save_document(&self, map_id: &str, doc: &MapDocument, bump_rev: bool) -> Result<MapMeta, (u16, String)> {
        validate_document(doc).map_err(|e| (400, e))?;
        let mut meta = self.load_meta(map_id)?;
        meta.name = doc.name.clone();
        meta.mode = doc.mode;
        if bump_rev {
            meta.revision += 1;
        }
        meta.updated_at = now_iso();
        let dir = self.map_dir(map_id).map_err(|e| (400, e))?;
        atomic_write(&dir.join("document.json"), &serde_json::to_vec_pretty(doc).map_err(|e| (500, e.to_string()))?)
            .map_err(|e| (500, e))?;
        self.save_meta(&meta).map_err(|e| (500, e))?;
        Ok(meta)
    }

    pub fn update_document_name(&self, map_id: &str, new_name: &str) -> Result<(), String> {
        let mut doc = self.load_document(map_id).map_err(|(_, e)| e)?;
        doc.name = new_name.into();
        self.save_document(map_id, &doc, true).map_err(|(_, e)| e)?;
        Ok(())
    }

    pub fn list_chunks(&self, map_id: &str) -> Result<Vec<ChunkInfo>, String> {
        let dir = self.map_dir(map_id)?.join("chunks");
        let mut map: HashMap<(String, u32, u32), ChunkInfo> = HashMap::new();
        if !dir.exists() {
            return Ok(Vec::new());
        }
        for l_entry in std::fs::read_dir(&dir).map_err(|e| e.to_string())? {
            let l_entry = l_entry.map_err(|e| e.to_string())?;
            if !l_entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let layer_id = l_entry.file_name().to_string_lossy().into_owned();
            for f in std::fs::read_dir(l_entry.path()).map_err(|e| e.to_string())? {
                let f = f.map_err(|e| e.to_string())?;
                let fname = f.file_name().to_string_lossy().into_owned();
                let (stem, kind) = if let Some(s) = fname.strip_suffix(".mask.png") {
                    (s, ChunkKind::Mask)
                } else if let Some(s) = fname.strip_suffix(".paint.png") {
                    (s, ChunkKind::Paint)
                } else if let Some(s) = fname.strip_suffix(".water.png") {
                    (s, ChunkKind::Water)
                } else {
                    continue;
                };
                let Some((cx_s, cy_s)) = stem.split_once('_') else { continue; };
                let (Ok(cx), Ok(cy)) = (cx_s.parse::<u32>(), cy_s.parse::<u32>()) else { continue; };
                let bytes = std::fs::read(f.path()).map_err(|e| e.to_string())?;
                let hash = sha256_hex(&bytes);
                let info = map.entry((layer_id.clone(), cx, cy)).or_insert_with(|| ChunkInfo {
                    layer_id: layer_id.clone(),
                    cx,
                    cy,
                    mask_hash: None,
                    paint_hash: None,
                    water_hash: None,
                });
                match kind {
                    ChunkKind::Mask => info.mask_hash = Some(hash),
                    ChunkKind::Paint => info.paint_hash = Some(hash),
                    ChunkKind::Water => info.water_hash = Some(hash),
                }
            }
        }
        Ok(map.into_values().collect())
    }

    pub fn save_chunk(
        &self,
        map_id: &str,
        layer_id: &str,
        cx: u32,
        cy: u32,
        kind: ChunkKind,
        png_bytes: &[u8],
    ) -> Result<String, (u16, String)> {
        validate_safe_id(map_id).map_err(|e| (400, e))?;
        validate_safe_id(layer_id).map_err(|e| (400, e))?;
        if cx > 64 || cy > 64 {
            return Err((400, "Coordenadas de chunk fora do limite.".into()));
        }
        if png_bytes.len() > MAX_CHUNK_BYTES {
            return Err((413, "Chunk excede 2 MiB.".into()));
        }
        validate_png_dimensions(png_bytes, 512, 512).map_err(|e| (400, e))?;
        let dir = self.map_dir(map_id).map_err(|e| (400, e))?;
        if !dir.exists() {
            return Err((404, "Mapa não encontrado.".into()));
        }
        let path = dir
            .join("chunks")
            .join(layer_id)
            .join(format!("{cx}_{cy}.{}", kind.ext()));
        atomic_write(&path, png_bytes).map_err(|e| (500, e))?;
        Ok(sha256_hex(png_bytes))
    }

    pub fn read_chunk(
        &self,
        map_id: &str,
        layer_id: &str,
        cx: u32,
        cy: u32,
        kind: ChunkKind,
    ) -> Result<Vec<u8>, (u16, String)> {
        validate_safe_id(map_id).map_err(|e| (400, e))?;
        validate_safe_id(layer_id).map_err(|e| (400, e))?;
        let path = self
            .map_dir(map_id)
            .map_err(|e| (400, e))?
            .join("chunks")
            .join(layer_id)
            .join(format!("{cx}_{cy}.{}", kind.ext()));
        if !path.exists() {
            return Err((404, "Chunk não encontrado.".into()));
        }
        std::fs::read(&path).map_err(|e| (500, e.to_string()))
    }

    pub fn save_checkpoint(&self, map_id: &str, author_name: &str) -> Result<u64, String> {
        let mut meta = self.load_meta(map_id).map_err(|(_, e)| e)?;
        let doc = self.load_document(map_id).map_err(|(_, e)| e)?;
        let dir = self.map_dir(map_id)?;
        let rev = meta.revision;

        // Deduplica todos os chunks atuais em blobs/<sha256>.png
        let mut chunk_blobs = HashMap::new();
        let chunks_dir = dir.join("chunks");
        if chunks_dir.exists() {
            for l_entry in std::fs::read_dir(&chunks_dir).map_err(|e| e.to_string())? {
                let l_entry = l_entry.map_err(|e| e.to_string())?;
                if !l_entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                    continue;
                }
                let layer_id = l_entry.file_name().to_string_lossy().into_owned();
                for f in std::fs::read_dir(l_entry.path()).map_err(|e| e.to_string())? {
                    let f = f.map_err(|e| e.to_string())?;
                    let fname = f.file_name().to_string_lossy().into_owned();
                    let bytes = std::fs::read(f.path()).map_err(|e| e.to_string())?;
                    let hash = sha256_hex(&bytes);
                    let blob_path = dir.join("blobs").join(format!("{hash}.png"));
                    if !blob_path.exists() {
                        atomic_write(&blob_path, &bytes)?;
                    }
                    chunk_blobs.insert(format!("{layer_id}/{fname}"), hash);
                }
            }
        }

        let snap = HistorySnapshot {
            rev,
            author_name: author_name.to_string(),
            created_at: now_iso(),
            document: doc,
            chunk_blobs,
        };
        let snap_path = dir.join("history").join(format!("rev-{rev}.json"));
        atomic_write(&snap_path, &serde_json::to_vec_pretty(&snap).map_err(|e| e.to_string())?)?;

        // Mantém no máximo 30 revisões mais recentes e remove blobs órfãos
        self.prune_history(map_id)?;
        meta.revision += 1;
        meta.updated_at = now_iso();
        self.save_meta(&meta)?;
        Ok(rev)
    }

    fn prune_history(&self, map_id: &str) -> Result<(), String> {
        let dir = self.map_dir(map_id)?;
        let hist_dir = dir.join("history");
        let mut entries: Vec<(u64, PathBuf)> = Vec::new();
        if hist_dir.exists() {
            for f in std::fs::read_dir(&hist_dir).map_err(|e| e.to_string())? {
                let f = f.map_err(|e| e.to_string())?;
                let name = f.file_name().to_string_lossy().into_owned();
                if let Some(num) = name.strip_prefix("rev-").and_then(|s| s.strip_suffix(".json")) {
                    if let Ok(r) = num.parse::<u64>() {
                        entries.push((r, f.path()));
                    }
                }
            }
        }
        entries.sort_by_key(|(r, _)| *r);
        if entries.len() > MAX_HISTORY {
            let excess = entries.len() - MAX_HISTORY;
            for (_, p) in entries.drain(0..excess) {
                let _ = std::fs::remove_file(p);
            }
        }
        // Coleta blobs não referenciados por nenhuma revisão restante
        let mut used_blobs = HashSet::new();
        for (_, p) in &entries {
            if let Ok(txt) = std::fs::read_to_string(p) {
                if let Ok(snap) = serde_json::from_str::<HistorySnapshot>(&txt) {
                    for h in snap.chunk_blobs.values() {
                        used_blobs.insert(format!("{h}.png"));
                    }
                }
            }
        }
        let blobs_dir = dir.join("blobs");
        if blobs_dir.exists() {
            for b in std::fs::read_dir(&blobs_dir).map_err(|e| e.to_string())? {
                let b = b.map_err(|e| e.to_string())?;
                let fname = b.file_name().to_string_lossy().into_owned();
                if !used_blobs.contains(&fname) {
                    let _ = std::fs::remove_file(b.path());
                }
            }
        }
        Ok(())
    }

    pub fn list_history(&self, map_id: &str) -> Result<Vec<HistoryEntry>, String> {
        let hist_dir = self.map_dir(map_id)?.join("history");
        let mut out = Vec::new();
        if !hist_dir.exists() {
            return Ok(out);
        }
        for f in std::fs::read_dir(&hist_dir).map_err(|e| e.to_string())? {
            let f = f.map_err(|e| e.to_string())?;
            if let Ok(txt) = std::fs::read_to_string(f.path()) {
                if let Ok(snap) = serde_json::from_str::<HistorySnapshot>(&txt) {
                    out.push(HistoryEntry {
                        rev: snap.rev,
                        name: snap.document.name,
                        object_count: snap.document.objects.len(),
                        created_at: snap.created_at,
                        author_name: snap.author_name,
                    });
                }
            }
        }
        out.sort_by(|a, b| b.rev.cmp(&a.rev));
        Ok(out)
    }

    pub fn read_history(&self, map_id: &str, rev: u64) -> Result<HistorySnapshot, (u16, String)> {
        let dir = self.map_dir(map_id).map_err(|e| (400, e))?;
        let path = dir.join("history").join(format!("rev-{rev}.json"));
        if !path.exists() {
            return Err((404, "Revisão não encontrada.".into()));
        }
        let txt = std::fs::read_to_string(&path).map_err(|e| (500, e.to_string()))?;
        serde_json::from_str(&txt).map_err(|e| (500, e.to_string()))
    }

    /// Salva o estado atual como novo checkpoint antes de restaurar a revisão alvo como uma revisão posterior.
    pub fn restore_checkpoint(&self, map_id: &str, target_rev: u64, author_name: &str) -> Result<MapDocument, (u16, String)> {
        let snap = self.read_history(map_id, target_rev)?;
        // 1) Preserva estado atual como checkpoint N+1
        let _ = self.save_checkpoint(map_id, &format!("{author_name} (pré-restauração)"))
            .map_err(|e| (500, e))?;

        let dir = self.map_dir(map_id).map_err(|e| (400, e))?;
        // 2) Recompõe chunks a partir dos blobs do snapshot alvo
        let chunks_dir = dir.join("chunks");
        if chunks_dir.exists() {
            let _ = std::fs::remove_dir_all(&chunks_dir);
        }
        std::fs::create_dir_all(&chunks_dir).map_err(|e| (500, e.to_string()))?;
        for (rel, hash) in &snap.chunk_blobs {
            let blob = dir.join("blobs").join(format!("{hash}.png"));
            if blob.exists() {
                let bytes = std::fs::read(&blob).map_err(|e| (500, e.to_string()))?;
                atomic_write(&chunks_dir.join(rel), &bytes).map_err(|e| (500, e))?;
            }
        }

        // 3) Grava documento restaurado e registra checkpoint N+2
        self.save_document(map_id, &snap.document, true)?;
        let _ = self.save_checkpoint(map_id, &format!("{author_name} (restauração rev {target_rev})"))
            .map_err(|e| (500, e))?;
        Ok(snap.document)
    }

    pub fn clone_map(&self, source_id: &str, new_owner_id: &str, new_name: Option<&str>) -> Result<(MapMeta, MapDocument), (u16, String)> {
        let src_dir = self.map_dir(source_id).map_err(|e| (400, e))?;
        if !src_dir.exists() {
            return Err((404, "Mapa de origem não encontrado.".into()));
        }
        let mut doc = self.load_document(source_id)?;
        let new_id = uid();
        doc.id = new_id.clone();
        if let Some(n) = new_name.map(str::trim).filter(|s| !s.is_empty()) {
            doc.name = n.chars().take(80).collect();
        } else {
            doc.name = format!("Cópia de {}", doc.name).chars().take(80).collect();
        }
        let meta = self.create_map(new_owner_id, MapVisibility::Private, &doc).map_err(|e| (500, e))?;
        let src_chunks = src_dir.join("chunks");
        let dst_chunks = self.map_dir(&new_id).map_err(|e| (500, e))?.join("chunks");
        if src_chunks.exists() {
            copy_dir_recursive(&src_chunks, &dst_chunks).map_err(|e| (500, e))?;
        }
        Ok((meta, doc))
    }

    pub fn delete_map(&self, map_id: &str) -> Result<(), (u16, String)> {
        let dir = self.map_dir(map_id).map_err(|e| (400, e))?;
        if !dir.exists() {
            return Err((404, "Mapa não encontrado.".into()));
        }
        std::fs::remove_dir_all(&dir).map_err(|e| (500, e.to_string()))?;
        self.gc_orphan_assets().map_err(|e| (500, e))?;
        Ok(())
    }

    pub fn save_asset(&self, mime: &str, bytes: &[u8]) -> Result<(String, u32, u32), (u16, String)> {
        if bytes.is_empty() || bytes.len() > MAX_ASSET_BYTES {
            return Err((413, "Imagem deve ter entre 1 byte e 8 MB.".into()));
        }
        if mime != "image/png" {
            return Err((415, "A imagem de referência deve estar em formato PNG.".into()));
        }
        let (w, h) = validate_png_dimensions(bytes, 4096, 4096).map_err(|e| (400, e))?;
        let id = uid();
        atomic_write(&self.root.join("assets").join(format!("{id}.png")), bytes).map_err(|e| (500, e))?;
        Ok((id, w, h))
    }

    pub fn read_asset(&self, asset_id: &str) -> Result<Vec<u8>, (u16, String)> {
        validate_safe_id(asset_id).map_err(|e| (400, e))?;
        let path = self.root.join("assets").join(format!("{asset_id}.png"));
        if !path.exists() {
            return Err((404, "Imagem não encontrada.".into()));
        }
        std::fs::read(&path).map_err(|e| (500, e.to_string()))
    }

    pub fn gc_orphan_assets(&self) -> Result<(), String> {
        let mut referenced = HashSet::new();
        let maps_dir = self.root.join("maps");
        if maps_dir.exists() {
            for entry in std::fs::read_dir(&maps_dir).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let doc_path = entry.path().join("document.json");
                if let Ok(txt) = std::fs::read_to_string(&doc_path) {
                    if let Ok(doc) = serde_json::from_str::<MapDocument>(&txt) {
                        if let Some(r) = doc.reference {
                            referenced.insert(format!("{}.png", r.asset_id));
                        }
                    }
                }
            }
        }
        let assets_dir = self.root.join("assets");
        if assets_dir.exists() {
            for f in std::fs::read_dir(&assets_dir).map_err(|e| e.to_string())? {
                let f = f.map_err(|e| e.to_string())?;
                let name = f.file_name().to_string_lossy().into_owned();
                if !referenced.contains(&name) {
                    let _ = std::fs::remove_file(f.path());
                }
            }
        }
        Ok(())
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    for entry in std::fs::read_dir(src).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let target = dst.join(entry.file_name());
        if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            copy_dir_recursive(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), target).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

pub fn encode_solid_png(w: u32, h: u32, rgba: [u8; 4]) -> Vec<u8> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().unwrap();
        let data: Vec<u8> = rgba.iter().copied().cycle().take((w * h * 4) as usize).collect();
        writer.write_image_data(&data).unwrap();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{create_blank, MapMode};

    #[test]
    fn chunk_validation_atomic_write_and_non_destructive_restore_with_gc() {
        let dir = std::env::temp_dir().join(format!("carto-store-{}", uid()));
        let store = DataStore::open(&dir).unwrap();
        let doc = create_blank("map1".into(), "Eldara".into(), MapMode::Atlas, 1024, 1024);
        store.create_map("u1", MapVisibility::Private, &doc).unwrap();

        let good_png = encode_solid_png(512, 512, [255, 0, 0, 255]);
        store.save_chunk("map1", "terrain", 0, 0, ChunkKind::Mask, &good_png).unwrap();
        store.save_chunk("map1", "terrain", 0, 0, ChunkKind::Water, &good_png).unwrap();
        assert!(store.save_chunk("map1", "terrain", 0, 0, ChunkKind::Mask, b"lixo").is_err());
        let oversized = encode_solid_png(513, 512, [0, 0, 0, 255]);
        assert!(store.save_chunk("map1", "terrain", 0, 0, ChunkKind::Mask, &oversized).is_err());
        assert_eq!(store.read_chunk("map1", "terrain", 0, 0, ChunkKind::Mask).unwrap(), good_png);
        assert_eq!(store.read_chunk("map1", "terrain", 0, 0, ChunkKind::Water).unwrap(), good_png);

        let r1 = store.save_checkpoint("map1", "Mestre").unwrap();
        store.update_document_name("map1", "Eldara Alterada").unwrap();
        let _r2 = store.save_checkpoint("map1", "Mestre").unwrap();
        let restored = store.restore_checkpoint("map1", r1, "Mestre").unwrap();
        assert_eq!(restored.name, "Eldara");
        assert!(store.list_history("map1").unwrap().len() >= 3);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
