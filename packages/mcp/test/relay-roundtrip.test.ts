// AgentWatch MCP server — v0.2 β — end-to-end relay round-trip test.
//
// Boots the real @agentwatch/relay server on an ephemeral port, connects a
// fake Companion (ws client registering as a companion peer), then drives
// AgentWatchRelay.requestApproval() to verify:
//   1. the approval_request frame reaches the phone,
//   2. the phone's approval_response resolves into allow/deny,
//   3. timeouts resolve as timedOut.

import { startServer } from '@agentwatch/relay';
import WebSocket from 'ws';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AgentWatchRelay } from '../src/relay.js';

const COMPANION_PEER = 'companion-test-0001';
const DAEMON_PEER = 'mcp-test-daemon';

describe('AgentWatchRelay — approval round-trip over the real relay', () => {
  let relayServer: Awaited<ReturnType<typeof startServer>>;
  let url: string;
  let companion: WebSocket;
  const received: Array<Record<string, unknown>> = [];

  beforeAll(async () => {
    relayServer = await startServer(0);
    url = `ws://127.0.0.1:${relayServer.port}/ws`;

    // Fake Companion: register, then capture frames and reply allow.
    companion = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      companion.on('open', () => resolve());
      companion.on('error', reject);
    });
    companion.send(
      JSON.stringify({
        type: 'register',
        peerId: COMPANION_PEER,
        kind: 'companion',
        publicKey: 'test-companion-key',
      }),
    );
    companion.on('message', (raw: WebSocket.RawData) => {
      const value = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      if (value['v'] !== 1 || typeof value['blob'] !== 'string') return; // skip ack/control
      received.push({ raw: value });
      const body = JSON.parse(
        Buffer.from(value['blob'] as string, 'base64url').toString('utf8'),
      ) as { kind: string; request_id: string };
      if (body.kind === 'approval_request') {
        // reply allow after a tick
        setTimeout(() => {
          cometReply(value['from'] as string, {
            kind: 'approval_response',
            request_id: body.request_id,
            decision: 'allow',
            note: 'test says go',
          });
        }, 20);
      }
    });
  });

  function cometReply(to: string, body: unknown): void {
    companion.send(
      JSON.stringify({
        v: 1,
        from: COMPANION_PEER,
        to,
        ts: Date.now(),
        blob: Buffer.from(JSON.stringify(body), 'utf8').toString('base64url'),
      }),
    );
  }

  afterAll(async () => {
    companion.terminate();
    await relayServer.close();
  });

  it('requestApproval returns allowed=true when the phone allows', async () => {
    const client = new AgentWatchRelay({
      url,
      peerId: DAEMON_PEER,
      companionPeerId: COMPANION_PEER,
    });
    await client.connect();
    try {
      const decision = await client.requestApproval({
        tool: 'Bash',
        args: { command: 'rm -rf node_modules' },
        preview: 'rm -rf node_modules && pnpm install\n\n⚠ drops node_modules',
        risk: 'high',
        timeoutMs: 10_000,
      });
      expect(decision.allowed).toBe(true);
      expect(decision.timedOut).toBe(false);
      expect(decision.note).toBe('test says go');
      // The phone must have received exactly one approval_request frame.
      expect(received.length).toBe(1);
      const frame = received[0]!['raw'] as Record<string, unknown>;
      expect(frame['v']).toBe(1);
      expect(frame['to']).toBe(COMPANION_PEER);
      expect(frame['from']).toBe(DAEMON_PEER);
    } finally {
      await client.dispose();
    }
  });

  it('requestApproval times out with timedOut=true when the phone is silent', async () => {
    // Silent companion: a second peer that never replies.
    const silentPeer = 'companion-silent';
    const silent = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      silent.on('open', () => resolve());
      silent.on('error', reject);
    });
    silent.send(
      JSON.stringify({
        type: 'register',
        peerId: silentPeer,
        kind: 'companion',
        publicKey: 'test-silent-key',
      }),
    );

    const client = new AgentWatchRelay({ url, peerId: DAEMON_PEER, companionPeerId: silentPeer });
    await client.connect();
    try {
      const decision = await client.requestApproval({
        tool: 'Write',
        args: {},
        preview: 'nothing',
        risk: 'low',
        timeoutMs: 500,
      });
      expect(decision.timedOut).toBe(true);
      expect(decision.allowed).toBe(false);
    } finally {
      silent.terminate();
      await client.dispose();
    }
  });

  it('throws when there is no paired companion', async () => {
    const client = new AgentWatchRelay({ url, peerId: DAEMON_PEER, companionPeerId: '' });
    await client.connect();
    try {
      await expect(
        client.requestApproval({
          tool: 'Bash',
          args: {},
          preview: 'x',
          risk: 'high',
          timeoutMs: 1000,
        }),
      ).rejects.toThrow(/no paired Companion/);
    } finally {
      await client.dispose();
    }
  });
});