/**
 * v0.2 β — see RFC 001 §5.5, §7.1
 *
 * IndexedDB-backed persistence layer for the PWA. Three object stores
 * mirror the v0.1 schema and are now real CRUD:
 *
 *  - `pairing`  : ECDH + Ed25519 public keys, plus the daemon peerId
 *                 and the SAS the user confirmed. Keys are stored as
 *                 raw `ArrayBuffer` so they round-trip through
 *                 `crypto.subtle.exportKey` / `importKey`.
 *  - `pending`  : approval decisions that could not be sent yet
 *                 (ws was offline, daemon reconnect, etc.).
 *  - `cache`    : tail of the last-seen transcripts, used for offline
 *                 replay when a session re-opens.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

const DB_NAME = 'agentwatch-pwa';
const DB_VERSION = 1;

export type PairingRecord = {
  readonly peerId: string;
  readonly ecdhPublicKey: ArrayBuffer;
  readonly ed25519PublicKey: ArrayBuffer;
  readonly relayUrl: string;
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

/* ------------------------------------------------------------------ */
/* Pairing                                                             */
/* ------------------------------------------------------------------ */

/**
 * `true` iff the user has already paired a daemon on this device.
 * Drives the default route in `App.tsx` (`/home` vs `/pair`).
 */
export async function hasPairedDevice(): Promise<boolean> {
  try {
    const db = await getDB();
    const count = await db.count('pairing');
    return count > 0;
  } catch (err) {
    // IndexedDB can throw under private-browsing / disabled storage.
    // Fail closed: route to /pair so the user can re-establish.
    // eslint-disable-next-line no-console
    console.warn('[storage] hasPairedDevice: IDB unavailable, defaulting to false', err);
    return false;
  }
}

export async function savePairing(record: PairingRecord): Promise<void> {
  const db = await getDB();
  await db.put('pairing', record);
}

export async function getPairing(
  peerId: string,
): Promise<PairingRecord | undefined> {
  const db = await getDB();
  return db.get('pairing', peerId);
}

export async function listPairings(): Promise<PairingRecord[]> {
  const db = await getDB();
  return db.getAll('pairing');
}

export async function clearPairing(peerId: string): Promise<void> {
  const db = await getDB();
  await db.delete('pairing', peerId);
}

/* ------------------------------------------------------------------ */
/* Pending decisions (offline queue)                                   */
/* ------------------------------------------------------------------ */

export async function queuePending(decision: PendingDecision): Promise<void> {
  const db = await getDB();
  await db.put('pending', decision);
}

export async function listPending(): Promise<PendingDecision[]> {
  const db = await getDB();
  return db.getAll('pending');
}

export async function listPendingForSession(
  sessionId: string,
): Promise<PendingDecision[]> {
  const db = await getDB();
  return db.getAllFromIndex('pending', 'by-session', sessionId);
}

export async function removePending(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('pending', id);
}

/* ------------------------------------------------------------------ */
/* Transcript cache (last-seen)                                        */
/* ------------------------------------------------------------------ */

export async function appendTranscriptLine(
  line: CachedTranscriptLine,
): Promise<void> {
  const db = await getDB();
  await db.put('cache', line);
}

export async function readTranscript(
  sessionId: string,
  limit = 500,
): Promise<CachedTranscriptLine[]> {
  const db = await getDB();
  const lines = await db.getAllFromIndex('cache', 'by-session', sessionId);
  return lines
    .sort((a, b) => a.seq - b.seq)
    .slice(-limit);
}
