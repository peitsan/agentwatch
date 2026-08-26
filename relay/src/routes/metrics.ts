// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// GET /metrics — Prometheus exposition format.
//
// v0.1 α returns a couple of static metrics so dashboards do not blow up.
// Real instrumentation (active ws connections, message throughput, offline
// cache size, push delivery latency) lands in v0.2. See RFC §9.3.

/**
 * Returns a Prometheus text-exposition body (Content-Type: text/plain;
 * version=0.0.4). Two mock counters + one gauge so the scrape shape is
 * stable while we build out the real ones.
 */
export function handleMetrics(_request: Request, env: Env): Response {
  const body = [
    '# HELP agentwatch_relay_up 1 if the relay process is alive.',
    '# TYPE agentwatch_relay_up gauge',
    'agentwatch_relay_up 1',
    '',
    '# HELP agentwatch_relay_version_info Build metadata.',
    '# TYPE agentwatch_relay_version_info gauge',
    `agentwatch_relay_version_info{version="${env.AW_RELAY_VERSION}",mode="${env.AW_RELAY_MODE}"} 1`,
    '',
  ].join('\n');

  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/plain; version=0.0.4; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
