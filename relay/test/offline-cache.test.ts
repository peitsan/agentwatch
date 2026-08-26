// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Offline cache unit tests. v0.1 α covers put / retrieve / expiry / purge
// for the in-memory implementation. The KV / D1 ports will be tested with
// Miniflare (`@cloudflare/vitest-pool-workers`) once bindings are wired.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { InMemoryOfflineCache } from '../src/core/offline-cache.js';
import type { WssRelayMessage } from '../src/types.js';

const FRAME = (id: string): WssRelayMessage => ({
  v: 1,
  from: 'd1',
  to: 'c1',
  ts: 1,
  blob: id,
});

describe('InMemoryOfflineCache', () => {
  let cache: InMemoryOfflineCache;

  beforeEach(() => {
    cache = new InMemoryOfflineCache();
  });

  it('returns an empty list for an unknown peer', async () => {
    const list = await cache.retrieve('nobody');
    expect(list).toEqual([]);
  });

  it('preserves insertion order across multiple puts', async () => {
    await cache.put('c1', FRAME('a'), 60_000);
    await cache.put('c1', FRAME('b'), 60_000);
    await cache.put('c1', FRAME('c'), 60_000);

    const list = await cache.retrieve('c1');
    expect(list.map((f) => f.blob)).toEqual(['a', 'b', 'c']);
  });

  it('keeps frames separated by peer', async () => {
    await cache.put('c1', FRAME('one'), 60_000);
    await cache.put('c2', FRAME('two'), 60_000);

    const a = await cache.retrieve('c1');
    const b = await cache.retrieve('c2');
    expect(a.map((f) => f.blob)).toEqual(['one']);
    expect(b.map((f) => f.blob)).toEqual(['two']);
  });

  it('drops expired frames on retrieve', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-01-01T00:00:00Z'));

    await cache.put('c1', FRAME('alive'), 60_000);
    await cache.put('c1', FRAME('doomed'), 1_000);

    vi.advanceTimersByTime(2_000);

    const list = await cache.retrieve('c1');
    expect(list.map((f) => f.blob)).toEqual(['alive']);
    vi.useRealTimers();
  });

  it('purge removes every frame for a peer', async () => {
    await cache.put('c1', FRAME('a'), 60_000);
    await cache.put('c1', FRAME('b'), 60_000);
    await cache.purge('c1');
    expect(await cache.retrieve('c1')).toEqual([]);
  });
});
