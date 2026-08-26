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
  purge(peerId: PeerId): Promise<void>;
}

/**
 * In-memory implementation. Lazy-expiry: retrieve() filters on read, put()
 * walks the queue on each insert. Sufficient for the v0.1 α traffic shape
 * (one or two peers per test). v0.2 swaps in KV.
 */
export class InMemoryOfflineCache implements OfflineCache {
  private readonly store = new Map<PeerId, CachedFrame[]>();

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

  async purge(peerId: PeerId): Promise<void> {
    this.store.delete(peerId);
  }
}
