# Contrato de Integração — Cartógrafo 1.0 ↔ OmniVTT 3.0

**Versão do formato:** `.omniscene` v1 (`format: "omniscene"`, `version: 1`)  
**Data:** 2026-12-07  
**Repositório de referência (somente leitura):** `https://github.com/EmanuelF3lipe/OmniVTT.git`  
**Idioma:** Português do Brasil (pt-BR)

---

## 1. Resumo Executivo

Este documento define o contrato técnico completo entre o **Cartógrafo 1.0** (criador de mapas de Atlas e Battlemaps em Rust + Web) e o **OmniVTT 3.0** (mesa virtual em Rust + Web). O repositório do OmniVTT **não** é alterado pelo Cartógrafo: toda a integração acontece por meio de um formato portátil único (`.omniscene`) e de **três adições enxutas** no OmniVTT.

Os **3 modos de integração** cobertos por este contrato são:

1. **Importação de arquivo portátil `.omniscene`** — o mestre exporta o arquivo no Cartógrafo e importa na aba **CENAS** do OmniVTT (funciona 100% offline, inclusive via pendrive ou envio de arquivo).
2. **Envio direto em 1 clique pela rede (LAN / Radmin VPN)** — no navegador do Cartógrafo, o usuário clica em *Enviar para OmniVTT*; o backend Rust do Cartógrafo encaminha via proxy server-side (`POST ./api/omnivtt/push`) para `POST /api/import/omniscene` no OmniVTT, eliminando qualquer configuração ou bloqueio de CORS no navegador.
3. **Modo Embutido (`iframe`) dentro do OmniVTT *(opcional)*** — o OmniVTT abre o Cartógrafo em uma janela ou aba interna com `?embed=omnivtt&theme=noite-indigo`. O Cartógrafo adota automaticamente a paleta **Noite índigo** e envia o objeto `.omniscene` por `window.postMessage`, permitindo que o próprio OmniVTT execute `POST /api/import/omniscene` na mesma origem.

### Divisão de responsabilidades

| O que o Cartógrafo garante | O que precisa ser adicionado no OmniVTT (3 pontos enxutos) |
| --- | --- |
| Renderização otimizada (`<= 2600 px` no lado maior por padrão) em WebP/PNG/JPEG sem grade sobreposta e sem iluminação queimada por padrão. | **1. Backend Rust (`src/main.rs` + `src/world.rs` + `base64` no `Cargo.toml`):** rota `POST /api/import/omniscene` (até 80 MB) com validação de Mestre, gravação da imagem em `data/assets/`, sanitização via `map::clean_wall` e broadcast separado para Mestre e Jogadores. |
| Calibração exata de `img.{cell, x, y}` e `w, h` (`4..=100`) seguindo a fórmula de `web/js/mapcal.js`. | **2. Frontend JS (`web/js/ui.js`):** aceitar `.omniscene` na aba **CENAS** enviando para `POST /api/import/omniscene` sem abrir calibração manual (`mapcfg:pending`). |
| Conversão 1:1 das paredes, portas, portas secretas e janelas para `0..=w, 0..=h` no padrão `map::clean_wall`, filtrando segmentos `< 0.1` quadrado. | **3. *(Opcional)* Modo Embutido (`web/js/ui.js`):** campo com a URL do Cartógrafo, `<iframe src="${url}?embed=omnivtt&theme=noite-indigo">` e listener `window.addEventListener("message", ...)` para `cartografo:export-omniscene`. |

---

## 2. Especificação do Formato Portátil `.omniscene` (v1)

O arquivo `.omniscene` é um documento **JSON UTF-8** autossuficiente que carrega os bytes da imagem do mapa em base64 e todos os metadados necessários para criar uma `Scene` pronta para jogo no OmniVTT.

### Exemplo real anotado (`Taverna do Javali`)

```json
{
  "format": "omniscene",
  "version": 1,
  "source": "cartografo",
  "exportedAt": "2026-12-07T12:00:00Z",
  "image": {
    "mime": "image/webp",
    "width": 2100,
    "height": 1400,
    "dataBase64": "UklGRiQAAABXRUJQVlA4..."
  },
  "scene": {
    "name": "Taverna do Javali",
    "w": 30,
    "h": 20,
    "view": "2d",
    "img": {
      "cell": 70,
      "x": 0,
      "y": 0
    },
    "walls_vis": false,
    "vision": {
      "on": true,
      "dark": 0.45,
      "wall": 1,
      "range": 12
    },
    "weather": {
      "k": "rain",
      "i": 0.3
    },
    "walls": {
      "w1": {
        "x1": 4, "y1": 3, "x2": 12, "y2": 3,
        "k": "wall", "move": "normal", "sight": "normal", "light": "normal",
        "door": "none", "ds": "closed", "dir": "both"
      },
      "w2": {
        "x1": 12, "y1": 3, "x2": 13, "y2": 3,
        "k": "door", "move": "normal", "sight": "normal", "light": "normal",
        "door": "door", "ds": "closed", "dir": "both"
      },
      "w3": {
        "x1": 13, "y1": 3, "x2": 18, "y2": 3,
        "k": "secret", "move": "normal", "sight": "normal", "light": "normal",
        "door": "secret", "ds": "closed", "dir": "both"
      },
      "w4": {
        "x1": 4, "y1": 3, "x2": 4, "y2": 8,
        "k": "window", "move": "normal", "sight": "none", "light": "none",
        "door": "none", "ds": "closed", "dir": "both"
      }
    }
  }
}
```

### Schema, Tipos, Intervalos e Validação

| Caminho do campo | Tipo | Obrigatório | Intervalo / Valores permitidos | Observações |
| --- | --- | --- | --- | --- |
| `format` | `string` | Sim | `"omniscene"` | Identificador fixo do formato. |
| `version` | `integer` | Sim | `1` | Versão do contrato `.omniscene`. |
| `source` | `string` | Não | `"cartografo"` (ou outro gerador) | Informativo para auditoria/logs. |
| `exportedAt` | `string` | Não | ISO-8601 UTC | Data/hora de geração. |
| `image.mime` | `string` | Sim | `"image/webp" \| "image/png" \| "image/jpeg"` | Mapeado para extensão `webp`, `png` ou `jpg`. |
| `image.width` | `integer` | Sim | `1..=8192` | Largura em pixels da imagem codificada. |
| `image.height` | `integer` | Sim | `1..=8192` | Altura em pixels da imagem codificada. |
| `image.dataBase64` | `string` | Sim | Base64 puro (sem `data:image/...;base64,`) | Payload HTTP total limitado a **80 MB**. |
| `scene.name` | `string` | Sim | `1..=80` caracteres | Truncado em 80 chars, igual ao `scene.create`. |
| `scene.w` | `integer` | Sim | `4..=100` | Respeita `MAX_MAP = 100` do OmniVTT. |
| `scene.h` | `integer` | Sim | `4..=100` | Respeita `MAX_MAP = 100` do OmniVTT. |
| `scene.view` | `string` | Sim | `"2d" \| "iso"` | Preferência de projeção inicial na mesa. |
| `scene.img.cell` | `number` | Sim | `> 0` (pixels por quadrado) | Nunca envia `0` (esticar) quando exportado pelo Cartógrafo. |
| `scene.img.x` | `number` | Sim | `>= 0` (deslocamento X em px) | Arredondado a 2 casas decimais. |
| `scene.img.y` | `number` | Sim | `>= 0` (deslocamento Y em px) | Arredondado a 2 casas decimais. |
| `scene.walls_vis` | `boolean` | Não | `true \| false` (padrão `false`) | Oculta linhas técnicas de parede para jogadores. |
| `scene.vision` | `object \| null` | Não | `{ on: bool, dark: 0..=1, wall: number, range: number }` | Configuração da visão dinâmica na cena. |
| `scene.weather` | `object \| null` | Não | `k ∈ {rain, snow, fog, neon, ash, storm, leaves, sand}`, `i: 0..=1` | Se `"none"` no Cartógrafo, exporta `null`. |
| `scene.walls` | `object` | Não | Mapa `id -> Wall`, máximo `1500` itens (`MAX_WALLS`) | Cada valor deve satisfazer `map::clean_wall(wl, w, h)`. |

### Regras de Exportação no Cartógrafo

- **Preset padrão `"OmniVTT Otimizado"`:**
  - Redimensiona proporcionalmente a imagem se `max(W, H) > 2600 px` (mesmo limite interno de desenho de mapa do OmniVTT), preservando nitidez ideal e reduzindo tráfego na LAN/Radmin.
  - Usa **WebP qualidade `0.90`** por padrão (com opção de **PNG** sem perdas), garantindo payloads muito abaixo do limite de `80 MB`.
  - **Oculta a grade desenhada na imagem** por padrão em battlemaps (porque o OmniVTT desenha a própria grade perfeitamente alinhada sobre `cell/x/y`).
  - **Mantém a camada de iluminação (`lighting`) desligada por padrão** ao exportar `.omniscene`, permitindo que a visão dinâmica e as fontes de luz do OmniVTT atuem sem conflito (há uma caixa de seleção opcional *"Queimar iluminação na imagem"* para mapas estáticos).
- **Mapas com grade hexagonal ou sem grade:** como o modelo `Scene.img` do OmniVTT trabalha com grade quadrada (`w, h <= 100`), o modal de exportação do Cartógrafo gera uma grade quadrada explícita para o `.omniscene` (padrão `cell = 70 px`, ajustada automaticamente caso `w` ou `h` ultrapasse `100`) e permite opcionalmente manter os hexágonos desenhados apenas como arte visual no mapa.

---

## 3. Matemática Exata de Calibração e Coordenadas (`mapcal.js` & `src/map.rs`)

O OmniVTT define em `web/js/mapcal.js` a relação entre uma coordenada de grade `(u, v)` em quadrados e o pixel `(px, py)` na imagem da cena:

```text
px = u * cell + x
py = v * cell + y
```

Onde `cell` é o tamanho de um quadrado em pixels da imagem exportada e `(x, y)` é o deslocamento até o canto `(0, 0)` da grade.

### Conversão com redimensionamento (`OmniVTT Otimizado`)

Dado um mapa no Cartógrafo de dimensões originais `(W, H)`, célula `cellPx` e deslocamento `(offsetX, offsetY)`:

```text
s       = min(1, 2600 / max(W, H))
outW    = round(W * s)
outH    = round(H * s)
outCell = round2(cellPx * s)
outX    = round2(offsetX * s)
outY    = round2(offsetY * s)
w       = clamp(floor((outW - outX) / outCell + 0.01), 4, 100)
h       = clamp(floor((outH - outY) / outCell + 0.01), 4, 100)
```

*(A tolerância `+ 0.01` e a função `round2(v) = round(v * 100) / 100` espelham exatamente `fitDims` e `r2` em `OmniVTT/web/js/mapcal.js`.)*

### Conversão de paredes (pixels do Cartógrafo → quadrados do OmniVTT)

Para cada extremidade `(px, py)` de um segmento na camada `walls` do Cartógrafo (em coordenadas originais antes da escala):

```text
u = clamp(round2((px - offsetX) / cellPx), 0, w)
v = clamp(round2((py - offsetY) / cellPx), 0, h)
```

> **Armadilha crítica verificada em `OmniVTT/src/map.rs` (`clean_wall`):**  
> A função `clean_wall` do OmniVTT rejeita qualquer segmento cujo comprimento euclidiano seja menor que `0.1` quadrado (`(x2 - x1).hypot(y2 - y1) < 0.1`) ou cujas coordenadas saiam de `0.0..=w` e `0.0..=h`.  
> Por isso, antes de serializar `scene.walls`, o Cartógrafo **deve**:  
> 1. Aparar/limitar todas as coordenadas ao retângulo `[0..w, 0..h]`;  
> 2. Descartar ou fundir qualquer segmento resultante com comprimento `< 0.1` quadrado;  
> 3. Alertar o usuário caso o mapa exceda `100×100` quadrados ou `1500` paredes (`MAX_WALLS`).

---

## 4. Tabela Completa de Paredes e Portas (Paridade 1:1 com `OmniVTT/src/map.rs`)

Cada entrada em `scene.walls` segue exatamente os 11 campos `WALL_FIELDS` (`x1, y1, x2, y2, k, move, sight, light, door, ds, dir`) e os 7 `PRESETS` definidos em `OmniVTT/src/map.rs`:

| `k` (tipo) | Significado no mapa | `move` | `sight` | `light` | `door` | Regra visual no PNG/WebP do Cartógrafo |
| --- | --- | --- | --- | --- | --- | --- |
| `"wall"` | Parede sólida comum | `"normal"` | `"normal"` | `"normal"` | `"none"` | Desenha a parede visual (pedra, madeira, tijolo etc.), salvo se `visual.style === "none"`. |
| `"terrain"` | Rocha/árvore/obstáculo de terreno | `"normal"` | `"limited"` | `"limited"` | `"none"` | Visão/luz bloqueadas apenas a partir do 2º segmento no caminho. |
| `"invisible"` | Barreira física invisível (abismo, força) | `"normal"` | `"none"` | `"none"` | `"none"` | **Nunca** é desenhada na imagem exportada (apenas overlay no editor). |
| `"ethereal"` | Cortina/fumaça opaca que permite passagem | `"none"` | `"normal"` | `"normal"` | `"none"` | **Nunca** é desenhada como parede sólida; exporta só o bloqueio visual. |
| `"door"` | Porta interativa | `"normal"` | `"normal"` | `"normal"` | `"door"` | Desenha o batente/folha da porta alinhado ao vão na parede. |
| `"secret"` | Porta secreta | `"normal"` | `"normal"` | `"normal"` | `"secret"` | **Desenha parede contínua normal na imagem final** para não revelar aos jogadores; exporta `door: "secret"`. |
| `"window"` | Janela / grade | `"normal"` | `"none"` | `"none"` | `"none"` | Desenha moldura de janela/vão na imagem exportada. |

**Valores permitidos por campo de restrição:**
- `move`: `"normal" | "none"`
- `sight` / `light`: `"normal" | "limited" | "none"`
- `door`: `"none" | "door" | "secret"`
- `ds` (estado da porta): `"closed" | "open" | "locked"` (sempre `"closed"` quando `door === "none"`)
- `dir` (direção do bloqueio): `"both" | "left" | "right"`

---

## 5. Mudança 1 no OmniVTT (Backend Rust): `POST /api/import/omniscene`

### Arquivos tocados no OmniVTT
1. `Cargo.toml`: adicionar `base64 = "0.22"` (crate 100% Rust puro — não altera o linker `rust-lld` nem exige MinGW/Visual Studio).
2. `src/main.rs`: registrar a rota `.route("/api/import/omniscene", post(import_omniscene).layer(DefaultBodyLimit::max(80 * 1024 * 1024)))` e implementar o handler `import_omniscene`.
3. `src/world.rs`: expor um helper público (ex.: `pub fn insert_imported_scene(&mut self, sc: Scene) -> (Value, Value)`) que insere a cena e retorna `(scene_value(&sc, true), scene_value(&sc, false))`, já que `scene_value` hoje é privada em `world.rs`.

### Contrato HTTP do Endpoint

- **Método e caminho:** `POST /api/import/omniscene`
- **Limite de corpo:** `80 * 1024 * 1024` bytes (`80 MB`, mesmo teto de `/api/upload`).
- **Headers de entrada:**
  - `Content-Type: application/json`
  - Quando a mesa do OmniVTT possui logins configurados (`!w.accounts.is_empty()`):
    - `X-Omni-Account: <id-da-conta-gm>`
    - `X-Omni-Password: <senha-da-conta-gm>`
    *(Ou sessão autenticada de Mestre caso o OmniVTT adote token HTTP no futuro.)*

### Regras de Autorização de Mestre (alinhadas a `src/main.rs` e `src/world.rs`)
O OmniVTT trabalha hoje com dois modos de mesa:
1. **Mesa sem logins (`w.accounts.is_empty()`):** apenas o computador anfitrião entra como Mestre (`addr.ip().is_loopback()`, mesmo critério de `set_modules` e `book` em `src/main.rs`). Se o Mestre quiser permitir envio a partir de outro PC na LAN/Radmin sem configurar logins, recomenda-se usar `X-Omni-Gm-Password` comparando com `app.gm_password` (quando `--gm-password` estiver definido) ou configurar uma conta de Mestre na mesa.
2. **Mesa com logins (`!w.accounts.is_empty()`):** validar `w.verify_login(account, password)` e exigir `user.role == Role::Gm`. Qualquer conta de jogador ou senha errada deve retornar **`401 Unauthorized`** ou **`403 Forbidden`**.

### Validação, Persistência e Broadcast Seguro

1. Validar `format == "omniscene"` e `version == 1` (senão `400`).
2. Validar `image.mime` em `image/webp`, `image/png`, `image/jpeg` (senão `415`).
3. Decodificar `image.dataBase64` e conferir assinatura mágica dos bytes:
   - PNG: inicia com `\x89PNG\r\n\x1a\n`
   - JPEG: inicia com `\xFF\xD8\xFF`
   - WebP: inicia com `RIFF` e bytes `8..12 == "WEBP"`
4. Salvar os bytes em `app.data_dir.join("assets").join(format!("{}{}.{ext}", new_id(), new_id()))`, gerando `url = format!("/assets/{file_name}")`.
5. Montar `Scene`:
   - `id: new_id()`
   - `name`: truncado em `80` caracteres (padrão `"Nova cena"` se vazio)
   - `w = scene.w.clamp(4, MAX_MAP)` e `h = scene.h.clamp(4, MAX_MAP)`
   - `cells = vec![Cell(0, 0, 0); w * h]`
   - `view`: `"2d"` ou `"iso"`
   - `img`: `json!({ "url": url, "cell": cell, "x": x, "y": y })`
   - `walls_vis`, `vision`, `weather` conforme payload (validando `Value::Null` quando ausentes)
6. Validar `scene.walls`: exigir `<= crate::map::MAX_WALLS` (`1500`) e normalizar cada entrada com `crate::map::clean_wall(wl, w, h)` (em caso de falha, retornar `400` com mensagem clara — não gravar cena pela metade; ou remover o asset recém-gravado em caso de erro).
7. **Segurança crítica no broadcast WebSocket:** **nunca** enviar a `Scene` bruta via `Aud::All`, pois isso exporia portas secretas (`door: "secret"`) e paredes invisíveis para os jogadores! Usar obrigatoriamente:
   - `app.cast(Aud::Gm, json!({ "t": "scene.create", "scene": gm_scene }))`
   - `app.cast(Aud::Players, json!({ "t": "scene.create", "scene": player_scene }))`
   - `app.dirty.store(true, Ordering::Relaxed);` para acionar o salvamento da mesa em `data/`.

### Respostas HTTP Padronizadas

| Status | Significado | Corpo JSON |
| --- | --- | --- |
| `200 OK` | Cena criada e transmitida à mesa | `{ "ok": true, "sceneId": "<id>", "name": "<nome>", "wallCount": 42, "warnings": [] }` |
| `400 Bad Request` | JSON inválido, `format`/`version` incorreto, imagem inválida ou parede inválida | `{ "error": "Descrição clara do erro em pt-BR" }` |
| `401 Unauthorized` | Mesa exige login de Mestre e credenciais não foram enviadas ou falharam | `{ "error": "Login ou senha do Mestre incorretos." }` |
| `403 Forbidden` | Host não é loopback (em mesa sem login) ou usuário autenticado não é Mestre | `{ "error": "Apenas o Mestre pode importar cenas." }` |
| `413 Payload Too Large` | Requisição acima de 80 MB | Texto/JSON padrão do Axum/handler |
| `415 Unsupported Media Type` | `image.mime` diferente de WebP, PNG ou JPEG | `{ "error": "Formato de imagem não suportado." }` |

### Referência de Implementação em Rust (pronta para adaptar)

```rust
// Em src/world.rs (dentro de impl World):
pub fn insert_imported_scene(&mut self, sc: Scene) -> (Value, Value) {
    let gm_v = scene_value(&sc, true);
    let pl_v = scene_value(&sc, false);
    self.scenes.insert(sc.id.clone(), sc);
    (gm_v, pl_v)
}

// Em src/main.rs:
use base64::Engine;

async fn import_omniscene(
    State(app): State<Arc<App>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let err = |st: StatusCode, msg: &str| (st, Json(json!({ "error": msg })));

    // 1. Autorização de Mestre
    let acc = headers.get("x-omni-account").and_then(|v| v.to_str().ok()).unwrap_or("");
    let pass = headers.get("x-omni-password").and_then(|v| v.to_str().ok()).unwrap_or("");
    let gm_pass = headers.get("x-omni-gm-password").and_then(|v| v.to_str().ok()).unwrap_or("");
    {
        let w = app.world.lock().unwrap();
        if !w.accounts.is_empty() {
            let Some(u) = w.verify_login(acc, pass) else {
                return Err(err(StatusCode::UNAUTHORIZED, "Login ou senha do Mestre incorretos."));
            };
            if u.role != world::Role::Gm {
                return Err(err(StatusCode::FORBIDDEN, "Apenas o Mestre pode importar cenas."));
            }
        } else if !addr.ip().is_loopback()
            && app.gm_password.as_deref().map(|p| p != gm_pass).unwrap_or(true)
        {
            return Err(err(StatusCode::FORBIDDEN, "Apenas o computador anfitrião (ou senha GM) pode importar."));
        }
    }

    // 2. Validação do cabeçalho .omniscene
    if body["format"] != "omniscene" || body["version"] != 1 {
        return Err(err(StatusCode::BAD_REQUEST, "Arquivo .omniscene inválido ou versão não suportada."));
    }
    let mime = body["image"]["mime"].as_str().unwrap_or("");
    let ext = match mime {
        "image/webp" => "webp",
        "image/png" => "png",
        "image/jpeg" => "jpg",
        _ => return Err(err(StatusCode::UNSUPPORTED_MEDIA_TYPE, "Use imagem WebP, PNG ou JPEG.")),
    };
    let b64 = body["image"]["dataBase64"].as_str()
        .ok_or_else(|| err(StatusCode::BAD_REQUEST, "Imagem base64 ausente."))?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64)
        .map_err(|_| err(StatusCode::BAD_REQUEST, "Base64 da imagem inválido."))?;
    let valid_magic = match ext {
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpg" => bytes.starts_with(b"\xFF\xD8\xFF"),
        "webp" => bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        _ => false,
    };
    if !valid_magic {
        return Err(err(StatusCode::BAD_REQUEST, "Bytes da imagem não correspondem ao MIME informado."));
    }

    // 3. Montagem e sanitização da Scene (antes de gravar asset definitivo)
    let sc_json = &body["scene"];
    let w = (sc_json["w"].as_u64().unwrap_or(20) as usize).clamp(4, world::MAX_MAP);
    let h = (sc_json["h"].as_u64().unwrap_or(20) as usize).clamp(4, world::MAX_MAP);
    let mut walls = BTreeMap::new();
    if let Some(obj) = sc_json["walls"].as_object() {
        if obj.len() > map::MAX_WALLS {
            return Err(err(StatusCode::BAD_REQUEST, "Limite máximo de paredes excedido."));
        }
        for (wid, wl) in obj {
            let clean = map::clean_wall(wl, w, h).map_err(|e| err(StatusCode::BAD_REQUEST, &e))?;
            walls.insert(wid.clone(), clean);
        }
    }

    let asset_name = format!("{}{}.{ext}", world::new_id(), world::new_id());
    tokio::fs::write(app.data_dir.join("assets").join(&asset_name), &bytes).await
        .map_err(|e| err(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()))?;

    let cell = sc_json["img"]["cell"].as_f64().filter(|c| *c > 0.0).unwrap_or(70.0);
    let ix = sc_json["img"]["x"].as_f64().unwrap_or(0.0);
    let iy = sc_json["img"]["y"].as_f64().unwrap_or(0.0);
    let name: String = sc_json["name"].as_str().unwrap_or("Nova cena").trim().chars().take(80).collect();
    let sid = world::new_id();
    let wall_count = walls.len();

    let sc = world::Scene {
        id: sid.clone(),
        name: if name.is_empty() { "Nova cena".into() } else { name.clone() },
        w,
        h,
        cells: vec![world::Cell(0, 0, 0); w * h],
        tokens: BTreeMap::new(),
        bg: String::new(),
        templates: BTreeMap::new(),
        view: if sc_json["view"] == "iso" { "iso".into() } else { "2d".into() },
        img: json!({ "url": format!("/assets/{asset_name}"), "cell": cell, "x": ix, "y": iy }),
        fog: String::new(),
        vision: if sc_json["vision"].is_object() { sc_json["vision"].clone() } else { Value::Null },
        weather: if sc_json["weather"].is_object() { sc_json["weather"].clone() } else { Value::Null },
        walls,
        triggers: BTreeMap::new(),
        walls_vis: sc_json["walls_vis"].as_bool().unwrap_or(false),
    };

    let (gm_scene, pl_scene) = {
        let mut world = app.world.lock().unwrap();
        world.insert_imported_scene(sc)
    };
    app.dirty.store(true, Ordering::Relaxed);
    app.cast(Aud::Gm, json!({ "t": "scene.create", "scene": gm_scene }));
    app.cast(Aud::Players, json!({ "t": "scene.create", "scene": pl_scene }));

    Ok(Json(json!({
        "ok": true,
        "sceneId": sid,
        "name": name,
        "wallCount": wall_count,
        "warnings": []
    })))
}
```

---

## 6. Mudança 2 no OmniVTT (Frontend JS): Importar `.omniscene` na aba CENAS

Em `web/js/ui.js`, nos dois pontos que hoje já aceitam `Importar cena (.json)` (diálogo de nova cena e botão de importar na aba **CENAS**):

1. Aceitar `.json,.omniscene` no `<input type="file">`.
2. Após `JSON.parse(text)`:
   - Se `data?.format === "omniscene"`: enviar via `fetch('/api/import/omniscene', { method: 'POST', headers: { 'Content-Type': 'application/json', ...gmHeaders }, body: text })`.
   - Ao receber `200 OK`: exibir `toast(\`Cena "\${res.name}" importada (\${res.wallCount} paredes)\`)` e fechar o modal — **sem** chamar `emit('mapcfg:pending', ...)` porque a cena já chega calibrada com `img.{cell, x, y}` exatos.
   - Se `data?.format !== "omniscene"`: manter exatamente o fluxo atual `send('scene.create', { scene: data })`.

---

## 7. Mudança 3 no OmniVTT *(Opcional)*: Modo Embutido (`iframe` + `postMessage`)

Quando o Mestre abrir o Cartógrafo por dentro do OmniVTT, o OmniVTT carrega um `<iframe src="${cartografoUrl}?embed=omnivtt&theme=noite-indigo">`.

### Comportamento do Cartógrafo nesse modo
- Usa caminhos relativos (`./css/...`, `./js/...`, `./api/...`, `./ws/...`).
- Autentica via header `Authorization: Bearer` / query `?token=` no WebSocket (funciona mesmo quando OmniVTT e Cartógrafo estão em IPs/portas HTTP diferentes na LAN/Radmin, onde cookies cross-site seriam bloqueados).
- Aplica automaticamente os tokens da marca **Noite índigo** (`OmniVTT/web/brand.css`):
  - `--abyss: #08071c`, `--night: #140f3d`, `--indigo: #2a1f6b`, `--portal: #6cf0d2`, `--ember: #ffb547`, `--mist: #ece8ff`, `--haze: #b9b0e8`, fontes `Unbounded` e `Figtree`.

### Protocolo `window.postMessage`

Todas as mensagens devem validar `event.origin` (configurável via `--embed-origin` no Cartógrafo e pela URL configurada no OmniVTT):

1. **Cartógrafo → OmniVTT (ao terminar inicialização):**
   ```json
   { "type": "cartografo:ready", "version": "1.0.0" }
   ```
2. **Cartógrafo → OmniVTT (ao usuário clicar em *"Enviar para a Mesa"*):**
   ```json
   {
     "type": "cartografo:export-omniscene",
     "requestId": "req-uuid",
     "payload": { "format": "omniscene", "version": 1, "image": {}, "scene": {} }
   }
   ```
3. **OmniVTT → Cartógrafo (após chamar `fetch('/api/import/omniscene')` na própria origem):**
   ```json
   {
     "type": "omnivtt:import-result",
     "requestId": "req-uuid",
     "ok": true,
     "sceneId": "abc123",
     "name": "Taverna do Javali"
   }
   ```
   *(Em erro, envia `{ "type": "omnivtt:import-result", "requestId": "req-uuid", "ok": false, "error": "mensagem" }`.)*

**Vantagem arquitetural:** como o listener JS dentro do OmniVTT faz o `fetch('/api/import/omniscene')` para a própria origem do OmniVTT, não há necessidade de habilitar CORS no OmniVTT.

---

## 8. Fluxo de Push 1-Clique na Rede (LAN / Radmin) e Segurança

```text
+-----------------------+         HTTP mesma origem         +------------------------+
| Navegador (Cartógrafo)| --------------------------------> | Servidor Rust          |
|                       |  POST ./api/omnivtt/push          | (Cartógrafo)           |
|                       |  { targetUrl, account, password,  |  Valida destino LAN /  |
|                       |    omniscene }                    |  Radmin / allowlist    |
+-----------------------+                                   +-----------+------------+
                                                                        |
                                           POST http://<IP>:7777/api/import/omniscene
                                           (sem bloqueio de CORS no navegador)
                                                                        v
                                                            +------------------------+
                                                            | Servidor Rust          |
                                                            | (OmniVTT)              |
                                                            +------------------------+
```

- **Faixas de destino permitidas por padrão no proxy do Cartógrafo:**
  - Loopback (`127.0.0.0/8`, `::1`, `localhost`)
  - LAN privada RFC1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`)
  - **Radmin VPN (`26.0.0.0/8`)**
  - Outros endereços liberados explicitamente na inicialização via `--allow-omnivtt-host <host-ou-url>`.
- **Privacidade de credenciais:** `X-Omni-Account`, `X-Omni-Password` e `X-Omni-Gm-Password` trafegam apenas na memória da sessão ativa do navegador para o proxy no momento do envio e **nunca** são gravados no arquivo do mapa (`.cartografo.json`, `meta.json` ou `.omniscene`).

---

## 9. Checklist de Implementação e Testes de Aceite para o OmniVTT

### Testes automatizados (`cargo test` no OmniVTT)
- [ ] **Importação válida completa:** `POST /api/import/omniscene` com imagem WebP/PNG válida + 4 paredes (`wall`, `door`, `secret`, `window`) retorna `200`, cria a cena em `world.scenes`, grava o arquivo em `data/assets/` e marca `dirty = true`.
- [ ] **Sigilo de porta secreta e parede invisível no broadcast:** o evento enviado para `Aud::Gm` preserva `door: "secret"` e paredes `invisible`; o evento enviado para `Aud::Players` converte a porta secreta em parede comum (`door: "none", k: "wall"`) e omite paredes `invisible` (comportamento garantido por `scene_value(&sc, false)` / `player_walls`).
- [ ] **Rejeição de payloads inválidos:** `400` para `format != "omniscene"`, `version != 1`, base64 corrompido, bytes com assinatura incompatível com `image.mime`, parede com coordenada fora de `0..=w` ou comprimento `< 0.1`; `415` para MIME não permitido; `413` acima de 80 MB.
- [ ] **Bloqueio de autorização:** `401`/`403` quando a mesa tem logins e a requisição vem sem credenciais ou com conta de jogador (`Role::Player`), e `403` quando a mesa não tem logins e a requisição vem de fora de loopback sem `X-Omni-Gm-Password` válido.

### Teste ponta a ponta na mesa (Navegador)
- [ ] Importar um battlemap `.omniscene` pela aba **CENAS** e confirmar que a grade do OmniVTT alinha **pixel a pixel** com o piso da imagem sem precisar abrir *"Configurar mapa / Calibrar grade"*.
- [ ] Verificar que a janela (`window`) bloqueia movimento mas permite visão, que a porta (`door`) abre/fecha pelo clique do jogador e que a porta secreta (`secret`) aparece apenas para o Mestre.
- [ ] Confirmar que a visão dinâmica (`vision`) e o clima (`weather`) importados funcionam imediatamente na cena.
- [ ] *(Se implementar o modo embutido)* Abrir o Cartógrafo dentro do OmniVTT, validar visual em **Noite índigo** e clicar *"Enviar para a Mesa"*, confirmando criação instantânea da cena via `postMessage`.


---

## 10. Alinhamento Verificado à Implementação Real do OmniVTT (`5a12fc5`)

Conferido diretamente em `src/omniscene.rs`, `src/main.rs`, `web/js/omniscene.js`, `web/js/cartografo.js` e `docs/contracts/omniscene-v1.md`:

- **Tema embutido:** o OmniVTT abre `?embed=omnivtt&theme=noiteindigo` (sem hífen) com `referrerpolicy="no-referrer"`. O Cartógrafo aceita tanto `noiteindigo` quanto `noite-indigo` e emite `cartografo:ready` imediatamente no boot (o OmniVTT aguarda até `10.000 ms`).
- **Cabeçalhos UTF-8 (`X-Omni-Enc: uri`):** como cabeçalhos HTTP aceitam apenas ASCII no navegador, o proxy `POST ./api/omnivtt/push` do Cartógrafo envia `X-Omni-Enc: uri` com `X-Omni-Account`, `X-Omni-Password` e `X-Omni-Gm-Password` em percent-encoding UTF-8, compatível com `omniscene::header_text`.
- **Validações estritas de `omniscene::build`:** o OmniVTT lê as dimensões reais nos bytes (`PNG IHDR`, `WebP VP8/VP8L/VP8X`, `JPEG SOFn`) exigindo `1..=8192 px`, limita `vision` e `weather` a objetos de até `1000` caracteres, rejeita segmentos `< 0.1` quadrado em `clean_wall` e aplica atraso de `600 ms` em falhas de autenticação.
