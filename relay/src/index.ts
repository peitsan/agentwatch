// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// Cloudflare Workers entry. Routes HTTP requests to the small set of
// handlers declared in `src/routes/`. WebSocket upgrade now uses a
// `WebSocketPair` adapter backed by a Durable Object (Cloud prod) or
// an in-process router (Cloud dev / `wrangler dev --local`).
//
// The Node self-host entry lives at `src/server.ts` and is the v0.2 β
// "real" relay. Both entries share the same `Router` core so the
// Cloud port is mechanical.

import { handleHealth } from './routes/health.js';
import { handleMetrics } from './routes/metrics.js';
import { handleRegister } from './routes/register.js';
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
      if (path === '/healthz' && method === 'GET') {
        return handleHealth(request, env);
      }
      if (path === '/metrics' && method === 'GET') {
        return handleMetrics(request, env);
      }
      if (path === '/ws') {
        return handleWsUpgrade(request, env, ctx);
      }
      if (path === '/register' && method === 'POST') {
        return handleRegister(request, env);
      }
      if (path.startsWith('/admin/')) {
        return jsonError(
          501,
          'not_implemented',
          `Cloud /admin* pending Durable Objects; use the Node self-host entry (${path})`,
        );
      }
      return jsonError(404, 'not_found', `No route for ${method} ${path}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error';
      return jsonError(500, 'internal_error', message);
    }
  },
} satisfies ExportedHandler<Env>;

function jsonError(status: number, code: ErrorCode, message: string): Response {
  const body: ErrorResponse = { ok: false, code, message };
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
