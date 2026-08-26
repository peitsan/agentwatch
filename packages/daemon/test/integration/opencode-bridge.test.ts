// AgentWatch daemon — bidirectional wss RPC integration test.
//
// Spins up:
//   - a real relay (startServer)
//   - a fake `opencode serve` (bare HTTP server with /session,
//     /session/active, /health and an SSE /event stream)
//   - a real RelayClient (the daemon side) + OpenCodeBridge
//   - a raw companion ws that registers as kind 'companion'
//
// Verifies both directions of the bridge:
//   1. companion → daemon → opencode → daemon → companion
//      (rpc_request / rpc_response round-trip)
//   2. opencode → daemon → companion (SSE event forwarded to a
//      subscribed peer)
//
// This is the regression net for the "app wakes & queries opencode
// sessions" feature.

import { createServer, type Server } from 'node:http';
import { startServer } from '@agentwatch/relay';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

import { OpenCodeBridge } from '../../src/opencode/bridge.js';
import { OpencodeClient } from '../../src/opencode/opencode-client.js';
import { RelayClient } from '../../src/relay/relay-client.js';

const DAEMON_ID = 'daemon-e2e-0001';
const COMPANION_ID = 'companion-e2e-0001';

let relay: Awaited<ReturnType<typeof startServer>>;
let fakeOpencode: Server;
let fakeOpencodePort: number;

/** A companion websocket + helpers. */
class FakeCompanion {
  readonly ws: WebSocket;
  readonly inbox: unknown[] = [];
  readonly responses: Map<string, unknown> = new Map();
  private ready: Promise<void>;

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ready = new Promise<void>((resolve, reject) => {
      this.ws.on('open', () => {
        this.ws.send(
          JSON.stringify({
            type: 'register',
            peerId: COMPANION_ID,
            kind: 'companion',
            publicKey: 'companion-e2e-key',
          }),
        );
      });
      this.ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
        if (msg.ok === true) {
          // register ack — ready to send frames
          resolve();
          return;
        }
        this.inbox.push(msg);
        const body = typeof msg['blob'] === 'string' ? JSON.parse(Buffer.from(msg['blob'], 'base64url').toString('utf8')) : null;
        if (body && typeof body === 'object' && (body as { kind?: string }).kind === 'rpc_response') {
          const b = body as { call_id: string };
          this.responses.set(b.call_id, body);
        }
      });
      this.ws.on('error', reject);
    });
  }

  async open(): Promise<void> {
    await this.ready;
  }

  sendFrame(body: unknown): void {
    this.ws.send(
      JSON.stringify({
        v: 1,
        from: COMPANION_ID,
        to: DAEMON_ID,
        ts: Date.now(),
        blob: Buffer.from(JSON.stringify(body), 'utf8').toString('base64url'),
      }),
    );
  }

  close(): void {
    this.ws.close();
  }
}

beforeAll(async () => {
  relay = await startServer(0);

  // Fake opencode serve: bare REST + SSE endpoints.
  fakeOpencode = createServer((req, res) => {
    const url = req.url ?? '';
    const sessions = [
      { id: 'ses_1', title: 'Session One', directory: '/repo', time: { created: 1000, updated: 2000 } },
      { id: 'ses_2', title: 'Session Two', directory: '/repo2', time: { created: 3000, updated: 4000 } },
    ];
    if (url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    if (url === '/session' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(sessions));
      return;
    }
    if (url === '/session/active' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(['ses_1']));
      return;
    }
    if (url === '/session' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw) as { title?: string };
        const created = { id: 'ses_new', title: body.title ?? 'New Session' };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(created));
      });
      return;
    }
    if (url.startsWith('/session/') && url.endsWith('/fork') && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: 'ses_fork', title: 'Forked Session' }));
      return;
    }
    if (url.startsWith('/session/') && req.method === 'GET') {
      const id = url.split('/')[2];
      const found = sessions.find((s) => s.id === id);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(found ?? { id, title: 'Unknown' }));
      return;
    }
    if (url === '/event' && req.method === 'GET') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      // Push two events after a short delay so the test can observe them.
      setTimeout(() => {
        res.write('data: ' + JSON.stringify({ id: 'evt_1', type: 'session.idle', properties: { sessionID: 'ses_1' } }) + '\n\n');
      }, 300);
      setTimeout(() => {
        res.write('data: ' + JSON.stringify({ id: 'evt_2', type: 'todo.updated', properties: { sessionID: 'ses_1' } }) + '\n\n');
      }, 600);
      // Keep the response open for the duration of the test.
      res.on('close', () => res.end());
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => fakeOpencode.listen(0, '127.0.0.1', resolve));
  fakeOpencodePort = (fakeOpencode.address() as { port: number }).port;
});

afterAll(async () => {
  fakeOpencode.close();
  await relay.close();
});

describe('bidirectional opencode bridge over the relay', () => {
  it('companion → daemon → opencode → companion (rpc round-trip)', async () => {
    const opencode = new OpencodeClient({ baseUrl: `http://127.0.0.1:${fakeOpencodePort}` });
    const relayClient = new RelayClient({
      url: `ws://127.0.0.1:${relay.port}/ws`,
      configDir: import.meta.dirname,
      peerId: DAEMON_ID,
    });
    const bridge = new OpenCodeBridge({ opencode, relay: relayClient });
    bridge.start();

    await relayClient.connect();
    const companion = new FakeCompanion(`ws://127.0.0.1:${relay.port}/ws`);
    await companion.open();

    // 1) list_sessions
    companion.sendFrame({ kind: 'rpc_request', call_id: 'c1', method: 'opencode.list_sessions' });
    const r1 = await waitForResponse(companion, 'c1');
    expect(r1.ok).toBe(true);
    const sessions = (r1.result as { sessions: unknown[] }).sessions;
    expect(sessions).toHaveLength(2);
    expect((sessions[0] as { id: string }).id).toBe('ses_1');

    // 2) get_session
    companion.sendFrame({ kind: 'rpc_request', call_id: 'c2', method: 'opencode.get_session', params: { sessionID: 'ses_2' } });
    const r2 = await waitForResponse(companion, 'c2');
    expect(r2.ok).toBe(true);
    expect((r2.result as { session: { title: string } }).session.title).toBe('Session Two');

    // 3) create_session
    companion.sendFrame({ kind: 'rpc_request', call_id: 'c3', method: 'opencode.create_session', params: { title: 'Phone Session' } });
    const r3 = await waitForResponse(companion, 'c3');
    expect(r3.ok).toBe(true);
    expect((r3.result as { session: { title: string } }).session.title).toBe('Phone Session');

    // 4) error path — unknown method
    companion.sendFrame({ kind: 'rpc_request', call_id: 'c4', method: 'opencode.nope' });
    const r4 = await waitForResponse(companion, 'c4');
    expect(r4.ok).toBe(false);
    expect(r4.error).toContain('unknown RPC method');

    companion.close();
    await relayClient.dispose();
    bridge.dispose();
  }, 15_000);

  it('opencode → daemon → companion (SSE events forwarded to subscribers)', async () => {
    const opencode = new OpencodeClient({ baseUrl: `http://127.0.0.1:${fakeOpencodePort}` });
    const relayClient = new RelayClient({
      url: `ws://127.0.0.1:${relay.port}/ws`,
      configDir: import.meta.dirname,
      peerId: DAEMON_ID,
    });
    const bridge = new OpenCodeBridge({ opencode, relay: relayClient });
    bridge.start();

    await relayClient.connect();
    const companion = new FakeCompanion(`ws://127.0.0.1:${relay.port}/ws`);
    await companion.open();

    // Subscribe to opencode events.
    companion.sendFrame({ kind: 'rpc_request', call_id: 's1', method: 'opencode.subscribe_events' });
    const sub = await waitForResponse(companion, 's1');
    expect(sub.ok).toBe(true);
    expect(sub.result).toEqual({ subscribed: true });
    expect(bridge.subscribedPeers()).toContain(COMPANION_ID);

    // The fake opencode SSE stream pushes session.idle + todo.updated.
    // Both should be forwarded as opencode_event frames after ~700ms.
    const deadline = Date.now() + 8_000;
    const got: string[] = [];
    while (Date.now() < deadline && got.length < 2) {
      for (const m of companion.inbox) {
        const body =
          typeof (m as { blob?: string }).blob === 'string'
            ? (JSON.parse(Buffer.from((m as { blob: string }).blob, 'base64url').toString('utf8')) as { kind?: string; event?: { type?: string } })
            : null;
        if (body?.kind === 'opencode_event' && body.event?.type) {
          const t = body.event.type;
          if (!got.includes(t)) got.push(t);
        }
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(got).toContain('session.idle');
    expect(got).toContain('todo.updated');

    // Unsubscribe stops delivery.
    companion.sendFrame({ kind: 'rpc_request', call_id: 's2', method: 'opencode.unsubscribe_events' });
    await waitForResponse(companion, 's2');
    expect(bridge.subscribedPeers()).not.toContain(COMPANION_ID);

    companion.close();
    await relayClient.dispose();
    bridge.dispose();
  }, 15_000);
});

async function waitForResponse(companion: FakeCompanion, callId: string): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const hit = companion.responses.get(callId);
    if (hit) return hit as { ok: boolean; result?: unknown; error?: string };
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`no rpc_response for call ${callId}`);
}