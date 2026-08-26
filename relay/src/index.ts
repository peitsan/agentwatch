// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// Cloudflare Workers entry. Routes HTTP requests to the small set of handlers
// declared in `src/routes/`. WebSocket upgrade remains a 501 stub in v0.2 β —
// the Durable Object that will own the connection map arrives in v0.3.
//
// The Node self-host entry lives at `src/server.ts` and is the v0.2 β
// "real" relay. Both entries share the same `Router` core so the Cloud
// port is mechanical. See RFC §11.3 for the v1.0 launch checklist.

import { handleHealth } from './routes/health.js';
import { handleMetrics } from './routes/metrics.js';
import { handleRegister } from './routes/register.js';
import { handleAdmin } from './routes/admin.js';
import { handleWsUpgrade } from './routes/ws.js';
import type { ErrorResponse, ErrorCode } from './types.js';

export default {
  /**
   * Workers fetch handler.
   *
   * @see https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/
   */
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const { method } = request;
    const path = url.pathname;

    try {
      // ---- /healthz ------------------------------------------------------
      if (path === '/healthz' && method === 'GET') {
        return handleHealth(request, env);
      }

      // ---- /metrics ------------------------------------------------------
      if (path === '/metrics' && method === 'GET') {
        return handleMetrics(request, env);
      }

      // ---- /ws (WebSocket upgrade) --------------------------------------
      if (path === '/ws') {
        // Any method with a valid Upgrade header should be accepted.
        // Per RFC 6455 the method is GET in practice, but we do not reject
        // other verbs in v0.1 α.
        if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
          return handleWsUpgrade(request, env, ctx);
        }
        return jsonError(400, 'bad_request', 'Missing Upgrade: websocket');
      }

      // ---- /register -----------------------------------------------------
      if (path === '/register' && method === 'POST') {
        return handleRegister(request, env);
      }

      // ---- /admin/* ------------------------------------------------------
      if (path.startsWith('/admin/')) {
        return handleAdmin(request, env, path);
      }

      // ---- fallback ------------------------------------------------------
      return jsonError(404, 'not_found', `No route for ${method} ${path}`);
    } catch (err) {
      // Last-resort guard. Per-route handlers should return their own errors.
      const message = err instanceof Error ? err.message : 'unknown error';
      return jsonError(500, 'internal_error', message);
    }
  },
} satisfies ExportedHandler<Env>;

/**
 * Build a JSON error response with the given HTTP status + agent code.
 * Kept as a tiny helper so the route handlers can stay terse.
 */
function jsonError(status: number, code: ErrorCode, message: string): Response {
  const body: ErrorResponse = { ok: false, code, message };
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
