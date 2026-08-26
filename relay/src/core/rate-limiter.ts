// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Per-peer rate limiter — simple token bucket.
//
// v0.1 α ships an in-process bucket; v0.2 will switch to Durable Object
// state for cross-request consistency. Buckets are minted lazily on first
// `allow()` for a peer. Numbers are placeholders — see RFC §9 for the
// performance budget.

import type { PeerId } from '../types.js';

export interface RateLimiter {
  allow(peerId: PeerId): boolean;
  /** Reset state for a peer (admin / revoke path). */
  reset(peerId: PeerId): void;
}

export interface TokenBucketOptions {
  /** Sustained refill rate, tokens per second. */
  refillPerSec: number;
  /** Maximum bucket size (burst). */
  capacity: number;
  /** Optional initial token count; defaults to `capacity`. */
  initial?: number;
}

interface Bucket {
  tokens: number;
  lastRefillMs: number;
}

/**
 * In-memory token-bucket limiter. NOT safe across Worker isolates — that
 * is the v0.2 problem. RFC §9 budgets per-peer throughput at the relay
 * tier; cloud tier allows higher than self-host.
 */
export class TokenBucketRateLimiter implements RateLimiter {
  private readonly buckets = new Map<PeerId, Bucket>();

  constructor(private readonly opts: TokenBucketOptions) {}

  allow(peerId: PeerId): boolean {
    const now = Date.now();
    const bucket = this.getOrMint(peerId, now);
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
  }

  reset(peerId: PeerId): void {
    this.buckets.delete(peerId);
  }

  private getOrMint(peerId: PeerId, now: number): Bucket {
    let b = this.buckets.get(peerId);
    if (b === undefined) {
      b = {
        tokens: this.opts.initial ?? this.opts.capacity,
        lastRefillMs: now,
      };
      this.buckets.set(peerId, b);
      return b;
    }
    // Refill based on elapsed time.
    const elapsedSec = (now - b.lastRefillMs) / 1000;
    if (elapsedSec > 0) {
      b.tokens = Math.min(this.opts.capacity, b.tokens + elapsedSec * this.opts.refillPerSec);
      b.lastRefillMs = now;
    }
    return b;
  }
}
