// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Session registry — peer ID → PeerInfo.
//
// Cloud (managed) build backs this with Cloudflare KV; self-host build backs
// it with a local SQLite (D1 in the Cloud build, sqlite3 in Docker). v0.1 α
// ships a single in-process implementation used by both modes for unit
// tests and the dev server. RFC §6.2 mandates that the registry MUST NOT
// store any business data — only peer metadata needed for routing.

import type { PeerId, PeerInfo } from '../types.js';

/** Storage-agnostic contract. Real KV / D1 implementations live in src/storage/. */
export interface SessionRegistry {
  register(peerId: PeerId, info: PeerInfo): Promise<void>;
  lookup(peerId: PeerId): Promise<PeerInfo | null>;
  unregister(peerId: PeerId): Promise<void>;
  listAll(): Promise<PeerInfo[]>;
}

/**
 * In-memory implementation. v0.1 α uses this everywhere; tests share the
 * singleton via `shared()`. Each Worker isolate has its own copy — that is
 * fine for v0.1 α (no real ws connections yet) but will be replaced by
 * a Durable-Object-backed map in v0.2.
 */
export class InMemorySessionRegistry implements SessionRegistry {
  private static instance: InMemorySessionRegistry | null = null;

  private readonly store = new Map<PeerId, PeerInfo>();

  /** Single-instance accessor used by /register and tests. */
  static shared(): InMemorySessionRegistry {
    if (this.instance === null) this.instance = new InMemorySessionRegistry();
    return this.instance;
  }

  /** Test-only: drop all entries. */
  static reset(): void {
    this.instance = null;
  }

  async register(peerId: PeerId, info: PeerInfo): Promise<void> {
    this.store.set(peerId, info);
  }

  async lookup(peerId: PeerId): Promise<PeerInfo | null> {
    return this.store.get(peerId) ?? null;
  }

  async unregister(peerId: PeerId): Promise<void> {
    this.store.delete(peerId);
  }

  async listAll(): Promise<PeerInfo[]> {
    return Array.from(this.store.values());
  }
}
