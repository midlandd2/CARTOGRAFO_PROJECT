use crate::model::{
    validate_document, Group, Layer, LightSource, MapDocument, MapObject, WallSegment,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpEnvelope {
    pub op_id: String,
    pub base_rev: u64,
    pub kind: String,
    pub payload: Value,
}

impl OpEnvelope {
    pub fn new(op_id: &str, base_rev: u64, kind: &str, payload: Value) -> Self {
        Self {
            op_id: op_id.into(),
            base_rev,
            kind: kind.into(),
            payload,
        }
    }

    pub fn patch(op_id: &str, base_rev: u64, id: &str, before: Value, after: Value) -> Self {
        Self::new(op_id, base_rev, "obj.patch", json!({ "id": id, "before": before, "after": after }))
    }

    pub fn layer_delete(op_id: &str, base_rev: u64, id: &str) -> Self {
        Self::new(op_id, base_rev, "layer.delete", json!({ "id": id }))
    }
}

#[derive(Debug, Default, Clone)]
pub struct FieldAuthorship {
    pub fields: HashMap<(String, String), (String, u64)>,
}

#[derive(Debug, Clone)]
pub struct OpOutcome {
    pub applied_payload: Value,
    pub inverse_op: Option<(String, Value)>,
    pub partial_conflict_notice: Option<String>,
}

fn layer_locked(doc: &MapDocument, layer_id: &str) -> bool {
    doc.layers
        .iter()
        .find(|l| l.id == layer_id)
        .map(|l| l.locked)
        .unwrap_or(false)
}

pub fn apply_op(
    doc: &mut MapDocument,
    auth: &mut FieldAuthorship,
    user_id: &str,
    rev: u64,
    op: &OpEnvelope,
) -> Result<OpOutcome, String> {
    let mut candidate = doc.clone();
    let mut notice: Option<String> = None;
    let inverse: Option<(String, Value)>;
    let applied_payload = op.payload.clone();

    match op.kind.as_str() {
        "obj.add" => {
            let obj: MapObject = serde_json::from_value(op.payload["object"].clone())
                .map_err(|e| format!("Objeto inválido: {e}"))?;
            if layer_locked(&candidate, obj.layer_id()) {
                return Err("Camada bloqueada.".into());
            }
            let id = obj.id().to_string();
            candidate.objects.push(obj);
            inverse = Some(("obj.delete".into(), json!({ "id": id })));
        }
        "obj.batchAdd" => {
            let objs: Vec<MapObject> = serde_json::from_value(op.payload["objects"].clone())
                .map_err(|e| format!("Lote de objetos inválido: {e}"))?;
            let mut ids = Vec::with_capacity(objs.len());
            for obj in objs {
                if layer_locked(&candidate, obj.layer_id()) {
                    return Err("Camada bloqueada.".into());
                }
                ids.push(obj.id().to_string());
                candidate.objects.push(obj);
            }
            inverse = Some(("obj.batchDelete".into(), json!({ "ids": ids })));
        }
        "obj.batchDelete" => {
            let ids: Vec<String> = serde_json::from_value(op.payload["ids"].clone())
                .map_err(|_| "Lista de IDs inválida.".to_string())?;
            let id_set: std::collections::HashSet<&str> = ids.iter().map(String::as_str).collect();
            let mut removed = Vec::new();
            let mut kept = Vec::with_capacity(candidate.objects.len());
            let old_objs = std::mem::take(&mut candidate.objects);
            for obj in old_objs {
                if id_set.contains(obj.id()) {
                    if obj.locked() || layer_locked(&candidate, obj.layer_id()) {
                        return Err("Objeto ou camada bloqueada.".into());
                    }
                    removed.push(obj);
                } else {
                    kept.push(obj);
                }
            }
            candidate.objects = kept;
            inverse = Some(("obj.batchAdd".into(), json!({ "objects": removed })));
        }
        "obj.delete" => {
            let id = op.payload["id"].as_str().ok_or("ID do objeto ausente.")?;
            let pos = candidate
                .objects
                .iter()
                .position(|o| o.id() == id)
                .ok_or("Objeto não encontrado.")?;
            let target = &candidate.objects[pos];
            if target.locked() || layer_locked(&candidate, target.layer_id()) {
                return Err("Objeto ou camada bloqueada.".into());
            }
            let removed = candidate.objects.remove(pos);
            inverse = Some(("obj.add".into(), json!({ "object": removed })));
        }
        "obj.patch" => {
            let id = op.payload["id"].as_str().ok_or("ID do objeto ausente.")?;
            let is_undo = op.payload["isUndo"].as_bool().unwrap_or(false);
            let after_map = op.payload["after"]
                .as_object()
                .ok_or("Campos 'after' inválidos.")?;
            let before_map = op.payload["before"]
                .as_object()
                .cloned()
                .unwrap_or_default();

            let pos = candidate
                .objects
                .iter()
                .position(|o| o.id() == id)
                .ok_or("Objeto não encontrado.")?;
            let cur_obj = &candidate.objects[pos];
            let unlocking = after_map.get("locked").and_then(|v| v.as_bool()) == Some(false) && after_map.len() == 1;
            if !unlocking && (cur_obj.locked() || layer_locked(&candidate, cur_obj.layer_id())) {
                return Err("Objeto ou camada bloqueada.".into());
            }

            let mut obj_val = serde_json::to_value(cur_obj).map_err(|e| e.to_string())?;
            let obj_map = obj_val.as_object_mut().ok_or("Estrutura de objeto inválida.")?;
            let mut skipped_fields = Vec::new();
            let mut real_before = Map::new();
            let mut real_after = Map::new();

            for (k, new_v) in after_map {
                if k == "id" || k == "type" {
                    continue;
                }
                if is_undo {
                    if let Some((last_user, _last_rev)) = auth.fields.get(&(id.to_string(), k.clone())) {
                        if last_user != user_id {
                            skipped_fields.push(k.clone());
                            continue;
                        }
                    }
                }
                let prev_v = obj_map.get(k).cloned().or_else(|| before_map.get(k).cloned()).unwrap_or(Value::Null);
                real_before.insert(k.clone(), prev_v);
                real_after.insert(k.clone(), new_v.clone());
                if new_v.is_null() {
                    obj_map.remove(k);
                } else {
                    obj_map.insert(k.clone(), new_v.clone());
                }
                auth.fields.insert((id.to_string(), k.clone()), (user_id.to_string(), rev));
            }

            if !skipped_fields.is_empty() {
                notice = Some(format!(
                    "Alteração de outro usuário preservada em: {}.",
                    skipped_fields.join(", ")
                ));
            }
            let updated: MapObject = serde_json::from_value(obj_val).map_err(|e| format!("Patch inválido: {e}"))?;
            candidate.objects[pos] = updated;
            inverse = if real_after.is_empty() {
                None
            } else {
                Some((
                    "obj.patch".into(),
                    json!({ "id": id, "before": Value::Object(real_after), "after": Value::Object(real_before), "isUndo": true }),
                ))
            };
        }
        "obj.reorder" => {
            let ids: Vec<String> = if let Ok(list) = serde_json::from_value::<Vec<String>>(op.payload["ids"].clone()) {
                list
            } else if let Some(single) = op.payload["id"].as_str() {
                vec![single.to_string()]
            } else {
                return Err("Lista de IDs inválida.".into());
            };
            let prev_order: Vec<String> = candidate.objects.iter().map(|o| o.id().to_string()).collect();
            let selected: std::collections::HashSet<&str> = ids.iter().map(|s| s.as_str()).collect();

            match op.payload["direction"].as_str() {
                Some("front") => {
                    let mut rest = Vec::with_capacity(candidate.objects.len());
                    let mut moved = Vec::new();
                    for o in candidate.objects.drain(..) {
                        if selected.contains(o.id()) { moved.push(o); } else { rest.push(o); }
                    }
                    candidate.objects = rest;
                    candidate.objects.extend(moved);
                }
                Some("back") => {
                    let mut moved = Vec::new();
                    let mut rest = Vec::with_capacity(candidate.objects.len());
                    for o in candidate.objects.drain(..) {
                        if selected.contains(o.id()) { moved.push(o); } else { rest.push(o); }
                    }
                    candidate.objects = moved;
                    candidate.objects.extend(rest);
                }
                dir_str => {
                    let dir = match dir_str {
                        Some("forward") => 1,
                        Some("backward") => -1,
                        _ => op.payload["direction"].as_i64().unwrap_or(0),
                    };
                    if dir != 1 && dir != -1 {
                        return Err("Direção deve ser 1, -1, front, back, forward ou backward.".into());
                    }
                    let indices: Vec<usize> = if dir > 0 {
                        (0..candidate.objects.len()).rev().collect()
                    } else {
                        (0..candidate.objects.len()).collect()
                    };
                    for i in indices {
                        if !selected.contains(candidate.objects[i].id()) {
                            continue;
                        }
                        let mut j: isize = (i as isize) + (dir as isize);
                        while j >= 0
                            && (j as usize) < candidate.objects.len()
                            && candidate.objects[j as usize].layer_id() != candidate.objects[i].layer_id()
                        {
                            j += dir as isize;
                        }
                        if j >= 0
                            && (j as usize) < candidate.objects.len()
                            && !selected.contains(candidate.objects[j as usize].id())
                        {
                            candidate.objects.swap(i, j as usize);
                        }
                    }
                }
            }
            let new_order: Vec<String> = candidate.objects.iter().map(|o| o.id().to_string()).collect();
            inverse = Some(("obj.setOrder".into(), json!({ "order": prev_order, "after": new_order })));
        }
        "obj.setOrder" => {
            let order: Vec<String> = serde_json::from_value(op.payload["order"].clone())
                .map_err(|_| "Ordem inválida.".to_string())?;
            let prev_order: Vec<String> = candidate.objects.iter().map(|o| o.id().to_string()).collect();
            let mut by_id: HashMap<String, MapObject> = candidate
                .objects
                .drain(..)
                .map(|o| (o.id().to_string(), o))
                .collect();
            for id in order {
                if let Some(o) = by_id.remove(&id) {
                    candidate.objects.push(o);
                }
            }
            for (_, o) in by_id {
                candidate.objects.push(o);
            }
            inverse = Some(("obj.setOrder".into(), json!({ "order": prev_order })));
        }
        "layer.add" => {
            let layer: Layer = serde_json::from_value(op.payload["layer"].clone())
                .map_err(|e| format!("Camada inválida: {e}"))?;
            let lid = layer.id.clone();
            candidate.layers.push(layer);
            inverse = Some(("layer.delete".into(), json!({ "id": lid })));
        }
        "layer.patch" => {
            let id = op.payload["id"].as_str().ok_or("ID da camada ausente.")?;
            let pos = candidate
                .layers
                .iter()
                .position(|l| l.id == id)
                .ok_or("Camada não encontrada.")?;
            let prev = candidate.layers[pos].clone();
            let mut val = serde_json::to_value(&prev).map_err(|e| e.to_string())?;
            if let (Some(map), Some(patch)) = (val.as_object_mut(), op.payload["patch"].as_object()) {
                for (k, v) in patch {
                    if k != "id" && k != "kind" {
                        map.insert(k.clone(), v.clone());
                    }
                }
            }
            candidate.layers[pos] = serde_json::from_value(val).map_err(|e| e.to_string())?;
            inverse = Some(("layer.patch".into(), json!({ "id": id, "patch": prev })));
        }
        "layer.delete" => {
            let id = op.payload["id"].as_str().ok_or("ID da camada ausente.")?;
            if candidate.layers.len() < 2 {
                return Err("Mantenha pelo menos uma camada no mapa.".into());
            }
            let pos = candidate
                .layers
                .iter()
                .position(|l| l.id == id)
                .ok_or("Camada não encontrada.")?;
            let removed = candidate.layers.remove(pos);
            let same_kind = candidate.layers.iter().find(|l| l.kind == removed.kind).map(|l| l.id.clone());
            if removed.kind == "objects" && same_kind.is_none() {
                return Err("Mantenha pelo menos uma camada de elementos.".into());
            }
            let fallback_id = same_kind
                .or_else(|| candidate.layers.first().map(|l| l.id.clone()))
                .unwrap();
            for o in &mut candidate.objects {
                if o.layer_id() == id {
                    o.set_layer_id(fallback_id.clone());
                }
            }
            for g in &mut candidate.groups {
                if g.layer_id == id {
                    g.layer_id = fallback_id.clone();
                }
            }
            inverse = Some(("layer.add".into(), json!({ "layer": removed })));
        }
        "layer.reorder" => {
            let order: Vec<String> = serde_json::from_value(op.payload["order"].clone())
                .map_err(|_| "Ordem de camadas inválida.".to_string())?;
            let prev: Vec<String> = candidate.layers.iter().map(|l| l.id.clone()).collect();
            let mut by_id: HashMap<String, Layer> = candidate
                .layers
                .drain(..)
                .map(|l| (l.id.clone(), l))
                .collect();
            for id in order {
                if let Some(l) = by_id.remove(&id) {
                    candidate.layers.push(l);
                }
            }
            for (_, l) in by_id {
                candidate.layers.push(l);
            }
            inverse = Some(("layer.reorder".into(), json!({ "order": prev })));
        }
        "group.add" => {
            let g: Group = serde_json::from_value(op.payload["group"].clone())
                .map_err(|e| format!("Grupo inválido: {e}"))?;
            let gid = g.id.clone();
            let members: Vec<String> = serde_json::from_value(op.payload["memberIds"].clone()).unwrap_or_default();
            candidate.groups.push(g);
            for o in &mut candidate.objects {
                if members.iter().any(|m| m == o.id()) {
                    let mut v = serde_json::to_value(&*o).map_err(|e| e.to_string())?;
                    v.as_object_mut().unwrap().insert("groupId".into(), json!(gid));
                    *o = serde_json::from_value(v).map_err(|e| e.to_string())?;
                }
            }
            inverse = Some(("group.delete".into(), json!({ "id": gid })));
        }
        "group.patch" => {
            let id = op.payload["id"].as_str().ok_or("ID do grupo ausente.")?;
            let g = candidate.groups.iter_mut().find(|g| g.id == id).ok_or("Grupo não encontrado.")?;
            let old_name = g.name.clone();
            if let Some(n) = op.payload["name"].as_str() {
                g.name = n.trim().chars().take(80).collect();
            }
            inverse = Some(("group.patch".into(), json!({ "id": id, "name": old_name })));
        }
        "group.delete" => {
            let id = op.payload["id"].as_str().ok_or("ID do grupo ausente.")?;
            let pos = candidate.groups.iter().position(|g| g.id == id).ok_or("Grupo não encontrado.")?;
            let removed = candidate.groups.remove(pos);
            let mut members = Vec::new();
            for o in &mut candidate.objects {
                if o.group_id() == Some(id) {
                    members.push(o.id().to_string());
                    let mut v = serde_json::to_value(&*o).map_err(|e| e.to_string())?;
                    v.as_object_mut().unwrap().remove("groupId");
                    *o = serde_json::from_value(v).map_err(|e| e.to_string())?;
                }
            }
            inverse = Some(("group.add".into(), json!({ "group": removed, "memberIds": members })));
        }
        "wall.add" => {
            let w: WallSegment = serde_json::from_value(op.payload["wall"].clone())
                .map_err(|e| format!("Parede inválida: {e}"))?;
            let wid = w.id.clone();
            candidate.walls.push(w);
            inverse = Some(("wall.delete".into(), json!({ "id": wid })));
        }
        "wall.patch" => {
            let id = op.payload["id"].as_str().ok_or("ID da parede ausente.")?;
            let pos = candidate.walls.iter().position(|w| w.id == id).ok_or("Parede não encontrada.")?;
            let prev = candidate.walls[pos].clone();
            let mut val = serde_json::to_value(&prev).map_err(|e| e.to_string())?;
            if let (Some(map), Some(patch)) = (val.as_object_mut(), op.payload["patch"].as_object()) {
                for (k, v) in patch {
                    if k != "id" {
                        map.insert(k.clone(), v.clone());
                    }
                }
            }
            candidate.walls[pos] = serde_json::from_value(val).map_err(|e| e.to_string())?;
            inverse = Some(("wall.patch".into(), json!({ "id": id, "patch": prev })));
        }
        "wall.delete" => {
            let id = op.payload["id"].as_str().ok_or("ID da parede ausente.")?;
            let pos = candidate.walls.iter().position(|w| w.id == id).ok_or("Parede não encontrada.")?;
            let removed = candidate.walls.remove(pos);
            inverse = Some(("wall.add".into(), json!({ "wall": removed })));
        }
        "light.add" => {
            let lt: LightSource = serde_json::from_value(op.payload["light"].clone())
                .map_err(|e| format!("Luz inválida: {e}"))?;
            let lid = lt.id.clone();
            candidate.lights.push(lt);
            inverse = Some(("light.delete".into(), json!({ "id": lid })));
        }
        "light.patch" => {
            let id = op.payload["id"].as_str().ok_or("ID da luz ausente.")?;
            let pos = candidate.lights.iter().position(|l| l.id == id).ok_or("Luz não encontrada.")?;
            let prev = candidate.lights[pos].clone();
            let mut val = serde_json::to_value(&prev).map_err(|e| e.to_string())?;
            if let (Some(map), Some(patch)) = (val.as_object_mut(), op.payload["patch"].as_object()) {
                for (k, v) in patch {
                    if k != "id" {
                        map.insert(k.clone(), v.clone());
                    }
                }
            }
            candidate.lights[pos] = serde_json::from_value(val).map_err(|e| e.to_string())?;
            inverse = Some(("light.patch".into(), json!({ "id": id, "patch": prev })));
        }
        "light.delete" => {
            let id = op.payload["id"].as_str().ok_or("ID da luz ausente.")?;
            let pos = candidate.lights.iter().position(|l| l.id == id).ok_or("Luz não encontrada.")?;
            let removed = candidate.lights.remove(pos);
            inverse = Some(("light.add".into(), json!({ "light": removed })));
        }
        "doc.meta" => {
            let prev = json!({
                "name": candidate.name,
                "background": candidate.background,
                "grid": candidate.grid,
                "frame": candidate.frame,
                "atmosphere": candidate.atmosphere,
                "reference": candidate.reference
            });
            if let Some(n) = op.payload["name"].as_str() {
                candidate.name = n.trim().chars().take(80).collect();
            }
            if op.payload["background"].is_object() {
                candidate.background = serde_json::from_value(op.payload["background"].clone()).map_err(|e| e.to_string())?;
            }
            if op.payload["grid"].is_object() {
                candidate.grid = serde_json::from_value(op.payload["grid"].clone()).map_err(|e| e.to_string())?;
            }
            if op.payload["frame"].is_object() {
                candidate.frame = serde_json::from_value(op.payload["frame"].clone()).map_err(|e| e.to_string())?;
            }
            if op.payload["atmosphere"].is_object() {
                candidate.atmosphere = serde_json::from_value(op.payload["atmosphere"].clone()).map_err(|e| e.to_string())?;
            }
            if !op.payload["reference"].is_null() {
                if op.payload["reference"].as_str() == Some("remove") {
                    candidate.reference = None;
                } else {
                    candidate.reference = serde_json::from_value(op.payload["reference"].clone()).map_err(|e| e.to_string())?;
                }
            }
            inverse = Some(("doc.meta".into(), prev));
        }
        "terrain.clearLegacy" => {
            candidate.legacy_terrain = None;
            inverse = None;
        }
        other => return Err(format!("Operação desconhecida: {other}")),
    }

    validate_document(&candidate)?;
    *doc = candidate;

    Ok(OpOutcome {
        applied_payload,
        inverse_op: inverse,
        partial_conflict_notice: notice,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{create_blank, MapMode};

    #[test]
    fn per_field_undo_preserves_other_users_later_edits_and_rejects_locked_targets() {
        let mut doc = create_blank("m1".into(), "Mundo".into(), MapMode::Atlas, 1600, 1000);
        doc.objects.push(MapObject::sample_text("t1", "main", "Norte", 100.0, 100.0));
        let mut auth = FieldAuthorship::default();
        // Test obj.batchAdd + inverse obj.batchDelete
        let batch = OpEnvelope::new(
            "batch-1",
            1,
            "obj.batchAdd",
            json!({
                "objects": [
                    MapObject::sample_text("b1", "main", "Ilha A", 200.0, 200.0),
                    MapObject::sample_text("b2", "main", "Ilha B", 300.0, 300.0)
                ]
            }),
        );
        let batch_out = apply_op(&mut doc, &mut auth, "alice", 2, &batch).unwrap();
        assert_eq!(doc.objects.len(), 3);
        let (binv_k, binv_p) = batch_out.inverse_op.unwrap();
        assert_eq!(binv_k, "obj.batchDelete");
        apply_op(&mut doc, &mut auth, "alice", 3, &OpEnvelope::new("batch-undo", 2, &binv_k, binv_p)).unwrap();
        assert_eq!(doc.objects.len(), 1);
        auth = FieldAuthorship::default();

        let patch_alice = OpEnvelope::patch(
            "op1",
            1,
            "t1",
            json!({ "x": 100.0, "text": "Norte" }),
            json!({ "x": 300.0, "text": "Sul" }),
        );
        let out_alice = apply_op(&mut doc, &mut auth, "alice", 2, &patch_alice).unwrap();

        let patch_bob = OpEnvelope::patch(
            "op2",
            2,
            "t1",
            json!({ "text": "Sul" }),
            json!({ "text": "Leste" }),
        );
        apply_op(&mut doc, &mut auth, "bob", 3, &patch_bob).unwrap();

        let (inv_kind, inv_payload) = out_alice.inverse_op.unwrap();
        let undo_out = apply_op(
            &mut doc,
            &mut auth,
            "alice",
            4,
            &OpEnvelope::new("op3", 3, &inv_kind, inv_payload),
        )
        .unwrap();

        let MapObject::Text { x, text, .. } = &doc.objects[0] else { panic!("expected text") };
        assert_eq!(*x, 100.0);
        assert_eq!(text, "Leste");
        assert!(undo_out.partial_conflict_notice.is_some());

        doc.objects[0].set_locked(true);
        let blocked = OpEnvelope::patch("op4", 4, "t1", json!({ "x": 100.0 }), json!({ "x": 150.0 }));
        assert!(apply_op(&mut doc, &mut auth, "alice", 5, &blocked).is_err());
        assert!(apply_op(&mut doc, &mut auth, "alice", 5, &OpEnvelope::layer_delete("op5", 4, "main")).is_err());
    }

    #[test]
    fn obj_reorder_supports_string_and_numeric_directions() {
        let mut doc = create_blank("m2".into(), "Reorder".into(), MapMode::Atlas, 1600, 1000);
        doc.objects.push(MapObject::sample_symbol("s1", "main", None));
        doc.objects.push(MapObject::sample_symbol("s2", "main", None));
        doc.objects.push(MapObject::sample_symbol("s3", "main", None));
        let mut auth = FieldAuthorship::default();

        let front = OpEnvelope::new("r1", 1, "obj.reorder", json!({ "id": "s1", "direction": "front" }));
        let out_front = apply_op(&mut doc, &mut auth, "alice", 2, &front).unwrap();
        let ids: Vec<&str> = doc.objects.iter().map(|o| o.id()).collect();
        assert_eq!(ids, vec!["s2", "s3", "s1"]);

        let (inv_k, inv_p) = out_front.inverse_op.unwrap();
        apply_op(&mut doc, &mut auth, "alice", 3, &OpEnvelope::new("r1u", 2, &inv_k, inv_p)).unwrap();
        let ids_restored: Vec<&str> = doc.objects.iter().map(|o| o.id()).collect();
        assert_eq!(ids_restored, vec!["s1", "s2", "s3"]);

        let back = OpEnvelope::new("r2", 3, "obj.reorder", json!({ "ids": ["s3"], "direction": "back" }));
        apply_op(&mut doc, &mut auth, "alice", 4, &back).unwrap();
        let ids_back: Vec<&str> = doc.objects.iter().map(|o| o.id()).collect();
        assert_eq!(ids_back, vec!["s3", "s1", "s2"]);

        let fwd = OpEnvelope::new("r3", 4, "obj.reorder", json!({ "id": "s3", "direction": "forward" }));
        apply_op(&mut doc, &mut auth, "alice", 5, &fwd).unwrap();
        let ids_fwd: Vec<&str> = doc.objects.iter().map(|o| o.id()).collect();
        assert_eq!(ids_fwd, vec!["s1", "s3", "s2"]);
    }
}
