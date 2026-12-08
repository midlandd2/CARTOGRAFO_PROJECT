use crate::model::{
    create_blank, validate_document, validate_safe_id, Group, Layer, LegacyTerrainV1, MapDocument,
    MapMode, MapObject, MapReference, Point, Point2, ShadowConfig,
};
use crate::packs::load_builtin_pack;
use crate::store::DataStore;
use base64::Engine;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

const V1_SYMBOLS: [&str; 25] = [
    "mountain", "snowmountain", "hill", "forest", "pine", "dune", "castle", "village", "ruin",
    "ridge", "volcano", "greenhills", "glacier", "oak", "snowpine", "mangrove", "oasis",
    "fortress", "harbor", "temple", "watchtower", "whiteforest", "burntforest", "mountaincity",
    "arenacity",
];

pub fn convert_v1_to_v2(v1: &Value, new_map_id: &str, store: &DataStore) -> Result<MapDocument, String> {
    validate_safe_id(new_map_id)?;
    if v1["version"] != 1 {
        return Err("Versão do arquivo .atlas.json deve ser 1.".into());
    }
    let name = v1["name"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 80)
        .ok_or("Nome do mapa v1 inválido.")?;
    let width = v1["width"].as_u64().ok_or("Largura inválida.")? as u32;
    let height = v1["height"].as_u64().ok_or("Altura inválida.")? as u32;
    if !(600..=3200).contains(&width) || !(400..=2400).contains(&height) {
        return Err("Dimensões v1 fora dos limites (600..3200 × 400..2400).".into());
    }

    let mut doc = create_blank(new_map_id.into(), name.into(), MapMode::Atlas, width, height);
    let ocean = v1["ocean"].as_str().unwrap_or("teal");
    if !["teal", "parchment", "blue"].contains(&ocean) {
        return Err("Oceano v1 inválido.".into());
    }
    doc.background.preset = Some(ocean.into());
    doc.grid.kind = if v1["grid"].as_bool().unwrap_or(false) {
        "square".into()
    } else {
        "none".into()
    };
    doc.frame.style = if v1["frame"].as_bool().unwrap_or(true) {
        "parchment".into()
    } else {
        "none".into()
    };
    doc.frame.show_title = v1["frame"].as_bool().unwrap_or(true);

    let coast_style = v1["coastStyle"].as_str().unwrap_or("watercolor").to_string();
    let coast_width = v1["coastWidth"].as_f64().unwrap_or(2.6);
    let mut terrain_layer = Layer::terrain("terrain", "Terreno");
    if let Some(tc) = &mut terrain_layer.terrain_config {
        tc.coast_style = coast_style;
        tc.coast_width = coast_width.min(6.0);
    }
    let mut layers = vec![terrain_layer];

    let mut object_layer_ids = HashSet::new();
    if let Some(arr) = v1["layers"].as_array() {
        for l in arr {
            let lid = l["id"].as_str().ok_or("Camada sem ID.")?;
            validate_safe_id(lid)?;
            if !object_layer_ids.insert(lid.to_string()) {
                return Err("IDs repetidos em camadas v1.".into());
            }
            let mut layer = Layer::objects(lid, l["name"].as_str().unwrap_or("Camada"));
            layer.visible = !l["hidden"].as_bool().unwrap_or(false);
            layer.locked = l["locked"].as_bool().unwrap_or(false);
            layer.y_sort = true;
            layers.push(layer);
        }
    } else {
        object_layer_ids.insert("main".into());
        layers.push(Layer::objects("main", "Elementos"));
    }
    doc.layers = layers;
    let default_layer = doc
        .layers
        .iter()
        .find(|l| l.kind == "objects")
        .map(|l| l.id.clone())
        .unwrap_or_else(|| "main".into());

    let core_pack = load_builtin_pack("core-atlas")?;
    let mut group_meta: HashMap<String, String> = HashMap::new();
    if let Some(arr) = v1["groups"].as_array() {
        for g in arr {
            let gid = g["id"].as_str().ok_or("Grupo sem ID.")?.to_string();
            validate_safe_id(&gid)?;
            if group_meta.insert(gid, g["name"].as_str().unwrap_or("Grupo").to_string()).is_some() {
                return Err("IDs repetidos em grupos v1.".into());
            }
        }
    }

    let mut group_layers: HashMap<String, String> = HashMap::new();
    if let Some(objs) = v1["objects"].as_array() {
        for o in objs {
            let oid = o["id"].as_str().ok_or("Elemento sem ID.")?.to_string();
            validate_safe_id(&oid)?;
            let lid = o["layerId"].as_str().unwrap_or(&default_layer).to_string();
            if !object_layer_ids.contains(&lid) {
                return Err("Elemento referencia camada inexistente.".into());
            }
            let gid = o["groupId"].as_str().map(str::to_string);
            if let Some(ref g) = gid {
                if !group_meta.contains_key(g) {
                    return Err("Elemento referencia grupo inexistente.".into());
                }
                if let Some(prev) = group_layers.get(g) {
                    if prev != &lid {
                        return Err("Um grupo não pode cruzar camadas.".into());
                    }
                } else {
                    group_layers.insert(g.clone(), lid.clone());
                }
            }
            let hidden = o["hidden"].as_bool().unwrap_or(false);
            let locked = o["locked"].as_bool().unwrap_or(false);
            let oname = o["name"].as_str().map(str::to_string);

            let converted = match o["type"].as_str().unwrap_or("") {
                "symbol" => {
                    let sym = o["symbol"].as_str().ok_or("Símbolo ausente.")?;
                    if !V1_SYMBOLS.contains(&sym) {
                        return Err(format!("Símbolo v1 desconhecido: {sym}"));
                    }
                    let size = o["size"].as_f64().unwrap_or(80.0);
                    let ratio = core_pack
                        .assets
                        .iter()
                        .find(|a| a.id == sym)
                        .and_then(|a| a.rect)
                        .map(|r| (r[3] as f64) / (r[2].max(1) as f64))
                        .unwrap_or(1.0);
                    MapObject::Symbol {
                        id: oid,
                        layer_id: lid,
                        group_id: gid,
                        name: oname,
                        hidden,
                        locked,
                        pack_id: "core-atlas".into(),
                        asset_id: sym.into(),
                        x: o["x"].as_f64().unwrap_or(0.0),
                        y: o["y"].as_f64().unwrap_or(0.0),
                        width: size,
                        height: size * ratio,
                        rotation: o["rotation"].as_f64().unwrap_or(0.0),
                        flip_x: false,
                        flip_y: false,
                        opacity: 1.0,
                        tint: None,
                        tint_strength: 0.0,
                        blend_mode: "source-over".into(),
                        shadow: ShadowConfig::default(),
                        ground_blend: 0.38,
                        contact_shadow: 0.55,
                        base_feather: 0.25,
                        hue: 0.0,
                        saturation: 1.0,
                        brightness: 1.0,
                        contrast: 1.0,
                        harmonize: 0.45,
                    }
                }
                "text" => {
                    let style = o["style"].as_str().unwrap_or("city");
                    MapObject::Text {
                        id: oid,
                        layer_id: lid,
                        group_id: gid,
                        name: oname,
                        hidden,
                        locked,
                        text: o["text"].as_str().unwrap_or("Nome").into(),
                        x: o["x"].as_f64().unwrap_or(0.0),
                        y: o["y"].as_f64().unwrap_or(0.0),
                        font_family: "Georgia, serif".into(),
                        font_weight: if style == "region" { "500".into() } else { "400".into() },
                        italic: style == "sea",
                        size: o["size"].as_f64().unwrap_or(20.0),
                        color: o["color"].as_str().unwrap_or("#5b4933").into(),
                        outline_color: Some("rgba(227,211,174,0.65)".into()),
                        outline_width: 4.0,
                        shadow: ShadowConfig::default(),
                        letter_spacing: 0.0,
                        line_height: 1.2,
                        align: "center".into(),
                        rotation: o["rotation"].as_f64().unwrap_or(0.0),
                        curve_radius: 0.0,
                        banner_style: "none".into(),
                        path_points: None,
                    }
                }
                "path" => {
                    let style = o["style"].as_str().unwrap_or("road");
                    let pts: Vec<Point> = o["points"]
                        .as_array()
                        .ok_or("Caminho sem pontos.")?
                        .iter()
                        .map(|p| Point {
                            x: p["x"].as_f64().unwrap_or(0.0),
                            y: p["y"].as_f64().unwrap_or(0.0),
                            handle_in: None,
                            handle_out: None,
                        })
                        .collect();
                    MapObject::Path {
                        id: oid,
                        layer_id: lid,
                        group_id: gid,
                        name: oname,
                        hidden,
                        locked,
                        points: pts,
                        smooth: true,
                        preset: style.into(),
                        width: o["size"].as_f64().unwrap_or(4.0),
                        taper_start: 1.0,
                        taper_end: 1.0,
                        stroke_color: match style {
                            "river" => "#638f9a".into(),
                            "border" => "#a0644d".into(),
                            _ => "#897158".into(),
                        },
                        outline_color: None,
                        outline_width: 0.0,
                        dash: match style {
                            "road" => vec![8.0, 6.0],
                            "border" => vec![13.0, 7.0, 3.0, 7.0],
                            _ => Vec::new(),
                        },
                        opacity: 1.0,
                        road_texture: if style == "road" { Some("dirt_track".into()) } else { None },
                        road_blend: 0.68,
                        river_style: if style == "river" { Some("carved".into()) } else { None },
                        river_bank_width: 0.55,
                        delta_flare: true,
                    }
                }
                _ => return Err("Tipo de elemento v1 desconhecido.".into()),
            };
            doc.objects.push(converted);
        }
    }

    for (gid, gname) in group_meta {
        let lid = group_layers.get(&gid).cloned().unwrap_or_else(|| default_layer.clone());
        doc.groups.push(Group { id: gid, name: gname, layer_id: lid });
    }

    let islands: Vec<Vec<Point2>> = v1["islands"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|isl| {
            isl.as_array()
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .map(|p| Point2 {
                    x: p["x"].as_f64().unwrap_or(0.0),
                    y: p["y"].as_f64().unwrap_or(0.0),
                })
                .collect()
        })
        .collect();
    let strokes = v1["strokes"].as_array().cloned().unwrap_or_default();
    if !islands.is_empty() || !strokes.is_empty() {
        doc.legacy_terrain = Some(LegacyTerrainV1 { islands, strokes });
    }

    if let Some(r) = v1["reference"].as_object() {
        if let Some(data_url) = v1["referenceImage"].as_str() {
            let b64 = data_url
                .strip_prefix("data:image/png;base64,")
                .ok_or("referenceImage deve ser um data URL PNG.")?;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(b64.trim())
                .map_err(|_| "referenceImage base64 inválido.".to_string())?;
            let (new_asset_id, orig_w, orig_h) = store.save_asset("image/png", &bytes).map_err(|(_, e)| e)?;
            doc.reference = Some(MapReference {
                asset_id: new_asset_id,
                name: r.get("name").and_then(|x| x.as_str()).unwrap_or("Referência").into(),
                original_width: orig_w,
                original_height: orig_h,
                x: r.get("x").and_then(|x| x.as_f64()).unwrap_or(0.0),
                y: r.get("y").and_then(|x| x.as_f64()).unwrap_or(0.0),
                width: r.get("width").and_then(|x| x.as_f64()).unwrap_or(orig_w as f64),
                height: r.get("height").and_then(|x| x.as_f64()).unwrap_or(orig_h as f64),
                rotation: r.get("rotation").and_then(|x| x.as_f64()).unwrap_or(0.0),
                opacity: r.get("opacity").and_then(|x| x.as_f64()).unwrap_or(0.5),
                visible: r.get("visible").and_then(|x| x.as_bool()).unwrap_or(true),
                locked: r.get("locked").and_then(|x| x.as_bool()).unwrap_or(false),
                exported: r.get("exported").and_then(|x| x.as_bool()).unwrap_or(false),
            });
        }
    }

    validate_document(&doc)?;
    Ok(doc)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::uid;
    use serde_json::json;

    #[test]
    fn migrates_v1_atlas_json_and_rejects_broken_v1_without_orphans() {
        let dir = std::env::temp_dir().join(format!("carto-mig-{}", uid()));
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

        let bad = json!({
            "version": 1, "id": "x", "name": "Ruim", "width": 1600, "height": 1000,
            "islands": [], "strokes": [], "ocean": "teal", "frame": true, "grid": false,
            "objects": [{ "id": "s1", "type": "symbol", "symbol": "naoexiste", "x": 10, "y": 10, "size": 50, "rotation": 0, "hidden": false }]
        });
        assert!(convert_v1_to_v2(&bad, "bad-m1", &store).is_err());
        assert!(!dir.join("maps").join("bad-m1").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
