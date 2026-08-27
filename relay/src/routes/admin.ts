// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// GET/POST /admin/* — operator endpoints. v0.2 β is the real
// implementation: list / fetch / revoke peers, flush the offline
// cache, and surface operational counters.
//
// All routes require an API key (enforced by server.ts via
// requireApiKey). The Wire `body` parameter is the raw HTTP body
// already buffered by the server.

import type { PeerId, PeerInfo } from '../types.js';
import type { InMemorySessionRegistry } from '../core/session-registry.js';
import type { InMemoryOfflineCache } from '../core/offline-cache.js';
import type { ConnectionHandle } from '../core/router.js';

export interface AdminContext {
  readonly registry: InMemorySessionRegistry;
  readonly cache: InMemoryOfflineCache;
  readonly connectionRegistry: Map<PeerId, ConnectionHandle>;
  readonly pushTokens: Map<
    PeerId,
    {
      apns?: string;
      fcm?: string;
      webpush?: { endpoint: string; keys: { p256dh: string; auth: string } };
    }
  >;
}

export interface AdminResponse {
  status: number;
  body: unknown;
}

export async function handleAdminRequest(
  url: string,
  method: string,
  body: string,
  ctx: AdminContext,
): Promise<AdminResponse> {
  // /admin/peers — list all known peers.
  if (url === '/admin/peers' && method === 'GET') {
    const all = await ctx.registry.listAll();
    return { status: 200, body: { ok: true, peers: all } };
  }

  // /admin/peers/:id — fetch a single peer.
  const peerMatch = /^\/admin\/peers\/([^/]+)$/.exec(url);
  if (peerMatch !== null && method === 'GET') {
    const id = peerMatch[1]! as PeerId;
    const info = await ctx.registry.lookup(id);
    if (info === null) {
      return { status: 404, body: { ok: false, code: 'peer_not_found' } };
    }
    const connected = ctx.connectionRegistry.has(id);
    const push = ctx.pushTokens.get(id) ?? null;
    return {
      status: 200,
      body: { ok: true, peer: info, connected, push },
    };
  }

  // /admin/peers/:id/revoke — kill the peer's session and unregister.
  const revokeMatch = /^\/admin\/peers\/([^/]+)\/revoke$/.exec(url);
  if (revokeMatch !== null && method === 'POST') {
    const id = revokeMatch[1]! as PeerId;
    const conn = ctx.connectionRegistry.get(id);
    if (conn === undefined) {
      return { status: 404, body: { ok: false, code: 'peer_not_connected' } };
    }
    await conn.close('revoked by /admin/peers/:id/revoke');
    ctx.connectionRegistry.delete(id);
    ctx.pushTokens.delete(id);
    // Keep the registry entry so the next reconnect can re-attest;
    // the operator can /admin/peers/:id if they want to wipe it.
    return { status: 200, body: { ok: true, revoked: id } };
  }

  // /admin/peers/:id/push — register / replace push tokens.
  const pushMatch = /^\/admin\/peers\/([^/]+)\/push$/.exec(url);
  if (pushMatch !== null && method === 'POST') {
    const id = pushMatch[1]! as PeerId;
    let parsed: {
      apns?: string;
      fcm?: string;
      webpush?: { endpoint: string; keys: { p256dh: string; auth: string } };
    };
    try {
      parsed = JSON.parse(body) as typeof parsed;
    } catch {
      return { status: 400, body: { ok: false, code: 'bad_request' } };
    }
    if (Object.keys(parsed).length === 0) {
      ctx.pushTokens.delete(id);
      return { status: 200, body: { ok: true, cleared: true } };
    }
    ctx.pushTokens.set(id, parsed);
    return { status: 200, body: { ok: true, updated: id } };
  }

  // /admin/flush-cache — drop the offline cache (RFC §6.2 — 10 min).
  if (url === '/admin/flush-cache' && method === 'POST') {
    const all = await ctx.registry.listAll();
    await Promise.all(all.map((p) => ctx.cache.purge(p.peerId)));
    return { status: 200, body: { ok: true, flushed: all.length } };
  }

  // /admin/stats — operational counters.
  if (url === '/admin/stats' && method === 'GET') {
    const all = await ctx.registry.listAll();
    const connectedCount = ctx.connectionRegistry.size;
    const cachedCount = ctx.cache.size();
    const byKind: Record<string, number> = { daemon: 0, companion: 0 };
    for (const p of all) {
      byKind[p.kind] = (byKind[p.kind] ?? 0) + 1;
    }
    return {
      status: 200,
      body: {
        ok: true,
        ts: Date.now(),
        registered: all.length,
        connected: connectedCount,
        cached: cachedCount,
        byKind,
        pushTokens: ctx.pushTokens.size,
      },
    };
  }

  return { status: 404, body: { ok: false, code: 'not_found', message: `Unknown admin route ${method} ${url}` } };
}

/** Re-export for legacy imports that point at this module directly. */
export function handleAdmin(
  _request: Request,
  _env: Env,
  path: string,
): Response {
  // The Cloud (Workers) build still has to satisfy the original
  // signature. We return 501 with a clear message — production
  // operators should use the Node self-host entry.
  const body = JSON.stringify({
    ok: false,
    code: 'not_implemented',
    message: `Cloud /admin* is pending Durable Objects in v0.3; use the Node self-host entry (${path})`,
  });
  return new Response(body, {
    status: 501,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
