// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Mutual-TLS verification for daemon / companion connections.
//
// Cloud mode (Cloudflare): the platform terminates TLS and forwards the
// client-cert fingerprint via request headers (`Cf-Client-Cert-Digest`).
// We treat that header as a stand-in for full mTLS verification — the
// upstream proxy is trusted to have already validated the chain.
//
// Self-host mode: nginx does the same. nginx sets `ssl_client_fingerprint`
// which we read from the `X-SSL-Client-Fingerprint` header.
//
// v0.1 α is a hard placeholder. We DO NOT enforce anything yet. The
// `verifyMtls()` function always returns `{ ok: true, peerId: null }` so
// dev / test traffic flows through. v1.0 must:
//   1. Validate the cert against a configured CA bundle.
//   2. Extract the `peerId` from the cert SAN / URI.
//   3. Reject connections whose peerId is not registered.
//
// See RFC §6.1, §6.2.

import type { PeerId } from '../types.js';

export interface MtlsContext {
  /** Best-effort stable identifier extracted from the cert. */
  peerId: PeerId | null;
  /** SHA-256 fingerprint of the client cert, hex. */
  fingerprint: string | null;
  /** DN / subject of the client cert. */
  subject: string | null;
}

export interface MtlsResult {
  ok: boolean;
  context: MtlsContext;
  reason?: string;
}

/**
 * Parse mTLS context out of a Workers Request. v0.1 α returns a stub.
 * Real implementation: read headers per mode, decode, hand to the
 * certificate verifier (Cloud: `cf-tls-client-auth`; self-host: nginx).
 */
export function verifyMtls(request: Request, _env: Env): MtlsResult {
  // Placeholder: pull the header Cloudflare/nginx would set, but do not
  // act on it. This keeps the API stable while v0.2 wires the verifier.
  const fingerprint =
    request.headers.get('Cf-Client-Cert-Digest') ??
    request.headers.get('X-SSL-Client-Fingerprint') ??
    null;

  // v0.1 α: every request passes. v1.0 will reject when fingerprint is
  // missing AND mTLS is required by mode.
  return {
    ok: true,
    context: { peerId: null, fingerprint, subject: null },
  };
}
