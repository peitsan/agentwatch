// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// GET /healthz — liveness probe.
//
// Returns the static build metadata. In v1.0 this will also include
// per-region KV connectivity, peer count, and rate-limiter pressure.

import type { Mode } from '../types.js';

export interface HealthResponse {
  status: 'ok';
  ts: number;
  version: string;
  mode: Mode;
}

export function handleHealth(_request: Request, env: Env): Response {
  const body: HealthResponse = {
    status: 'ok',
    ts: Date.now(),
    version: env.AW_RELAY_VERSION,
    mode: env.AW_RELAY_MODE,
  };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
