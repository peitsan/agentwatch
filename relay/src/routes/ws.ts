// AgentWatch relay — v0.2 β — see RFC 001 §6
//
// GET /ws — WebSocket upgrade endpoint. The Node self-host build
// (`src/server.ts`) handles the upgrade for real; the Cloudflare Workers
// build still returns 501 because Durable Objects (the Cloud-side
// connection map) are not yet wired. v0.3 will implement this with a
// `WebSocketPair` + Durable Object stub.

/**
 * Handle a WebSocket upgrade. v0.2 β Cloud build: returns 501 with a
 * body explaining the state of play. The response is JSON (not
 * text/plain) so the client can deserialize it like every other error
 * response.
 */
export function handleWsUpgrade(
  _request: Request,
  _env: Env,
  _ctx: ExecutionContext,
): Response {
  const body = JSON.stringify({
    ok: false,
    code: 'not_implemented',
    message: 'Cloud wss relay pending Durable Objects in v0.3; use the Node self-host entry today',
  });
  return new Response(body, {
    status: 501,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
