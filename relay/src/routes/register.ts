// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// POST /register — daemon / companion publish their public key + peer ID.
//
// v0.1 α accepts the body, runs shape validation, and returns a stub
// response. The actual write into the session registry lands in v0.2
// (see src/core/session-registry.ts for the contract).

import { InMemorySessionRegistry } from '../core/session-registry.js';
import type {
  ErrorResponse,
  PeerId,
  PeerKind,
  RegisterRequest,
  RegisterResponse,
} from '../types.js';

export async function handleRegister(
  request: Request,
  env: Env,
): Promise<Response> {
  // 1. Parse JSON. We do not consume streaming bodies — registrations are
  //    small (a few hundred bytes) and must be fully buffered.
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return badRequest('Body must be valid JSON');
  }

  // 2. Shape-validate. v1.0 will add a real schema (Zod or hand-rolled).
  const req = validateRegisterRequest(parsed);
  if (req === null) {
    return badRequest(
      'Body must be { peerId: string, publicKey: string, kind: "daemon" | "companion" }',
    );
  }

  // 3. In v0.1 α we touch the in-process registry. The Cloud build will
  //    swap this for the KV-backed one (src/storage/kv.ts) without
  //    changing this handler's signature.
  const registry = InMemorySessionRegistry.shared();
  registry.register(req.peerId, {
    peerId: req.peerId,
    publicKey: req.publicKey,
    kind: req.kind,
    lastSeen: Date.now(),
    meta: req.meta,
  });

  const response: RegisterResponse = {
    ok: true,
    relayMode: env.AW_RELAY_MODE,
    relayVersion: env.AW_RELAY_VERSION,
    // RFC §6.3 — push providers are advisory; clients fall back to wss long-poll.
    pushProviders: (env.AW_RELAY_PUSH_PROVIDER ?? '').split(',').filter(Boolean),
  };
  return new Response(JSON.stringify(response), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function validateRegisterRequest(value: unknown): RegisterRequest | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;

  const peerId = v['peerId'];
  const publicKey = v['publicKey'];
  const kind = v['kind'];

  if (typeof peerId !== 'string' || peerId.length === 0) return null;
  if (typeof publicKey !== 'string' || publicKey.length === 0) return null;
  if (kind !== 'daemon' && kind !== 'companion') return null;

  // Optional meta block — best-effort, never trusted for routing.
  let meta: RegisterRequest['meta'];
  if (v['meta'] !== undefined) {
    if (typeof v['meta'] !== 'object' || v['meta'] === null) return null;
    const m = v['meta'] as Record<string, unknown>;
    meta = {};
    if (typeof m['deviceName'] === 'string') meta.deviceName = m['deviceName'];
    if (typeof m['os'] === 'string') meta.os = m['os'];
    if (typeof m['appVersion'] === 'string') meta.appVersion = m['appVersion'];
  }

  return {
    peerId: peerId as PeerId,
    publicKey: publicKey as string,
    kind: kind as PeerKind,
    ...(meta !== undefined ? { meta } : {}),
  };
}

function badRequest(message: string): Response {
  const body: ErrorResponse = { ok: false, code: 'bad_request', message };
  return new Response(JSON.stringify(body), {
    status: 400,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
