// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// FCM push channel. See RFC §6.3.
//
// v0.1 α is a stub. Real implementation needs:
//   - Service-account JSON loaded via `wrangler secret` (Cloud) or env
//     (self-host) — relay must mint a short-lived OAuth2 token from it.
//   - HTTP v1 endpoint `https://fcm.googleapis.com/v1/projects/<id>/messages:send`.
//   - Retry with jitter on 5xx; immediate fail on 4xx (UNREGISTERED etc.).
//   - Companion device-token registration out-of-band (companion POSTs the
//     token at /register; relay stores it on PeerInfo.meta).
//
// Like apns.ts we deliberately do not pull in `firebase-admin` — the relay
// stays Web-Standards-only.

import type { PeerId } from '../types.js';

export interface FcmPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface FcmResult {
  ok: boolean;
  reason?: string;
  /** FCM-provided message name, useful for tracing. */
  messageName?: string;
}

/**
 * v0.1 α placeholder. Returns `{ ok: false, reason: 'not_implemented' }`.
 */
export async function sendFcm(
  _peerId: PeerId,
  _deviceToken: string,
  _payload: FcmPayload,
  _env: Env,
): Promise<FcmResult> {
  return { ok: false, reason: 'not_implemented' };
}
