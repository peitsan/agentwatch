// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// Shared types for the relay. These mirror the wire protocol from RFC §6.2 and
// the peer model from §3.2 / §4.2. Implementation in v0.2 β stays minimal —
// full validation and canonicalization arrives in v1.0.

// ---------------------------------------------------------------------------
// Deployment mode
// ---------------------------------------------------------------------------

/**
 * Relay deployment mode (RFC §6.1).
 *
 * - `cloud`     — managed SaaS on Cloudflare Workers
 * - `self-host` — Docker Compose on customer infra (mTLS + optional SSO)
 * - `lan`       — direct LAN mode, bypasses relay; declared here for type
 *                 completeness with daemon/companion, NOT handled by this
 *                 service.
 */
export type Mode = 'cloud' | 'self-host' | 'lan';

// ---------------------------------------------------------------------------
// Peer model
// ---------------------------------------------------------------------------

/** Opaque peer identifier, minted by the daemon at pairing time (RFC §4.3). */
export type PeerId = string;

/**
 * What a peer is — daemon (user machine) or companion (mobile/PWA).
 * The relay itself does not police this beyond mTLS / API key — the kind is
 * informational and surfaces in admin / metrics output. RFC §3.2.
 */
export type PeerKind = 'daemon' | 'companion';

/** Public-key material published at /register. Bodies are hex/base64 per spec. */
export interface PeerInfo {
  peerId: PeerId;
  publicKey: string;
  kind: PeerKind;
  /** Last-seen epoch ms, maintained by the registry. */
  lastSeen: number;
  /** Optional client-supplied metadata (device name, OS). */
  meta?: {
    deviceName?: string;
    os?: string;
    appVersion?: string;
  };
}

/** Registration request body (POST /register). */
export interface RegisterRequest {
  peerId: PeerId;
  publicKey: string;
  kind: PeerKind;
  meta?: PeerInfo['meta'];
}

/** Registration response body. */
export interface RegisterResponse {
  ok: true;
  relayMode: Mode;
  relayVersion: string;
  /** Hint to client: which push channels this relay supports. */
  pushProviders: string[];
}

// ---------------------------------------------------------------------------
// wss wire protocol (RFC §6.2)
// ---------------------------------------------------------------------------

/**
 * One wss frame. `blob` is opaque base64 ciphertext — the relay NEVER decodes
 * it (RFC §6.4). Frame ordering is not guaranteed by the relay.
 *
 * `nonce` is optional in v0.2 β — the relay only echoes it back so the
 * sender can de-duplicate or correlate. The Cloud build (v0.3) will use it
 * for replay defense.
 */
export interface WssRelayMessage {
  v: 1;
  from: PeerId;
  to: PeerId;
  ts: number;
  blob: string;
  nonce?: string;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Stable string codes for the `code` field of an error response. */
export type ErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'method_not_allowed'
  | 'rate_limited'
  | 'internal_error'
  | 'not_implemented';

export interface ErrorResponse {
  ok: false;
  code: ErrorCode;
  message: string;
}
