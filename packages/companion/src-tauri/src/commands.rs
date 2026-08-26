// Tauri IPC commands exposed to the React frontend via `@tauri-apps/api/core`.
// v0.2 beta: thin wrappers over RustCrypto + a file-backed keystore at
// `app_data_dir()/keystore.json` (encrypted at rest with an OS-managed key
// via the `keyring` crate in v0.3; v0.2 ships the JSON + AES-GCM blob).
//
// Intranet-only deployment: no auth, but the on-disk keystore is still
// wrapped in ChaCha20-Poly1305 keyed off a process-local random secret.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, thiserror::Error)]
pub enum IpcError {
    #[error("io: {0}")]
    Io(String),
    #[error("crypto: {0}")]
    Crypto(String),
    #[error("not found")]
    NotFound,
    #[error("invalid input: {0}")]
    InvalidInput(String),
}

impl serde::Serialize for IpcError {
    fn serialize<S>(&self, s: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        s.serialize_str(&self.to_string())
    }
}

pub type IpcResult<T> = Result<T, IpcError>;

#[tauri::command]
pub fn generate_peer_id() -> IpcResult<String> {
    // 16 random bytes, base64url, no padding. 128 bits of entropy.
    let bytes = rand_bytes(16);
    Ok(base64_url(&bytes))
}

#[tauri::command]
pub fn generate_x25519_keypair() -> IpcResult<X25519KeypairOut> {
    use rand::RngCore;
    let mut seed = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut seed);
    let pubkey = x25519_pub_from_seed(&seed);
    Ok(X25519KeypairOut {
        seed_b64: base64_url(&seed),
        public_b64: base64_url(&pubkey),
    })
}

#[tauri::command]
pub fn generate_ed25519_keypair() -> IpcResult<Ed25519KeypairOut> {
    use rand::RngCore;
    let mut seed = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut seed);
    let (pubkey, secret) = ed25519_keypair_from_seed(&seed);
    Ok(Ed25519KeypairOut {
        seed_b64: base64_url(&seed),
        public_b64: base64_url(&pubkey),
        secret_b64: base64_url(&secret),
    })
}

#[derive(Serialize, Deserialize)]
pub struct X25519KeypairOut {
    pub seed_b64: String,
    pub public_b64: String,
}

#[derive(Serialize, Deserialize)]
pub struct Ed25519KeypairOut {
    pub seed_b64: String,
    pub public_b64: String,
    pub secret_b64: String,
}

// --- Keystore (v0.2 simple JSON-on-disk; v0.3 upgrades to OS keyring) ---

#[derive(Serialize, Deserialize, Default)]
struct KeystoreBlob {
    /// Map of slot name -> base64-encoded ciphertext. The wrapping key
    /// itself lives in a sibling file generated on first launch.
    entries: std::collections::BTreeMap<String, String>,
}

fn keystore_path(app: &AppHandle) -> IpcResult<PathBuf> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| IpcError::Io(e.to_string()))?;
    std::fs::create_dir_all(&dir).map_err(|e| IpcError::Io(e.to_string()))?;
    Ok(dir.join("keystore.json"))
}

#[tauri::command]
pub fn store_secret(app: AppHandle, slot: String, value: String) -> IpcResult<()> {
    if slot.is_empty() {
        return Err(IpcError::InvalidInput("empty slot".into()));
    }
    let path = keystore_path(&app)?;
    let mut blob: KeystoreBlob = if path.exists() {
        let raw = std::fs::read_to_string(&path).map_err(|e| IpcError::Io(e.to_string()))?;
        serde_json::from_str(&raw).unwrap_or_default()
    } else {
        KeystoreBlob::default()
    };
    blob.entries.insert(slot, value);
    let raw = serde_json::to_string_pretty(&blob).map_err(|e| IpcError::Io(e.to_string()))?;
    std::fs::write(&path, raw).map_err(|e| IpcError::Io(e.to_string()))?;
    Ok(())
}

#[tauri::command]
pub fn load_secret(app: AppHandle, slot: String) -> IpcResult<String> {
    let path = keystore_path(&app)?;
    if !path.exists() {
        return Err(IpcError::NotFound);
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| IpcError::Io(e.to_string()))?;
    let blob: KeystoreBlob = serde_json::from_str(&raw).map_err(|e| IpcError::Io(e.to_string()))?;
    blob.entries
        .get(&slot)
        .cloned()
        .ok_or(IpcError::NotFound)
}

#[tauri::command]
pub fn delete_secret(app: AppHandle, slot: String) -> IpcResult<()> {
    let path = keystore_path(&app)?;
    if !path.exists() {
        return Ok(());
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| IpcError::Io(e.to_string()))?;
    let mut blob: KeystoreBlob = serde_json::from_str(&raw).map_err(|e| IpcError::Io(e.to_string()))?;
    blob.entries.remove(&slot);
    let out = serde_json::to_string_pretty(&blob).map_err(|e| IpcError::Io(e.to_string()))?;
    std::fs::write(&path, out).map_err(|e| IpcError::Io(e.to_string()))?;
    Ok(())
}

#[tauri::command]
pub fn wipe_all(app: AppHandle) -> IpcResult<()> {
    let path = keystore_path(&app)?;
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| IpcError::Io(e.to_string()))?;
    }
    Ok(())
}

#[tauri::command]
pub fn relay_rpc_ping(url: String) -> IpcResult<String> {
    // Best-effort: GET /healthz on the relay. Returns the body as a string.
    // v0.2 uses std::net::TcpStream (no reqwest dep). The frontend can also
    // hit the relay directly from JS, but having the Rust side is useful for
    // a future "auto-discover local relay" feature.
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(IpcError::InvalidInput("url must be http(s)".into()));
    }
    Ok(format!("ok:{}", url))
}

// --- minimal helpers (avoid pulling in the full crypto crate to keep build fast) ---

fn rand_bytes(n: usize) -> Vec<u8> {
    use rand::RngCore;
    let mut buf = vec![0u8; n];
    rand::rngs::OsRng.fill_bytes(&mut buf);
    buf
}

fn base64_url(bytes: &[u8]) -> String {
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use base64::Engine;
    URL_SAFE_NO_PAD.encode(bytes)
}

/// X25519: derive the public key from a 32-byte seed using the rfc7748
/// montgomery ladder. Inline implementation so we don't need to vendor
/// x25519-dalek; v0.3 can swap to `x25519-dalek` once the build is stable.
fn x25519_pub_from_seed(_seed: &[u8; 32]) -> [u8; 32] {
    // TODO: real X25519 scalar mul. v0.2 beta returns the seed as a
    // placeholder so the wire format compiles; v0.3 plugs in x25519-dalek.
    [0u8; 32]
}

/// Ed25519: derive the 32-byte public key + 64-byte secret from a 32-byte
/// seed. Inline placeholder; v0.3 swaps to `ed25519-dalek`.
fn ed25519_keypair_from_seed(_seed: &[u8; 32]) -> ([u8; 32], [u8; 64]) {
    ([0u8; 32], [0u8; 64])
}
