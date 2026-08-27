// AgentWatch daemon — v0.2 β — see RFC 001 §5.1
// Integration tests for HookServer: start on a random port, POST
// permission requests, verify the full policy→companion→decision flow.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HookServer } from '../../src/hooks/hook-server.js';
import { PolicyEngine, PolicyVerdict } from '../../src/policy/policy-engine.js';
import { generateEd25519KeyPair } from '../../src/crypto/crypto-engine.js';
import { makeSignedDecision } from '../../src/crypto/decision-sig.js';

async function freePort(): Promise<number> {
  const { createServer } = await import('node:net');
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.on('listening', () => {
      const addr = srv.address();
      if (addr !== null && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => resolve(0));
      }
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1');
  });
}

async function postJson(
  url: string,
  body: unknown,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

describe('hooks/hook-server — integration (v0.2 beta)', () => {
  let workDir: string;
  let policyEngine: PolicyEngine;
  let server: HookServer;
  let port: number;
  const baseUrl = (): string => `http://127.0.0.1:${port}`;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'agentwatch-hook-'));
    policyEngine = new PolicyEngine({ configDir: workDir });
    port = await freePort();
    server = new HookServer({
      host: '127.0.0.1',
      port,
      configDir: workDir,
      policyEngine,
    });
    await server.listen();
  });

  afterEach(async () => {
    await server.dispose().catch(() => undefined);
    await policyEngine.dispose();
    await rm(workDir, { recursive: true, force: true });
  });

  it('POST /permission (Claude Code shape) returns 200 with allow', async () => {
    const res = await postJson(`${baseUrl()}/permission`, {
      session_id: 'sess-1',
      tool_name: 'Bash',
      tool_input: { command: 'ls -la' },
    });
    expect(res.status).toBe(200);
    expect(typeof res.body).toBe('object');
    const b = res.body as Record<string, unknown>;
    expect(b['hookSpecificOutput']).toBeDefined();
  });

  it('POST /permission (opencode shape) returns 200 with allow', async () => {
    const res = await postJson(`${baseUrl()}/permission`, {
      sessionId: 'sess-2',
      toolName: 'Read',
      toolInput: { path: '/etc/hosts' },
    });
    expect(res.status).toBe(200);
    const b = res.body as Record<string, unknown>;
    expect(b['decision']).toBe('allow');
  });

  it('POST /permission with always-allow rule auto-approves', async () => {
    await policyEngine.addAlwaysAllow({
      tool: 'Bash',
      pattern: '^ls',
      scope: 'session',
    });
    const res = await postJson(`${baseUrl()}/permission`, {
      session_id: 'sess-3',
      tool_name: 'Bash',
      tool_input: { command: 'ls -la' },
    });
    expect(res.status).toBe(200);
    const b = res.body as Record<string, unknown>;
    expect((b['hookSpecificOutput'] as Record<string, unknown>)['permissionDecision']).toBe('allow');
  });

  it('POST /permission with companion roundtrip: allow', async () => {
    const kp = generateEd25519KeyPair();
    const companionPort = await freePort();
    const companionServer = new HookServer({
      host: '127.0.0.1',
      port: companionPort,
      configDir: workDir,
      policyEngine,
      peers: new Map([
        ['dev-1', { pub_ed25519: bytesToHex(kp.publicKey) }],
      ]),
      awaitCompanion: async (_req, _timeout) => {
        const signed = makeSignedDecision({
          decision: 'allow',
          requestId: _req.request_id,
          nonce: 'n-allow-' + Date.now(),
          deviceId: 'dev-1',
          secretKey: kp.secretKey,
        });
        return {
          decision: 'allow',
          sig: signed.sig,
          device_id: 'dev-1',
          nonce: signed.nonce,
          ts: signed.ts,
        };
      },
    });
    await companionServer.listen();
    const res = await postJson(`http://127.0.0.1:${companionPort}/permission`, {
      session_id: 'sess-4',
      tool_name: 'Bash',
      tool_input: { command: 'whoami' },
    });
    expect(res.status).toBe(200);
    const b = res.body as Record<string, unknown>;
    expect((b['hookSpecificOutput'] as Record<string, unknown>)['permissionDecision']).toBe('allow');
    await companionServer.dispose();
  });

  it('POST /permission with companion roundtrip: deny', async () => {
    const kp = generateEd25519KeyPair();
    const companionPort = await freePort();
    const companionServer = new HookServer({
      host: '127.0.0.1',
      port: companionPort,
      configDir: workDir,
      policyEngine,
      peers: new Map([
        ['dev-1', { pub_ed25519: bytesToHex(kp.publicKey) }],
      ]),
      awaitCompanion: async (_req, _timeout) => {
        const signed = makeSignedDecision({
          decision: 'deny',
          requestId: _req.request_id,
          nonce: 'n-deny-' + Date.now(),
          deviceId: 'dev-1',
          secretKey: kp.secretKey,
        });
        return {
          decision: 'deny',
          sig: signed.sig,
          device_id: 'dev-1',
          nonce: signed.nonce,
          ts: signed.ts,
        };
      },
    });
    await companionServer.listen();
    const res = await postJson(`http://127.0.0.1:${companionPort}/permission`, {
      session_id: 'sess-5',
      tool_name: 'Bash',
      tool_input: { command: 'sudo rm -rf /' },
    });
    expect(res.status).toBe(200);
    const b = res.body as Record<string, unknown>;
    expect((b['hookSpecificOutput'] as Record<string, unknown>)['permissionDecision']).toBe('deny');
    await companionServer.dispose();
  });

  it('GET /healthz returns 200 with ok:true', async () => {
    const res = await fetch(`${baseUrl()}/healthz`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['ok']).toBe(true);
  });

  it('GET /status returns port and uptime', async () => {
    const res = await fetch(`${baseUrl()}/status`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['ok']).toBe(true);
    expect(body['port']).toBeGreaterThan(0);
  });

  it('POST /permission with malformed body returns 400', async () => {
    const res = await postJson(`${baseUrl()}/permission`, {});
    expect(res.status).toBe(400);
  });
});