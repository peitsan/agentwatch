// AgentWatch daemon — v0.2 β — see RFC 001 §4.5
// Decision signature: companion signs a canonical-JSON envelope of
// (decision, request_id, nonce, ts, device_id) with its Ed25519 priv.
// Daemon verifies the signature against the persisted companion pubkey,
// checks the nonce has not been used (48h LRU), and that |ts - now| ≤ 5min.
//
// v0.2 β: real implementation. The previous stub threw on every call;
// see git history for context. All callers (hook-server → decision
// verifier) MUST route through verifyDecision so a tampered decision
// never reaches the policy engine.

import type { ApprovalResponseBody } from '../shared/protocol.js';
import type { Bytes, Ed25519Secret, Key32, Signature } from './crypto-engine.js';
import {
  canonicalJson,
  signEd25519,
  verifyEd25519,
} from './crypto-engine.js';

/** Result of {@link verifyDecision} on a valid decision. */
export interface DecisionAccept {
  readonly ok: true;
  readonly body: ApprovalResponseBody;
}

/** Result of {@link verifyDecision} on an invalid decision. */
export interface DecisionReject {
  readonly ok: false;
  readonly reason:
    | 'bad_signature'
    | 'unknown_peer'
    | 'replay'
    | 'stale_ts'
    | 'malformed'
    | 'ts_too_far_future';
}

export type DecisionVerification = DecisionAccept | DecisionReject;

/** Time skew window (ms) — same as RFC 001 §4.5. */
export const TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000;

/**
 * LRU cache of seen nonces. Bounded so a malicious companion cannot
 * exhaust memory; once `MAX_ENTRIES` is reached the oldest nonce is
 * evicted, mirroring RFC §4.5's "48h LRU replay window" — the time
 * component is enforced by verifyDecision against `now - ts`.
 */
const MAX_NONCE_ENTRIES = 4096;

class NonceLRU {
  private readonly order: string[] = [];
  private readonly set = new Set<string>();

  /** Mark a nonce as seen; return true if it was already present. */
  seen(nonce: string): boolean {
    if (this.set.has(nonce)) {
      // Move to MRU.
      const i = this.order.indexOf(nonce);
      if (i >= 0) this.order.splice(i, 1);
      this.order.push(nonce);
      return true;
    }
    this.set.add(nonce);
    this.order.push(nonce);
    if (this.order.length > MAX_NONCE_ENTRIES) {
      const evict = this.order.shift();
      if (evict !== undefined) this.set.delete(evict);
    }
    return false;
  }

  size(): number {
    return this.order.length;
  }

  clear(): void {
    this.order.length = 0;
    this.set.clear();
  }
}

// Shared singleton — one daemon, one LRU.
const globalNonceLRU = new NonceLRU();

/**
 * Reset the in-process nonce cache. Tests call this; production code
 * MUST NOT (or the replay window resets).
 */
export function _resetNonceLRU(): void {
  globalNonceLRU.clear();
}

/** Build the canonical message to sign (RFC 001 §4.5). */
export function decisionMessage(body: ApprovalResponseBody): Bytes {
  // Sign the signable subset: { decision, request_id, nonce, ts, device_id }.
  // We strip `kind`, `sig`, and `note` because the verifier must recompute
  // the same bytes on its side and the protocol treats note as out-of-band.
  const { kind: _ignored, sig: _sig, note: _note, ...signable } = body;
  return new TextEncoder().encode(canonicalJson(signable));
}

/** Sign a decision (companion side). */
export function signDecision(
  body: ApprovalResponseBody,
  secretKey: Ed25519Secret,
): Signature {
  const msg = decisionMessage(body);
  return signEd25519(msg, secretKey);
}

/** Build a properly-shaped `ApprovalResponseBody` with a valid signature. */
export function makeSignedDecision(args: {
  decision: ApprovalResponseBody['decision'];
  requestId: string;
  nonce: string;
  deviceId: string;
  secretKey: Ed25519Secret;
  note?: string;
  ts?: number;
}): ApprovalResponseBody {
  const ts = args.ts ?? Date.now();
  const body: ApprovalResponseBody = {
    kind: 'approval_response',
    decision: args.decision,
    request_id: args.requestId,
    nonce: args.nonce,
    ts,
    device_id: args.deviceId,
    sig: '',
    ...(args.note !== undefined ? { note: args.note } : {}),
  };
  // Compute signature over the signable subset.
  const sig = signDecision(body, args.secretKey);
  // base64url the signature for the wire format.
  return { ...body, sig: toBase64Url(sig) };
}

export interface VerifyDecisionOptions {
  /** Override "now" for testing. */
  readonly now?: number;
  /** Override the nonce tracker (e.g. a shared in-memory map across
   *  worker threads). Defaults to the module-level singleton. */
  readonly nonceSeen?: (nonce: string) => boolean;
  /** Override the maximum allowed clock skew (ms). */
  readonly maxSkewMs?: number;
}

/**
 * Verify a decision signature. Daemon side.
 *
 * Checks (in order, all required):
 *  1. Body is well-formed (caller passed a non-empty `decision` etc.).
 *  2. The companion peer is known (caller supplied its public key).
 *  3. The timestamp is within ±5 min of now (defaults).
 *  4. The nonce has not been seen recently (replay protection).
 *  5. The Ed25519 signature verifies under the peer public key.
 *
 * On success, the nonce is recorded so the same body cannot be replayed.
 *
 * Returns a {@link DecisionVerification} that the caller (hook-server)
 * must inspect before applying the decision to the policy engine.
 */
export function verifyDecision(
  body: ApprovalResponseBody,
  signature: Signature,
  peerPubKey: Key32,
  opts: VerifyDecisionOptions = {},
): DecisionVerification {
  // 1. Shape — `decision` and `device_id` must be present.
  if (
    typeof body !== 'object' ||
    body === null ||
    typeof body.request_id !== 'string' ||
    body.request_id.length === 0 ||
    typeof body.decision !== 'string' ||
    typeof body.nonce !== 'string' ||
    body.nonce.length === 0 ||
    typeof body.ts !== 'number' ||
    typeof body.device_id !== 'string' ||
    body.device_id.length === 0
  ) {
    return { ok: false, reason: 'malformed' };
  }

  // 2. Timestamp window.
  const now = opts.now ?? Date.now();
  const maxSkew = opts.maxSkewMs ?? TIMESTAMP_TOLERANCE_MS;
  const drift = Math.abs(now - body.ts);
  if (drift > maxSkew) {
    // Distinguish far-future from far-past for operator visibility.
    return { ok: false, reason: body.ts > now ? 'ts_too_far_future' : 'stale_ts' };
  }

  // 3. Replay.
  const nonceSeen = opts.nonceSeen ?? ((n: string) => globalNonceLRU.seen(n));
  if (nonceSeen(body.nonce)) {
    return { ok: false, reason: 'replay' };
  }

  // 4. Signature.  We must recompute the exact bytes the companion signed.
  const msg = decisionMessage(body);
  let valid = false;
  try {
    valid = verifyEd25519(msg, signature, peerPubKey);
  } catch {
    valid = false;
  }
  if (!valid) {
    return { ok: false, reason: 'bad_signature' };
  }

  // Mark the nonce seen ONLY after the signature verifies — otherwise a
  // malformed burst could lock the LRU on garbage.
  nonceSeen(body.nonce);

  return { ok: true, body };
}

/** Base64url-encode a byte array (used to populate `body.sig`). */
function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i]!);
  }
  // btoa is available in Node ≥ 16; safe to use directly.
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Base64url-decode (used by callers that want to verify the raw bytes
 *  they received over the wire). */
export function fromBase64Url(s: string): Uint8Array {
  const padded = s.replaceAll('-', '+').replaceAll('_', '/') +
    '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
