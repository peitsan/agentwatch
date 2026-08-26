// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §3, §4.4, §4.5
// Wire protocol types shared between daemon (Node) and Companion clients
// (iOS / Android / PWA). Keep this file dependency-free so it can be copied
// verbatim into Swift / Kotlin / TypeScript clients.

/**
 * Protocol version negotiated during pairing.
 * Bump on breaking changes; minor additions are backwards compatible.
 */
export const PROTOCOL_VERSION = 1 as const;

/** Risk tier assigned to a permission request (RFC 001 §4.5 / §5.3). */
export const RiskTier = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
} as const;
export type RiskTier = (typeof RiskTier)[keyof typeof RiskTier];

/** Decision value carried in {@link DecisionPayload} (RFC 001 §4.5). */
export const DecisionValue = {
  ALLOW: 'allow',
  DENY: 'deny',
  ALWAYS_ALLOW: 'always_allow',
} as const;
export type DecisionValue = (typeof DecisionValue)[keyof typeof DecisionValue];

/** Top-level wss message envelope relayed by the Relay / LAN server. */
export const WssMessageType = {
  /** Daemon → Companion: new permission request awaiting decision. */
  APPROVAL_REQUEST: 'approval_request',
  /** Companion → Daemon: signed decision for a permission request. */
  APPROVAL_RESPONSE: 'approval_response',
  /** Companion → Daemon: free-form user message into a controller session. */
  USER_MESSAGE: 'user_message',
  /** Daemon → Companion: session lifecycle / transcript delta event. */
  SESSION_EVENT: 'session_event',
  /** Companion → Daemon: pair-confirm (carries companion signature of challenge). */
  PAIR_CONFIRM: 'pair_confirm',
  /** Daemon → Companion: key rotation / protocol version negotiation. */
  HELLO: 'hello',
  /** Daemon → Companion: keep-alive ping. */
  PING: 'ping',
  /** Daemon → Companion: keep-alive pong. */
  PONG: 'pong',
} as const;
export type WssMessageType = (typeof WssMessageType)[keyof typeof WssMessageType];

/**
 * Wss envelope (RFC 001 §4.4).
 * `payload` is the base64-encoded ChaCha20-Poly1305 ciphertext of
 * canonical_json(MessageBody), encrypted with the session subkey.
 * AAD for AEAD = `v || type || session_id || nonce`.
 */
export interface WssMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: WssMessageType;
  readonly session_id: string;
  /** blake3-256 hex digest; globally monotonic, 48h LRU replay window. */
  readonly nonce: string;
  /** Unix milliseconds when the envelope was created. */
  readonly ts: number;
  /** base64 ciphertext of MessageBody. */
  readonly payload: string;
}

/** Body types after the envelope is decrypted (RFC 001 §4.4). */
export type MessageBody =
  | ApprovalRequestBody
  | ApprovalResponseBody
  | UserMessageBody
  | SessionEventBody
  | PairConfirmBody
  | HelloBody;

/** Body of {@link WssMessageType.APPROVAL_REQUEST}. */
export interface ApprovalRequestBody {
  readonly kind: 'approval_request';
  readonly request_id: string;
  readonly tool: string;
  readonly args: Record<string, unknown>;
  /** Command / file preview shown in Companion UI. */
  readonly preview: string;
  readonly risk: RiskTier;
  /** Pre-computed fingerprint (e.g. `blake3(canonical_json(args))`). */
  readonly fingerprint: string;
  /** Optional structured file diff (Edit / Write / MultiEdit). */
  readonly diff?: FileDiff;
  /** ms since epoch when request was queued. */
  readonly queued_at: number;
}

export interface FileDiff {
  readonly path: string;
  readonly before: string | null;
  readonly after: string | null;
}

/** Body of {@link WssMessageType.APPROVAL_RESPONSE} (RFC 001 §4.5). */
export interface ApprovalResponseBody {
  readonly kind: 'approval_response';
  readonly decision: DecisionValue;
  readonly request_id: string;
  readonly nonce: string;
  readonly ts: number;
  readonly device_id: string;
  /** Ed25519 signature over canonical_json(decision, request_id, nonce, ts, device_id). */
  readonly sig: string;
  /** Optional human-readable note attached to the decision. */
  readonly note?: string;
}

/** Body of {@link WssMessageType.USER_MESSAGE}. */
export interface UserMessageBody {
  readonly kind: 'user_message';
  readonly text: string;
  /** Optional attachments, base64 + mime. */
  readonly attachments?: ReadonlyArray<{
    readonly mime: string;
    readonly data: string;
  }>;
}

/** Body of {@link WssMessageType.SESSION_EVENT}. */
export interface SessionEventBody {
  readonly kind: 'session_event';
  readonly event: SessionEventKind;
  readonly data?: Record<string, unknown>;
}

export const SessionEventKind = {
  STATE_CHANGED: 'state_changed',
  TRANSCRIPT_DELTA: 'transcript_delta',
  TOOL_STARTED: 'tool_started',
  TOOL_FINISHED: 'tool_finished',
  CONTROLLER_AVAILABLE: 'controller_available',
  CONTROLLER_UNAVAILABLE: 'controller_unavailable',
  TERMINATED: 'terminated',
} as const;
export type SessionEventKind = (typeof SessionEventKind)[keyof typeof SessionEventKind];

/** Body of {@link WssMessageType.PAIR_CONFIRM} (RFC 001 §4.3 step 7). */
export interface PairConfirmBody {
  readonly kind: 'pair_confirm';
  readonly pair_id: string;
  /** Ed25519 signature by companion priv of the daemon's random32B challenge. */
  readonly sig: string;
  /** 6-digit SAS shown to user; daemon verifies it matches its own. */
  readonly sas: string;
}

/** Body of {@link WssMessageType.HELLO} (capability negotiation). */
export interface HelloBody {
  readonly kind: 'hello';
  readonly daemon_version: string;
  readonly protocol_version: number;
  readonly capabilities: ReadonlyArray<string>;
}

/** Pre-key bundle advertised by each peer before ECDH (RFC 001 §4.3). */
export interface PeerHello {
  readonly peer_id: string;
  readonly device_name: string;
  readonly os: 'macos' | 'windows' | 'linux' | 'ios' | 'android' | 'web';
  readonly pub_x25519: string; // base64
  readonly pub_ed25519: string; // base64
  readonly protocol_version: number;
}

/** Result of pairing from daemon's perspective (RFC 001 §4.3). */
export interface PairingResult {
  readonly pair_id: string;
  readonly jwt: string;
  readonly companion_challenge: string; // base64 random32B
  readonly expires_at: number;
}

/** Persisted peer record written to ~/.agentwatch/keys/peers/<id>.json. */
export interface PersistedPeer {
  readonly peer_id: string;
  readonly device_name: string;
  readonly os: PeerHello['os'];
  readonly pub_x25519: string;
  readonly pub_ed25519: string;
  readonly paired_at: number;
  readonly last_seen_at: number;
}

/** A canonical envelope type-guard helper usable from any client. */
export function isWssMessage(value: unknown): value is WssMessage {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.v === PROTOCOL_VERSION &&
    typeof v.type === 'string' &&
    typeof v.session_id === 'string' &&
    typeof v.nonce === 'string' &&
    typeof v.ts === 'number' &&
    typeof v.payload === 'string'
  );
}
