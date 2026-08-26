/**
 * v0.2 β — see RFC 001 §5, §7.1
 *
 * Thin wrapper around the browser's `crypto.subtle` Web Crypto API.
 *
 * v0.2 β deviation from RFC: `crypto.subtle` does not yet ship
 * X25519 / ChaCha20-Poly1305 in a baseline-stable way across Chrome /
 * Safari / Firefox, so we use:
 *   - ECDH on P-256 instead of X25519 key agreement
 *   - AES-GCM instead of ChaCha20-Poly1305 for AEAD
 *   - HKDF-SHA-256 for session-key derivation
 *   - Ed25519 for signatures (already in baseline)
 *
 * v0.3 will swap in `@noble/curves` for X25519 / Ed25519 + ChaCha
 * once the Web Crypto gap closes (or when we accept the dependency).
 */

export type KeyPair = {
  readonly publicKey: CryptoKey;
  readonly privateKey: CryptoKey;
};

export type EcdhKeyPair = KeyPair;
export type Ed25519KeyPair = KeyPair;

/** En-/decryption + MAC key derived from a shared secret. */
export type SessionKey = CryptoKey;

/* ------------------------------------------------------------------ */
/* ECDH (P-256) key agreement                                          */
/* ------------------------------------------------------------------ */

export async function generateX25519KeyPair(): Promise<EcdhKeyPair> {
  return generateEcdhP256KeyPair();
}

export async function generateEcdhP256KeyPair(): Promise<EcdhKeyPair> {
  const subtle = requireSubtle();
  const keyPair = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    /* extractable */ true,
    ['deriveKey', 'deriveBits'],
  );
  return { publicKey: keyPair.publicKey, privateKey: keyPair.privateKey };
}

export async function deriveSharedSecret(
  ourPrivate: CryptoKey,
  theirPublic: CryptoKey,
): Promise<ArrayBuffer> {
  const subtle = requireSubtle();
  return subtle.deriveBits(
    { name: 'ECDH', public: theirPublic },
    ourPrivate,
    256,
  );
}

/**
 * Derive an AES-GCM key from a raw shared secret using HKDF-SHA-256.
 * `info` is bound to the protocol role / session id; `salt` should be
 * a per-session random 16 bytes; the resulting key is 256-bit.
 */
export async function hkdf(
  secret: ArrayBuffer,
  info: ArrayBuffer | Uint8Array | string,
  len: 16 | 32,
  salt?: ArrayBuffer | Uint8Array,
): Promise<ArrayBuffer> {
  const subtle = requireSubtle();
  const ikm = await subtle.importKey(
    'raw',
    secret,
    { name: 'HKDF' },
    false,
    ['deriveBits'],
  );
  const saltBuf = toBuffer(salt ?? new Uint8Array(0));
  const infoBuf = typeof info === 'string'
    ? new TextEncoder().encode(info).buffer as ArrayBuffer
    : toBuffer(info);
  const bits = len * 8;
  return subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: saltBuf, info: infoBuf },
    ikm,
    bits,
  );
}

/**
 * Convenience: derive an importable AES-GCM key from a shared secret.
 * The key can be passed directly to `encryptAEAD` / `decryptAEAD`.
 */
export async function deriveSessionKey(
  sharedSecret: ArrayBuffer,
  info: string,
): Promise<SessionKey> {
  const subtle = requireSubtle();
  const raw = await hkdf(sharedSecret, info, 32);
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/* ------------------------------------------------------------------ */
/* AES-GCM authenticated encryption                                    */
/* ------------------------------------------------------------------ */

export type AeadCiphertext = {
  /** 12-byte IV / nonce. */
  readonly iv: Uint8Array;
  /** Ciphertext including the GCM authentication tag. */
  readonly ct: Uint8Array;
};

export async function encryptAEAD(
  plaintext: Uint8Array,
  key: CryptoKey,
  aad?: Uint8Array | string,
): Promise<AeadCiphertext> {
  const subtle = requireSubtle();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aadBuf = aadToBuffer(aad);
  const ctBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aadBuf },
    key,
    toBuffer(plaintext),
  );
  return { iv, ct: new Uint8Array(ctBuf) };
}

export async function decryptAEAD(
  ciphertext: AeadCiphertext | { iv: Uint8Array; ct: Uint8Array },
  key: CryptoKey,
  aad?: Uint8Array | string,
): Promise<Uint8Array> {
  const subtle = requireSubtle();
  const aadBuf = aadToBuffer(aad);
  const ptBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: toBuffer(ciphertext.iv), additionalData: aadBuf },
    key,
    toBuffer(ciphertext.ct),
  );
  return new Uint8Array(ptBuf);
}

/* ------------------------------------------------------------------ */
/* Ed25519 signatures                                                  */
/* ------------------------------------------------------------------ */

export async function generateEd25519KeyPair(): Promise<Ed25519KeyPair> {
  const subtle = requireSubtle();
  const kp = await subtle.generateKey(
    { name: 'Ed25519' },
    /* extractable */ true,
    ['sign', 'verify'],
  );
  return { publicKey: kp.publicKey, privateKey: kp.privateKey };
}

export async function signEd25519(
  msg: Uint8Array | string,
  privateKey: CryptoKey,
): Promise<Uint8Array> {
  const subtle = requireSubtle();
  const sig = await subtle.sign(
    { name: 'Ed25519' },
    privateKey,
    typeof msg === 'string' ? new TextEncoder().encode(msg) : toBuffer(msg),
  );
  return new Uint8Array(sig);
}

export async function verifyEd25519(
  signature: Uint8Array,
  msg: Uint8Array | string,
  publicKey: CryptoKey,
): Promise<boolean> {
  const subtle = requireSubtle();
  return subtle.verify(
    { name: 'Ed25519' },
    publicKey,
    typeof msg === 'string' ? new TextEncoder().encode(msg) : toBuffer(msg),
    toBuffer(signature),
  );
}

/* ------------------------------------------------------------------ */
/* Key import / export helpers                                         */
/* ------------------------------------------------------------------ */

/**
 * Export a public key as raw bytes (P-256 → 65-byte uncompressed,
 * Ed25519 → 32-byte raw point). Useful for the QR pairing payload
 * and for sending keys to the daemon in `register`.
 */
export async function exportPublicKeyRaw(key: CryptoKey): Promise<Uint8Array> {
  const subtle = requireSubtle();
  const buf = await subtle.exportKey('raw', key);
  return new Uint8Array(buf);
}

/** Import an Ed25519 / P-256 public key from raw bytes. */
export async function importPublicKeyRaw(
  bytes: Uint8Array,
  algo: 'Ed25519' | 'ECDH-P256',
): Promise<CryptoKey> {
  const subtle = requireSubtle();
  if (algo === 'Ed25519') {
    return subtle.importKey('raw', toBuffer(bytes), { name: 'Ed25519' }, true, [
      'verify',
    ]);
  }
  return subtle.importKey(
    'raw',
    toBuffer(bytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );
}

/**
 * Hash arbitrary bytes with SHA-256. Used for SAS / fingerprint
 * derivation after the ECDH exchange.
 */
export async function sha256(input: Uint8Array | string): Promise<Uint8Array> {
  const subtle = requireSubtle();
  const buf = await subtle.digest(
    'SHA-256',
    typeof input === 'string' ? new TextEncoder().encode(input) : toBuffer(input),
  );
  return new Uint8Array(buf);
}

/* ------------------------------------------------------------------ */
/* Low-level helpers                                                   */
/* ------------------------------------------------------------------ */

function requireSubtle(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      'crypto.subtle is unavailable — Web Push / Web Crypto require a secure context (https or localhost).',
    );
  }
  return crypto.subtle;
}

function toBuffer(input: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (input instanceof ArrayBuffer) return input;
  // Slice the underlying buffer to a fresh ArrayBuffer.
  const out = new ArrayBuffer(input.byteLength);
  new Uint8Array(out).set(input);
  return out;
}

function aadToBuffer(aad: Uint8Array | string | undefined): ArrayBuffer | undefined {
  if (aad === undefined) return undefined;
  if (typeof aad === 'string') {
    return new TextEncoder().encode(aad).buffer as ArrayBuffer;
  }
  return toBuffer(aad);
}
