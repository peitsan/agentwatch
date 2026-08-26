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

  it('append() throws in v0.1 α', async () => {
    await expect(
      writer.append({
        ts: Date.now(),
        session: 'sess-x',
        type: 'test',
        fields: { ok: true },
      }),
    ).rejects.toThrow(/not implemented in v0\.1 α/);
  });

  it('verify() throws in v0.1 α', async () => {
    await expect(writer.verify()).rejects.toThrow(/not implemented in v0\.1 α/);
  });

  it('archive() of an empty dir is a no-op', async () => {
    const ret = await writer.archive();
    expect(ret).toBe(writer.currentPath());
  });

  it.todo('hash chain detects a single tampered line (v0.2 β)');
  it.todo('rotation moves current.jsonl into archive-<yyyy-mm>.jsonl (v0.2 β)');
});
