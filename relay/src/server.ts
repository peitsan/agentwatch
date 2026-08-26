// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// Node 22 self-host entry. Boots an HTTP server with three responsibilities:
//
//   1. GET  /healthz   — liveness probe (mirrors the Worker handler).
//   2. GET  /metrics   — Prometheus exposition (static in v0.2 β).
//   3. GET  /ws        — WebSocket upgrade. After upgrade, the client MUST
//                        send a `register` message; the relay then forwards
//                        opaque encrypted blobs by peer ID (see ws-protocol.ts).
//
// Everything else is a 404. The Worker entry (`src/index.ts`) still exists
// for the Cloud build but is intentionally a stub — Durable Objects for
// the connection map land in v0.3.

import { createServer, type IncomingMessage, type Server } from 'node:http';
import { WebSocketServer, type WebSocket as WsSocket } from 'ws';

import { Router, type ConnectionHandle } from './core/router.js';
import { InMemorySessionRegistry } from './core/session-registry.js';
import { InMemoryOfflineCache } from './core/offline-cache.js';
import { TokenBucketRateLimiter } from './core/rate-limiter.js';
import { wrapWsConnection } from './ws-connection.js';
import {
  parseInbound,
  serializeFrame,
  serializeRegisterAck,
  type WsRegisterMessage,
} from './ws-protocol.js';
import type { PeerId, PeerInfo, WssRelayMessage } from './types.js';

// ---------------------------------------------------------------------------
// Constants — RFC §6.2 fixes the cache window at 10 minutes.
// ---------------------------------------------------------------------------

const CACHE_TTL_MS = 10 * 60 * 1000;
/** Background sweep that drops expired cache entries. */
const CACHE_SWEEP_INTERVAL_MS = 60 * 1000;
/** Per-sender token-bucket budget. v0.2 β keeps the v0.1 α defaults. */
const RATE_LIMIT_REFILL = 100; // tokens / sec
const RATE_LIMIT_CAPACITY = 100;

const RELAY_VERSION = process.env['AW_RELAY_VERSION'] ?? '0.2.0-beta';
const RELAY_MODE = (process.env['AW_RELAY_MODE'] ?? 'self-host') as
  | 'cloud'
  | 'self-host';

// ---------------------------------------------------------------------------
// State — one process, one in-memory view. The Cloud build (v0.3) replaces
// these with Durable Objects / KV. The structure mirrors what the Worker
// entry constructs, so the router + tests are unchanged across modes.
// ---------------------------------------------------------------------------

const registry = InMemorySessionRegistry.shared();
const cache = new InMemoryOfflineCache({ sweepIntervalMs: CACHE_SWEEP_INTERVAL_MS });
const limiter = new TokenBucketRateLimiter({
  refillPerSec: RATE_LIMIT_REFILL,
  capacity: RATE_LIMIT_CAPACITY,
});
/** Active wss connections, keyed by peerId. */
const connectionRegistry = new Map<PeerId, ConnectionHandle>();
/** Raw ws handles, kept alongside so HTTP handlers can introspect. */
const wsByPeer = new Map<PeerId, WsSocket>();

const router = new Router({
  registry,
  cache,
  limiter,
  connectionRegistry,
  cacheTtlMs: CACHE_TTL_MS,
});

// ---------------------------------------------------------------------------
// HTTP layer — /healthz, /metrics, 404.
// ---------------------------------------------------------------------------

function buildHttpResponse(req: IncomingMessage): { status: number; body: string; contentType: string } | null {
  if (req.url === '/healthz' && req.method === 'GET') {
    return {
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({
        status: 'ok',
        version: RELAY_VERSION,
        mode: RELAY_MODE,
        ts: Date.now(),
        connectedPeers: connectionRegistry.size,
        cachedPeers: cache.size(),
      }),
    };
  }
  if (req.url === '/metrics' && req.method === 'GET') {
    const body = [
      '# HELP agentwatch_relay_up 1 if the relay process is alive.',
      '# TYPE agentwatch_relay_up gauge',
      'agentwatch_relay_up 1',
      '',
      '# HELP agentwatch_relay_version_info Build metadata.',
      '# TYPE agentwatch_relay_version_info gauge',
      `agentwatch_relay_version_info{version="${RELAY_VERSION}",mode="${RELAY_MODE}"} 1`,
      '',
      '# HELP agentwatch_relay_connected_peers Active wss connections.',
      '# TYPE agentwatch_relay_connected_peers gauge',
      `agentwatch_relay_connected_peers ${connectionRegistry.size}`,
      '',
    ].join('\n');
    return {
      status: 200,
      contentType: 'text/plain; version=0.0.4; charset=utf-8',
      body,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// wss layer — register, route, drain, close.
// ---------------------------------------------------------------------------

function handleConnection(socket: WsSocket, _req: IncomingMessage): void {
  let registered: PeerId | null = null;
  let hello: WsRegisterMessage | null = null;

  const onMessage = async (raw: import('ws').RawData): Promise<void> => {
    const parsed = parseInbound(raw as Buffer);
    if (parsed === null) {
      sendErrorAndClose(socket, 'bad_request', 'malformed message');
      return;
    }

    // 1) First message MUST be `register`. Until that happens, the
    //    server treats every inbound as a protocol error.
    if (parsed.kind === 'register') {
      if (registered !== null) {
        sendErrorAndClose(socket, 'bad_request', 'already registered');
        return;
      }
      hello = parsed.msg;
      const info: PeerInfo = {
        peerId: hello.peerId,
        publicKey: hello.publicKey,
        kind: hello.kind,
        lastSeen: Date.now(),
        ...(hello.meta !== undefined ? { meta: hello.meta } : {}),
      };
      await registry.register(hello.peerId, info);
      const handle = wrapWsConnection(hello.peerId, socket);
      connectionRegistry.set(hello.peerId, handle);
      wsByPeer.set(hello.peerId, socket);
      registered = hello.peerId;
      socket.send(
        serializeRegisterAck({
          ok: true,
          relayMode: RELAY_MODE,
          relayVersion: RELAY_VERSION,
        }),
      );
      // Drain whatever the offline cache still has for this peer.
      void router.drainOfflineCache(hello.peerId);
      return;
    }

    // 2) Relay frames require a prior register. The relay ignores
    //    `from` in the payload and uses the bound peerId instead so
    //    a peer cannot spoof someone else's frames.
    if (registered === null) {
      sendErrorAndClose(socket, 'unauthorized', 'send register first');
      return;
    }
    const frame: WssRelayMessage = { ...parsed.msg, from: registered };
    const result = await router.route(frame);
    if (result.status === 'unknown_peer' || result.status === 'rate_limited') {
      // Send a control message back so the sender can react. v0.3 will
      // add a per-message ack; v0.2 β uses a single error envelope.
      socket.send(
        JSON.stringify({ type: 'route_error', status: result.status, detail: result.detail }),
      );
    }
  };

  socket.on('message', (raw) => {
    onMessage(raw).catch((err) => {
      // Last-resort guard so an unhandled rejection never crashes the
      // process. The connection is closed because we cannot trust its
      // state after an unknown failure.
      console.error('[relay] onMessage failed:', err);
      sendErrorAndClose(socket, 'internal_error', 'handler failed');
    });
  });

  socket.on('close', () => {
    if (registered !== null) {
      connectionRegistry.delete(registered);
      wsByPeer.delete(registered);
    }
  });

  socket.on('error', (err) => {
    console.error('[relay] ws error:', err.message);
  });
}

function sendErrorAndClose(
  socket: WsSocket,
  code: string,
  message: string,
): void {
  try {
    socket.send(JSON.stringify({ type: 'error', code, message }));
  } catch {
    // Best-effort — the socket may already be half-closed.
  }
  // 1008 = policy violation per RFC 6455 §7.4.2.
  if (socket.readyState === socket.OPEN) {
    socket.close(1008, `${code}: ${message}`);
  }
}

// ---------------------------------------------------------------------------
// Boot.
// ---------------------------------------------------------------------------

export interface RunningServer {
  port: number;
  close(): Promise<void>;
}

/**
 * Start the relay. Returns a handle the caller can use to shut the
 * process down cleanly (used by tests + a future CLI).
 */
export async function startServer(port = Number(process.env['PORT'] ?? 8787)): Promise<RunningServer> {
  const httpServer: Server = createServer((req, res) => {
    const out = buildHttpResponse(req);
    if (out === null) {
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, code: 'not_found', message: `No route for ${req.method} ${req.url}` }));
      return;
    }
    res.writeHead(out.status, { 'content-type': out.contentType });
    res.end(out.body);
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  wss.on('connection', handleConnection);

  return new Promise<RunningServer>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, () => {
      const addr = httpServer.address();
      const bound = typeof addr === 'object' && addr !== null ? addr.port : port;
      console.log(`[relay] listening on :${bound}`);
      resolve({
        port: bound,
        close: () =>
          new Promise<void>((done) => {
            wss.clients.forEach((c) => c.terminate());
            wss.close(() => {
              cache.dispose();
              httpServer.close(() => done());
            });
          }),
      });
    });
  });
}

// Export a serializer for tests that want to round-trip a frame.
export { serializeFrame };

// Run when invoked as the main module. tsx + `pnpm dev` lands here.
// We compare the file:// URL of the entry point against the script argv
// so importing server.ts from a test does NOT trigger the boot.
import { pathToFileURL } from 'node:url';

const isMain = (() => {
  const invoked = process.argv[1];
  if (invoked === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(invoked).href;
  } catch {
    return false;
  }
})();

if (isMain) {
  void startServer();
}
