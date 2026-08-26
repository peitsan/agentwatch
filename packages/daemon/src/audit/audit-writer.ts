// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.6, §5.1
// Append-only JSONL audit log with hash-chain tamper detection.
// Each line: canonical_json({ ts, session, type, ...fields, prev_hash }),
// followed by `hash = sha256(body)`. `verify()` re-hashes the file and
// flags any divergence.
//
// v0.1 α STATUS: shape + path resolution are real; append/verify throw.

import { EventEmitter } from 'node:events';
import { mkdir, rename, stat, appendFile, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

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
  readonly reason?: 'file_missing' | 'hash_mismatch' | 'truncated';
}

export interface AuditWriterOptions {
  readonly configDir: string;
  /** Max bytes for current.jsonl before rotation. Default 50 MiB. */
  readonly rotateBytes?: number;
}

const DEFAULT_ROTATE_BYTES = 50 * 1024 * 1024;
const ZERO_HASH = '0'.repeat(64);

/** v0.1 α: typed stub. Real impl in v0.2 β uses crypto.subtle / noble. */
export class AuditWriter extends EventEmitter {
  readonly configDir: string;
  readonly rotateBytes: number;

  constructor(opts: AuditWriterOptions) {
    super({ captureRejections: true });
    this.configDir = opts.configDir;
    this.rotateBytes = opts.rotateBytes ?? DEFAULT_ROTATE_BYTES;
  }

  /** Append a single entry to current.jsonl. */
  async append(_entry: AuditEntry): Promise<AuditEntry> {
    // TODO(v0.2): read last hash → canonical_json → sha256 → appendFile.
    throw new Error('AuditWriter.append: not implemented in v0.1 α (see RFC 001 §4.6)');
  }

  /** Walk the file and re-derive the hash chain. */
  async verify(): Promise<AuditVerifyResult> {
    // TODO(v0.2): stream current.jsonl, recompute each `hash` from the body
    // that comes before it, return the first divergent line.
    throw new Error('AuditWriter.verify: not implemented in v0.1 α (see RFC 001 §4.6)');
  }

  /** Rotate current.jsonl → archive-<yyyy-mm>.jsonl.gz. */
  async archive(): Promise<string> {
    const src = this.currentPath();
    try {
      await stat(src);
    } catch {
      return src; // nothing to archive
    }
    const yyyymm = new Date().toISOString().slice(0, 7).replace('-', '');
    const dest = join(this.archiveDir(), `archive-${yyyymm}.jsonl`);
    // v0.2 β: pipe through zlib.gzip.
    await rename(src, dest);
    this.emit('archived', dest);
    return dest;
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

  /** Read the entire current file (test helper, capped at 1 MiB). */
  async readCurrent(): Promise<string> {
    try {
      return await readFile(this.currentPath(), 'utf8');
    } catch {
      return '';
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
