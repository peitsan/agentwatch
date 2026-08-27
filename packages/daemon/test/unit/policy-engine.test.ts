// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.5
// Unit tests for PolicyEngine. v0.1 α: defaults + round-trip save/load
// work on a tmp dir; evaluate() is documented as TODO.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PolicyEngine, PolicyVerdict, type PolicyDecision } from '../../src/policy/policy-engine.js';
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

  it('evaluate() returns PROMPT for default policy (low risk)', async () => {
    const result = await engine.evaluate(makeRequest());
    expect(result.verdict).toBe(PolicyVerdict.PROMPT);
    expect(result.matchedRule).toBeUndefined();
  });

  it('always-allow regex matches a Bash preview and returns ALWAYS_ALLOW', async () => {
    await engine.addAlwaysAllow({
      tool: 'Bash',
      pattern: '^ls',
      scope: 'session',
    });
    const req = { ...makeRequest(), preview: 'ls -la' };
    const result = await engine.evaluate(req);
    expect(result.verdict).toBe(PolicyVerdict.ALWAYS_ALLOW_THIS_SESSION);
    expect(result.matchedRule?.pattern).toBe('^ls');
    expect(result.decision.decision).toBe('allow');
  });

  it('critical risk → deny without prompting (byRisk)', async () => {
    await engine.save({
      ...engine.defaultPolicy(),
      byRisk: {
        low: PolicyVerdict.PROMPT,
        medium: PolicyVerdict.PROMPT,
        high: PolicyVerdict.DENY,
        critical: PolicyVerdict.DENY,
      },
      alwaysAllow: [],
    });
    const req = { ...makeRequest(), risk: 'critical' as const };
    const result = await engine.evaluate(req);
    expect(result.verdict).toBe(PolicyVerdict.DENY);
    expect(result.decision.decision).toBe('deny');
  });

  it('removeAlwaysAllow removes a rule', async () => {
    await engine.addAlwaysAllow({ tool: 'Bash', pattern: '^ls', scope: 'session' });
    await engine.removeAlwaysAllow('Bash', '^ls');
    const req = { ...makeRequest(), preview: 'ls -la' };
    const result = await engine.evaluate(req);
    expect(result.verdict).toBe(PolicyVerdict.PROMPT);
  });

  it('save() rejects a non-v1 policy', async () => {
    await expect(
      engine.save({ ...engine.defaultPolicy(), version: 2 as unknown as 1 }),
    ).rejects.toThrow(/unsupported version/);
  });

  it('always-allow emits a decision audit event', async () => {
    const events: PolicyDecision[] = [];
    engine.on('decision', (d) => events.push(d));
    await engine.addAlwaysAllow({ tool: 'Bash', pattern: '^ls', scope: 'session' });
    const req = { ...makeRequest(), preview: 'ls -la' };
    await engine.evaluate(req);
    expect(events).toHaveLength(1);
    expect(events[0]!.verdict).toBe(PolicyVerdict.ALWAYS_ALLOW_THIS_SESSION);
  });
});
