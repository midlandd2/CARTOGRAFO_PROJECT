# Modelo de Dados e Armazenamento: Cartógrafo 1.0

**Feature:** `001-cartografo-rust-web` | **Data:** 2026-12-07

---

## 1. Layout em Disco (`data/`)

```text
data/
├── users.json                               # Lista de UserProfile + hashes de senha/sessão
├── packs/                                   # Packs instalados/customizados fora do binário
│   └── <packId>/
│       ├── pack.json
│       └── <assets...>
├── assets/                                  # Imagens de referência e assets fixados por hash
│   └── <assetId>.<ext>
└── maps/
    └── <mapId>/
        ├── meta.json                        # MapMeta (dono, visibilidade, rev atual, tags, atualizadoEm)
        ├── document.json                    # MapDocument v2 atual
        ├── chunks/
        │   └── <layerId>/
        │       ├── <cx>_<cy>.mask.png       # Máscara alfa 512x512 (terra/piso)
        │       └── <cx>_<cy>.paint.png      # Pintura RGBA 512x512 (biomas/texturas)
        ├── blobs/
        │   └── <sha256>.png                 # Chunks imutáveis referenciados pelo histórico
        └── history/
            └── rev-<N>.json                 # Até 30 checkpoints (snapshot document + mapa de hashes de chunks)
```

**Regra de segurança de identificadores:** todo `mapId`, `layerId`, `packId` e `assetId` deve casar com `^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$` (`validate_safe_id`). Qualquer `..`, `/` ou `\` resulta em `400 Bad Request`.

---

## 2. Entidades Principais

### `UserProfile` (`users.json`)
- `id`: string segura (UUID ou slug gerado, imutável)
- `name`: string `1..=40` chars (trim)
- `color`: hex `#RRGGBB` (cor do cursor na colaboração)
- `isAdmin`: `bool` (`true` para o primeiro perfil criado no servidor)
- `passwordHash`: `Option<String>` (`sha256(salt + ":" + password)` quando definido ou com `--require-password`)
- `salt`: `Option<String>`
- `createdAt`: ISO-8601

### `MapMeta` (`maps/<mapId>/meta.json`)
- `id`: string segura (`1..=80`)
- `name`: string (`1..=80`)
- `mode`: `"atlas" | "battlemap"`
- `ownerId`: `UserProfile.id`
- `visibility`: `"private" | "shared" | "collab"`
- `revision`: `u64` (inicia em `1`, incrementa a cada operação/checkpoint persistido)
- `tags`: `Vec<String>` (até 16 tags, máx. 24 chars cada)
- `createdAt`, `updatedAt`: ISO-8601

### `MapDocument` (versão `2` — `maps/<mapId>/document.json`)
- `version`: `2` (constante)
- `id`: string segura
- `name`: string (`1..=80`)
- `mode`: `"atlas" | "battlemap"`
- `width`: `u32` (`512..=8192`)
- `height`: `u32` (`512..=8192`)
- `background`: `{ kind: "ocean" | "color" | "texture", preset?: "teal"|"parchment"|"blue"|"void", color?: "#RRGGBB", textureRef?: string }`
- `grid`: `{ type: "none" | "square" | "hex-pointy" | "hex-flat", cellPx: f64 (16..=512), offsetX: f64, offsetY: f64, color: "#RRGGBB", opacity: f64 (0..=1), snap: "off" | "full" | "half", scaleLabel?: string }`
- `frame`: `{ style: "none" | "parchment" | "ornate" | "minimal", showTitle: bool, compass: { visible: bool, style: string, x: f64, y: f64, size: f64 }, scaleBar: { visible: bool, x: f64, y: f64 } }`
- `atmosphere`: `{ weather: { k: "none"|"rain"|"snow"|"fog"|"storm"|"sand"|"leaves"|"ash"|"neon", i: f64 (0..=1) }, vision: { on: bool, dark: f64 (0..=1), wall: f64, range: f64 }, omniView: "2d" | "iso" }`
- `layers`: `Vec<Layer>` (`1..=50` camadas, ordenadas de baixo para cima)
- `groups`: `Vec<Group>` (`{ id, name, layerId }`, máximo `2000`; não aninhados; cada grupo pertence a exatamente 1 camada)
- `objects`: `Vec<MapObject>` (máximo `10000`)
- `walls`: `Vec<WallSegment>` (máximo `3000`; exportação OmniVTT alerta/limita em `1500`)
- `lights`: `Vec<LightSource>` (máximo `500`)
- `reference`: `Option<MapReference>`
- `legacyTerrain`: `Option<LegacyTerrainV1>` (transitório apenas na importação v1; removido após consolidação inicial dos chunks no navegador)

### `Layer`
- Campos comuns: `id`, `name` (`1..=80`), `kind` (`"terrain" | "objects" | "walls" | "lighting" | "reference"`), `visible: bool`, `locked: bool`, `opacity: f64 (0..=1)`, `blendMode: string`.
- Quando `kind == "terrain"`: `terrainConfig`: `{ checkpointRev: u64, coastStyle: "none"|"soft"|"ink"|"ripples"|"cliff", coastWidth: f64 (1..=40), coastColor: "#RRGGBB", rippleCount: u8 (1..=5) }`.
- Quando `kind == "lighting"`: `ambientLight`: `{ color: "#RRGGBB", darkness: f64 (0..=1) }`.

### `MapObject` (união discriminada por `type`)
Campos comuns: `id`, `layerId`, `groupId?`, `name?`, `hidden: bool`, `locked: bool`.
1. **`symbol`:** `packId`, `assetId`, `x`, `y`, `width` (`8..=2000`), `height` (`8..=2000`), `rotation` (`-360..=360`), `flipX: bool`, `flipY: bool`, `opacity` (`0..=1`), `tint?`, `tintStrength` (`0..=1`), `blendMode`, `shadow: { on, blur, offsetX, offsetY, color }`.
2. **`path`:** `points: Vec<{ x, y, handleIn?, handleOut? }>` (`1..=5000`), `smooth: bool`, `preset: "river"|"road"|"border"|"bridge"|"wall-art"|"custom"`, `width` (`1..=120`), `taperStart` (`0..=1`), `taperEnd` (`0..=1`), `strokeColor`, `outlineColor?`, `outlineWidth`, `dash: Vec<f64>`, `opacity`.
3. **`polygon`:** `points: Vec<{ x, y }>` (`3..=5000`), `smooth: bool`, `fillColor`, `fillPatternRef?`, `fillOpacity`, `strokeColor`, `strokeWidth`, `dash`, `innerGlow`.
4. **`text`:** `text` (`1..=500`), `x`, `y`, `fontFamily`, `fontWeight`, `italic: bool`, `size` (`8..=240`), `color`, `outlineColor?`, `outlineWidth`, `shadow`, `letterSpacing`, `lineHeight`, `align: "left"|"center"|"right"`, `rotation`, `curveRadius` (`-4000..=4000`, `0` = reto), `bannerStyle`.
5. **`pin`:** `x`, `y`, `icon`, `color`, `title` (`1..=80`), `notes` (`0..=2000`), `exportInPng: bool`.

### `WallSegment` (paridade 1:1 com `OmniVTT/src/map.rs`)
- `id`, `layerId`, `x1`, `y1`, `x2`, `y2` (em pixels do mapa Cartógrafo)
- `k`: `"wall" | "terrain" | "invisible" | "ethereal" | "door" | "secret" | "window"`
- `move`: `"normal" | "none"`
- `sight` / `light`: `"normal" | "limited" | "none"`
- `door`: `"none" | "door" | "secret"`
- `ds`: `"closed" | "open" | "locked"`
- `dir`: `"both" | "left" | "right"`
- `visual`: `{ style: "none" | "stone" | "wood" | "brick" | "iron" | "hedge" | "custom", widthPx: f64, color: "#RRGGBB", textureRef?: string }`

---

## 3. Regras de Migração `v1 → v2` (`.atlas.json` da 0.2.0)

| Origem v1 (`lib/map-types.ts`) | Destino v2 (`MapDocument`) |
| --- | --- |
| `version: 1` | `version: 2`, `mode: "atlas"`, `id` novo (ou preservado se livre, com clone seguro se colidir) |
| `ocean: "teal"\|"parchment"\|"blue"` | `background: { kind: "ocean", preset: ocean }` |
| `grid: true \| false` | `grid: { type: grid ? "square" : "none", cellPx: 80, offsetX: 0, offsetY: 0, ... }` |
| `frame: true \| false` | `frame: { style: frame ? "parchment" : "none", showTitle: frame, ... }` |
| `islands` + `strokes` + `coastStyle` + `coastWidth` | Camada `"terrain"` padrão + `legacyTerrain: { islands, strokes }` para rasterização na 1ª abertura |
| `layers` ausente | Camada `"objects"` padrão `{ id: "main", name: "Elementos", ... }` |
| `groups` | Cada grupo recebe `layerId` inferido pelos membros (ou `"main"`) |
| `objects` (`symbol`) | `packId: "core-atlas"`, `assetId: symbol`, `width: size`, `height: size * (rectH / rectW)` |
| `objects` (`text`, `path`) | Convertidos com defaults `smooth: true`, `fontFamily: "Georgia, serif"`, `taperStart: 1`, `taperEnd: 1` |
| `reference` + `referenceImage` (data URL base64) | Bytes PNG extraídos e salvos em `data/assets/<novoAssetId>.png` (máx. 8 MB, `<= 4096×4096`) |

**Retângulos exatos do atlas `core-atlas` (`atlas-expansion.png` de `0.2.0/lib/symbol-atlas.ts`):**
- `0`: `[19, 65, 301, 232]` (`ridge`) · `1`: `[327, 78, 302, 220]` (`volcano`) · `2`: `[634, 101, 299, 200]` (`greenhills`) · `3`: `[941, 67, 301, 235]` (`glacier`)
- `4`: `[12, 335, 303, 262]` (`oak`) · `5`: `[321, 330, 305, 274]` (`snowpine`) · `6`: `[628, 339, 308, 267]` (`mangrove`) · `7`: `[959, 323, 285, 279]` (`oasis`)
- `8`: `[20, 619, 298, 271]` (`fortress`) · `9`: `[322, 638, 323, 256]` (`harbor`) · `10`: `[647, 642, 298, 242]` (`temple`) · `11`: `[1004, 618, 204, 279]` (`watchtower`)
- `12`: `[27, 908, 280, 303]` (`whiteforest`) · `13`: `[338, 901, 269, 313]` (`burntforest`) · `14`: `[631, 897, 309, 329]` (`mountaincity`) · `15`: `[946, 926, 299, 282]` (`arenacity`)
