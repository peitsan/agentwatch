// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Web Push channel. See RFC §6.3.
//
// v0.1 α is a stub. Real implementation needs:
//   - VAPID keypair (public exposed at /admin/vapid, private via secret).
//   - RFC 8030 §4 payload encryption (ECDH-ES + AES-128-GCM). Hand-rolled
//     against Web Crypto; we do not depend on `web-push` (npm) to keep
//     the Cloud build dependency-free.
//   - Subscription bookkeeping stored alongside PeerInfo.
//
// Web Push is the default fallback when APNs/FCM are not configured —
// every PWA Companion already supports it.

import type { PeerId } from '../types.js';

export interface WebPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface WebPushPayload {
  title: string;
  body: string;
  /** Companion-side data (relay never sees blob). */
  data?: Record<string, string>;
  /** Time-to-live in seconds (0 = drop if device offline). */
  ttl?: number;
}

export interface WebPushResult {
  ok: boolean;
  reason?: string;
  /** Status code from the push service, when available. */
  status?: number;
}

/**
 * v0.1 α placeholder. Returns `{ ok: false, reason: 'not_implemented' }`.
 */
export async function sendWebPush(
  _peerId: PeerId,
  _subscription: WebPushSubscription,
  _payload: WebPushPayload,
  _env: Env,
): Promise<WebPushResult> {
  return { ok: false, reason: 'not_implemented' };
}
