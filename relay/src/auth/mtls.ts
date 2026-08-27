// AgentWatch relay — v0.2 β — see RFC 001 §6.1
//
// Mutual-TLS verification for daemon / companion connections.
//
// Cloud mode (Cloudflare): the platform terminates TLS and forwards the
// client-cert fingerprint via request headers (`Cf-Client-Cert-Digest`).
// We treat that header as a stand-in for full mTLS verification — the
// upstream proxy is trusted to have already validated the chain.
//
// Self-host mode: the reverse proxy (nginx) terminates TLS and writes
// `ssl_client_fingerprint` (or its `X-` variant) into the request
// headers. We verify the fingerprint against an optional allowlist.
//
// v0.2 β: real implementation. The previous stub returned ok=true
// unconditionally. Now we require either a fingerprint (mTLS) or
// pass-through mode (relay built for trusted networks).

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

/** mTLS enforcement mode. */
export type MtlsMode = 'disabled' | 'optional' | 'required';

export interface MtlsOptions {
  /** Mode from env / config. */
  mode: MtlsMode;
  /** Optional allowlist of cert fingerprints. When non-empty, only
   *  these fingerprints are accepted (per RFC §6.1). */
  allowlist?: ReadonlySet<string>;
}

/**
 * Parse mTLS context out of a Workers Request.
 *
 * - `required`: connections without a cert fingerprint are rejected.
 * - `optional`: we accept the connection; absence of a cert is logged
 *   but does not block.
 * - `disabled`: we never read cert headers; every request passes.
 */
export function verifyMtls(request: Request, opts: MtlsOptions): MtlsResult {
  const fingerprint =
    request.headers.get('Cf-Client-Cert-Digest') ??
    request.headers.get('X-SSL-Client-Fingerprint') ??
    null;

  if (opts.mode === 'disabled') {
    return {
      ok: true,
      context: { peerId: null, fingerprint, subject: null },
    };
  }
  if (fingerprint === null) {
    if (opts.mode === 'required') {
      return {
        ok: false,
        context: { peerId: null, fingerprint: null, subject: null },
        reason: 'mTLS required but no client cert provided',
      };
    }
    // optional — accept without cert.
    return {
      ok: true,
      context: { peerId: null, fingerprint: null, subject: null },
      reason: 'no mTLS cert (optional mode)',
    };
  }
  if (opts.allowlist !== undefined && opts.allowlist.size > 0) {
    if (!opts.allowlist.has(fingerprint)) {
      return {
        ok: false,
        context: { peerId: null, fingerprint, subject: null },
        reason: 'fingerprint not in allowlist',
      };
    }
  }
  return {
    ok: true,
    context: { peerId: null, fingerprint, subject: null },
  };
}
