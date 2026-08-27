// AgentWatch daemon — v0.2 β — see RFC 001 §4.6
// Append-only JSONL audit log with hash-chain tamper detection.
//
// Each line is canonical_json({ ts, session, type, fields, prev_hash, hash })
// where `hash = sha256(canonical_json({ts, session, type, fields, prev_hash}))`.
// The chain starts with `prev_hash = "0" * 64` and every subsequent
// entry references the previous entry's `hash` as its `prev_hash`.
//
// v0.2 β: real implementation. The previous stub threw on every call.

import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdir, rename, stat, appendFile, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { canonicalJson } from '../crypto/crypto-engine.js';

export interface AuditEntry {
  readonly ts: number;
  readonly session: string;
  readonly type: string;
  readonly fields: Readonly<Record<string, unknown>>;
  /** Filled by AuditWriter before write; do not set by hand. */
  readonly prev_hash?: string;
  /** Filled by AuditWriter before write; do not set by hand. */
  readonly hash?: string;
}

export interface AuditVerifyResult {
  readonly ok: boolean;
  readonly linesChecked: number;
  readonly firstBadLine?: number;
  readonly reason?: 'file_missing' | 'hash_mismatch' | 'truncated' | 'empty' | 'not_jsonl';
}

export interface AuditWriterOptions {
  readonly configDir: string;
  /** Max bytes for current.jsonl before rotation. Default 50 MiB. */
  readonly rotateBytes?: number;
}

const DEFAULT_ROTATE_BYTES = 50 * 1024 * 1024;
const ZERO_HASH = '0'.repeat(64);

/**
 * Append-only JSONL audit log with a SHA-256 hash chain.
 *
 * Lines are written atomically (one-line appendFile) and never mutated.
 * `verify()` re-derives every line's hash and reports the first index
 * that diverges.
 */
export class AuditWriter extends EventEmitter {
  readonly configDir: string;
  readonly rotateBytes: number;

  constructor(opts: AuditWriterOptions) {
    super({ captureRejections: true });
    this.configDir = opts.configDir;
    this.rotateBytes = opts.rotateBytes ?? DEFAULT_ROTATE_BYTES;
  }

  /**
   * Append a single entry to current.jsonl. Returns the entry with
   * `prev_hash` + `hash` filled in so the caller can echo it back to
   * the UI / audit viewer.
   */
  async append(entry: AuditEntry): Promise<AuditEntry> {
    await this.ensureDir();

    // Read the previous hash (or zero-hash for the first entry).
    const prevHash = await this.readLastHash();
    const stamped: AuditEntry = { ...entry, prev_hash: prevHash };

    // Compute this entry's hash = sha256(canonical_json({ts,session,type,fields,prev_hash}))
    // The hash is computed over the payload + prev_hash; the hash itself
    // is part of the persisted line so verify() can re-derive it.
    const bodyForHash = {
      ts: stamped.ts,
      session: stamped.session,
      type: stamped.type,
      fields: stamped.fields,
      prev_hash: stamped.prev_hash,
    };
    const hash = sha256Hex(canonicalJson(bodyForHash));
    const final: AuditEntry = { ...stamped, hash };

    // Serialize the entire entry (including hash) as a single JSON line.
    const serialized = JSON.stringify(final);
    await appendFile(this.currentPath(), serialized + '\n', 'utf8');

    this.maybeRotate().catch(() => undefined);
    this.emit('appended', final);
    return final;
  }

  /**
   * Walk the file and re-derive the hash chain.
   *
   * For each line:
   *   1. Parse the JSON.
   *   2. Confirm `prev_hash` matches the previous line's `hash`.
   *   3. Recompute `hash` from the canonicalized payload (sans `hash`)
   *      and confirm it matches the recorded value.
   *
   * Returns the first divergent line index, or `ok=true` if every line
   * is consistent.
   */
  async verify(): Promise<AuditVerifyResult> {
    let raw: string;
    try {
      raw = await readFile(this.currentPath(), 'utf8');
    } catch {
      return { ok: false, linesChecked: 0, reason: 'file_missing' };
    }
    if (raw.length === 0) {
      return { ok: true, linesChecked: 0 };
    }
    const lines = raw.split('\n').filter((l) => l.length > 0);
    if (lines.length === 0) {
      return { ok: true, linesChecked: 0 };
    }

    let prevHash: string = ZERO_HASH;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      let entry: {
        ts: number;
        session: string;
        type: string;
        fields: Record<string, unknown>;
        prev_hash?: string;
        hash?: string;
      };
      try {
        entry = JSON.parse(line) as typeof entry;
      } catch {
        return {
          ok: false,
          linesChecked: i,
          firstBadLine: i,
          reason: 'not_jsonl',
        };
      }
      if (entry.hash === undefined) {
        return {
          ok: false,
          linesChecked: i,
          firstBadLine: i,
          reason: 'truncated',
        };
      }
      if (entry.prev_hash !== prevHash) {
        return {
          ok: false,
          linesChecked: i,
          firstBadLine: i,
          reason: 'hash_mismatch',
        };
      }
      const recomputed = sha256Hex(
        canonicalJson({
          ts: entry.ts,
          session: entry.session,
          type: entry.type,
          fields: entry.fields,
          prev_hash: entry.prev_hash,
        }),
      );
      if (recomputed !== entry.hash) {
        return {
          ok: false,
          linesChecked: i,
          firstBadLine: i,
          reason: 'hash_mismatch',
        };
      }
      prevHash = entry.hash;
    }
    return { ok: true, linesChecked: lines.length };
  }

  /** Rotate current.jsonl → archive-<yyyy-mm>.jsonl when the file is closed. */
  async archive(): Promise<string> {
    const src = this.currentPath();
    try {
      await stat(src);
    } catch {
      return src; // nothing to archive
    }
    const yyyymm = new Date().toISOString().slice(0, 7).replace('-', '');
    const dest = join(this.archiveDir(), `archive-${yyyymm}.jsonl`);
    try {
      await stat(dest);
      // File already exists — append a sequence suffix.
      const seq = await this.nextArchiveSeq();
      const finalDest = join(
        this.archiveDir(),
        `archive-${yyyymm}-${seq}.jsonl`,
      );
      await rename(src, finalDest);
      this.emit('archived', finalDest);
      return finalDest;
    } catch {
      // No existing file — use the plain name.
      await rename(src, dest);
      this.emit('archived', dest);
      return dest;
    }
  }

  private async nextArchiveSeq(): Promise<number> {
    const dir = this.archiveDir();
    const yyyymm = new Date().toISOString().slice(0, 7).replace('-', '');
    for (let i = 1; i < 1000; i++) {
      const candidate = join(dir, `archive-${yyyymm}-${i}.jsonl`);
      try {
        await stat(candidate);
      } catch {
        return i;
      }
    }
    return 1;
  }

  currentPath(): string {
    return join(this.auditDir(), 'current.jsonl');
  }

  archiveDir(): string {
    return this.auditDir();
  }

  auditDir(): string {
    return join(this.configDir, 'audit');
  }

  /** Convenience for tests: ensure the audit directory exists. */
  async ensureDir(): Promise<void> {
    await mkdir(this.auditDir(), { recursive: true });
  }

  /** Read the entire current file (test helper). */
  async readCurrent(): Promise<string> {
    try {
      return await readFile(this.currentPath(), 'utf8');
    } catch {
      return '';
    }
  }

  /**
   * Parse the last line and return its recorded hash (or zero-hash if
   * the file is empty / does not exist). Bounded by the file size —
   * for realistic rotation policies the tail read is small.
   */
  private async readLastHash(): Promise<string> {
    let raw: string;
    try {
      raw = await readFile(this.currentPath(), 'utf8');
    } catch {
      return ZERO_HASH;
    }
    if (raw.length === 0) return ZERO_HASH;
    const lastNl = raw.lastIndexOf('\n');
    const lastLine =
      lastNl === -1
        ? raw
        : raw.substring(
            lastNl + 1,
            raw.endsWith('\n') ? raw.length - 1 : raw.length,
          );
    if (lastLine.length === 0) return ZERO_HASH;
    let entry: { hash?: string };
    try {
      entry = JSON.parse(lastLine) as { hash?: string };
    } catch {
      return ZERO_HASH;
    }
    return entry.hash ?? ZERO_HASH;
  }

  /**
   * Trigger an automatic rotation when the file exceeds `rotateBytes`.
   * Best-effort; failures are non-fatal (the next append will retry).
   */
  private async maybeRotate(): Promise<void> {
    try {
      const st = await stat(this.currentPath());
      if (st.size >= this.rotateBytes) {
        await this.archive();
      }
    } catch {
      // File may not exist yet — no-op.
    }
  }

  /** Sentinel used for the very first entry's prev_hash. */
  static zeroHash(): string {
    return ZERO_HASH;
  }

  async dispose(): Promise<void> {
    this.removeAllListeners();
  }
}

/** SHA-256 hex digest of a UTF-8 string. */
function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

// Re-export for tests.
export { sha256Hex as _sha256Hex };
