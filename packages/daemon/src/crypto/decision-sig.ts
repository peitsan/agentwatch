// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.5
// Decision signature: companion signs a canonical-JSON envelope of
// (decision, request_id, nonce, ts, device_id) with its Ed25519 priv.
// Daemon verifies the signature against the persisted companion pubkey,
// checks the nonce has not been used (48h LRU), and that |ts - now| ≤ 5min.
//
// v0.1 α STATUS: typed stubs; real signature verification is gated on
// crypto-engine.ts (v0.2 β).

import type { ApprovalResponseBody } from '../shared/protocol.js';
import type { Bytes, Ed25519Secret, Key32, Signature } from './crypto-engine.js';

/** Result of {@link verifyDecision} on a valid decision. */
export interface DecisionAccept {
  readonly ok: true;
  readonly body: ApprovalResponseBody;
}

/** Result of {@link verifyDecision} on an invalid decision. */
export interface DecisionReject {
  readonly ok: false;
  readonly reason: 'bad_signature' | 'unknown_peer' | 'replay' | 'stale_ts' | 'malformed';
}

export type DecisionVerification = DecisionAccept | DecisionReject;

/** Build the canonical message to sign (RFC 001 §4.5). */
export function decisionMessage(body: ApprovalResponseBody): Bytes {
  // The signed bytes are canonical_json of { decision, request_id, nonce, ts, device_id }.
  // We re-export a helper here so companion clients and daemon share the exact format.
  const { kind: _ignored, sig: _sig, note: _note, ...signable } = body;
  // crypto-engine.canonicalJson is JCS-shaped; v0.2 β uses RFC 8785.
  // v0.1 α: use the local minimal implementation via direct JSON.stringify
  // of the sorted, signable payload.
  const sorted = Object.keys(signable).sort();
  const obj: Record<string, unknown> = {};
  for (const k of sorted) obj[k] = (signable as Record<string, unknown>)[k];
  return new TextEncoder().encode(JSON.stringify(obj));
}

/** Sign a decision (companion side). */
export function signDecision(
  body: ApprovalResponseBody,
  secretKey: Ed25519Secret,
): Signature {
  // v0.2 β: const msg = decisionMessage(body); return signEd25519(msg, secretKey);
  void body;
  void secretKey;
  throw new Error('signDecision: not implemented in v0.1 α (see RFC 001 §4.5)');
}

/**
 * Verify a decision signature. Daemon side.
 * Implementations MUST check nonce replay, peer trust, and timestamp.
 */
export function verifyDecision(
  body: ApprovalResponseBody,
  signature: Signature,
  peerPubKey: Key32,
  _opts: { now: number; nonceSeen: (nonce: string) => boolean } = {
    now: Date.now(),
    nonceSeen: () => false,
  },
): DecisionVerification {
  void body;
  void signature;
  void peerPubKey;
  void _opts;
  throw new Error('verifyDecision: not implemented in v0.1 α (see RFC 001 §4.5)');
}
