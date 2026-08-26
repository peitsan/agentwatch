// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §5.2
// Unit tests for SessionManager. v0.1 α: upsert + transition + panic
// work without the upstream Coding Agent.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SessionManager, SessionState } from '../../src/sessions/session-manager.js';
import type { DiscoveredSession } from '../../src/adapter/base.js';

function discovered(id: string, adapter: DiscoveredSession['adapter'] = 'claude-code'): DiscoveredSession {
  return {
    id,
    adapter,
    pid: 1234,
    transcriptPath: `/tmp/${id}.jsonl`,
    cwd: '/tmp',
    label: `session ${id}`,
    discoveredAt: 1_700_000_000_000,
  };
}

describe('sessions/session-manager — v0.1 α surface', () => {
  let workDir: string;
  let mgr: SessionManager;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'agentwatch-sessions-'));
    mgr = new SessionManager({ configDir: workDir });
  });

  afterEach(async () => {
    await mgr.dispose();
    await rm(workDir, { recursive: true, force: true });
  });

  it('upsert creates a new record in DISCOVERED state', async () => {
    let added: unknown = null;
    mgr.on('session:added', (r) => {
      added = r;
    });
    const rec = mgr.upsert(discovered('s1'));
    expect(rec.state).toBe(SessionState.DISCOVERED);
    expect(added).toEqual(rec);
  });

  it('upsert is idempotent on existing id', () => {
    mgr.upsert(discovered('s1'));
    mgr.upsert(discovered('s1'));
    expect(mgr.list()).toHaveLength(1);
  });

  it('transition emits state-changed and updates state', () => {
    const events: unknown[] = [];
    mgr.on('session:state-changed', (e) => events.push(e));
    mgr.upsert(discovered('s1'));
    mgr.transition('s1', SessionState.OBSERVER, 'hook-attached');
    expect(mgr.get('s1')?.state).toBe(SessionState.OBSERVER);
    expect(events).toHaveLength(1);
  });

  it('panicAll transitions every live session to TERMINATED', async () => {
    mgr.upsert(discovered('a'));
    mgr.upsert(discovered('b'));
    mgr.upsert(discovered('c'));
    const n = await mgr.panicAll('test panic');
    expect(n).toBe(3);
    for (const rec of mgr.list()) {
      expect(rec.state).toBe(SessionState.TERMINATED);
    }
  });

  it('dispose() clears the registry', async () => {
    mgr.upsert(discovered('a'));
    await mgr.dispose();
    expect(mgr.list()).toHaveLength(0);
  });

  it.todo('persists session meta.json on every transition (v0.2 β)');
  it.todo('recovers session state from disk on boot (v0.2 β)');
});
