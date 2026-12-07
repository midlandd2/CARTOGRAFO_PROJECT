use crate::model::{now_iso, uid, validate_safe_id};
use axum::http::{header, HeaderMap};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserPublic {
    pub id: String,
    pub name: String,
    pub color: String,
    pub is_admin: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UserRecord {
    id: String,
    name: String,
    color: String,
    is_admin: bool,
    #[serde(default)]
    salt: Option<String>,
    #[serde(default)]
    password_hash: Option<String>,
    created_at: String,
}

impl From<&UserRecord> for UserPublic {
    fn from(u: &UserRecord) -> Self {
        Self {
            id: u.id.clone(),
            name: u.name.clone(),
            color: u.color.clone(),
            is_admin: u.is_admin,
        }
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct UsersFile {
    users: Vec<UserRecord>,
}

pub struct AuthStore {
    file_path: PathBuf,
    pub require_password: bool,
    users: Vec<UserRecord>,
    sessions: HashMap<String, String>,
}

fn hash_password(salt: &str, password: &str) -> String {
    let mut h = Sha256::new();
    h.update(salt.as_bytes());
    h.update(b":");
    h.update(password.as_bytes());
    format!("{:x}", h.finalize())
}

fn new_token() -> String {
    let b: [u8; 24] = rand::random();
    b.iter().map(|x| format!("{x:02x}")).collect()
}

impl AuthStore {
    pub fn load_or_init(data_dir: &Path, require_password: bool) -> Result<Self, String> {
        std::fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
        let file_path = data_dir.join("users.json");
        let users = if file_path.exists() {
            let txt = std::fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
            let parsed: UsersFile = serde_json::from_str(&txt).map_err(|e| e.to_string())?;
            parsed.users
        } else {
            Vec::new()
        };
        Ok(Self {
            file_path,
            require_password,
            users,
            sessions: HashMap::new(),
        })
    }

    fn save(&self) -> Result<(), String> {
        let payload = serde_json::to_string_pretty(&UsersFile {
            users: self.users.clone(),
        })
        .map_err(|e| e.to_string())?;
        let tmp = self.file_path.with_extension("json.tmp");
        std::fs::write(&tmp, payload).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &self.file_path).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_profiles(&self) -> Vec<UserPublic> {
        self.users.iter().map(UserPublic::from).collect()
    }

    pub fn register(
        &mut self,
        name: &str,
        color: &str,
        password: Option<&str>,
    ) -> Result<(UserPublic, String), (u16, String)> {
        let clean_name = name.trim();
        if clean_name.is_empty() || clean_name.chars().count() > 40 {
            return Err((400, "Nome do perfil deve ter entre 1 e 40 caracteres.".into()));
        }
        if self.users.iter().any(|u| u.name.eq_ignore_ascii_case(clean_name)) {
            return Err((409, "Já existe um perfil com esse nome.".into()));
        }
        let pass = password.map(str::trim).filter(|p| !p.is_empty());
        if self.require_password && pass.is_none() {
            return Err((400, "Este servidor exige uma senha para criar perfil.".into()));
        }
        let (salt, password_hash) = if let Some(p) = pass {
            let s = uid();
            let h = hash_password(&s, p);
            (Some(s), Some(h))
        } else {
            (None, None)
        };
        let col = if color.starts_with('#') && color.len() == 7 {
            color.to_string()
        } else {
            "#6cf0d2".to_string()
        };
        let rec = UserRecord {
            id: uid(),
            name: clean_name.to_string(),
            color: col,
            is_admin: self.users.is_empty(),
            salt,
            password_hash,
            created_at: now_iso(),
        };
        let pub_user = UserPublic::from(&rec);
        self.users.push(rec);
        self.save().map_err(|e| (500, e))?;
        let token = new_token();
        self.sessions.insert(token.clone(), pub_user.id.clone());
        Ok((pub_user, token))
    }

    pub fn login(
        &mut self,
        profile_id: &str,
        password: Option<&str>,
    ) -> Result<(UserPublic, String), (u16, String)> {
        validate_safe_id(profile_id).map_err(|e| (400, e))?;
        let rec = self
            .users
            .iter()
            .find(|u| u.id == profile_id)
            .ok_or_else(|| (404, "Perfil não encontrado.".to_string()))?;

        if let (Some(salt), Some(expected)) = (&rec.salt, &rec.password_hash) {
            let given = password.unwrap_or("");
            if hash_password(salt, given) != *expected {
                return Err((401, "Senha incorreta.".into()));
            }
        }
        let pub_user = UserPublic::from(rec);
        let token = new_token();
        self.sessions.insert(token.clone(), pub_user.id.clone());
        Ok((pub_user, token))
    }

    pub fn logout(&mut self, token: &str) {
        self.sessions.remove(token);
    }

    pub fn extract_token<'a>(headers: &'a HeaderMap, query_token: Option<&'a str>) -> Option<&'a str> {
        if let Some(auth) = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) {
            if let Some(rest) = auth.strip_prefix("Bearer ").or_else(|| auth.strip_prefix("bearer ")) {
                let t = rest.trim();
                if !t.is_empty() {
                    return Some(t);
                }
            }
        }
        if let Some(qt) = query_token.filter(|t| !t.trim().is_empty()) {
            return Some(qt.trim());
        }
        if let Some(cookie) = headers.get(header::COOKIE).and_then(|v| v.to_str().ok()) {
            for part in cookie.split(';') {
                let trimmed = part.trim();
                if let Some(val) = trimmed.strip_prefix("cartografo_sid=") {
                    if !val.is_empty() {
                        return Some(val);
                    }
                }
            }
        }
        None
    }

    pub fn resolve_request(&self, headers: &HeaderMap, query_token: Option<&str>) -> Option<UserPublic> {
        let tok = Self::extract_token(headers, query_token)?;
        let uid = self.sessions.get(tok)?;
        self.users
            .iter()
            .find(|u| &u.id == uid)
            .map(UserPublic::from)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bearer_token_authenticates_cross_host_and_first_user_is_admin() {
        let dir = std::env::temp_dir().join(format!("carto-auth-{}", uid()));
        let mut store = AuthStore::load_or_init(&dir, true).unwrap();
        let (u1, tok1) = store.register("Mestre", "#6cf0d2", Some("segredo")).unwrap();
        let (u2, _) = store.register("Jogador", "#ffb547", Some("1234")).unwrap();
        assert!(u1.is_admin && !u2.is_admin);
        assert!(store.login(&u1.id, Some("errada")).is_err());

        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {tok1}").parse().unwrap(),
        );
        let resolved = store.resolve_request(&headers, None).unwrap();
        assert_eq!(resolved.id, u1.id);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
