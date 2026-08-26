// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// API key (Bearer token) verification for /admin/* and Cloud-side calls.
//
// Two flavors live in this file:
//   1. `verifyApiKey()` — constant-time compare against env-provided key.
//   2. `extractBearer()` — pull the token out of an `Authorization` header.
//
// v0.1 α uses `crypto.subtle.timingSafeEqual`-style bytewise compare. The
// v1.0 audit must include this comparison. RFC §6.1 calls out "mTLS + API
// key" as the Cloud auth model.

import type { ErrorResponse } from '../types.js';

/** Extract the raw token from a Bearer header. Returns null on miss. */
export function extractBearer(request: Request): string | null {
  const h = request.headers.get('Authorization');
  if (h === null) return null;
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m?.[1]?.trim() ?? null;
}

export interface ApiKeyResult {
  ok: boolean;
  reason?: string;
}

/**
 * Constant-time compare the candidate token to the configured one.
 * v0.1 α: returns `{ ok: true }` if no key is configured (dev mode).
 */
export function verifyApiKey(candidate: string, expected: string | undefined): ApiKeyResult {
  if (expected === undefined || expected.length === 0) {
    // No key configured — dev / self-host without admin endpoints.
    return { ok: true, reason: 'no_api_key_configured' };
  }
  if (candidate.length !== expected.length) {
    return { ok: false, reason: 'length_mismatch' };
  }
  // Bytewise compare via TextEncoder so we do not short-circuit on string
  // equality (which leaks length only — but length is already public here).
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ candidate.charCodeAt(i);
  }
  if (diff !== 0) return { ok: false, reason: 'token_mismatch' };
  return { ok: true };
}

/**
 * Helper for route handlers: returns a 401 Response when auth fails,
 * or null when the request is allowed.
 */
export function requireApiKey(
  request: Request,
  env: Env,
): { ok: true } | { ok: false; response: Response } {
  if (env.AW_RELAY_API_KEY === undefined || env.AW_RELAY_API_KEY.length === 0) {
    return { ok: true };
  }
  const token = extractBearer(request);
  if (token === null) {
    return { ok: false, response: unauthorized('Missing Authorization: Bearer') };
  }
  const result = verifyApiKey(token, env.AW_RELAY_API_KEY);
  if (!result.ok) {
    return { ok: false, response: unauthorized('Invalid API key') };
  }
  return { ok: true };
}

function unauthorized(message: string): Response {
  const body: ErrorResponse = { ok: false, code: 'unauthorized', message };
  return new Response(JSON.stringify(body), {
    status: 401,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'www-authenticate': 'Bearer realm="agentwatch-relay"',
    },
  });
}
