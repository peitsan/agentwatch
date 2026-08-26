// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// GET/POST /admin/* — operator endpoints. v0.1 α recognizes the routes RFC §6
// describes but every operation returns 501 with a placeholder body. Real
// implementations require:
//   - API key middleware (src/auth/api-key.ts)
//   - per-route policy checks
//   - audit logging (RFC §4.6, hash-chained JSONL)

import type { ErrorResponse } from '../types.js';

/**
 * Routes exposed under /admin (RFC §6):
 *   GET  /admin/peers              list registered peers
 *   GET  /admin/peers/:id          fetch a single peer
 *   POST /admin/peers/:id/revoke   kill a peer's session
 *   POST /admin/flush-cache        drop the offline cache (RFC §6.2 — 10 min)
 *   GET  /admin/stats              operational counters
 *
 * Anything else → 404 (handled by /index.ts).
 */
export function handleAdmin(
  _request: Request,
  _env: Env,
  path: string,
): Response {
  switch (path) {
    case '/admin/peers':
    case '/admin/stats':
    case '/admin/flush-cache':
      return notImplemented(`${path} not yet implemented in v0.1 α`);

    default:
      // /admin/peers/:id and /admin/peers/:id/revoke
      if (
        path.startsWith('/admin/peers/') &&
        (path.endsWith('/revoke') || path.split('/').length === 4)
      ) {
        return notImplemented(`${path} not yet implemented in v0.1 α`);
      }
      return notFound(`Unknown admin route ${path}`);
  }
}

function notImplemented(message: string): Response {
  const body: ErrorResponse = { ok: false, code: 'not_implemented', message };
  return new Response(JSON.stringify(body), {
    status: 501,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function notFound(message: string): Response {
  const body: ErrorResponse = { ok: false, code: 'not_found', message };
  return new Response(JSON.stringify(body), {
    status: 404,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
