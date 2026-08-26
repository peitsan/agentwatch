// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// D1 (Cloudflare's SQLite) adapter. v0.1 α types are complete, function
// bodies throw. D1 will be wired in v0.2 for self-host customers that need
// SQL queries (e.g. audit reports by time range).
//
// IMPORTANT: per RFC §6.4 the relay MUST NOT store business data. D1 is for
// operational metadata only — peer records, push tokens, audit log hashes.

import type { PeerId, PeerInfo } from '../types.js';

/**
 * Cloudflare D1 binding. Re-declared to keep the file compileable in dev
 * without `wrangler types`.
 */
export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<D1Result>;
}

export interface D1PreparedStatement {
  bind(...params: unknown[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  all<T = unknown>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Result<T = unknown> {
  results?: T[];
  success: boolean;
  meta?: Record<string, unknown>;
}

/** Schema version, persisted at `_meta.schema_version`. v0.1 α = 0. */
export const CURRENT_SCHEMA_VERSION = 0;

/**
 * D1-backed session registry. v0.1 α: typed stub.
 *
 * Schema (planned for v0.2):
 *   CREATE TABLE peers (
 *     peer_id     TEXT PRIMARY KEY,
 *     public_key  TEXT NOT NULL,
 *     kind        TEXT NOT NULL CHECK (kind IN ('daemon', 'companion')),
 *     last_seen   INTEGER NOT NULL,
 *     meta_json   TEXT
 *   );
 *   CREATE INDEX peers_kind ON peers(kind);
 */
export class D1SessionRegistry {
  constructor(private readonly db: D1Database) {
    void db;
  }

  async register(_peerId: PeerId, _info: PeerInfo): Promise<void> {
    throw new Error('D1SessionRegistry.register not implemented in v0.1 α');
  }

  async lookup(_peerId: PeerId): Promise<PeerInfo | null> {
    throw new Error('D1SessionRegistry.lookup not implemented in v0.1 α');
  }

  async unregister(_peerId: PeerId): Promise<void> {
    throw new Error('D1SessionRegistry.unregister not implemented in v0.1 α');
  }

  async listAll(): Promise<PeerInfo[]> {
    throw new Error('D1SessionRegistry.listAll not implemented in v0.1 α');
  }
}
