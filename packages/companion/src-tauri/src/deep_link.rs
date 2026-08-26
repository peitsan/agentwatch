// Deep-link glue. Currently a no-op module (lib.rs handles the actual
// `on_open_url` registration); this file is the natural home for future
// helpers like URL parsing + payload forwarding.

#[allow(dead_code)]
pub fn parse_pair_payload(url: &str) -> Option<PairPayload> {
    // agentwatch://pair?p=<base64-url>
    let url = url.trim();
    let prefix = "agentwatch://pair";
    let rest = url.strip_prefix(prefix)?;
    let query = rest.trim_start_matches('?');
    let mut p_b64 = None;
    for kv in query.split('&') {
        let (k, v) = kv.split_once('=')?;
        if k == "p" {
            p_b64 = Some(v);
        }
    }
    let p_b64 = p_b64?;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use base64::Engine;
    let raw = URL_SAFE_NO_PAD.decode(p_b64).ok()?;
    serde_json::from_slice(&raw).ok()
}

#[derive(serde::Deserialize, Debug)]
pub struct PairPayload {
    pub relay: String,
    pub daemon_ecdh_pub: String,
    pub nonce: String,
    #[serde(default)]
    pub daeomon_ed25519_pub: Option<String>,
}
