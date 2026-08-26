// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Router unit tests. v0.1 α covers the four documented outcomes of
// `Router.route()`: delivered, cached, unknown_peer, rate_limited. Real
// concurrency tests (multiple senders, evictions) land with the Durable
// Object port in v0.2.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  Router,
  type ConnectionHandle,
  type RouterDeps,
} from '../src/core/router.js';
import { InMemorySessionRegistry } from '../src/core/session-registry.js';
import { InMemoryOfflineCache } from '../src/core/offline-cache.js';
import { TokenBucketRateLimiter } from '../src/core/rate-limiter.js';
import type { WssRelayMessage } from '../src/types.js';

const TEN_MIN_MS = 10 * 60 * 1000;

function makeFrame(from: string, to: string, blob = 'AA=='): WssRelayMessage {
  return { v: 1, from, to, ts: 1700000000, blob };
}

class MockConn implements ConnectionHandle {
  sent: WssRelayMessage[] = [];
  constructor(readonly peerId: string) {}
  async send(frame: WssRelayMessage): Promise<void> {
    this.sent.push(frame);
  }
  async close(_reason: string): Promise<void> {
    void _reason;
  }
}

function makeDeps(): { deps: RouterDeps; registry: InMemorySessionRegistry; cache: InMemoryOfflineCache; connections: Map<string, MockConn> } {
  const registry = new InMemorySessionRegistry();
  const cache = new InMemoryOfflineCache();
  const connections = new Map<string, MockConn>();
  const limiter = new TokenBucketRateLimiter({ refillPerSec: 100, capacity: 100 });
  return {
    deps: { registry, cache, limiter, connections, cacheTtlMs: TEN_MIN_MS },
    registry,
    cache,
    connections,
  };
}

describe('Router', () => {
  let registry: InMemorySessionRegistry;
  let cache: InMemoryOfflineCache;
  let connections: Map<string, MockConn>;
  let router: Router;

  beforeEach(() => {
    ({ registry, cache, connections } = makeDeps());
    router = new Router({ registry, cache, limiter: new TokenBucketRateLimiter({ refillPerSec: 100, capacity: 100 }), connections, cacheTtlMs: TEN_MIN_MS });
  });

  it('forwards a frame when the recipient is online', async () => {
    registry.register('d1', { peerId: 'd1', publicKey: 'pk-d', kind: 'daemon', lastSeen: 1 });
    registry.register('c1', { peerId: 'c1', publicKey: 'pk-c', kind: 'companion', lastSeen: 1 });
    const conn = new MockConn('c1');
    connections.set('c1', conn);

    const result = await router.route(makeFrame('d1', 'c1', 'blob-1'));

    expect(result.status).toBe('delivered');
    expect(conn.sent).toHaveLength(1);
    expect(conn.sent[0]?.blob).toBe('blob-1');
  });

  it('caches a frame when the recipient is offline', async () => {
    registry.register('d1', { peerId: 'd1', publicKey: 'pk-d', kind: 'daemon', lastSeen: 1 });
    // c1 not registered, not connected → cached.

    const result = await router.route(makeFrame('d1', 'c1', 'offline-1'));

    expect(result.status).toBe('cached');
    const buffered = await cache.retrieve('c1');
    expect(buffered).toHaveLength(1);
    expect(buffered[0]?.blob).toBe('offline-1');
  });

  it('rejects frames from an unknown sender', async () => {
    const result = await router.route(makeFrame('ghost', 'c1'));
    expect(result.status).toBe('unknown_peer');
  });

  it('rejects when the sender is rate-limited', async () => {
    registry.register('d1', { peerId: 'd1', publicKey: 'pk-d', kind: 'daemon', lastSeen: 1 });
    // Tiny bucket — capacity 1, no refill over short test window.
    const tightLimiter = new TokenBucketRateLimiter({ refillPerSec: 0, capacity: 1 });
    const tightRouter = new Router({
      registry,
      cache,
      limiter: tightLimiter,
      connections,
      cacheTtlMs: TEN_MIN_MS,
    });

    const first = await tightRouter.route(makeFrame('d1', 'c1'));
    const second = await tightRouter.route(makeFrame('d1', 'c1'));

    expect(first.status).not.toBe('rate_limited');
    expect(second.status).toBe('rate_limited');
  });
});
