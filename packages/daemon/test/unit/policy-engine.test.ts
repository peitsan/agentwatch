// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.5
// Unit tests for PolicyEngine. v0.1 α: defaults + round-trip save/load
// work on a tmp dir; evaluate() is documented as TODO.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PolicyEngine, PolicyVerdict } from '../../src/policy/policy-engine.js';
import type { PermissionRequest } from '../../src/adapter/base.js';

function makeRequest(): PermissionRequest {
  return {
    request_id: 'req-1',
    session_id: 'sess-1',
    tool: 'Bash',
    args: { command: 'ls -la' },
    preview: 'ls -la',
    risk: 'low',
    fingerprint: 'fp-00000000',
    queued_at: Date.now(),
  };
}

describe('policy/policy-engine — v0.1 α surface', () => {
  let workDir: string;
  let engine: PolicyEngine;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'agentwatch-policy-'));
    engine = new PolicyEngine({ configDir: workDir });
  });

  afterEach(async () => {
    engine.dispose();
    await rm(workDir, { recursive: true, force: true });
  });

  it('default policy asks the user for everything', () => {
    const p = engine.defaultPolicy();
    expect(p.default).toBe(PolicyVerdict.PROMPT);
    expect(p.byRisk.critical).toBe(PolicyVerdict.PROMPT);
  });

  it('load() returns defaults when no policy.json exists', async () => {
    const p = await engine.load();
    expect(p).toEqual(engine.defaultPolicy());
  });

  it('save() then load() round-trips a custom policy', async () => {
    const custom = {
      ...engine.defaultPolicy(),
      byRisk: {
        low: PolicyVerdict.PROMPT,
        medium: PolicyVerdict.PROMPT,
        high: PolicyVerdict.DENY,
        critical: PolicyVerdict.DENY,
      },
      alwaysAllow: [
        { tool: 'Bash', pattern: '^ls(\\s|$)', scope: 'session' as const },
      ],
    };
    await engine.save(custom);
    const loaded = await engine.load();
    expect(loaded.byRisk.critical).toBe(PolicyVerdict.DENY);
    expect(loaded.alwaysAllow).toHaveLength(1);
  });

  it('evaluate() throws in v0.1 α', async () => {
    await expect(engine.evaluate(makeRequest())).rejects.toThrow(
      /not implemented in v0\.1 α/,
    );
  });

  it.todo('always-allow regex matches a Bash preview (v0.2 β)');
  it.todo('critical risk → deny without prompting (v0.2 β)');
  it.todo('always-allow emits an audit entry (v0.2 β)');
});
