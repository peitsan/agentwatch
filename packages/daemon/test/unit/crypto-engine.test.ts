// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.1, §4.2
// Unit tests for the crypto-engine façade. v0.1 α only asserts that the
// module loads and exports the documented surface; real crypto lands in
// v0.2 β after the third-party audit (RFC 001 §10.3).

import { describe, expect, it } from 'vitest';

import {
  blake3Hash,
  canonicalJson,
  decryptAEAD,
  deriveSharedSecret,
  encryptAEAD,
  generateEd25519KeyPair,
  generateX25519KeyPair,
  hkdf,
  randomBytes,
  signEd25519,
  verifyEd25519,
  type Bytes,
} from '../../src/crypto/crypto-engine.js';

describe('crypto/crypto-engine — v0.1 α surface', () => {
  it('exports the documented primitives', () => {
    expect(typeof generateX25519KeyPair).toBe('function');
    expect(typeof generateEd25519KeyPair).toBe('function');
    expect(typeof deriveSharedSecret).toBe('function');
    expect(typeof hkdf).toBe('function');
    expect(typeof encryptAEAD).toBe('function');
    expect(typeof decryptAEAD).toBe('function');
    expect(typeof signEd25519).toBe('function');
    expect(typeof verifyEd25519).toBe('function');
    expect(typeof blake3Hash).toBe('function');
    expect(typeof randomBytes).toBe('function');
    expect(typeof canonicalJson).toBe('function');
  });

  it('canonicalJson is stable for object key order', () => {
    const a = canonicalJson({ b: 1, a: 2 });
    const b = canonicalJson({ a: 2, b: 1 });
    expect(a).toBe(b);
  });

  it('canonicalJson round-trips primitives', () => {
    expect(canonicalJson(1)).toBe('1');
    expect(canonicalJson('x')).toBe('"x"');
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson(true)).toBe('true');
  });

  it.todo('generateX25519KeyPair returns a 32-byte secret + 32-byte public (v0.2 β)');
  it.todo('deriveSharedSecret is symmetric for matching keypairs (v0.2 β)');
  it.todo('hkdf output matches RFC 5869 test vector (v0.2 β)');
  it.todo('encryptAEAD/decryptAEAD round-trip with random nonce (v0.2 β)');
  it.todo('signEd25519/verifyEd25519 reject tampered messages (v0.2 β)');

  it('typed Bytes alias resolves to Uint8Array at runtime', () => {
    const sample: Bytes = new Uint8Array([1, 2, 3]);
    expect(sample).toBeInstanceOf(Uint8Array);
    expect(sample.byteLength).toBe(3);
  });
});
