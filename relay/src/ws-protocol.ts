// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// wss wire protocol — register + relay frames.
//
// Two message kinds are exchanged on the /ws upgrade:
//
//   1. Register (client → relay, first message after upgrade)
//        { "type": "register", "peerId": "...", "kind": "daemon"|"companion",
//          "publicKey": "...", "meta": { ... } }
//
//   2. Relay frame (bi-directional)
//        { "v": 1, "from": "...", "to": "...", "ts": <epoch_ms>,
//          "blob": "<base64>", "nonce"?: "<opaque>" }
//
// Frames whose `from` does not match the registered peer of the connection
// that sent them are dropped — `from` is taken from the session, not the
// payload, to stop spoofing.

import type { PeerId, PeerKind, WssRelayMessage } from './types.js';

/** First message a client MUST send after the wss upgrade completes. */
export interface WsRegisterMessage {
  type: 'register';
  peerId: PeerId;
  kind: PeerKind;
  publicKey: string;
  meta?: {
    deviceName?: string;
    os?: string;
    appVersion?: string;
  };
}

/**
 * Discriminated union of every message the wss layer accepts. The
 * `kind` tag is internal — it is NOT sent on the wire. `WsRegisterMessage`
 * keeps `type: 'register'` on the wire; relay frames keep RFC §6.2's
 * `{ v: 1, from, to, ts, blob, nonce? }` shape unchanged.
 */
export type WsInbound =
  | { kind: 'register'; msg: WsRegisterMessage }
  | { kind: 'frame'; msg: WssRelayMessage };

const PEER_KINDS: ReadonlyArray<PeerKind> = ['daemon', 'companion'];

/**
 * Parse one raw wss payload. The wss library hands us `string | Buffer`;
 * Buffer is decoded as UTF-8. Returns `null` on shape mismatch.
 *
 * This parser is intentionally narrow: every field is checked, no extra
 * keys are accepted, and the version field must be `1`. v0.2 β still has no
 * real schema library; Zod is planned for v1.0.
 */
export function parseInbound(raw: string | Buffer): WsInbound | null {
  const text = typeof raw === 'string' ? raw : raw.toString('utf8');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;

  // ---- register message ----------------------------------------------
  if (v['type'] === 'register') {
    const peerId = v['peerId'];
    const kind = v['kind'];
    const publicKey = v['publicKey'];
    if (typeof peerId !== 'string' || peerId.length === 0) return null;
    if (typeof publicKey !== 'string' || publicKey.length === 0) return null;
    if (typeof kind !== 'string' || !PEER_KINDS.includes(kind as PeerKind)) {
      return null;
    }
    let meta: WsRegisterMessage['meta'];
    if (v['meta'] !== undefined) {
      if (typeof v['meta'] !== 'object' || v['meta'] === null) return null;
      const m = v['meta'] as Record<string, unknown>;
      meta = {};
      if (typeof m['deviceName'] === 'string') meta.deviceName = m['deviceName'];
      if (typeof m['os'] === 'string') meta.os = m['os'];
      if (typeof m['appVersion'] === 'string') meta.appVersion = m['appVersion'];
    }
    const msg: WsRegisterMessage = {
      type: 'register',
      peerId: peerId as PeerId,
      kind: kind as PeerKind,
      publicKey,
      ...(meta !== undefined ? { meta } : {}),
    };
    return { kind: 'register', msg };
  }

  // ---- relay frame ---------------------------------------------------
  // `nonce` is optional — see the comment on WssRelayMessage.
  if (v['v'] !== 1) return null;
  const from = v['from'];
  const to = v['to'];
  const ts = v['ts'];
  const blob = v['blob'];
  if (typeof from !== 'string' || from.length === 0) return null;
  if (typeof to !== 'string' || to.length === 0) return null;
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return null;
  if (typeof blob !== 'string' || blob.length === 0) return null;
  if (v['nonce'] !== undefined && typeof v['nonce'] !== 'string') return null;

  const msg: WssRelayMessage = {
    v: 1,
    from: from as PeerId,
    to: to as PeerId,
    ts,
    blob,
    ...(v['nonce'] !== undefined ? { nonce: v['nonce'] as string } : {}),
  };
  return { kind: 'frame', msg };
}

/**
 * Serialize a relay frame for the wss. Centralized so every sender uses
 * the same JSON shape (and tests can assert against it).
 */
export function serializeFrame(frame: WssRelayMessage): string {
  return JSON.stringify(frame);
}

/**
 * Acknowledge a successful register so the client can move past the
 * handshake. Sent on the same wss connection.
 */
export function serializeRegisterAck(payload: {
  ok: true;
  relayMode: string;
  relayVersion: string;
}): string {
  return JSON.stringify(payload);
}
