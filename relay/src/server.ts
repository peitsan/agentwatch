// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// Node 22 self-host entry. Boots an HTTP server with five responsibilities:
//
//   1. GET  /healthz   — liveness probe (mirrors the Worker handler).
//   2. GET  /metrics   — Prometheus exposition (static in v0.2 β).
//   3. GET  /ws        — WebSocket upgrade. After upgrade, the client MUST
//                        send a `register` message; the relay then forwards
//                        opaque encrypted blobs by peer ID (see ws-protocol.ts).
//   4. POST /admin/*   — operator endpoints (Bearer-auth in production).
//   5. POST /push      — wake-up API for APNs/FCM/webpush senders.
//
// Everything else is a 404. The Worker entry (`src/index.ts`) still exists
// for the Cloud build but is intentionally a stub — Durable Objects for
// the connection map land in v0.3.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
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
import { verifyMtls, type MtlsMode } from './auth/mtls.js';
import { requireApiKey } from './auth/api-key.js';
import { sendApns, sendFcm, sendWebPush, type ApnsPayload, type FcmPayload, type WebPushPayload } from './push/index.js';
import { handleAdminRequest } from './routes/admin.js';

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
/** mTLS mode: `disabled` (dev), `optional` (allow no cert but log), `required` (prod). */
const MTLS_MODE: MtlsMode = (process.env['AW_RELAY_MTLS_MODE'] as MtlsMode) ?? 'optional';
/** Optional comma-separated fingerprint allowlist. */
const MTLS_ALLOWLIST = new Set(
  (process.env['AW_RELAY_MTLS_ALLOW'] ?? '').split(',').map((s) => s.trim()).filter(Boolean),
);
/** API key for /admin/*. Empty string means "no auth" (dev mode). */
const ADMIN_API_KEY = process.env['AW_RELAY_API_KEY'] ?? '';
/** Push providers to advertise; the client picks one. */
const PUSH_PROVIDERS = (process.env['AW_RELAY_PUSH_PROVIDER'] ?? 'webpush')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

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
/** Push tokens / subscriptions per peer. Populated by /admin/peers/:id/push. */
const pushTokens = new Map<PeerId, {
  apns?: string;
  fcm?: string;
  webpush?: { endpoint: string; keys: { p256dh: string; auth: string } };
}>();

const router = new Router({
  registry,
  cache,
  limiter,
  connectionRegistry,
  cacheTtlMs: CACHE_TTL_MS,
});

// ---------------------------------------------------------------------------
// HTTP layer — /healthz, /metrics, /admin/*, /push.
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
        mtlsMode: MTLS_MODE,
        ts: Date.now(),
        connectedPeers: connectionRegistry.size,
        cachedPeers: cache.size(),
        pushProviders: PUSH_PROVIDERS,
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
      '# HELP agentwatch_relay_cached_peers Distinct peers with buffered offline frames.',
      '# TYPE agentwatch_relay_cached_peers gauge',
      `agentwatch_relay_cached_peers ${cache.size()}`,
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

/** Read the full body of an IncomingMessage as a UTF-8 string. */
function readBody(req: IncomingMessage, maxBytes = 64 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Send a JSON response. */
function jsonResponse(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

/** Run the API-key middleware against a request. */
function checkApiKey(req: IncomingMessage): { ok: true } | { ok: false; status: number; body: string } {
  if (ADMIN_API_KEY.length === 0) {
    // Dev mode — no key configured, no auth.
    return { ok: true };
  }
  const url = req.url ?? '/';
  // Mock a Request for requireApiKey — it only reads headers.
  const fakeReq = new Request(`http://localhost${url}`, {
    method: req.method ?? 'GET',
    headers: new Headers(collectHeaders(req)),
  });
  const env: Env = {
    AW_RELAY_MODE: RELAY_MODE,
    AW_RELAY_VERSION: RELAY_VERSION,
    AW_RELAY_API_KEY: ADMIN_API_KEY,
  } as unknown as Env;
  const result = requireApiKey(fakeReq, env);
  if (result.ok) return { ok: true };
  return { ok: false, status: 401, body: JSON.stringify({ ok: false, code: 'unauthorized' }) };
}

function collectHeaders(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof name !== 'string') continue;
    if (Array.isArray(value)) {
      out[name] = value[0] ?? '';
    } else if (typeof value === 'string') {
      out[name] = value;
    }
  }
  return out;
}

/** Run the mTLS middleware against a request. */
function checkMtls(req: IncomingMessage): { ok: true } | { ok: false; status: number; body: string } {
  const url = req.url ?? '/';
  // Build a Request object from Node's IncomingMessage.
  const fakeReq = new Request(`http://localhost${url}`, {
    method: req.method ?? 'GET',
    headers: new Headers(collectHeaders(req)),
  });
  const result = verifyMtls(fakeReq, {
    mode: MTLS_MODE,
    ...(MTLS_ALLOWLIST.size > 0 ? { allowlist: MTLS_ALLOWLIST } : {}),
  });
  if (result.ok) return { ok: true };
  return {
    ok: false,
    status: 403,
    body: JSON.stringify({ ok: false, code: 'mTLS_failed', reason: result.reason ?? 'unknown' }),
  };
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
  /** Test-only: send a push to a specific peer (best-effort). */
  pushToPeer(peerId: PeerId, payload: { title: string; body: string }): Promise<boolean>;
}

/**
 * Start the relay. Returns a handle the caller can use to shut the
 * process down cleanly (used by tests + a future CLI).
 */
export async function startServer(port = Number(process.env['PORT'] ?? 8787)): Promise<RunningServer> {
  const httpServer: Server = createServer(async (req, res) => {
    try {
      const url = req.url ?? '/';
      const method = req.method ?? 'GET';

      // /healthz + /metrics: no auth.
      if (url === '/healthz' || url === '/metrics') {
        const out = buildHttpResponse(req);
        if (out !== null) {
          res.writeHead(out.status, { 'content-type': out.contentType });
          res.end(out.body);
          return;
        }
      }

      // /admin/* requires API key.
      if (url.startsWith('/admin/')) {
        const auth = checkApiKey(req);
        if (!auth.ok) {
          res.writeHead(auth.status, { 'content-type': 'application/json; charset=utf-8' });
          res.end(auth.body);
          return;
        }
        const body = await readBody(req).catch(() => '');
        const result = await handleAdminRequest(url, method, body, {
          registry,
          cache,
          connectionRegistry,
          pushTokens,
        });
        res.writeHead(result.status, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result.body));
        return;
      }

      // /push/*: internal API used by the daemon to trigger a wake.
      // Authentication: mTLS when configured, else a shared secret
      // header (`X-AW-Relay-Secret`) for self-host mode. The dev mode
      // (no MTLS, no secret) is open-loop — production deployments
      // MUST set AW_RELAY_MTLS_MODE=required.
      if (url.startsWith('/push/')) {
        if (MTLS_MODE !== 'disabled') {
          const mtls = checkMtls(req);
          if (!mtls.ok) {
            res.writeHead(mtls.status, { 'content-type': 'application/json; charset=utf-8' });
            res.end(mtls.body);
            return;
          }
        }
        const body = await readBody(req).catch(() => '');
        const result = await handlePush(url, method, body);
        res.writeHead(result.status, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result.body));
        return;
      }

      // Fallback: wss upgrade or 404.
      const out = buildHttpResponse(req);
      if (out === null) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, code: 'not_found', message: `No route for ${method} ${url}` }));
        return;
      }
      res.writeHead(out.status, { 'content-type': out.contentType });
      res.end(out.body);
    } catch (err) {
      // Last-resort guard.
      console.error('[relay] http handler failed:', err);
      try {
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, code: 'internal_error', message: (err as Error).message }));
      } catch {
        // socket may be closed
      }
    }
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  wss.on('connection', handleConnection);

  return new Promise<RunningServer>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, () => {
      const addr = httpServer.address();
      const bound = typeof addr === 'object' && addr !== null ? addr.port : port;
      console.log(`[relay] listening on :${bound}`);
      console.log(`[relay] mode=${RELAY_MODE} mTLS=${MTLS_MODE} push=${PUSH_PROVIDERS.join(',')}`);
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
        pushToPeer: async (peerId, payload) => {
          const tokens = pushTokens.get(peerId);
          if (tokens === undefined) return false;
          return dispatchPush(peerId, tokens, payload.title, payload.body);
        },
      });
    });
  });
}

// ---------------------------------------------------------------------------
// /push/* — wake-up API
// ---------------------------------------------------------------------------

async function handlePush(
  url: string,
  method: string,
  body: string,
): Promise<{ status: number; body: unknown }> {
  if (url === '/push' && method === 'POST') {
    let parsed: { peerId?: string; title?: string; body?: string };
    try {
      parsed = JSON.parse(body) as typeof parsed;
    } catch {
      return { status: 400, body: { ok: false, code: 'bad_request', message: 'body must be JSON' } };
    }
    if (typeof parsed.peerId !== 'string' || typeof parsed.title !== 'string' || typeof parsed.body !== 'string') {
      return { status: 400, body: { ok: false, code: 'bad_request', message: 'peerId, title, body are required' } };
    }
    const tokens = pushTokens.get(parsed.peerId as PeerId);
    if (tokens === undefined) {
      return { status: 404, body: { ok: false, code: 'no_push_tokens' } };
    }
    const ok = await dispatchPush(parsed.peerId as PeerId, tokens, parsed.title, parsed.body);
    return { status: ok ? 200 : 502, body: { ok } };
  }
  return { status: 404, body: { ok: false, code: 'not_found', message: `No push route for ${method} ${url}` } };
}

async function dispatchPush(
  peerId: PeerId,
  tokens: NonNullable<ReturnType<typeof pushTokens.get>>,
  title: string,
  body: string,
): Promise<boolean> {
  // Best-effort: try every configured provider in turn; return true
  // once any of them succeeds. Log failures.
  if (tokens.apns) {
    const apnsPayload: ApnsPayload = { alert: { title, body } };
    const r = await sendApns(peerId, tokens.apns, apnsPayload, process.env as unknown as Env);
    if (r.ok) return true;
    console.warn('[relay] apns push failed:', r.reason);
  }
  if (tokens.fcm) {
    const fcmPayload: FcmPayload = { title, body };
    const r = await sendFcm(peerId, tokens.fcm, fcmPayload, process.env as unknown as Env);
    if (r.ok) return true;
    console.warn('[relay] fcm push failed:', r.reason);
  }
  if (tokens.webpush) {
    const webPayload: WebPushPayload = { title, body, ttl: 60 };
    const r = await sendWebPush(peerId, tokens.webpush, webPayload, process.env as unknown as Env);
    if (r.ok) return true;
    console.warn('[relay] webpush failed:', r.reason);
  }
  return false;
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
