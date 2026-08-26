// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Offline cache — 10 minute window per RFC §6.2.
//
// When a frame's recipient is not connected, the relay buffers it. After
// 10 minutes the frame is dropped unconditionally. v0.1 α keeps the cache
// in memory; the Cloud build will back it with KV and TTL-based expiry.

import type { PeerId, WssRelayMessage } from '../types.js';

/** A single cached frame + the deadline at which it expires. */
export interface CachedFrame {
  frame: WssRelayMessage;
  /** Epoch ms at which this frame should be dropped. */
  expiresAt: number;
}

/** Storage-agnostic contract for the offline cache. */
export interface OfflineCache {
  put(peerId: PeerId, frame: WssRelayMessage, ttlMs: number): Promise<void>;
  retrieve(peerId: PeerId): Promise<WssRelayMessage[]>;
  /**
   * Atomically read and remove every cached frame for a peer. Used by
   * `Router.drainOfflineCache` so a mid-drain failure can re-queue the
   * tail without duplicating the head.
   */
  popAll(peerId: PeerId): Promise<WssRelayMessage[]>;
  purge(peerId: PeerId): Promise<void>;
}

/**
 * In-memory implementation. Lazy-expiry: retrieve() filters on read, put()
 * walks the queue on each insert. Sufficient for the v0.2 β traffic shape
 * (one or two peers per test). v0.3 swaps in KV.
 *
 * Periodic sweeping is opt-in via `sweepIntervalMs` — the server wires
 * that on at startup so the in-process map cannot grow without bound
 * while a peer stays offline for an extended period.
 */
export class InMemoryOfflineCache implements OfflineCache {
  private readonly store = new Map<PeerId, CachedFrame[]>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(opts: { sweepIntervalMs?: number } = {}) {
    if (opts.sweepIntervalMs !== undefined && opts.sweepIntervalMs > 0) {
      this.sweepTimer = setInterval(() => {
        this.sweep();
      }, opts.sweepIntervalMs);
      // The interval never needs to keep the process alive on its own.
      if (typeof this.sweepTimer === 'object' && this.sweepTimer !== null) {
        (this.sweepTimer as { unref?: () => void }).unref?.();
      }
    }
  }

  async put(peerId: PeerId, frame: WssRelayMessage, ttlMs: number): Promise<void> {
    const now = Date.now();
    const expiresAt = now + Math.max(0, ttlMs);
    const list = this.store.get(peerId) ?? [];
    // Drop expired entries on insert to keep memory bounded.
    const live = list.filter((c) => c.expiresAt > now);
    live.push({ frame, expiresAt });
    this.store.set(peerId, live);
  }

  async retrieve(peerId: PeerId): Promise<WssRelayMessage[]> {
    const list = this.store.get(peerId);
    if (list === undefined) return [];
    const now = Date.now();
    const live = list.filter((c) => c.expiresAt > now);
    if (live.length === 0) this.store.delete(peerId);
    return live.map((c) => c.frame);
  }

  async popAll(peerId: PeerId): Promise<WssRelayMessage[]> {
    const list = this.store.get(peerId);
    if (list === undefined) return [];
    this.store.delete(peerId);
    const now = Date.now();
    return list.filter((c) => c.expiresAt > now).map((c) => c.frame);
  }

  async purge(peerId: PeerId): Promise<void> {
    this.store.delete(peerId);
  }

  /**
   * Number of distinct peers with at least one cached frame. Useful for
   * /healthz + /metrics. Counts expired entries that have not yet been
   * swept — `sweep()` purges them.
   */
  size(): number {
    return this.store.size;
  }

  /**
   * Drop every frame whose deadline has passed. Returns the number of
   * entries removed (useful for metrics + tests).
   */
  sweep(now: number = Date.now()): number {
    let removed = 0;
    for (const [peerId, list] of this.store) {
      const live = list.filter((c) => c.expiresAt > now);
      removed += list.length - live.length;
      if (live.length === 0) this.store.delete(peerId);
      else this.store.set(peerId, live);
    }
    return removed;
  }

  /** Stop the background sweep timer. Idempotent. */
  dispose(): void {
    if (this.sweepTimer !== null) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }
}
