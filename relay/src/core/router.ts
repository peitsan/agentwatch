// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// Router — peer-ID addressing + frame forwarding.
//
// The Router is the core of the relay: it looks up the recipient connection
// by `to` peer ID and either forwards the frame, caches it for offline
// delivery, or rejects it. v0.2 β wires up the in-memory adapters; the
// Cloud build will swap in Durable Objects for the connection registry
// and KV for the offline cache. See RFC §6.2 for the wire contract.
//
// `connectionRegistry` is kept as `Map<PeerId, ConnectionHandle>` rather
// than `Map<PeerId, WebSocket>` so the transport layer (ws / Workers
// WebSocketPair / etc.) can vary without touching the router. The Node
// server.ts maintains a parallel `Map<PeerId, WebSocket>` for HTTP
// observability; both views are populated together.

import type { SessionRegistry } from './session-registry.js';
import type { OfflineCache } from './offline-cache.js';
import type { RateLimiter } from './rate-limiter.js';
import type { PeerId, WssRelayMessage } from '../types.js';

export interface ForwardResult {
  /** What the router did with the frame. */
  status: 'delivered' | 'cached' | 'unknown_peer' | 'rate_limited';
  /** Human-readable trace, useful for tests and structured logs. */
  detail?: string;
}

/**
 * Minimal handle the Router needs to push a frame onto a peer's live
 * connection. The Cloud build will implement this with a Durable Object
 * stub; tests use an in-process mock; the Node build wraps a
 * `ws.WebSocket` via `ws-connection.ts`.
 */
export interface ConnectionHandle {
  readonly peerId: PeerId;
  send(frame: WssRelayMessage): Promise<void>;
  close(reason: string): Promise<void>;
}

export interface RouterDeps {
  registry: SessionRegistry;
  cache: OfflineCache;
  limiter: RateLimiter;
  /**
   * Map of currently connected peers → handle. Server.ts populates this
   * on `register` and clears it on `close`. The Cloud build will back
   * this with a Durable Object.
   */
  connectionRegistry: Map<PeerId, ConnectionHandle>;
  /** Max time (ms) the offline cache will hold a frame before dropping. */
  cacheTtlMs: number;
}

export class Router {
  constructor(private readonly deps: RouterDeps) {}

  /**
   * Route one frame. The relay MUST NOT mutate `frame` (it is owned by
   * the caller). On delivery, the recipient connection is responsible for
   * serialization.
   */
  async route(frame: WssRelayMessage): Promise<ForwardResult> {
    // 1. Sanity-check the sender FIRST. We do not decrypt `blob`; we only
    //    confirm the sender is known. Returning early here is important —
    //    otherwise an attacker could spam the offline cache with frames
    //    addressed to themselves just to exhaust the 10-min budget for
    //    other peers (since the cache is keyed by `to`).
    const sender = await this.deps.registry.lookup(frame.from);
    if (sender === null) {
      return { status: 'unknown_peer', detail: `from=${frame.from}` };
    }

    // 2. Rate-limit the known sender. RFC §9 does not pin a number; v0.2 β
    //    uses 100 frames/sec as a sane default. A real deployment will
    //    calibrate this per mode (Cloud higher, self-host lower).
    if (!this.deps.limiter.allow(frame.from)) {
      return { status: 'rate_limited', detail: `sender=${frame.from}` };
    }

    // 3. Forward if the recipient is online, else cache. We deliberately
    //    do NOT fall through to "cached" on a transient send error — the
    //    caller can decide whether to retry. RFC §6.2 caps the cache at
    //    10 minutes.
    const conn = this.deps.connectionRegistry.get(frame.to);
    if (conn === undefined) {
      await this.deps.cache.put(frame.to, frame, this.deps.cacheTtlMs);
      return { status: 'cached', detail: `to=${frame.to}` };
    }

    await conn.send(frame);
    return { status: 'delivered', detail: `to=${frame.to}` };
  }

  /**
   * Drain every cached frame for a peer. Called by the server when a
   * peer reconnects — RFC §6.2 says the recipient gets buffered frames
   * in order once it is back online. v0.2 β keeps this simple: best-
   * effort delivery, no per-frame ack.
   *
   * The cache is **atomically popped** via `popAll()` before sending so
   * a mid-drain failure re-queues the failed frame + the rest in their
   * original order without duplicating anything.
   *
   * Returns the number of frames successfully forwarded.
   */
  async drainOfflineCache(peerId: PeerId): Promise<number> {
    const conn = this.deps.connectionRegistry.get(peerId);
    if (conn === undefined) return 0;
    const frames = await this.deps.cache.popAll(peerId);
    if (frames.length === 0) return 0;
    let delivered = 0;
    for (let i = 0; i < frames.length; i += 1) {
      const frame = frames[i];
      if (frame === undefined) continue; // satisfies noUncheckedIndexedAccess
      try {
        await conn.send(frame);
        delivered += 1;
      } catch {
        // Re-queue the failed frame at the head, then the rest in
        // original order. TTL still applies.
        const remainder = frames.slice(i);
        for (const remaining of remainder) {
          await this.deps.cache.put(peerId, remaining, this.deps.cacheTtlMs);
        }
        return delivered;
      }
    }
    return delivered;
  }
}
