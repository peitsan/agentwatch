// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Router — peer-ID addressing + frame forwarding.
//
// The Router is the core of the relay: it looks up the recipient connection
// by `to` peer ID and either forwards the frame, caches it for offline
// delivery, or rejects it. v0.1 α wires up the **in-memory** adapters; the
// Cloud build will swap in Durable Objects for the connection map and KV for
// the offline cache. See RFC §6.2 for the wire contract.

import { InMemorySessionRegistry } from './session-registry.js';
import { InMemoryOfflineCache } from './offline-cache.js';
import { TokenBucketRateLimiter } from './rate-limiter.js';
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
 * stub; tests use an in-process mock.
 */
export interface ConnectionHandle {
  readonly peerId: PeerId;
  send(frame: WssRelayMessage): Promise<void>;
  close(reason: string): Promise<void>;
}

export interface RouterDeps {
  registry: InMemorySessionRegistry;
  cache: InMemoryOfflineCache;
  limiter: TokenBucketRateLimiter;
  /**
   * Map of currently connected peers. In production this lives inside a
   * Durable Object; in tests it's a Map<PeerId, ConnectionHandle>.
   */
  connections: Map<PeerId, ConnectionHandle>;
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

    // 2. Rate-limit the known sender. RFC §9 does not pin a number; v0.1 α
    //    uses 100 frames/sec as a sane default. A real deployment will
    //    calibrate this per mode (Cloud higher, self-host lower).
    if (!this.deps.limiter.allow(frame.from)) {
      return { status: 'rate_limited', detail: `sender=${frame.from}` };
    }

    // 3. Forward if the recipient is online, else cache. We deliberately
    //    do NOT fall through to "cached" on a transient send error — the
    //    caller can decide whether to retry. RFC §6.2 caps the cache at
    //    10 minutes.
    const conn = this.deps.connections.get(frame.to);
    if (conn === undefined) {
      await this.deps.cache.put(frame.to, frame, this.deps.cacheTtlMs);
      return { status: 'cached', detail: `to=${frame.to}` };
    }

    await conn.send(frame);
    return { status: 'delivered', detail: `to=${frame.to}` };
  }
}
