// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.6
// Unit tests for AuditWriter. v0.1 α: directory creation works on a
// tmp dir; append()/verify() are documented as TODO.

import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AuditWriter } from '../../src/audit/audit-writer.js';

describe('audit/audit-writer — v0.1 α surface', () => {
  let workDir: string;
  let writer: AuditWriter;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'agentwatch-audit-'));
    writer = new AuditWriter({ configDir: workDir });
  });

  afterEach(async () => {
    await writer.dispose();
    await rm(workDir, { recursive: true, force: true });
  });

  it('ensures ~/.agentwatch/audit/ exists', async () => {
    await writer.ensureDir();
    // The current.jsonl file is allowed to not exist yet.
    await expect(readFile(writer.currentPath(), 'utf8')).rejects.toThrow();
    // But the directory must.
    const { stat: fsStat } = await import('node:fs/promises');
    const s = await fsStat(writer.auditDir());
    expect(s.isDirectory()).toBe(true);
  });

  it('zeroHash() is 64 zero hex chars', () => {
    expect(AuditWriter.zeroHash()).toMatch(/^0{64}$/);
  });

  it('append() writes a hashed line and verify() returns ok', async () => {
    const entry = {
      ts: Date.now(),
      session: 'sess-x',
      type: 'test',
      fields: { ok: true },
    };
    const rec = await writer.append(entry);
    expect(rec).toHaveProperty('hash');
    expect(rec['prev_hash']).toBe(AuditWriter.zeroHash());
    const res = await writer.verify();
    expect(res.ok).toBe(true);
    expect(res.linesChecked).toBe(1);
  });

  it('hash chain detects a single tampered line', async () => {
    await writer.append({ ts: 1, session: 'a', type: 't', fields: {} });
    await writer.append({ ts: 2, session: 'b', type: 't', fields: {} });
    // Tamper: rewrite the first line's fields but keep its hash.
    const raw = await readFile(writer.currentPath(), 'utf8');
    const lines = raw.trim().split('\n');
    const first = JSON.parse(lines[0]!) as Record<string, unknown>;
    first['fields'] = { tampered: true };
    // Restore with a changed payload but unchanged original hash.
    const originalHash = first['hash'];
    const rewritten = JSON.stringify({ ...first, hash: originalHash });
    await import('node:fs/promises').then((fs) =>
      fs.writeFile(writer.currentPath(), rewritten + '\n' + lines.slice(1).join('\n') + '\n', 'utf8'),
    );
    const res = await writer.verify();
    expect(res.ok).toBe(false);
  });

  it('rotation moves current.jsonl into archive-<yyyy-mm>.jsonl', async () => {
    await writer.append({ ts: 1, session: 'a', type: 't', fields: {} });
    const oldPath = writer.currentPath();
    const archived = await writer.archive();
    // archive() returns the destination path (archive-YYYYMM[-N].jsonl).
    expect(archived).not.toBe(oldPath);
    const name = archived.split(/[\\/]/).pop() ?? '';
    expect(name).toMatch(/^archive-\d{6}/);
    // The old current.jsonl should be gone; no fresh current exists yet.
    const { readdir, stat: fsStat } = await import('node:fs/promises');
    const files = await readdir(writer.auditDir());
    expect(files).not.toContain('current.jsonl');
    expect(files).toContain(name);
    // After another append, current.jsonl is recreated.
    await writer.append({ ts: 2, session: 'b', type: 't', fields: {} });
    const files2 = await readdir(writer.auditDir());
    expect(files2).toContain('current.jsonl');
  });
});
