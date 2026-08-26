// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// APNs push channel. See RFC §6.3 — `AW_RELAY_PUSH_PROVIDER=apns,webpush`.
//
// v0.1 α is a stub. The real implementation needs:
//   - Apple Developer account + APNs auth key (.p8) wired via `wrangler secret`.
//   - Token-based HTTP/2 client (no `node-fetch`; use Web Streams + fetch).
//   - Device-token bookkeeping stored in KV / D1 (RFC §3.2, relay does not
//     store business data — but device tokens are peer metadata, not payload).
//   - Per-peer rate limiting (Apple enforces their own; we add a guard).
//
// We deliberately do not import `@parse/node-apn` or similar — the relay
// must stay minimal and the Cloud build has no npm surface (Web Standards
// only, per the constraints in the v0.1 α task brief).

import type { PeerId } from '../types.js';

export interface ApnsPayload {
  /** Always "you have a pending message" — relay does not see blob contents. */
  alert: { title: string; body: string };
  /** Custom data the companion reads client-side. */
  custom?: Record<string, string>;
}

/** Result of a single APNs delivery attempt. */
export interface ApnsResult {
  ok: boolean;
  /** Apple-provided reason on failure, e.g. `BadDeviceToken`. */
  reason?: string;
}

/**
 * v0.1 α placeholder. Always returns `{ ok: false, reason: 'not_implemented' }`.
 * The signature is stable so /admin and the wake-up path can call it.
 */
export async function sendApns(
  _peerId: PeerId,
  _deviceToken: string,
  _payload: ApnsPayload,
  _env: Env,
): Promise<ApnsResult> {
  return { ok: false, reason: 'not_implemented' };
}
