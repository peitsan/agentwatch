/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * Wrapper around the browser's `crypto.subtle` Web Crypto API. v0.1
 * declares the function surface; bodies throw so callers cannot
 * accidentally rely on an unimplemented path. v0.2 will fill in the
 * X25519 / ChaCha20-Poly1305 / Ed25519 plumbing described in RFC §5.
 */

export type KeyPair = {
  readonly publicKey: CryptoKey;
  readonly privateKey: CryptoKey;
};

export async function generateKeyPair(): Promise<KeyPair> {
  // v0.1 α: throw so accidental callers fail loudly.
  throw new Error('crypto.generateKeyPair is not implemented in v0.1 α');
}

export async function encrypt(
  _plaintext: Uint8Array,
  _key: CryptoKey,
): Promise<Uint8Array> {
  void _plaintext;
  void _key;
  throw new Error('crypto.encrypt is not implemented in v0.1 α');
}

export async function decrypt(
  _ciphertext: Uint8Array,
  _key: CryptoKey,
): Promise<Uint8Array> {
  void _ciphertext;
  void _key;
  throw new Error('crypto.decrypt is not implemented in v0.1 α');
}

export async function sign(
  _payload: Uint8Array,
  _privateKey: CryptoKey,
): Promise<Uint8Array> {
  void _payload;
  void _privateKey;
  throw new Error('crypto.sign is not implemented in v0.1 α');
}

export async function verify(
  _payload: Uint8Array,
  _signature: Uint8Array,
  _publicKey: CryptoKey,
): Promise<boolean> {
  void _payload;
  void _signature;
  void _publicKey;
  throw new Error('crypto.verify is not implemented in v0.1 α');
}

export async function deriveSharedKey(
  _ourPrivate: CryptoKey,
  _theirPublic: CryptoKey,
): Promise<CryptoKey> {
  void _ourPrivate;
  void _theirPublic;
  throw new Error('crypto.deriveSharedKey is not implemented in v0.1 α');
}
