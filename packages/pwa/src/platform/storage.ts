/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * IndexedDB schema for the PWA. Three object stores cover everything
 * described in the RFC:
 *  - `pairing`   : x25519 public key, ed25519 signing pub, device list
 *  - `pending`   : approval decisions that couldn't be sent yet
 *  - `cache`     : tail of last-seen transcripts for offline replay
 *
 * v0.1 only declares the schema and the `hasPairedDevice` helper used
 * by `App.tsx` to choose the default route. Real CRUD operations are
 * scheduled for v0.2.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

const DB_NAME = 'agentwatch-pwa';
const DB_VERSION = 1;

export type PairingRecord = {
  readonly peerId: string;
  readonly publicKey: string;
  readonly signingPubKey: string;
  readonly addedAt: number;
};

export type PendingDecision = {
  readonly id: string;
  readonly sessionId: string;
  readonly approvalId: string;
  readonly decision: 'allow' | 'deny' | 'always-allow';
  readonly createdAt: number;
};

export type CachedTranscriptLine = {
  readonly sessionId: string;
  readonly seq: number;
  readonly text: string;
  readonly ts: number;
};

export interface AgentWatchDB extends DBSchema {
  pairing: {
    key: string;
    value: PairingRecord;
  };
  pending: {
    key: string;
    value: PendingDecision;
    indexes: { 'by-session': string };
  };
  cache: {
    key: [string, number];
    value: CachedTranscriptLine;
    indexes: { 'by-session': string };
  };
}

let dbPromise: Promise<IDBPDatabase<AgentWatchDB>> | null = null;

function getDB(): Promise<IDBPDatabase<AgentWatchDB>> {
  if (dbPromise === null) {
    dbPromise = openDB<AgentWatchDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('pairing')) {
          db.createObjectStore('pairing', { keyPath: 'peerId' });
        }
        if (!db.objectStoreNames.contains('pending')) {
          const pending = db.createObjectStore('pending', { keyPath: 'id' });
          pending.createIndex('by-session', 'sessionId');
        }
        if (!db.objectStoreNames.contains('cache')) {
          const cache = db.createObjectStore('cache', {
            keyPath: ['sessionId', 'seq'],
          });
          cache.createIndex('by-session', 'sessionId');
        }
      },
    });
  }
  return dbPromise;
}

// Re-export so v0.2 callers can adopt the typed handle without re-wiring.
export const _openAgentWatchDB = getDB;

export async function hasPairedDevice(): Promise<boolean> {
  // v0.1 α: always report unpaired so the default route is /pair.
  // v0.2 will read from the `pairing` object store.
  return false;
}
