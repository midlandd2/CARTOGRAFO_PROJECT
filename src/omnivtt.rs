use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::net::IpAddr;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushRequest {
    pub target_url: String,
    #[serde(default)]
    pub account: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub gm_password: String,
    pub omniscene: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PushResult {
    pub status: u16,
    pub body: Value,
}

/// Codificação percent-encoding UTF-8 exata compatível com `OmniVTT/src/omniscene.rs::header_text(..., enc = true)`.
pub fn percent_encode_uri(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for &b in input.as_bytes() {
        let unreserved = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~');
        if unreserved {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn is_allowed_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            v4.is_loopback()
                || o[0] == 10
                || (o[0] == 172 && (16..=31).contains(&o[1]))
                || (o[0] == 192 && o[1] == 168)
                || o[0] == 26 // Radmin VPN (26.0.0.0/8)
        }
        IpAddr::V6(v6) => v6.is_loopback(),
    }
}

/// Valida e decompõe a URL alvo do OmniVTT em `(scheme, host, port, base_path)`.
pub fn parse_and_check_target(
    raw_url: &str,
    allow_hosts: &[String],
) -> Result<(String, String, u16, String), String> {
    let trimmed = raw_url.trim().trim_end_matches('/');
    let (scheme, rest) = if let Some(r) = trimmed.strip_prefix("http://") {
        ("http".to_string(), r)
    } else if let Some(r) = trimmed.strip_prefix("https://") {
        ("https".to_string(), r)
    } else {
        return Err("Endereço do OmniVTT deve iniciar com http:// ou https://.".into());
    };

    let (authority, base_path) = match rest.find('/') {
        Some(idx) => (&rest[..idx], rest[idx..].to_string()),
        None => (rest, String::new()),
    };
    if authority.is_empty() || authority.contains('@') {
        return Err("Endereço do OmniVTT inválido.".into());
    }

    let (host, port) = if let Some(inner) = authority.strip_prefix('[') {
        let end = inner.find(']').ok_or("Endereço IPv6 inválido.")?;
        let h = &inner[..end];
        let after = &inner[end + 1..];
        let p = if let Some(ps) = after.strip_prefix(':') {
            ps.parse::<u16>().map_err(|_| "Porta inválida.")?
        } else if scheme == "https" {
            443
        } else {
            80
        };
        (h.to_string(), p)
    } else if let Some((h, ps)) = authority.rsplit_once(':') {
        let p = ps.parse::<u16>().map_err(|_| "Porta inválida.")?;
        (h.to_string(), p)
    } else {
        (authority.to_string(), if scheme == "https" { 443 } else { 80 })
    };

    if host.is_empty() {
        return Err("Host do OmniVTT ausente.".into());
    }

    let explicitly_allowed = allow_hosts
        .iter()
        .any(|a| a.eq_ignore_ascii_case(&host) || a.eq_ignore_ascii_case(trimmed));
    let local_ok = host.eq_ignore_ascii_case("localhost")
        || host.parse::<IpAddr>().map(is_allowed_ip).unwrap_or(false);

    if !local_ok && !explicitly_allowed {
        return Err(
            "Destino bloqueado: apenas loopback, LAN (RFC1918), Radmin (26.x) ou hosts em --allow-omnivtt-host são permitidos."
                .into(),
        );
    }
    if scheme == "https" && !explicitly_allowed && !local_ok {
        return Err("HTTPS externo exige --allow-omnivtt-host.".into());
    }
    Ok((scheme, host, port, base_path))
}

fn image_dimensions(bytes: &[u8], ext: &str) -> Option<(u32, u32)> {
    let be16 = |i: usize| bytes.get(i..i + 2).map(|x| u16::from_be_bytes([x[0], x[1]]) as u32);
    let le16 = |i: usize| bytes.get(i..i + 2).map(|x| u16::from_le_bytes([x[0], x[1]]) as u32);
    let le24 = |i: usize| bytes.get(i..i + 3).map(|x| x[0] as u32 | (x[1] as u32) << 8 | (x[2] as u32) << 16);
    match ext {
        "png" => {
            if bytes.get(12..16)? != b"IHDR" {
                return None;
            }
            Some((
                u32::from_be_bytes(bytes.get(16..20)?.try_into().ok()?),
                u32::from_be_bytes(bytes.get(20..24)?.try_into().ok()?),
            ))
        }
        "webp" => match bytes.get(12..16)? {
            b"VP8X" => Some((le24(24)? + 1, le24(27)? + 1)),
            b"VP8L" => {
                if *bytes.get(20)? != 0x2f {
                    return None;
                }
                let v = u32::from_le_bytes(bytes.get(21..25)?.try_into().ok()?);
                Some(((v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1))
            }
            b"VP8 " => {
                if bytes.get(23..26)? != [0x9d, 0x01, 0x2a] {
                    return None;
                }
                Some((le16(26)? & 0x3fff, le16(28)? & 0x3fff))
            }
            _ => None,
        },
        _ => {
            let mut i = 2;
            loop {
                if *bytes.get(i)? != 0xFF {
                    return None;
                }
                let m = *bytes.get(i + 1)?;
                if m == 0xFF {
                    i += 1;
                    continue;
                }
                if (0xC0..=0xCF).contains(&m) && ![0xC4, 0xC8, 0xCC].contains(&m) {
                    return Some((be16(i + 7)?, be16(i + 5)?));
                }
                if m == 0xD8 || m == 0x01 || (0xD0..=0xD7).contains(&m) {
                    i += 2;
                    continue;
                }
                if m == 0xD9 || m == 0xDA {
                    return None;
                }
                i += 2 + be16(i + 2)? as usize;
            }
        }
    }
}

pub fn validate_omniscene(body: &Value) -> Result<(), String> {
    if body["format"] != "omniscene" || body["version"] != 1 {
        return Err("Arquivo .omniscene inválido ou versão não suportada.".into());
    }
    let im = &body["image"];
    let ext = match im["mime"].as_str().unwrap_or("") {
        "image/webp" => "webp",
        "image/png" => "png",
        "image/jpeg" => "jpg",
        _ => return Err("Use imagem WebP, PNG ou JPEG.".into()),
    };
    let b64 = im["dataBase64"].as_str().ok_or("Imagem base64 ausente.")?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|_| "Base64 da imagem inválido.".to_string())?;
    let magic = match ext {
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpg" => bytes.starts_with(b"\xFF\xD8\xFF"),
        _ => bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
    };
    if !magic {
        return Err("Bytes da imagem não correspondem ao MIME informado.".into());
    }
    let (rw, rh) = image_dimensions(&bytes, ext).ok_or("Não foi possível ler as dimensões da imagem.")?;
    if !(1..=8192).contains(&rw) || !(1..=8192).contains(&rh) {
        return Err("Dimensões da imagem fora de 1..=8192 px.".into());
    }

    let s = &body["scene"];
    let w = s["w"].as_u64().ok_or("Largura w ausente.")?;
    let h = s["h"].as_u64().ok_or("Altura h ausente.")?;
    if !(4..=100).contains(&w) || !(4..=100).contains(&h) {
        return Err("Tamanho da cena no OmniVTT deve ficar entre 4 e 100 quadrados.".into());
    }
    let cell = s["img"]["cell"].as_f64().unwrap_or(0.0);
    if !cell.is_finite() || cell <= 0.0 {
        return Err("img.cell deve ser maior que zero.".into());
    }
    if s["img"]["x"].as_f64().unwrap_or(-1.0) < 0.0 || s["img"]["y"].as_f64().unwrap_or(-1.0) < 0.0 {
        return Err("img.x e img.y devem ser >= 0.".into());
    }
    if let Some(walls) = s["walls"].as_object() {
        if walls.len() > 1500 {
            return Err("Limite de 1500 paredes do OmniVTT excedido.".into());
        }
        for (wid, wl) in walls {
            let (x1, y1, x2, y2) = (
                wl["x1"].as_f64().unwrap_or(-1.0),
                wl["y1"].as_f64().unwrap_or(-1.0),
                wl["x2"].as_f64().unwrap_or(-1.0),
                wl["y2"].as_f64().unwrap_or(-1.0),
            );
            if !(0.0..=w as f64).contains(&x1)
                || !(0.0..=w as f64).contains(&x2)
                || !(0.0..=h as f64).contains(&y1)
                || !(0.0..=h as f64).contains(&y2)
            {
                return Err(format!("Parede '{wid}' fora dos limites do mapa."));
            }
            if (x2 - x1).hypot(y2 - y1) < 0.1 {
                return Err(format!("Parede '{wid}' tem comprimento menor que 0.1 quadrado."));
            }
        }
    }
    for k in ["vision", "weather"] {
        if !s[k].is_null() && (!s[k].is_object() || s[k].to_string().len() > 1000) {
            return Err(format!("Campo '{k}' inválido ou excede 1000 caracteres."));
        }
    }
    Ok(())
}

pub async fn push_to_omnivtt(
    req: &PushRequest,
    allow_hosts: &[String],
) -> Result<PushResult, (u16, String)> {
    validate_omniscene(&req.omniscene).map_err(|e| (400, e))?;
    let (scheme, host, port, base_path) =
        parse_and_check_target(&req.target_url, allow_hosts).map_err(|e| (400, e))?;

    let body_bytes = serde_json::to_vec(&req.omniscene).map_err(|e| (500, e.to_string()))?;
    if body_bytes.len() > 80 * 1024 * 1024 {
        return Err((413, "Payload excede o limite de 80 MB do OmniVTT.".into()));
    }

    let path = format!("{base_path}/api/import/omniscene");
    if scheme == "https" {
        return push_via_curl(&format!("https://{host}:{port}{path}"), &body_bytes, req).await;
    }

    let addr = if host.contains(':') {
        format!("[{host}]:{port}")
    } else {
        format!("{host}:{port}")
    };

    let mut stream = tokio::time::timeout(Duration::from_secs(10), TcpStream::connect(&addr))
        .await
        .map_err(|_| (504, "Tempo esgotado ao conectar no OmniVTT.".to_string()))?
        .map_err(|e| (502, format!("Não foi possível conectar ao OmniVTT ({addr}): {e}")))?;

    let host_hdr = if port == 80 { host } else { format!("{host}:{port}") };
    let mut head = format!(
        "POST {path} HTTP/1.1\r\nHost: {host_hdr}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\nX-Omni-Enc: uri\r\n",
        body_bytes.len()
    );
    if !req.account.trim().is_empty() {
        head.push_str(&format!("X-Omni-Account: {}\r\n", percent_encode_uri(req.account.trim())));
        head.push_str(&format!("X-Omni-Password: {}\r\n", percent_encode_uri(&req.password)));
    } else if !req.gm_password.is_empty() {
        head.push_str(&format!("X-Omni-Gm-Password: {}\r\n", percent_encode_uri(&req.gm_password)));
    }
    head.push_str("\r\n");

    stream.write_all(head.as_bytes()).await.map_err(|e| (502, e.to_string()))?;
    stream.write_all(&body_bytes).await.map_err(|e| (502, e.to_string()))?;
    stream.flush().await.map_err(|e| (502, e.to_string()))?;

    let mut raw_resp = Vec::new();
    tokio::time::timeout(Duration::from_secs(30), stream.read_to_end(&mut raw_resp))
        .await
        .map_err(|_| (504, "OmniVTT demorou demais para responder.".to_string()))?
        .map_err(|e| (502, e.to_string()))?;

    parse_http_response(&raw_resp)
}

fn parse_http_response(raw: &[u8]) -> Result<PushResult, (u16, String)> {
    let split = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| (502, "Resposta HTTP inválida do OmniVTT.".to_string()))?;
    let head = String::from_utf8_lossy(&raw[..split]);
    let status_line = head.lines().next().unwrap_or("");
    let status = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(502);

    let mut body_slice = &raw[split + 4..];
    let is_chunked = head
        .lines()
        .any(|l| l.to_ascii_lowercase().contains("transfer-encoding:") && l.to_ascii_lowercase().contains("chunked"));
    let decoded_chunked;
    if is_chunked {
        decoded_chunked = decode_chunked(body_slice);
        body_slice = &decoded_chunked;
    }

    let body: Value = serde_json::from_slice(body_slice).unwrap_or_else(|_| {
        serde_json::json!({ "error": String::from_utf8_lossy(body_slice).trim().to_string() })
    });
    Ok(PushResult { status, body })
}

fn decode_chunked(mut src: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    loop {
        let Some(pos) = src.windows(2).position(|w| w == b"\r\n") else { break; };
        let line = String::from_utf8_lossy(&src[..pos]);
        let hex_part = line.split(';').next().unwrap_or("").trim();
        let Ok(len) = usize::from_str_radix(hex_part, 16) else { break; };
        src = &src[pos + 2..];
        if len == 0 || src.len() < len {
            break;
        }
        out.extend_from_slice(&src[..len]);
        src = if src.len() >= len + 2 { &src[len + 2..] } else { &[] };
    }
    out
}

async fn push_via_curl(url: &str, body_bytes: &[u8], req: &PushRequest) -> Result<PushResult, (u16, String)> {
    let tmp = std::env::temp_dir().join(format!("carto-push-{}.json", crate::model::uid()));
    tokio::fs::write(&tmp, body_bytes).await.map_err(|e| (500, e.to_string()))?;
    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let mut cmd = tokio::process::Command::new(curl_bin);
    cmd.args(["-sS", "--max-time", "30", "-w", "\n%{http_code}", "-H", "Content-Type: application/json", "-H", "X-Omni-Enc: uri"]);
    if !req.account.trim().is_empty() {
        cmd.arg("-H").arg(format!("X-Omni-Account: {}", percent_encode_uri(req.account.trim())));
        cmd.arg("-H").arg(format!("X-Omni-Password: {}", percent_encode_uri(&req.password)));
    } else if !req.gm_password.is_empty() {
        cmd.arg("-H").arg(format!("X-Omni-Gm-Password: {}", percent_encode_uri(&req.gm_password)));
    }
    cmd.arg("--data-binary").arg(format!("@{}", tmp.display())).arg(url);
    let out = cmd.output().await.map_err(|e| (502, format!("Falha ao executar curl: {e}")));
    let _ = tokio::fs::remove_file(&tmp).await;
    let out = out?;
    if !out.status.success() {
        return Err((502, String::from_utf8_lossy(&out.stderr).into_owned()));
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let (json_part, code_part) = text.rsplit_once('\n').unwrap_or((&text, "502"));
    let status = code_part.trim().parse::<u16>().unwrap_or(502);
    let body = serde_json::from_str(json_part).unwrap_or_else(|_| serde_json::json!({ "error": json_part }));
    Ok(PushResult { status, body })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::encode_solid_png;
    use serde_json::json;
    use tokio::net::TcpListener;

    fn sample_omniscene() -> Value {
        let png = encode_solid_png(1400, 700, [40, 50, 60, 255]);
        let b64 = base64::engine::general_purpose::STANDARD.encode(png);
        json!({
            "format": "omniscene",
            "version": 1,
            "source": "cartografo",
            "image": { "mime": "image/png", "width": 1400, "height": 700, "dataBase64": b64 },
            "scene": {
                "name": "Taverna do Javali",
                "w": 20, "h": 10, "view": "2d",
                "img": { "cell": 70, "x": 0, "y": 0 },
                "walls_vis": false,
                "walls": {
                    "w1": { "x1": 2.0, "y1": 2.0, "x2": 10.0, "y2": 2.0, "k": "wall", "move": "normal", "sight": "normal", "light": "normal", "door": "none", "ds": "closed", "dir": "both" }
                }
            }
        })
    }

    #[test]
    fn percent_encode_roundtrip_accented_password() {
        let encoded = percent_encode_uri("Mestre@ção!");
        assert_eq!(encoded, "Mestre%40%C3%A7%C3%A3o%21");
    }

    #[test]
    fn allows_loopback_lan_and_radmin_26_blocks_public_ip() {
        assert!(parse_and_check_target("http://127.0.0.1:7777", &[]).is_ok());
        assert!(parse_and_check_target("http://192.168.1.50:7777", &[]).is_ok());
        assert!(parse_and_check_target("http://26.144.20.10:7777", &[]).is_ok());
        assert!(parse_and_check_target("http://8.8.8.8:7777", &[]).is_err());
        assert!(parse_and_check_target("https://vtt.meudominio.com", &[]).is_err());
        assert!(parse_and_check_target("https://vtt.meudominio.com", &["vtt.meudominio.com".into()]).is_ok());
    }

    #[tokio::test]
    async fn push_to_mock_omnivtt_server_transfers_headers_and_returns_scene_id() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let srv = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = Vec::new();
            let mut tmp = [0u8; 4096];
            let mut expected_len = None;
            let mut header_end = None;
            loop {
                let n = sock.read(&mut tmp).await.unwrap();
                if n == 0 { break; }
                buf.extend_from_slice(&tmp[..n]);
                if header_end.is_none() {
                    if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        header_end = Some(pos + 4);
                        let htxt = String::from_utf8_lossy(&buf[..pos]);
                        for l in htxt.lines() {
                            if let Some((k, v)) = l.split_once(':') {
                                if k.eq_ignore_ascii_case("content-length") {
                                    expected_len = v.trim().parse::<usize>().ok();
                                }
                            }
                        }
                    }
                }
                if let (Some(he), Some(cl)) = (header_end, expected_len) {
                    if buf.len() >= he + cl { break; }
                }
            }
            let htxt = String::from_utf8_lossy(&buf[..header_end.unwrap()]);
            assert!(htxt.contains("POST /api/import/omniscene HTTP/1.1"));
            assert!(htxt.contains("X-Omni-Enc: uri"));
            assert!(htxt.contains("X-Omni-Gm-Password: Mestre%40%C3%A7%C3%A3o%21"));
            let resp_body = r#"{"ok":true,"sceneId":"sc-1","name":"Taverna do Javali","wallCount":1,"warnings":[]}"#;
            let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", resp_body.len(), resp_body);
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let req = PushRequest {
            target_url: format!("http://127.0.0.1:{}", addr.port()),
            account: String::new(),
            password: String::new(),
            gm_password: "Mestre@ção!".into(),
            omniscene: sample_omniscene(),
        };
        let res = push_to_omnivtt(&req, &[]).await.unwrap();
        assert_eq!(res.status, 200);
        assert_eq!(res.body["sceneId"], "sc-1");
        let _ = srv.await;
    }
}
