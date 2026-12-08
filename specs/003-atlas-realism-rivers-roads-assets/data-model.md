# Data Model 003 — Campos Adicionados (Compatibilidade Retroativa Total)

## `MapObject::Symbol` (`src/model.rs`)
| Campo JSON | Tipo Rust | Default | Descrição |
|---|---|---|---|
| `hue` | `f64` | `0.0` | Rotação de matiz em graus (`-180..180`) |
| `saturation` | `f64` | `1.0` | Multiplicador de saturação (`0..2`) |
| `brightness` | `f64` | `1.0` | Multiplicador de brilho (`0.4..1.8`) |
| `contrast` | `f64` | `1.0` | Multiplicador de contraste (`0.5..1.8`) |
| `harmonize` | `f64` | `0.45` | Força de harmonização automática ao estilo do Atlas (`0..1`) |

## `MapObject::Path` (`src/model.rs`)
| Campo JSON | Tipo Rust | Default | Descrição |
|---|---|---|---|
| `roadTexture` | `Option<String>` | `None` | `dirt_track` \| `cobblestone` \| `flagstone` \| `sandy_path` \| `classic_dash` |
| `roadBlend` | `f64` | `0.68` | Intensidade da berma e integração com o terreno (`0..1`) |
| `riverStyle` | `Option<String>` | `None` | `carved` (esculpido no compositor) \| `flat` |
| `riverBankWidth` | `f64` | `0.55` | Largura relativa da margem úmida/barranco (`0..1.5`) |
| `deltaFlare` | `bool` | `true` | Alargamento orgânico nos últimos 14% da foz |
