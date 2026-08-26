/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * Wire-level message encoding. v0.1 keeps the type surface aligned with
 * `daemon/src/shared/protocol.ts` (to be mirrored) but encode/decode are
 * no-ops. v0.2 will:
 *  - serialize envelopes as compact JSON,
 *  - apply ChaCha20-Poly1305 encryption from `store/crypto.ts`,
 *  - sign with the per-session Ed25519 key.
 */
export type ProtocolEnvelope = {
  readonly v: 1;
  readonly type: string;
  readonly sessionId: string | null;
  readonly payload: unknown;
};

export function encode(_envelope: ProtocolEnvelope): Uint8Array {
  void _envelope;
  // v0.1 α: throw so accidental transport use fails loudly.
  throw new Error('protocol.encode is not implemented in v0.1 α');
}

export function decode(_bytes: Uint8Array): ProtocolEnvelope {
  void _bytes;
  throw new Error('protocol.decode is not implemented in v0.1 α');
}

export function messageType(_envelope: ProtocolEnvelope): string {
  return _envelope.type;
}
