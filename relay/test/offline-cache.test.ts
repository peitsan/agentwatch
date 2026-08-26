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

  it('sweep() drops expired entries and reports the count', () => {
    const now = 1_000_000;
    cache['store'].set('c1', [
      { frame: FRAME('alive'), expiresAt: now + 60_000 },
      { frame: FRAME('doomed-1'), expiresAt: now - 1 },
      { frame: FRAME('doomed-2'), expiresAt: now - 1 },
    ]);
    cache['store'].set('c2', [
      { frame: FRAME('also-doomed'), expiresAt: now - 1 },
    ]);

    const removed = cache.sweep(now);
    expect(removed).toBe(3);
    expect(cache.size()).toBe(1);
  });

  it('sweep() is a no-op when nothing is expired', () => {
    const now = 1_000_000;
    cache['store'].set('c1', [
      { frame: FRAME('a'), expiresAt: now + 60_000 },
    ]);
    const removed = cache.sweep(now);
    expect(removed).toBe(0);
    expect(cache.size()).toBe(1);
  });

  it('sweep() with a 1s interval timer expires real frames over time', async () => {
    vi.useFakeTimers();
    const intervalCache = new InMemoryOfflineCache({ sweepIntervalMs: 1_000 });
    try {
      vi.setSystemTime(new Date('2025-01-01T00:00:00Z'));
      await intervalCache.put('c1', FRAME('a'), 500);
      expect(intervalCache.size()).toBe(1);

      // 600 ms in — still alive.
      vi.advanceTimersByTime(600);
      expect(intervalCache.size()).toBe(1);

      // 1.6 s in — the entry's TTL elapsed and the 1 s sweep has fired.
      vi.advanceTimersByTime(1_000);
      // sweep() runs on its own timer; force it for determinism.
      intervalCache.sweep();
      expect(intervalCache.size()).toBe(0);
    } finally {
      intervalCache.dispose();
      vi.useRealTimers();
    }
  });

  it('size() reports distinct peer count, not frame count', async () => {
    await cache.put('c1', FRAME('a'), 60_000);
    await cache.put('c1', FRAME('b'), 60_000);
    await cache.put('c2', FRAME('c'), 60_000);
    expect(cache.size()).toBe(2);
  });

  it('popAll returns and removes every live frame', async () => {
    await cache.put('c1', FRAME('a'), 60_000);
    await cache.put('c1', FRAME('b'), 60_000);
    const out = await cache.popAll('c1');
    expect(out.map((f) => f.blob)).toEqual(['a', 'b']);
    // Second popAll returns empty — the queue is gone.
    expect(await cache.popAll('c1')).toEqual([]);
    expect(cache.size()).toBe(0);
  });

  it('popAll filters expired entries but does not re-insert them', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-01-01T00:00:00Z'));
    await cache.put('c1', FRAME('alive'), 60_000);
    await cache.put('c1', FRAME('doomed'), 1_000);
    vi.advanceTimersByTime(2_000);
    const out = await cache.popAll('c1');
    expect(out.map((f) => f.blob)).toEqual(['alive']);
    expect(cache.size()).toBe(0);
    vi.useRealTimers();
  });
});
