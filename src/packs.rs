use crate::model::{uid, validate_safe_id};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackAsset {
    pub id: String,
    pub name: String,
    pub category: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub file: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rect: Option<[u32; 4]>,
    #[serde(default)]
    pub tintable: bool,
    #[serde(default = "default_size")]
    pub default_size: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ground_kind: Option<String>,
}

fn default_size() -> u32 {
    80
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub license: String,
    pub genre: String,
    pub kind: String,
    pub assets: Vec<PackAsset>,
}

const CORE_ATLAS_JSON: &str = include_str!("../web/packs/core-atlas/pack.json");
const CORE_ATLAS_EXT_JSON: &str = include_str!("../web/packs/atlas-extended/pack.json");
const CORE_BATTLEMAP_JSON: &str = include_str!("../web/packs/core-battlemap/pack.json");

pub fn load_builtin_pack(pack_id: &str) -> Result<PackManifest, String> {
    let raw = match pack_id {
        "core-atlas" => CORE_ATLAS_JSON,
        "atlas-extended" => CORE_ATLAS_EXT_JSON,
        "core-battlemap" => CORE_BATTLEMAP_JSON,
        _ => return Err("Pack nativo não encontrado.".into()),
    };
    serde_json::from_str(raw).map_err(|e| format!("Manifesto inválido: {e}"))
}

pub fn list_packs(data_dir: &Path, user_id: &str) -> Result<Vec<PackManifest>, String> {
    let mut out = vec![
        load_builtin_pack("core-atlas")?,
        load_builtin_pack("atlas-extended")?,
        load_builtin_pack("core-battlemap")?,
    ];
    let packs_dir = data_dir.join("packs");
    if packs_dir.exists() {
        let custom_id = format!("custom-{user_id}");
        for entry in std::fs::read_dir(&packs_dir).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let dir_name = entry.file_name().to_string_lossy().into_owned();
            if dir_name.starts_with("custom-") && dir_name != custom_id {
                continue;
            }
            let mf = entry.path().join("pack.json");
            if mf.exists() {
                if let Ok(txt) = std::fs::read_to_string(&mf) {
                    if let Ok(parsed) = serde_json::from_str::<PackManifest>(&txt) {
                        out.push(parsed);
                    }
                }
            }
        }
    }
    Ok(out)
}

pub fn resolve_pack_asset_path(
    pack_id: &str,
    rel_path: &str,
    data_dir: &Path,
) -> Result<(bool, String), String> {
    validate_safe_id(pack_id)?;
    let clean = rel_path.trim_start_matches('/');
    if clean.is_empty()
        || clean.contains("..")
        || clean.contains('\\')
        || clean.starts_with('/')
        || clean.contains('\0')
    {
        return Err("Caminho de asset inválido.".into());
    }
    if pack_id == "core-atlas" || pack_id == "atlas-extended" || pack_id == "core-battlemap" {
        return Ok((true, format!("packs/{pack_id}/{clean}")));
    }
    let full = data_dir.join("packs").join(pack_id).join(clean);
    if !full.exists() {
        return Err("Asset não encontrado.".into());
    }
    Ok((false, full.to_string_lossy().into_owned()))
}

pub fn upload_custom_asset(
    data_dir: &Path,
    user_id: &str,
    name: &str,
    mime: &str,
    bytes: &[u8],
) -> Result<PackAsset, (u16, String)> {
    validate_safe_id(user_id).map_err(|e| (400, e))?;
    if bytes.is_empty() || bytes.len() > 8 * 1024 * 1024 {
        return Err((413, "O arquivo deve ter entre 1 byte e 8 MB.".into()));
    }
    let ext = match mime {
        "image/png" => "png",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        _ => return Err((415, "Envie PNG, WebP ou SVG.".into())),
    };
    let pack_id = format!("custom-{user_id}");
    let pack_dir = data_dir.join("packs").join(&pack_id);
    std::fs::create_dir_all(&pack_dir).map_err(|e| (500, e.to_string()))?;

    let mf_path = pack_dir.join("pack.json");
    let mut manifest: PackManifest = if mf_path.exists() {
        let txt = std::fs::read_to_string(&mf_path).map_err(|e| (500, e.to_string()))?;
        serde_json::from_str(&txt).map_err(|e| (500, e.to_string()))?
    } else {
        PackManifest {
            id: pack_id.clone(),
            name: "Meus Símbolos".into(),
            version: "1.0.0".into(),
            author: user_id.into(),
            license: "custom".into(),
            genre: "custom".into(),
            kind: "hybrid".into(),
            assets: Vec::new(),
        }
    };

    let asset_id = format!("usr_{}", uid());
    let file = format!("{asset_id}.{ext}");
    let tmp_file = pack_dir.join(format!("{file}.tmp"));
    std::fs::write(&tmp_file, bytes).map_err(|e| (500, e.to_string()))?;
    std::fs::rename(&tmp_file, pack_dir.join(&file)).map_err(|e| (500, e.to_string()))?;

    let clean_name: String = name.trim().chars().take(60).collect();
    let asset = PackAsset {
        id: asset_id,
        name: if clean_name.is_empty() { "Símbolo personalizado".into() } else { clean_name },
        category: "personalizados".into(),
        tags: vec!["custom".into()],
        file,
        rect: None,
        tintable: ext == "svg",
        default_size: 96,
        ground_kind: None,
    };
    manifest.assets.push(asset.clone());
    let tmp_mf = pack_dir.join("pack.json.tmp");
    let serialized = serde_json::to_string_pretty(&manifest).map_err(|e| (500, e.to_string()))?;
    std::fs::write(&tmp_mf, serialized).map_err(|e| (500, e.to_string()))?;
    std::fs::rename(&tmp_mf, &mf_path).map_err(|e| (500, e.to_string()))?;

    Ok(asset)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn core_atlas_pack_exposes_all_25_v020_symbols_and_blocks_traversal() {
        let manifest = load_builtin_pack("core-atlas").unwrap();
        assert_eq!(manifest.assets.len(), 25);
        let ext = load_builtin_pack("atlas-extended").unwrap();
        assert_eq!(ext.assets.len(), 39);
        assert!(ext.assets.iter().all(|a| a.tintable));
        assert!(ext.assets.iter().any(|a| a.file == "sheet-settlements.png" && a.rect.is_some()));
        assert!(manifest
            .assets
            .iter()
            .any(|a| a.id == "mountaincity" && a.rect == Some([631, 897, 309, 329])));
        assert!(resolve_pack_asset_path("core-atlas", "../secrets.txt", Path::new("data")).is_err());

        let bm = load_builtin_pack("core-battlemap").unwrap();
        assert!(bm.assets.len() >= 10);
    }
}
