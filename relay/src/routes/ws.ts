// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// GET /ws — WebSocket upgrade endpoint. v0.1 α is a hard placeholder:
// the worker does not yet maintain peer→connection state (that needs
// Durable Objects, planned for v0.2). Returning a 501 keeps the surface
// area stable so Daemon / Companion can already exercise the path.

/**
 * Handle a WebSocket upgrade. In v0.1 α we do NOT complete the upgrade;
 * we return 501 with a body explaining the state of play. The response is
 * JSON (not text/plain) so the client can deserialize it like every other
 * error response.
 */
export function handleWsUpgrade(
  _request: Request,
  _env: Env,
  _ctx: ExecutionContext,
): Response {
  const body = JSON.stringify({
    ok: false,
    code: 'not_implemented',
    message: 'WebSocket relay not yet implemented in v0.1 α',
  });
  return new Response(body, {
    status: 501,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
