// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Cloudflare KV adapter. v0.1 α types are complete, function bodies throw.
// Real wire-up happens in v0.2 when bindings land in wrangler.toml.
//
// Two KV namespaces are planned:
//   - ROUTE_TABLE    : peerId → PeerInfo JSON
//   - OFFLINE_CACHE  : peerId + messageId → cached frame JSON (TTL 10 min)

import type { PeerId, PeerInfo } from '../types.js';

/**
 * Cloudflare KV namespace. Re-declared here so the file compiles in
 * environments where `wrangler types` has not been run yet. Once real
 * bindings exist, this type matches what the runtime provides.
 */
export interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts?: { prefix?: string; limit?: number }): Promise<{ keys: { name: string }[] }>;
}

/**
 * KV-backed session registry. v0.1 α is a typed stub. v0.2 will instantiate
 * this from `env.ROUTE_TABLE` inside the Worker.
 */
export class KvSessionRegistry {
  constructor(private readonly kv: KVNamespace) {
    void kv; // suppress unused-arg lint in v0.1 α
  }

  async register(_peerId: PeerId, _info: PeerInfo): Promise<void> {
    throw new Error('KvSessionRegistry.register not implemented in v0.1 α');
  }

  async lookup(_peerId: PeerId): Promise<PeerInfo | null> {
    throw new Error('KvSessionRegistry.lookup not implemented in v0.1 α');
  }

  async unregister(_peerId: PeerId): Promise<void> {
    throw new Error('KvSessionRegistry.unregister not implemented in v0.1 α');
  }

  async listAll(): Promise<PeerInfo[]> {
    throw new Error('KvSessionRegistry.listAll not implemented in v0.1 α');
  }
}

/**
 * KV-backed offline cache. Frames are stored with a 10-minute TTL.
 * v0.1 α: typed stub.
 */
export class KvOfflineCache {
  constructor(private readonly kv: KVNamespace) {
    void kv;
  }

  static readonly DEFAULT_TTL_SEC = 600; // 10 min — RFC §6.2

  async put(_peerId: PeerId, _frameId: string, _frameJson: string): Promise<void> {
    throw new Error('KvOfflineCache.put not implemented in v0.1 α');
  }

  async list(_peerId: PeerId): Promise<string[]> {
    throw new Error('KvOfflineCache.list not implemented in v0.1 α');
  }

  async purge(_peerId: PeerId): Promise<void> {
    throw new Error('KvOfflineCache.purge not implemented in v0.1 α');
  }
}
