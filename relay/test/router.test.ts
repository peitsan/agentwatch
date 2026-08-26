// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// Router unit tests. v0.2 β covers the four documented outcomes of
// `Router.route()`: delivered, cached, unknown_peer, rate_limited —
// plus the new `drainOfflineCache()` path that fires when a peer
// reconnects.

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

function makeFrame(from: string, to: string, blob = 'AA==', ts = 1700000000): WssRelayMessage {
  return { v: 1, from, to, ts, blob };
}

class MockConn implements ConnectionHandle {
  sent: WssRelayMessage[] = [];
  failNext = false;
  constructor(readonly peerId: string) {}
  async send(frame: WssRelayMessage): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('mock send failure');
    }
    this.sent.push(frame);
  }
  async close(_reason: string): Promise<void> {
    void _reason;
  }
}

function makeDeps(): {
  deps: RouterDeps;
  registry: InMemorySessionRegistry;
  cache: InMemoryOfflineCache;
  connectionRegistry: Map<string, MockConn>;
} {
  const registry = new InMemorySessionRegistry();
  const cache = new InMemoryOfflineCache();
  const connectionRegistry = new Map<string, MockConn>();
  const limiter = new TokenBucketRateLimiter({ refillPerSec: 100, capacity: 100 });
  return {
    deps: { registry, cache, limiter, connectionRegistry, cacheTtlMs: TEN_MIN_MS },
    registry,
    cache,
    connectionRegistry,
  };
}

describe('Router', () => {
  let registry: InMemorySessionRegistry;
  let cache: InMemoryOfflineCache;
  let connectionRegistry: Map<string, MockConn>;
  let router: Router;

  beforeEach(() => {
    ({ registry, cache, connectionRegistry } = makeDeps());
    router = new Router({
      registry,
      cache,
      limiter: new TokenBucketRateLimiter({ refillPerSec: 100, capacity: 100 }),
      connectionRegistry,
      cacheTtlMs: TEN_MIN_MS,
    });
  });

  it('forwards a frame when the recipient is online', async () => {
    registry.register('d1', { peerId: 'd1', publicKey: 'pk-d', kind: 'daemon', lastSeen: 1 });
    registry.register('c1', { peerId: 'c1', publicKey: 'pk-c', kind: 'companion', lastSeen: 1 });
    const conn = new MockConn('c1');
    connectionRegistry.set('c1', conn);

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
      connectionRegistry,
      cacheTtlMs: TEN_MIN_MS,
    });

    const first = await tightRouter.route(makeFrame('d1', 'c1'));
    const second = await tightRouter.route(makeFrame('d1', 'c1'));

    expect(first.status).not.toBe('rate_limited');
    expect(second.status).toBe('rate_limited');
  });

  it('echoes nonce through to the recipient', async () => {
    registry.register('d1', { peerId: 'd1', publicKey: 'pk-d', kind: 'daemon', lastSeen: 1 });
    registry.register('c1', { peerId: 'c1', publicKey: 'pk-c', kind: 'companion', lastSeen: 1 });
    const conn = new MockConn('c1');
    connectionRegistry.set('c1', conn);

    const result = await router.route({ v: 1, from: 'd1', to: 'c1', ts: 1, blob: 'AA==', nonce: 'n-7' });
    expect(result.status).toBe('delivered');
    expect(conn.sent[0]?.nonce).toBe('n-7');
  });

  it('drains offline cache when a peer reconnects', async () => {
    registry.register('d1', { peerId: 'd1', publicKey: 'pk-d', kind: 'daemon', lastSeen: 1 });
    registry.register('c1', { peerId: 'c1', publicKey: 'pk-c', kind: 'companion', lastSeen: 1 });

    // Two frames buffered while c1 was offline.
    await router.route(makeFrame('d1', 'c1', 'b-1', 100));
    await router.route(makeFrame('d1', 'c1', 'b-2', 101));

    // c1 reconnects.
    const conn = new MockConn('c1');
    connectionRegistry.set('c1', conn);

    const delivered = await router.drainOfflineCache('c1');
    expect(delivered).toBe(2);
    expect(conn.sent.map((f) => f.blob)).toEqual(['b-1', 'b-2']);
    expect(await cache.retrieve('c1')).toEqual([]);
  });

  it('drainOfflineCache is a no-op when the peer is still offline', async () => {
    await cache.put('c1', makeFrame('d1', 'c1', 'orphan'), TEN_MIN_MS);
    const delivered = await router.drainOfflineCache('c1');
    expect(delivered).toBe(0);
    // The orphan is still in the cache.
    const buf = await cache.retrieve('c1');
    expect(buf).toHaveLength(1);
  });

  it('drainOfflineCache stops on first send failure and re-queues', async () => {
    registry.register('c1', { peerId: 'c1', publicKey: 'pk-c', kind: 'companion', lastSeen: 1 });
    await cache.put('c1', makeFrame('d1', 'c1', 'a', 1), TEN_MIN_MS);
    await cache.put('c1', makeFrame('d1', 'c1', 'b', 2), TEN_MIN_MS);
    await cache.put('c1', makeFrame('d1', 'c1', 'c', 3), TEN_MIN_MS);

    const conn = new MockConn('c1');
    conn.failNext = true; // first send() throws
    connectionRegistry.set('c1', conn);

    const delivered = await router.drainOfflineCache('c1');
    expect(delivered).toBe(0);
    // The remaining two frames must still be cached.
    const buf = await cache.retrieve('c1');
    expect(buf.map((f) => f.blob)).toEqual(['a', 'b', 'c']);
  });
});
