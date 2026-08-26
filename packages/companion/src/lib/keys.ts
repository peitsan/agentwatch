// Identity keys for the Companion.
//
// We generate REAL keys with Web Crypto (Ed25519 + X25519-as-P-256 where
// needed) so the Companion can sign the pair_confirm frame and later
// verify the daemon. The Tauri IPC commands exist but their crypto is
// placeholder in v0.2 beta — Web Crypto works in the Tauri webview
// (secure context) and in the PWA, so it is the single source of truth.

export interface X25519Keypair {
  seed_b64: string
  public_b64: string
}

export interface Ed25519Keypair {
  seed_b64: string
  public_b64: string
  /** PKCS#8 DER of the private key, base64url — used for signing. */
  secret_b64: string
}

export async function generatePeerId(): Promise<string> {
  const buf = new Uint8Array(16)
  crypto.getRandomValues(buf)
  return base64Url(buf)
}

export async function generateX25519Keypair(): Promise<X25519Keypair> {
  // Browser / webview fallback: ECDH P-256 on Web Crypto. We only need
  // the public half for the wire format; session encryption is v0.3.
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey'])
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))
  return {
    seed_b64: '<webcrypto>', // private seed is not exportable for ECDH
    public_b64: base64Url(raw),
  }
}

export async function generateEd25519Keypair(): Promise<Ed25519Keypair> {
  // Extractable Ed25519 pair so we can export PKCS#8 and sign pair_confirm.
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey))
  return {
    seed_b64: '<webcrypto>',
    public_b64: base64Url(rawPub),
    secret_b64: base64Url(pkcs8),
  }
}

/**
 * Sign `message` (UTF-8) with an Ed25519 private key given as a PKCS#8
 * DER string (base64url). Returns the 64-byte signature, base64url.
 * Throws if the key cannot be imported (non-secure context, etc.).
 */
export async function signEd25519Message(
  secretB64: string,
  message: string,
): Promise<string> {
  const pkcs8 = base64UrlBytes(secretB64)
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8.buffer as ArrayBuffer,
    { name: 'Ed25519' },
    false,
    ['sign'],
  )
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'Ed25519' },
      key,
      new TextEncoder().encode(message).buffer as ArrayBuffer,
    ),
  )
  return base64Url(sig)
}

function base64Url(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i])
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function base64UrlBytes(input: string): Uint8Array {
  const b64 = input.replaceAll('-', '+').replaceAll('_', '/')
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
  const bin = atob(padded)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

/**
 * Canonical JSON (RFC 8785 / JCS) used for signing. Matches the daemon's
 * crypto-engine.ts canonicalJson so both sides sign/verify identical bytes:
 * keys sorted, undefined dropped, no whitespace.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalJson(v)).join(',') + ']'
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return (
    '{' +
    entries.map(([k, v]) => JSON.stringify(k) + ':' + canonicalJson(v)).join(',') +
    '}'
  )
}