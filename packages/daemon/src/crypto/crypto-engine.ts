// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.1, §4.2
// Cryptographic primitives wrapping @noble/curves / @noble/ciphers /
// @noble/hashes (preferred) with tweetnacl as a fallback for platforms
// where noble's WebCrypto backend is unavailable.
//
// v0.1 α STATUS: every function is a typed stub that throws.
// Real implementations land in v0.2 β after a third-party audit
// (RFC 001 §10.3). The signatures and ordering MUST NOT change without
// a protocol-version bump (PROTOCOL_VERSION in shared/protocol.ts).

/** 32-byte raw key or digest, base64-encoded at the trust boundary. */
export type Bytes = Uint8Array;

/** 32-byte X25519 / Ed25519 public or private key. */
export type Key32 = Uint8Array;

/** 64-byte Ed25519 expanded secret key (seed ‖ pub). */
export type Ed25519Secret = Uint8Array;

/** AEAD ciphertext = nonce ‖ ct ‖ tag, base64 at the boundary. */
export interface AeadCiphertext {
  readonly nonce: Bytes;
  readonly ciphertext: Bytes;
  readonly tag: Bytes;
}

/** X25519 key pair (RFC 001 §4.2). */
export interface X25519KeyPair {
  readonly publicKey: Key32;
  readonly secretKey: Key32;
}

/** Ed25519 key pair (RFC 001 §4.2 / §4.5). */
export interface Ed25519KeyPair {
  readonly publicKey: Key32;
  readonly secretKey: Ed25519Secret;
  /** 32-byte seed — what we actually persist to OS keychain. */
  readonly seed: Key32;
}

/** Ed25519 detached signature (64 bytes). */
export type Signature = Uint8Array;

/** Result of HKDF-Extract+Expand. */
export interface HkdfOutput {
  /** 32-byte derived key (or first 32 bytes if `length > 32`). */
  readonly key: Bytes;
  /** Full output, length = `length` parameter. */
  readonly okm: Bytes;
}

/** Generate an X25519 key pair (RFC 001 §4.2). */
export function generateX25519KeyPair(): X25519KeyPair {
  throw new Error('crypto.generateX25519KeyPair: not implemented in v0.1 α (see RFC 001 §4.2)');
}

/** Generate an Ed25519 key pair with detached seed. */
export function generateEd25519KeyPair(): Ed25519KeyPair {
  throw new Error('crypto.generateEd25519KeyPair: not implemented in v0.1 α (see RFC 001 §4.2)');
}

/** ECDH(privA, pubB) → 32-byte shared secret (RFC 001 §4.3 step 4). */
export function deriveSharedSecret(privateKey: Key32, publicKey: Key32): Bytes {
  void privateKey;
  void publicKey;
  throw new Error('crypto.deriveSharedSecret: not implemented in v0.1 α (see RFC 001 §4.3)');
}

/**
 * HKDF-SHA-256 (RFC 001 §4.2 `session key` derivation).
 * `info` MUST be a stable ASCII string, e.g. `"agentwatch-pair-v1"`.
 */
export function hkdf(
  ikm: Bytes,
  salt: Bytes | null,
  info: string,
  length: number,
): HkdfOutput {
  void ikm;
  void salt;
  void info;
  void length;
  throw new Error('crypto.hkdf: not implemented in v0.1 α (see RFC 001 §4.2)');
}

/**
 * AEAD encrypt (ChaCha20-Poly1305, RFC 001 §4.4).
 * `aad` is `"v || type || session_id || nonce"` per the envelope spec.
 * `nonce` MUST be unique per (key, session) — 12 bytes recommended.
 */
export function encryptAEAD(
  plaintext: Bytes,
  key: Bytes,
  nonce: Bytes,
  aad: Bytes,
): AeadCiphertext {
  void plaintext;
  void key;
  void nonce;
  void aad;
  throw new Error('crypto.encryptAEAD: not implemented in v0.1 α (see RFC 001 §4.4)');
}

/** AEAD decrypt (inverse of {@link encryptAEAD}). */
export function decryptAEAD(
  ciphertext: AeadCiphertext,
  key: Bytes,
  aad: Bytes,
): Bytes {
  void ciphertext;
  void key;
  void aad;
  throw new Error('crypto.decryptAEAD: not implemented in v0.1 α (see RFC 001 §4.4)');
}

/** Ed25519 sign (RFC 001 §4.5). */
export function signEd25519(message: Bytes, secretKey: Ed25519Secret): Signature {
  void message;
  void secretKey;
  throw new Error('crypto.signEd25519: not implemented in v0.1 α (see RFC 001 §4.5)');
}

/** Ed25519 verify; constant-time on the noble side. */
export function verifyEd25519(
  message: Bytes,
  signature: Signature,
  publicKey: Key32,
): boolean {
  void message;
  void signature;
  void publicKey;
  throw new Error('crypto.verifyEd25519: not implemented in v0.1 α (see RFC 001 §4.5)');
}

/** blake3-256 of `data`; used for fingerprints + nonce derivation. */
export function blake3Hash(data: Bytes): Bytes {
  void data;
  throw new Error('crypto.blake3Hash: not implemented in v0.1 α (see RFC 001 §4.4)');
}

/** Canonical JSON for signing (RFC 001 §4.5). v0.2 β uses JCS. */
export function canonicalJson(value: unknown): string {
  // v0.1 α: structural placeholder. Real implementation requires
  // sorted keys, UTF-8, no insignificant whitespace. See RFC 8785 / JCS.
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalJson(v)).join(',') + ']';
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return (
    '{' +
    entries
      .map(([k, v]) => JSON.stringify(k) + ':' + canonicalJson(v))
      .join(',') +
    '}'
  );
}

/** Secure random bytes; thin wrapper so callers don't import `crypto` directly. */
export function randomBytes(length: number): Bytes {
  void length;
  throw new Error('crypto.randomBytes: not implemented in v0.1 α');
}
