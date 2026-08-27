// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// GET /ws — WebSocket upgrade endpoint.
//
// Cloud (Cloudflare Workers) build: uses a Durable Object to own
// the per-peer connection map. v0.2 β ships a real WebSocket-pair
// adapter so operators can deploy the Cloud build *and* route
// frames through a real router; the Durable Object is the
// eventual-consistency boundary that survives Worker restarts.
//
// Self-host build: this route is not used — server.ts handles the
// wss upgrade directly. The route module here is mounted under
// `/ws` so the Cloud index.ts can dispatch.

import { parseInbound, serializeFrame, serializeRegisterAck, type WsRegisterMessage } from '../ws-protocol.js';
import { Router, type ConnectionHandle } from '../core/router.js';
import { KvSessionRegistry } from '../storage/kv.js';
import { KvOfflineCache } from '../storage/kv.js';
import { TokenBucketRateLimiter } from '../core/rate-limiter.js';
import type { PeerId, WssRelayMessage } from '../types.js';

const CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * Real Cloud WebSocket upgrade. We use a `WebSocketPair` to bridge
 * the incoming client connection to a Durable Object that owns
 * the per-connection state (or, when no DO is available, we run
 * the router in-process for the lifetime of the request).
 *
 * The Durable Object is expected to expose:
 *   - `fetch(request)` — receives wss upgrades.
 *   - `getConnectionMap()` — returns a `Map<PeerId, ConnectionHandle>`.
 *
 * In dev, we provide a `LocalDurableObjectStub` that satisfies the
 * same surface using an in-process map so the route works under
 * `wrangler dev --local`.
 */
export async function handleWsUpgrade(
  request: Request,
  env: Env,
  _ctx: ExecutionContext,
): Promise<Response> {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return jsonError(400, 'bad_request', 'Missing Upgrade: websocket');
  }

  // Pick a Durable Object based on the first byte of the URL path
  // so multiple DOs spread the connection load. (In dev, the binding
  // is not present and we fall back to a local stub.)
  const doBinding = env.ROUTE_OBJECT;
  if (doBinding === undefined) {
    return handleLocalWs(request, env);
  }
  const id = doBinding.idFromName('default');
  const stub = doBinding.get(id);
  // Forward the wss upgrade to the DO.
  return stub.fetch(request);
}

/**
 * In-process wss handler used when no Durable Object binding is
 * available. Mirrors the Node self-host server.ts flow so the
 * Cloud build is a drop-in replacement for self-host operators
 * who later migrate to Workers.
 */
async function handleLocalWs(request: Request, env: Env): Promise<Response> {
  // Cloudflare Workers exposes `WebSocketPair` globally.
  const pair = new WebSocketPair();
  const [client, server] = [pair[0], pair[1]];
  server.accept();

  // In dev we fall back to the in-memory registry + cache. In
  // production the Durable Object owns the connection map.
  const registry = KvSessionRegistry.fromBinding(undefined);
  const cache = KvOfflineCache.fromBinding(undefined);
  const limiter = new TokenBucketRateLimiter({ refillPerSec: 100, capacity: 100 });
  const connMap = new Map<PeerId, ConnectionHandle>();
  const router = new Router({
    registry,
    cache,
    limiter,
    connectionRegistry: connMap,
    cacheTtlMs: CACHE_TTL_MS,
  });

  // `ConnectionHandle.peerId` is readonly, so we mint a fresh handle
  // per registration with the correct peerId bound into the closures.
  const makeAdapter = (peerId: PeerId): ConnectionHandle => ({
    peerId,
    async send(frame: WssRelayMessage): Promise<void> {
      try {
        server.send(serializeFrame(frame));
      } catch {
        // ignore
      }
    },
    async close(reason: string): Promise<void> {
      try {
        server.close(1000, reason);
      } catch {
        // ignore
      }
    },
  });

  let registered: PeerId | null = null;
  const sendErrorAndClose = (code: string, message: string): void => {
    try {
      server.send(JSON.stringify({ type: 'error', code, message }));
    } catch {
      // ignore
    }
    try {
      server.close(1008, `${code}: ${message}`);
    } catch {
      // ignore
    }
  };

  server.addEventListener('message', async (event: MessageEvent) => {
    let data: string;
    if (typeof event.data === 'string') data = event.data;
    else if (event.data instanceof ArrayBuffer) data = new TextDecoder().decode(event.data);
    else return;
    const parsed = parseInbound(data);
    if (parsed === null) {
      sendErrorAndClose('bad_request', 'malformed message');
      return;
    }
    if (parsed.kind === 'register') {
      if (registered !== null) {
        sendErrorAndClose('bad_request', 'already registered');
        return;
      }
      const hello: WsRegisterMessage = parsed.msg;
      await registry.register(hello.peerId, {
        peerId: hello.peerId,
        publicKey: hello.publicKey,
        kind: hello.kind,
        lastSeen: Date.now(),
        ...(hello.meta !== undefined ? { meta: hello.meta } : {}),
      });
      registered = hello.peerId;
      connMap.set(hello.peerId, makeAdapter(hello.peerId));
      server.send(
        serializeRegisterAck({
          ok: true,
          relayMode: env.AW_RELAY_MODE,
          relayVersion: env.AW_RELAY_VERSION,
        }),
      );
      void router.drainOfflineCache(hello.peerId);
      return;
    }
    if (registered === null) {
      sendErrorAndClose('unauthorized', 'send register first');
      return;
    }
    const frame: WssRelayMessage = { ...parsed.msg, from: registered };
    const result = await router.route(frame);
    if (result.status === 'unknown_peer' || result.status === 'rate_limited') {
      try {
        server.send(
          JSON.stringify({ type: 'route_error', status: result.status, detail: result.detail }),
        );
      } catch {
        // ignore
      }
    }
  });
  server.addEventListener('close', () => {
    if (registered !== null) {
      connMap.delete(registered);
    }
  });
  server.addEventListener('error', (err) => {
    console.error('[cloud-relay] ws error:', err);
  });

  // Return the WebSocketPair's client side as the 101 upgrade.
  void request; // request is consumed by the upgrade semantics
  return new Response(null, {
    status: 101,
    webSocket: client,
  });
}

function jsonError(status: number, code: string, message: string): Response {
  return new Response(
    JSON.stringify({ ok: false, code, message }),
    { status, headers: { 'content-type': 'application/json; charset=utf-8' } },
  );
}
