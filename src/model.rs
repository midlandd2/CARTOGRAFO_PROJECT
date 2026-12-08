use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub const MIN_DIM: u32 = 512;
pub const MAX_DIM: u32 = 8192;
pub const MAX_LAYERS: usize = 50;
pub const MAX_GROUPS: usize = 2000;
pub const MAX_OBJECTS: usize = 10000;
pub const MAX_WALLS: usize = 3000;
pub const MAX_LIGHTS: usize = 500;

pub fn validate_safe_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 80 {
        return Err("Identificador inválido (tamanho entre 1 e 80).".into());
    }
    let bytes = id.as_bytes();
    if !bytes[0].is_ascii_alphanumeric() {
        return Err("Identificador inválido.".into());
    }
    if !bytes
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || *b == b'_' || *b == b'-')
    {
        return Err("Identificador contém caracteres inválidos.".into());
    }
    Ok(())
}

pub fn uid() -> String {
    let bytes: [u8; 12] = rand::random();
    let mut s = String::with_capacity(24);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

pub fn now_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MapMode {
    Atlas,
    Battlemap,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MapVisibility {
    Private,
    Shared,
    Collab,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapMeta {
    pub id: String,
    pub name: String,
    pub mode: MapMode,
    pub owner_id: String,
    pub visibility: MapVisibility,
    pub revision: u64,
    #[serde(default)]
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapSummary {
    pub id: String,
    pub name: String,
    pub mode: MapMode,
    pub owner_id: String,
    pub visibility: MapVisibility,
    pub revision: u64,
    pub updated_at: String,
}

impl From<&MapMeta> for MapSummary {
    fn from(m: &MapMeta) -> Self {
        Self {
            id: m.id.clone(),
            name: m.name.clone(),
            mode: m.mode,
            owner_id: m.owner_id.clone(),
            visibility: m.visibility,
            revision: m.revision,
            updated_at: m.updated_at.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundConfig {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub texture_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GridConfig {
    #[serde(rename = "type")]
    pub kind: String,
    pub cell_px: f64,
    pub offset_x: f64,
    pub offset_y: f64,
    pub color: String,
    pub opacity: f64,
    pub snap: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompassConfig {
    pub visible: bool,
    pub style: String,
    pub x: f64,
    pub y: f64,
    pub size: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaleBarConfig {
    pub visible: bool,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameConfig {
    pub style: String,
    pub show_title: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    pub compass: CompassConfig,
    pub scale_bar: ScaleBarConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AtmosphereConfig {
    pub weather: Value,
    pub vision: Value,
    pub omni_view: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<Value>,
}

fn default_inner_bevel() -> f64 { 0.45 }
fn default_shore_glow() -> f64 { 0.55 }
fn default_land_tex() -> String { "parchment".into() }
fn default_ocean_tex() -> String { "ocean_classic".into() }
fn default_hillshade_strength() -> f64 { 0.32 }
fn default_hillshade_angle() -> f64 { 315.0 }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerrainLayerConfig {
    #[serde(default)]
    pub checkpoint_rev: u64,
    pub coast_style: String,
    pub coast_width: f64,
    pub coast_color: String,
    pub ripple_count: u8,
    #[serde(default = "default_inner_bevel")]
    pub inner_bevel: f64,
    #[serde(default = "default_shore_glow")]
    pub shore_glow: f64,
    #[serde(default)]
    pub hatch_strength: f64,
    #[serde(default)]
    pub rhumb_lines: bool,
    #[serde(default = "default_land_tex")]
    pub land_base_texture: String,
    #[serde(default = "default_ocean_tex")]
    pub ocean_texture: String,
    #[serde(default = "default_hillshade_strength")]
    pub hillshade_strength: f64,
    #[serde(default = "default_hillshade_angle")]
    pub hillshade_angle: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AmbientLightConfig {
    pub color: String,
    pub darkness: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layer {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub visible: bool,
    pub locked: bool,
    pub opacity: f64,
    pub blend_mode: String,
    #[serde(default)]
    pub y_sort: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clip_polygon_id: Option<String>,
    #[serde(default)]
    pub clip_invert: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub terrain_config: Option<TerrainLayerConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ambient_light: Option<AmbientLightConfig>,
}

impl Layer {
    pub fn terrain(id: &str, name: &str) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            kind: "terrain".into(),
            visible: true,
            locked: false,
            opacity: 1.0,
            blend_mode: "source-over".into(),
            y_sort: false,
            clip_polygon_id: None,
            clip_invert: false,
            terrain_config: Some(TerrainLayerConfig {
                checkpoint_rev: 0,
                coast_style: "watercolor".into(),
                coast_width: 2.6,
                coast_color: "#433422".into(),
                ripple_count: 3,
                inner_bevel: 0.45,
                shore_glow: 0.6,
                hatch_strength: 0.15,
                rhumb_lines: false,
                land_base_texture: "parchment".into(),
                ocean_texture: "ocean_classic".into(),
                hillshade_strength: 0.32,
                hillshade_angle: 315.0,
            }),
            ambient_light: None,
        }
    }

    pub fn objects(id: &str, name: &str) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            kind: "objects".into(),
            visible: true,
            locked: false,
            opacity: 1.0,
            blend_mode: "source-over".into(),
            y_sort: false,
            clip_polygon_id: None,
            clip_invert: false,
            terrain_config: None,
            ambient_light: None,
        }
    }

    pub fn walls(id: &str, name: &str) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            kind: "walls".into(),
            visible: true,
            locked: false,
            opacity: 1.0,
            blend_mode: "source-over".into(),
            y_sort: false,
            clip_polygon_id: None,
            clip_invert: false,
            terrain_config: None,
            ambient_light: None,
        }
    }

    pub fn lighting(id: &str, name: &str) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            kind: "lighting".into(),
            visible: true,
            locked: false,
            opacity: 1.0,
            blend_mode: "source-over".into(),
            y_sort: false,
            clip_polygon_id: None,
            clip_invert: false,
            terrain_config: None,
            ambient_light: Some(AmbientLightConfig {
                color: "#0b0e1e".into(),
                darkness: 0.35,
            }),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub id: String,
    pub name: String,
    pub layer_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub x: f64,
    pub y: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub handle_in: Option<Point2>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub handle_out: Option<Point2>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Point2 {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShadowConfig {
    pub on: bool,
    pub blur: f64,
    pub offset_x: f64,
    pub offset_y: f64,
    pub color: String,
}

impl Default for ShadowConfig {
    fn default() -> Self {
        Self {
            on: false,
            blur: 8.0,
            offset_x: 3.0,
            offset_y: 4.0,
            color: "rgba(0,0,0,0.45)".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum MapObject {
    #[serde(rename_all = "camelCase")]
    Symbol {
        id: String,
        layer_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        group_id: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        hidden: bool,
        locked: bool,
        pack_id: String,
        asset_id: String,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        rotation: f64,
        #[serde(default)]
        flip_x: bool,
        #[serde(default)]
        flip_y: bool,
        #[serde(default = "default_one")]
        opacity: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tint: Option<String>,
        #[serde(default)]
        tint_strength: f64,
        #[serde(default = "default_blend")]
        blend_mode: String,
        #[serde(default)]
        shadow: ShadowConfig,
        #[serde(default = "default_ground_blend")]
        ground_blend: f64,
        #[serde(default = "default_contact_shadow")]
        contact_shadow: f64,
        #[serde(default = "default_base_feather")]
        base_feather: f64,
        #[serde(default)]
        hue: f64,
        #[serde(default = "default_one")]
        saturation: f64,
        #[serde(default = "default_one")]
        brightness: f64,
        #[serde(default = "default_one")]
        contrast: f64,
        #[serde(default = "default_harmonize")]
        harmonize: f64,
    },
    #[serde(rename_all = "camelCase")]
    Path {
        id: String,
        layer_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        group_id: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        hidden: bool,
        locked: bool,
        points: Vec<Point>,
        #[serde(default = "default_true")]
        smooth: bool,
        preset: String,
        width: f64,
        #[serde(default = "default_one")]
        taper_start: f64,
        #[serde(default = "default_one")]
        taper_end: f64,
        stroke_color: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        outline_color: Option<String>,
        #[serde(default)]
        outline_width: f64,
        #[serde(default)]
        dash: Vec<f64>,
        #[serde(default = "default_one")]
        opacity: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        road_texture: Option<String>,
        #[serde(default = "default_road_blend")]
        road_blend: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        river_style: Option<String>,
        #[serde(default = "default_river_bank")]
        river_bank_width: f64,
        #[serde(default = "default_true")]
        delta_flare: bool,
    },
    #[serde(rename_all = "camelCase")]
    Polygon {
        id: String,
        layer_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        group_id: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        hidden: bool,
        locked: bool,
        points: Vec<Point2>,
        #[serde(default)]
        smooth: bool,
        fill_color: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        fill_pattern_ref: Option<String>,
        #[serde(default = "default_half")]
        fill_opacity: f64,
        stroke_color: String,
        #[serde(default = "default_two")]
        stroke_width: f64,
        #[serde(default)]
        dash: Vec<f64>,
        #[serde(default)]
        inner_glow: f64,
    },
    #[serde(rename_all = "camelCase")]
    Text {
        id: String,
        layer_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        group_id: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        hidden: bool,
        locked: bool,
        text: String,
        x: f64,
        y: f64,
        #[serde(default = "default_font")]
        font_family: String,
        #[serde(default = "default_weight")]
        font_weight: String,
        #[serde(default)]
        italic: bool,
        size: f64,
        color: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        outline_color: Option<String>,
        #[serde(default = "default_two")]
        outline_width: f64,
        #[serde(default)]
        shadow: ShadowConfig,
        #[serde(default)]
        letter_spacing: f64,
        #[serde(default = "default_line_height")]
        line_height: f64,
        #[serde(default = "default_align")]
        align: String,
        rotation: f64,
        #[serde(default)]
        curve_radius: f64,
        #[serde(default = "default_none")]
        banner_style: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        path_points: Option<Vec<Point2>>,
    },
    #[serde(rename_all = "camelCase")]
    Pin {
        id: String,
        layer_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        group_id: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        hidden: bool,
        locked: bool,
        x: f64,
        y: f64,
        icon: String,
        color: String,
        title: String,
        notes: String,
        export_in_png: bool,
    },
}

fn default_one() -> f64 { 1.0 }
fn default_half() -> f64 { 0.5 }
fn default_two() -> f64 { 2.0 }
fn default_ground_blend() -> f64 { 0.38 }
fn default_contact_shadow() -> f64 { 0.55 }
fn default_base_feather() -> f64 { 0.25 }
fn default_harmonize() -> f64 { 0.45 }
fn default_road_blend() -> f64 { 0.68 }
fn default_river_bank() -> f64 { 0.55 }
fn default_line_height() -> f64 { 1.2 }
fn default_true() -> bool { true }
fn default_blend() -> String { "source-over".into() }
fn default_font() -> String { "Georgia, serif".into() }
fn default_weight() -> String { "500".into() }
fn default_align() -> String { "center".into() }
fn default_none() -> String { "none".into() }

impl MapObject {
    pub fn id(&self) -> &str {
        match self {
            Self::Symbol { id, .. }
            | Self::Path { id, .. }
            | Self::Polygon { id, .. }
            | Self::Text { id, .. }
            | Self::Pin { id, .. } => id,
        }
    }
    pub fn layer_id(&self) -> &str {
        match self {
            Self::Symbol { layer_id, .. }
            | Self::Path { layer_id, .. }
            | Self::Polygon { layer_id, .. }
            | Self::Text { layer_id, .. }
            | Self::Pin { layer_id, .. } => layer_id,
        }
    }
    pub fn set_layer_id(&mut self, target: String) {
        match self {
            Self::Symbol { layer_id, .. }
            | Self::Path { layer_id, .. }
            | Self::Polygon { layer_id, .. }
            | Self::Text { layer_id, .. }
            | Self::Pin { layer_id, .. } => *layer_id = target,
        }
    }
    pub fn group_id(&self) -> Option<&str> {
        match self {
            Self::Symbol { group_id, .. }
            | Self::Path { group_id, .. }
            | Self::Polygon { group_id, .. }
            | Self::Text { group_id, .. }
            | Self::Pin { group_id, .. } => group_id.as_deref(),
        }
    }
    pub fn locked(&self) -> bool {
        match self {
            Self::Symbol { locked, .. }
            | Self::Path { locked, .. }
            | Self::Polygon { locked, .. }
            | Self::Text { locked, .. }
            | Self::Pin { locked, .. } => *locked,
        }
    }
    pub fn set_locked(&mut self, val: bool) {
        match self {
            Self::Symbol { locked, .. }
            | Self::Path { locked, .. }
            | Self::Polygon { locked, .. }
            | Self::Text { locked, .. }
            | Self::Pin { locked, .. } => *locked = val,
        }
    }
    pub fn pack_asset(&self) -> Option<(&str, &str)> {
        match self {
            Self::Symbol { pack_id, asset_id, .. } => Some((pack_id, asset_id)),
            _ => None,
        }
    }
    pub fn sample_symbol(id: &str, layer_id: &str, group_id: Option<&str>) -> Self {
        Self::Symbol {
            id: id.into(),
            layer_id: layer_id.into(),
            group_id: group_id.map(Into::into),
            name: None,
            hidden: false,
            locked: false,
            pack_id: "core-atlas".into(),
            asset_id: "mountain".into(),
            x: 100.0,
            y: 100.0,
            width: 96.0,
            height: 96.0,
            rotation: 0.0,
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
    pub fn sample_text(id: &str, layer_id: &str, text: &str, x: f64, y: f64) -> Self {
        Self::Text {
            id: id.into(),
            layer_id: layer_id.into(),
            group_id: None,
            name: None,
            hidden: false,
            locked: false,
            text: text.into(),
            x,
            y,
            font_family: "Georgia, serif".into(),
            font_weight: "500".into(),
            italic: false,
            size: 22.0,
            color: "#5b4933".into(),
            outline_color: Some("rgba(227,211,174,0.65)".into()),
            outline_width: 3.0,
            shadow: ShadowConfig::default(),
            letter_spacing: 0.0,
            line_height: 1.2,
            align: "center".into(),
            rotation: 0.0,
            curve_radius: 0.0,
            banner_style: "none".into(),
            path_points: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallVisual {
    pub style: String,
    pub width_px: f64,
    pub color: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub texture_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallSegment {
    pub id: String,
    pub layer_id: String,
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
    pub k: String,
    #[serde(rename = "move")]
    pub mv: String,
    pub sight: String,
    pub light: String,
    pub door: String,
    pub ds: String,
    pub dir: String,
    pub visual: WallVisual,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LightSource {
    pub id: String,
    pub layer_id: String,
    pub x: f64,
    pub y: f64,
    pub radius: f64,
    pub color: String,
    pub intensity: f64,
    pub falloff: f64,
    pub angle: f64,
    pub cone: f64,
    pub cast_shadows: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapReference {
    pub asset_id: String,
    pub name: String,
    pub original_width: u32,
    pub original_height: u32,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub rotation: f64,
    pub opacity: f64,
    pub visible: bool,
    pub locked: bool,
    pub exported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyTerrainV1 {
    pub islands: Vec<Vec<Point2>>,
    pub strokes: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapDocument {
    pub version: u32,
    pub id: String,
    pub name: String,
    pub mode: MapMode,
    pub width: u32,
    pub height: u32,
    pub background: BackgroundConfig,
    pub grid: GridConfig,
    pub frame: FrameConfig,
    pub atmosphere: AtmosphereConfig,
    pub layers: Vec<Layer>,
    #[serde(default)]
    pub groups: Vec<Group>,
    #[serde(default)]
    pub objects: Vec<MapObject>,
    #[serde(default)]
    pub walls: Vec<WallSegment>,
    #[serde(default)]
    pub lights: Vec<LightSource>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reference: Option<MapReference>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub legacy_terrain: Option<LegacyTerrainV1>,
}

pub fn validate_document(doc: &MapDocument) -> Result<(), String> {
    if doc.version != 2 {
        return Err("Versão do documento deve ser 2.".into());
    }
    validate_safe_id(&doc.id)?;
    let name = doc.name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err("Nome do mapa deve ter entre 1 e 80 caracteres.".into());
    }
    if !(MIN_DIM..=MAX_DIM).contains(&doc.width) || !(MIN_DIM..=MAX_DIM).contains(&doc.height) {
        return Err(format!("Dimensões do mapa devem ficar entre {MIN_DIM} e {MAX_DIM} px."));
    }
    if doc.layers.is_empty() || doc.layers.len() > MAX_LAYERS {
        return Err(format!("O mapa deve ter entre 1 e {MAX_LAYERS} camadas."));
    }
    if doc.groups.len() > MAX_GROUPS
        || doc.objects.len() > MAX_OBJECTS
        || doc.walls.len() > MAX_WALLS
        || doc.lights.len() > MAX_LIGHTS
    {
        return Err("Limite máximo de elementos excedido.".into());
    }

    let mut layer_kinds = HashMap::new();
    for l in &doc.layers {
        validate_safe_id(&l.id)?;
        if let Some(ref pid) = l.clip_polygon_id {
            validate_safe_id(pid)?;
        }
        if layer_kinds.insert(l.id.as_str(), l.kind.as_str()).is_some() {
            return Err("IDs de camadas duplicados.".into());
        }
    }

    let mut group_layers = HashMap::new();
    for g in &doc.groups {
        validate_safe_id(&g.id)?;
        if !layer_kinds.contains_key(g.layer_id.as_str()) {
            return Err("Grupo aponta para camada inexistente.".into());
        }
        if group_layers.insert(g.id.as_str(), g.layer_id.as_str()).is_some() {
            return Err("IDs de grupos duplicados.".into());
        }
    }

    let min_x = -(doc.width as f64) * 0.25;
    let max_x = (doc.width as f64) * 1.25;
    let min_y = -(doc.height as f64) * 0.25;
    let max_y = (doc.height as f64) * 1.25;
    let check_xy = |x: f64, y: f64| -> Result<(), String> {
        if !x.is_finite() || !y.is_finite() || x < min_x || x > max_x || y < min_y || y > max_y {
            return Err("Coordenadas fora dos limites do mapa ou inválidas.".into());
        }
        Ok(())
    };

    let mut obj_ids = HashSet::new();
    for o in &doc.objects {
        validate_safe_id(o.id())?;
        if !obj_ids.insert(o.id()) {
            return Err("IDs de objetos duplicados.".into());
        }
        match o {
            MapObject::Symbol { x, y, .. } | MapObject::Pin { x, y, .. } => {
                check_xy(*x, *y)?;
            }
            MapObject::Text { x, y, path_points, .. } => {
                check_xy(*x, *y)?;
                if let Some(pts) = path_points {
                    for p in pts { check_xy(p.x, p.y)?; }
                }
            }
            MapObject::Path { points, .. } => {
                for p in points { check_xy(p.x, p.y)?; }
            }
            MapObject::Polygon { points, .. } => {
                for p in points { check_xy(p.x, p.y)?; }
            }
        }
        if !layer_kinds.contains_key(o.layer_id()) {
            return Err("Objeto aponta para camada inexistente.".into());
        }
        if let Some(gid) = o.group_id() {
            match group_layers.get(gid) {
                None => return Err("Objeto aponta para grupo inexistente.".into()),
                Some(gl) if *gl != o.layer_id() => {
                    return Err("Um grupo não pode cruzar camadas diferentes.".into())
                }
                _ => {}
            }
        }
    }

    let mut wall_ids = HashSet::new();
    for w in &doc.walls {
        validate_safe_id(&w.id)?;
        check_xy(w.x1, w.y1)?;
        check_xy(w.x2, w.y2)?;
        if !wall_ids.insert(w.id.as_str()) {
            return Err("IDs de paredes duplicados.".into());
        }
        if !layer_kinds.contains_key(w.layer_id.as_str()) {
            return Err("Parede aponta para camada inexistente.".into());
        }
    }

    let mut light_ids = HashSet::new();
    for lt in &doc.lights {
        validate_safe_id(&lt.id)?;
        check_xy(lt.x, lt.y)?;
        if !light_ids.insert(lt.id.as_str()) {
            return Err("IDs de luzes duplicados.".into());
        }
        if !layer_kinds.contains_key(lt.layer_id.as_str()) {
            return Err("Luz aponta para camada inexistente.".into());
        }
    }

    if let Some(r) = &doc.reference {
        validate_safe_id(&r.asset_id)?;
    }

    Ok(())
}

pub fn create_blank(id: String, name: String, mode: MapMode, width: u32, height: u32) -> MapDocument {
    let w = width.clamp(MIN_DIM, MAX_DIM);
    let h = height.clamp(MIN_DIM, MAX_DIM);
    let (bg, grid, frame, layers) = match mode {
        MapMode::Atlas => (
            BackgroundConfig {
                kind: "ocean".into(),
                preset: Some("teal".into()),
                color: None,
                texture_ref: None,
            },
            GridConfig {
                kind: "none".into(),
                cell_px: 80.0,
                offset_x: 0.0,
                offset_y: 0.0,
                color: "#43452c".into(),
                opacity: 0.22,
                snap: "off".into(),
                scale_label: Some("50 km".into()),
            },
            FrameConfig {
                style: "ornate".into(),
                show_title: true,
                subtitle: None,
                compass: CompassConfig {
                    visible: true,
                    style: "classic".into(),
                    x: (w as f64) - 110.0,
                    y: (h as f64) - 110.0,
                    size: 72.0,
                },
                scale_bar: ScaleBarConfig {
                    visible: true,
                    x: 90.0,
                    y: (h as f64) - 65.0,
                },
            },
            vec![
                Layer::terrain("terrain", "Terreno"),
                {
                    let mut l = Layer::objects("main", "Elementos");
                    l.y_sort = true;
                    l
                },
            ],
        ),
        MapMode::Battlemap => (
            BackgroundConfig {
                kind: "color".into(),
                preset: Some("void".into()),
                color: Some("#1c1a24".into()),
                texture_ref: None,
            },
            GridConfig {
                kind: "square".into(),
                cell_px: 70.0,
                offset_x: 0.0,
                offset_y: 0.0,
                color: "#d4d8f0".into(),
                opacity: 0.24,
                snap: "full".into(),
                scale_label: Some("1,5 m".into()),
            },
            FrameConfig {
                style: "none".into(),
                show_title: false,
                subtitle: None,
                compass: CompassConfig {
                    visible: false,
                    style: "classic".into(),
                    x: 90.0,
                    y: 90.0,
                    size: 56.0,
                },
                scale_bar: ScaleBarConfig {
                    visible: false,
                    x: 90.0,
                    y: (h as f64) - 60.0,
                },
            },
            vec![
                Layer::terrain("terrain", "Piso e Terreno"),
                Layer::objects("main", "Mobília e Props"),
                Layer::walls("walls", "Paredes e Portas"),
                Layer::lighting("lighting", "Iluminação"),
            ],
        ),
    };

    MapDocument {
        version: 2,
        id,
        name,
        mode,
        width: w,
        height: h,
        background: bg,
        grid,
        frame,
        atmosphere: AtmosphereConfig {
            weather: serde_json::json!({ "k": "none", "i": 0.3 }),
            vision: serde_json::json!({ "on": mode == MapMode::Battlemap, "dark": 0.35, "wall": 1, "range": 12 }),
            omni_view: "2d".into(),
            style: if mode == MapMode::Atlas {
                Some(serde_json::json!({
                    "preset": "fantasy_classic",
                    "paperGrain": 0.28,
                    "vignette": 0.24,
                    "warmth": 0.14,
                    "saturation": 1.02,
                    "contrast": 1.04,
                    "clouds": 0.10
                }))
            } else {
                None
            },
        },
        layers,
        groups: Vec::new(),
        objects: Vec::new(),
        walls: Vec::new(),
        lights: Vec::new(),
        reference: None,
        legacy_terrain: None,
    }
}

pub fn create_eldara_example(id: String) -> MapDocument {
    let mut doc = create_blank(id, "Terras de Eldara".into(), MapMode::Atlas, 1600, 1000);
    doc.frame.subtitle = Some("Reinos da Costa de Prata".into());
    if let Some(tl) = doc.layers.iter_mut().find(|l| l.kind == "terrain") {
        if let Some(tc) = &mut tl.terrain_config {
            tc.coast_style = "watercolor".into();
            tc.coast_width = 2.8;
            tc.coast_color = "#433422".into();
            tc.ripple_count = 3;
            tc.inner_bevel = 0.45;
            tc.shore_glow = 0.6;
            tc.hatch_strength = 0.15;
            tc.land_base_texture = "parchment".into();
            tc.ocean_texture = "ocean_classic".into();
        }
    }
    let outline = [
        [0.30, 0.21], [0.37, 0.17], [0.43, 0.22], [0.47, 0.17], [0.56, 0.20], [0.63, 0.16],
        [0.68, 0.24], [0.74, 0.27], [0.78, 0.37], [0.71, 0.40], [0.70, 0.48], [0.78, 0.54],
        [0.83, 0.59], [0.77, 0.69], [0.67, 0.70], [0.63, 0.82], [0.54, 0.83], [0.50, 0.74],
        [0.43, 0.79], [0.36, 0.74], [0.30, 0.65], [0.23, 0.59], [0.25, 0.51], [0.20, 0.44],
        [0.27, 0.40], [0.25, 0.31],
    ];
    let island1: Vec<Point2> = outline
        .iter()
        .map(|[x, y]| Point2 { x: x * 1600.0, y: y * 1000.0 })
        .collect();
    let mk_pts = |arr: &[[f64; 2]]| -> Vec<Value> {
        arr.iter()
            .map(|[x, y]| serde_json::json!({"x": x * 1600.0, "y": y * 1000.0}))
            .collect()
    };
    let strokes = vec![
        serde_json::json!({ "id": uid(), "mode": "paint", "terrain": "grass", "size": 280.0, "opacity": 0.55, "softness": 0.7, "texture": 0.35, "points": mk_pts(&[[0.33,0.45],[0.41,0.48],[0.45,0.58],[0.40,0.66],[0.53,0.69]]) }),
        serde_json::json!({ "id": uid(), "mode": "paint", "terrain": "sand", "size": 300.0, "opacity": 0.65, "softness": 0.7, "texture": 0.35, "points": mk_pts(&[[0.64,0.40],[0.67,0.51],[0.74,0.60],[0.67,0.66]]) }),
        serde_json::json!({ "id": uid(), "mode": "paint", "terrain": "snow", "size": 190.0, "opacity": 0.90, "softness": 0.7, "texture": 0.35, "points": mk_pts(&[[0.34,0.25],[0.47,0.26],[0.57,0.23],[0.65,0.26]]) }),
    ];
    doc.legacy_terrain = Some(LegacyTerrainV1 {
        islands: vec![island1],
        strokes,
    });

    let river = MapObject::Path {
        id: uid(),
        layer_id: "main".into(),
        group_id: None,
        name: Some("Rio Prata".into()),
        hidden: false,
        locked: false,
        points: [[0.54, 0.41], [0.53, 0.45], [0.57, 0.51], [0.55, 0.57], [0.58, 0.64], [0.56, 0.72], [0.58, 0.82]]
            .iter()
            .map(|[x, y]| Point { x: x * 1600.0, y: y * 1000.0, handle_in: None, handle_out: None })
            .collect(),
        smooth: true,
        preset: "river".into(),
        width: 8.0,
        taper_start: 0.3,
        taper_end: 1.4,
        stroke_color: "#638f9a".into(),
        outline_color: Some("#4a6b74".into()),
        outline_width: 1.5,
        dash: Vec::new(),
        opacity: 1.0,
        road_texture: None,
        road_blend: 0.68,
        river_style: Some("carved".into()),
        river_bank_width: 0.55,
        delta_flare: true,
    };
    doc.objects.push(river);

    for (sym, x, y, size) in [
        ("snowmountain", 0.38, 0.30, 100.0),
        ("mountain", 0.49, 0.345, 104.0),
        ("forest", 0.35, 0.48, 84.0),
        ("oak", 0.43, 0.57, 86.0),
        ("castle", 0.50, 0.48, 102.0),
        ("village", 0.39, 0.70, 74.0),
        ("dune", 0.68, 0.52, 112.0),
        ("harbor", 0.66, 0.70, 86.0),
    ] {
        let mut s = MapObject::sample_symbol(&uid(), "main", None);
        if let MapObject::Symbol { asset_id, x: sx, y: sy, width, height, .. } = &mut s {
            *asset_id = sym.into();
            *sx = x * 1600.0;
            *sy = y * 1000.0;
            *width = size;
            *height = size;
        }
        doc.objects.push(s);
    }
    doc.objects.push(MapObject::sample_text(&uid(), "main", "Valdoria", 0.51 * 1600.0, 0.55 * 1000.0));
    doc.objects.push(MapObject::sample_text(&uid(), "main", "ESPINHA DO NORTE", 0.48 * 1600.0, 0.19 * 1000.0));
    doc
}

pub fn create_tavern_battlemap_example(id: String) -> MapDocument {
    let mut doc = create_blank(id, "Taverna do Javali".into(), MapMode::Battlemap, 2100, 1400);
    // Salão principal em madeira quente (4,3)..(22,15) quadrados = (280,210)..(1540,1050) px
    doc.objects.push(MapObject::Polygon {
        id: uid(),
        layer_id: "main".into(),
        group_id: None,
        name: Some("Piso do Salão".into()),
        hidden: false,
        locked: false,
        points: vec![
            Point2 { x: 280.0, y: 210.0 },
            Point2 { x: 1540.0, y: 210.0 },
            Point2 { x: 1540.0, y: 1050.0 },
            Point2 { x: 280.0, y: 1050.0 },
        ],
        smooth: false,
        fill_color: "#7a5332".into(),
        fill_pattern_ref: None,
        fill_opacity: 1.0,
        stroke_color: "#3b2412".into(),
        stroke_width: 3.0,
        dash: Vec::new(),
        inner_glow: 18.0,
    });

    let add_prop = |doc: &mut MapDocument, asset: &str, x: f64, y: f64, size: f64| {
        let mut s = MapObject::sample_symbol(&uid(), "main", None);
        if let MapObject::Symbol { pack_id, asset_id, x: sx, y: sy, width, height, shadow, .. } = &mut s {
            *pack_id = "core-battlemap".into();
            *asset_id = asset.into();
            *sx = x;
            *sy = y;
            *width = size;
            *height = size;
            shadow.on = true;
        }
        doc.objects.push(s);
    };
    add_prop(&mut doc, "rug", 910.0, 630.0, 220.0);
    add_prop(&mut doc, "table-round", 560.0, 490.0, 96.0);
    add_prop(&mut doc, "table-round", 1220.0, 490.0, 96.0);
    add_prop(&mut doc, "table-rect", 910.0, 840.0, 140.0);
    add_prop(&mut doc, "campfire", 420.0, 350.0, 72.0);
    add_prop(&mut doc, "barrel", 1430.0, 310.0, 52.0);
    add_prop(&mut doc, "barrel", 1480.0, 350.0, 52.0);

    let mk_wall = |x1: f64, y1: f64, x2: f64, y2: f64, k: &str, door: &str| WallSegment {
        id: uid(),
        layer_id: "walls".into(),
        x1,
        y1,
        x2,
        y2,
        k: k.into(),
        mv: if k == "ethereal" { "none".into() } else { "normal".into() },
        sight: if k == "window" || k == "invisible" { "none".into() } else { "normal".into() },
        light: if k == "window" || k == "invisible" { "none".into() } else { "normal".into() },
        door: door.into(),
        ds: "closed".into(),
        dir: "both".into(),
        visual: WallVisual {
            style: "stone".into(),
            width_px: 12.0,
            color: "#3d3946".into(),
            texture_ref: None,
        },
    };
    // Paredes externas + porta de entrada + janela + sala secreta dos fundos
    doc.walls.push(mk_wall(280.0, 210.0, 840.0, 210.0, "wall", "none"));
    doc.walls.push(mk_wall(840.0, 210.0, 980.0, 210.0, "window", "none"));
    doc.walls.push(mk_wall(980.0, 210.0, 1540.0, 210.0, "wall", "none"));
    doc.walls.push(mk_wall(1540.0, 210.0, 1540.0, 1050.0, "wall", "none"));
    doc.walls.push(mk_wall(1540.0, 1050.0, 980.0, 1050.0, "wall", "none"));
    doc.walls.push(mk_wall(980.0, 1050.0, 840.0, 1050.0, "door", "door"));
    doc.walls.push(mk_wall(840.0, 1050.0, 280.0, 1050.0, "wall", "none"));
    doc.walls.push(mk_wall(280.0, 1050.0, 280.0, 210.0, "wall", "none"));
    // Divisória com porta secreta
    doc.walls.push(mk_wall(1260.0, 210.0, 1260.0, 560.0, "wall", "none"));
    doc.walls.push(mk_wall(1260.0, 560.0, 1260.0, 630.0, "secret", "secret"));
    doc.walls.push(mk_wall(1260.0, 630.0, 1260.0, 1050.0, "wall", "none"));

    doc.lights.push(LightSource {
        id: uid(),
        layer_id: "lighting".into(),
        x: 420.0,
        y: 350.0,
        radius: 360.0,
        color: "#ffb454".into(),
        intensity: 0.85,
        falloff: 0.7,
        angle: 0.0,
        cone: 360.0,
        cast_shadows: true,
    });
    doc
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unsafe_ids_and_cross_layer_groups() {
        assert!(validate_safe_id("../etc/passwd").is_err());
        assert!(validate_safe_id("a/b").is_err());
        assert!(validate_safe_id("").is_err());
        assert!(validate_safe_id("layer-main_1").is_ok());

        let mut doc = create_blank("m1".into(), "Teste".into(), MapMode::Atlas, 1600, 1000);
        doc.groups.push(Group {
            id: "g1".into(),
            name: "Grupo".into(),
            layer_id: "main".into(),
        });
        doc.layers.push(Layer::objects("l2", "Topo"));
        doc.objects.push(MapObject::sample_symbol("o1", "l2", Some("g1")));
        assert!(validate_document(&doc).is_err());

        let mut doc2 = create_blank("m2".into(), "Limites".into(), MapMode::Atlas, 1600, 1000);
        doc2.objects.push(MapObject::sample_text("t_bad", "main", "Fora", 5000.0, 200.0));
        assert!(validate_document(&doc2).is_err());
    }

    #[test]
    fn tavern_battlemap_example_passes_validation() {
        let doc = create_tavern_battlemap_example("tavern-1".into());
        assert!(validate_document(&doc).is_ok());
        assert!(doc.walls.iter().any(|w| w.door == "secret"));
    }

    #[test]
    fn spline_text_hillshade_and_clip_mask_backwards_compatible() {
        let legacy_layer_json = serde_json::json!({
            "id": "terrain",
            "name": "Terreno",
            "kind": "terrain",
            "visible": true,
            "locked": false,
            "opacity": 1.0,
            "blendMode": "source-over",
            "terrainConfig": {
                "coastStyle": "watercolor",
                "coastWidth": 2.6,
                "coastColor": "#433422",
                "rippleCount": 3
            }
        });
        let layer: Layer = serde_json::from_value(legacy_layer_json).expect("legacy layer should deserialize");
        let tc = layer.terrain_config.unwrap();
        assert!((tc.hillshade_strength - 0.32).abs() < 1e-6);
        assert!((tc.hillshade_angle - 315.0).abs() < 1e-6);
        assert!(layer.clip_polygon_id.is_none());
        assert!(!layer.clip_invert);

        let mut doc = create_blank("m3".into(), "SplineTest".into(), MapMode::Atlas, 1600, 1000);
        doc.layers[1].clip_polygon_id = Some("reg_1".into());
        let mut txt = MapObject::sample_text("t_spline", "main", "Rio Prata", 500.0, 500.0);
        if let MapObject::Text { ref mut path_points, .. } = txt {
            *path_points = Some(vec![
                Point2 { x: 400.0, y: 480.0 },
                Point2 { x: 500.0, y: 520.0 },
                Point2 { x: 600.0, y: 490.0 },
            ]);
        }
        doc.objects.push(txt);
        assert!(validate_document(&doc).is_ok());

        if let MapObject::Text { ref mut path_points, .. } = doc.objects[0] {
            *path_points = Some(vec![Point2 { x: 5000.0, y: 500.0 }, Point2 { x: 600.0, y: 500.0 }]);
        }
        assert!(validate_document(&doc).is_err());
    }

    #[test]
    fn symbol_hsbc_and_path_realism_fields_backwards_compatible() {
        let legacy_sym = serde_json::json!({
            "type": "symbol",
            "id": "s1",
            "layerId": "main",
            "hidden": false,
            "locked": false,
            "packId": "core-atlas",
            "assetId": "mountain",
            "x": 200.0,
            "y": 300.0,
            "width": 96.0,
            "height": 96.0,
            "rotation": 0.0
        });
        let sym: MapObject = serde_json::from_value(legacy_sym).expect("legacy symbol should deserialize");
        match sym {
            MapObject::Symbol { hue, saturation, brightness, contrast, harmonize, .. } => {
                assert!((hue - 0.0).abs() < 1e-6);
                assert!((saturation - 1.0).abs() < 1e-6);
                assert!((brightness - 1.0).abs() < 1e-6);
                assert!((contrast - 1.0).abs() < 1e-6);
                assert!((harmonize - 0.45).abs() < 1e-6);
            }
            _ => panic!("expected symbol"),
        }

        let legacy_path = serde_json::json!({
            "type": "path",
            "id": "p1",
            "layerId": "main",
            "hidden": false,
            "locked": false,
            "points": [{ "x": 100.0, "y": 100.0 }, { "x": 300.0, "y": 200.0 }],
            "preset": "river",
            "width": 8.0,
            "strokeColor": "#568b99"
        });
        let pth: MapObject = serde_json::from_value(legacy_path).expect("legacy path should deserialize");
        match pth {
            MapObject::Path { road_texture, road_blend, river_style, river_bank_width, delta_flare, .. } => {
                assert!(road_texture.is_none());
                assert!((road_blend - 0.68).abs() < 1e-6);
                assert!(river_style.is_none());
                assert!((river_bank_width - 0.55).abs() < 1e-6);
                assert!(delta_flare);
            }
            _ => panic!("expected path"),
        }
    }
}
