/**
 * v0.2 β — see RFC 001 §6.2
 *
 * Wire-level message encoding for the AgentWatch companion.
 *
 * Envelope shape (matches `daemon/src/shared/protocol.ts`):
 *
 *   {
 *     v:        1,
 *     from:     "<peer-id>",
 *     to:       "<peer-id>",
 *     ts:       <unix-ms>,
 *     type:     "register" | "approval.request" | "approval.decision"
 *               | "approval.ack" | "session.list" | "session.update"
 *               | "transcript.delta" | "panic" | "error" | ...,
 *     payload:  <opaque JSON>,
 *     sig?:     "<base64 ed25519 over canonical(envelope) sans sig>"
 *   }
 *
 * v0.2 β simplification: encryption at the envelope level is performed by
 * `store/crypto.ts` before calling `encode`; `encode` therefore only
 * handles JSON ⇄ bytes and a stable canonicalization for signing.
 *
 * v0.3 will move encryption *inside* the envelope (the relay will see an
 * opaque `blob` only, see RFC §6.2). The current scheme keeps a plain
 * `type` and `payload` so the daemon can already route by message type
 * even before crypto lands.
 */
export type ProtocolVersion = 1;

export type ProtocolEnvelope = {
  readonly v: ProtocolVersion;
  readonly from: string;
  readonly to: string;
  readonly ts: number;
  readonly type: string;
  readonly payload: unknown;
  readonly sig?: string;
};

const ENVELOPE_VERSION: ProtocolVersion = 1;

/**
 * Construct a fresh envelope. `ts` defaults to `Date.now()`.
 * The signature slot is left empty — callers sign after encoding.
 */
export function makeEnvelope(
  partial: Omit<ProtocolEnvelope, 'v' | 'ts'> & { ts?: number },
): ProtocolEnvelope {
  return {
    v: ENVELOPE_VERSION,
    ts: partial.ts ?? Date.now(),
    from: partial.from,
    to: partial.to,
    type: partial.type,
    payload: partial.payload,
    sig: partial.sig,
  };
}

/**
 * Serialize an envelope to bytes. The output is compact JSON; the
 * daemon and relay use the same `JSON.stringify` rules.
 */
export function encode(envelope: ProtocolEnvelope): Uint8Array {
  const json = JSON.stringify(envelope);
  return new TextEncoder().encode(json);
}

/**
 * Parse a previously encoded envelope. Throws if the bytes are not
 * valid JSON or the `v` field is missing/wrong. We deliberately do NOT
 * enforce a single `v` value here so future versions can still read
 * the bytes; version-specific fields are the caller's responsibility.
 */
export function decode(bytes: Uint8Array): ProtocolEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch (err) {
    throw new Error(
      `protocol.decode: invalid JSON: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
  if (!isEnvelopeShape(parsed)) {
    throw new Error('protocol.decode: bytes did not match envelope shape');
  }
  return parsed;
}

/** Convenience accessor used by the store / tests. */
export function messageType(envelope: ProtocolEnvelope): string {
  return envelope.type;
}

function isEnvelopeShape(value: unknown): value is ProtocolEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.v === ENVELOPE_VERSION &&
    typeof v.from === 'string' &&
    typeof v.to === 'string' &&
    typeof v.ts === 'number' &&
    typeof v.type === 'string' &&
    'payload' in v
  );
}
