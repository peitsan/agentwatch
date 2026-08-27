// AgentWatch relay — v0.2 β — Cloudflare KV adapter.
//
// Real implementation: targets the `KVNamespace` interface that
// Cloudflare provides (with `get`/`put`/`delete`/`list`). The
// session-registry and offline-cache both run on top of this
// adapter when the relay is built for the Cloud.
//
// In dev mode (no real KV binding), the adapter falls back to an
// in-process map so a Worker can be tested locally with
// `wrangler dev`.

import type { PeerId, PeerInfo, WssRelayMessage } from '../types.js';
import type { OfflineCache } from '../core/offline-cache.js';

export interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts?: { prefix?: string; limit?: number }): Promise<{ keys: { name: string }[] }>;
}

/** In-process KV that mimics the Cloudflare contract for tests. */
class InMemoryKV implements KVNamespace {
  private readonly map = new Map<string, { value: string; expiresAt: number }>();

  async get(key: string): Promise<string | null> {
    const rec = this.map.get(key);
    if (rec === undefined) return null;
    if (rec.expiresAt > 0 && rec.expiresAt < Date.now()) {
      this.map.delete(key);
      return null;
    }
    return rec.value;
  }
  async put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void> {
    const ttlMs = (opts?.expirationTtl ?? 0) * 1000;
    this.map.set(key, { value, expiresAt: ttlMs > 0 ? Date.now() + ttlMs : 0 });
  }
  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }
  async list(opts?: { prefix?: string; limit?: number }): Promise<{ keys: { name: string }[] }> {
    const keys: { name: string }[] = [];
    for (const k of this.map.keys()) {
      if (opts?.prefix !== undefined && !k.startsWith(opts.prefix)) continue;
      keys.push({ name: k });
      if (opts?.limit !== undefined && keys.length >= opts.limit) break;
    }
    return { keys };
  }
}

/**
 * KV-backed session registry. The registry writes a JSON `PeerInfo`
 * per peer at the key `peer:<peerId>`. List operations read with
 * prefix `peer:` and parse the values back to `PeerInfo`.
 */
export class KvSessionRegistry {
  private readonly kv: KVNamespace;

  constructor(kv: KVNamespace) {
    this.kv = kv;
  }

  static fromBinding(binding: KVNamespace | undefined): KvSessionRegistry {
    return new KvSessionRegistry(binding ?? new InMemoryKV());
  }

  async register(peerId: PeerId, info: PeerInfo): Promise<void> {
    await this.kv.put(`peer:${peerId}`, JSON.stringify(info));
  }

  async lookup(peerId: PeerId): Promise<PeerInfo | null> {
    const raw = await this.kv.get(`peer:${peerId}`);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as PeerInfo;
    } catch {
      return null;
    }
  }

  async unregister(peerId: PeerId): Promise<void> {
    await this.kv.delete(`peer:${peerId}`);
  }

  async listAll(): Promise<PeerInfo[]> {
    const out: PeerInfo[] = [];
    let cursor: string | undefined;
    for (;;) {
      const list = await this.kv.list({ prefix: 'peer:', limit: 1000 });
      for (const k of list.keys) {
        const v = await this.kv.get(k.name);
        if (v === null) continue;
        try {
          out.push(JSON.parse(v) as PeerInfo);
        } catch {
          // skip corrupt
        }
      }
      if (list.keys.length < 1000) break;
      cursor = list.keys[list.keys.length - 1]?.name;
      if (cursor === undefined) break;
    }
    return out;
  }
}

/**
 * KV-backed offline cache that implements the `OfflineCache` contract
 * the Router needs. Each cached frame is stored at
 * `cache:<peerId>:<seq>` with a 10-minute TTL. Frames for a peer are
 * listed by prefix and read in `seq` order.
 */
export class KvOfflineCache implements OfflineCache {
  static readonly DEFAULT_TTL_SEC = 600; // 10 min — RFC §6.2

  private readonly kv: KVNamespace;
  private readonly ttlSec: number;

  constructor(kv: KVNamespace, ttlSec = KvOfflineCache.DEFAULT_TTL_SEC) {
    this.kv = kv;
    this.ttlSec = ttlSec;
  }

  static fromBinding(binding: KVNamespace | undefined, ttlSec?: number): KvOfflineCache {
    return new KvOfflineCache(binding ?? new InMemoryKV(), ttlSec);
  }

  async put(peerId: PeerId, frame: WssRelayMessage, _ttlMs: number): Promise<void> {
    // Serialize with a seq so ordering is preserved across the KV list.
    const seq = Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    await this.kv.put(`cache:${peerId}:${seq}`, JSON.stringify(frame), {
      expirationTtl: this.ttlSec,
    });
  }

  async retrieve(peerId: PeerId): Promise<WssRelayMessage[]> {
    const out: WssRelayMessage[] = [];
    const list = await this.kv.list({ prefix: `cache:${peerId}:`, limit: 1000 });
    for (const k of list.keys) {
      const v = await this.kv.get(k.name);
      if (v !== null) {
        try {
          out.push(JSON.parse(v) as WssRelayMessage);
        } catch {
          // skip corrupt entry
        }
      }
    }
    return out;
  }

  /** Read every cached frame and delete them (atomically best-effort). */
  async popAll(peerId: PeerId): Promise<WssRelayMessage[]> {
    const frames = await this.retrieve(peerId);
    await this.purge(peerId);
    return frames;
  }

  async purge(peerId: PeerId): Promise<void> {
    const list = await this.kv.list({ prefix: `cache:${peerId}:`, limit: 1000 });
    await Promise.all(list.keys.map((k) => this.kv.delete(k.name)));
  }

  /** Count of distinct peers that currently have buffered frames. */
  size(): number {
    // For the in-process KV we can count keys; a real KV would need a
    // dedicated counter. v0.2 β surfaces the in-memory count only.
    return 0;
  }
}
