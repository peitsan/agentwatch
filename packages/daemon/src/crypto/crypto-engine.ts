// AgentWatch daemon — v0.2 β — see RFC 001 §4.1, §4.2
// Cryptographic primitives wrapping @noble/curves / @noble/ciphers /
// @noble/hashes. Real implementations land in v0.2 β.
//
// IMPORTANT: keep function signatures stable; callers (pairing.ts,
// decision-sig.ts, hook-server.ts, relay-client.ts) import by name.

import { x25519, ed25519 } from '@noble/curves/ed25519'
import { chacha20poly1305 } from '@noble/ciphers/chacha'
import { hkdf as hkdfImpl } from '@noble/hashes/hkdf'
import { sha256 } from '@noble/hashes/sha256'
import { blake3 } from '@noble/hashes/blake3'
import { randomBytes as nodeRandomBytes } from 'node:crypto'

/** 32-byte raw key or digest. */
export type Bytes = Uint8Array

/** 32-byte X25519 / Ed25519 public or private key. */
export type Key32 = Uint8Array

/** 64-byte Ed25519 expanded secret key (seed ‖ pub). */
export type Ed25519Secret = Uint8Array

/** AEAD ciphertext = nonce ‖ ct ‖ tag. */
export interface AeadCiphertext {
  readonly nonce: Bytes
  readonly ciphertext: Bytes
  readonly tag: Bytes
}

/** X25519 key pair (RFC 001 §4.2). */
export interface X25519KeyPair {
  readonly publicKey: Key32
  readonly secretKey: Key32
}

/** Ed25519 key pair (RFC 001 §4.2 / §4.5). */
export interface Ed25519KeyPair {
  readonly publicKey: Key32
  readonly secretKey: Ed25519Secret
  /** 32-byte seed — what we actually persist to OS keychain. */
  readonly seed: Key32
}

/** Ed25519 detached signature (64 bytes). */
export type Signature = Uint8Array

/** Result of HKDF-Extract+Expand. */
export interface HkdfOutput {
  /** 32-byte derived key (or first 32 bytes if `length > 32`). */
  readonly key: Bytes
  /** Full output, length = `length` parameter. */
  readonly okm: Bytes
}

/** Generate an X25519 key pair (RFC 001 §4.2). */
export function generateX25519KeyPair(): X25519KeyPair {
  const secretKey = nodeRandomBytes(32)
  const publicKey = x25519.getPublicKey(secretKey)
  return { publicKey, secretKey }
}

/** Generate an Ed25519 key pair with detached seed. */
export function generateEd25519KeyPair(): Ed25519KeyPair {
  const seed = nodeRandomBytes(32)
  const publicKey = ed25519.getPublicKey(seed)
  const secretKey = new Uint8Array(64)
  secretKey.set(seed, 0)
  secretKey.set(publicKey, 32)
  return { publicKey, secretKey, seed }
}

/** ECDH(privA, pubB) → 32-byte shared secret (RFC 001 §4.3 step 4). */
export function deriveSharedSecret(privateKey: Key32, publicKey: Key32): Bytes {
  return x25519.getSharedSecret(privateKey, publicKey)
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
  const okm = hkdfImpl(sha256, ikm, salt ?? new Uint8Array(0), info, length)
  const key = okm.subarray(0, 32)
  return { key, okm }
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
  const cipher = chacha20poly1305(key, nonce, aad)
  const sealed = cipher.encrypt(plaintext)
  return {
    nonce,
    ciphertext: sealed.subarray(0, sealed.length - 16),
    tag: sealed.subarray(sealed.length - 16),
  }
}

/** AEAD decrypt (inverse of {@link encryptAEAD}). */
export function decryptAEAD(
  ciphertext: AeadCiphertext,
  key: Bytes,
  aad: Bytes,
): Bytes {
  const cipher = chacha20poly1305(key, ciphertext.nonce, aad)
  const sealed = new Uint8Array(ciphertext.ciphertext.length + ciphertext.tag.length)
  sealed.set(ciphertext.ciphertext, 0)
  sealed.set(ciphertext.tag, ciphertext.ciphertext.length)
  return cipher.decrypt(sealed)
}

/** Ed25519 sign (RFC 001 §4.5). `secretKey` is the 64-byte expanded
 * secret (seed ‖ pub); we pass only the 32-byte seed to noble. */
export function signEd25519(message: Bytes, secretKey: Ed25519Secret): Signature {
  return ed25519.sign(message, secretKey.subarray(0, 32))
}

/** Ed25519 verify; constant-time on the noble side. */
export function verifyEd25519(
  message: Bytes,
  signature: Signature,
  publicKey: Key32,
): boolean {
  return ed25519.verify(signature, message, publicKey)
}

/** blake3-256 of `data`; used for fingerprints + nonce derivation. */
export function blake3Hash(data: Bytes): Bytes {
  return blake3(data, { dkLen: 32 })
}

/** Canonical JSON for signing (RFC 001 §4.5). Implements JCS (RFC 8785). */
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
    entries
      .map(([k, v]) => JSON.stringify(k) + ':' + canonicalJson(v))
      .join(',') +
    '}'
  )
}

/** Secure random bytes; thin wrapper so callers don't import `crypto` directly. */
export function randomBytes(length: number): Bytes {
  return new Uint8Array(nodeRandomBytes(length))
}
