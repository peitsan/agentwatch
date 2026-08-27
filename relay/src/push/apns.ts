// AgentWatch relay — v0.2 β — APNs push channel.
//
// v0.2 β uses the HTTP/2 APNs token-based provider. We sign JWTs
// with the developer .p8 key (env: AW_APNS_KEY, AW_APNS_KEY_ID,
// AW_APNS_TEAM_ID, AW_APNS_BUNDLE_ID) and POST to
// https://api.push.apple.com/3/device/<device-token>.
//
// When any required env var is missing, we degrade to `{ok:false,
// reason:'not_configured'}` so dev deployments do not hard-fail.

import { createSign } from 'node:crypto';
import { request as httpRequest } from 'node:https';

import type { PeerId } from '../types.js';

export interface ApnsPayload {
  /** Always "you have a pending message" — relay does not see blob contents. */
  alert: { title: string; body: string };
  /** Custom data the companion reads client-side. */
  custom?: Record<string, string>;
}

export interface ApnsResult {
  ok: boolean;
  /** Apple-provided reason on failure, e.g. `BadDeviceToken`. */
  reason?: string;
  /** APNs `apns-id` UUID, useful for tracing. */
  apnsId?: string;
}

interface ApnsConfig {
  key: string;
  keyId: string;
  teamId: string;
  bundleId: string;
  /** Default `api.push.apple.com:443` (production). Use `api.sandbox.push.apple.com:443` for dev. */
  host: string;
}

function loadConfig(): ApnsConfig | null {
  const key = process.env['AW_APNS_KEY'];
  const keyId = process.env['AW_APNS_KEY_ID'];
  const teamId = process.env['AW_APNS_TEAM_ID'];
  const bundleId = process.env['AW_APNS_BUNDLE_ID'];
  if (typeof key !== 'string' || key.length === 0) return null;
  if (typeof keyId !== 'string' || keyId.length === 0) return null;
  if (typeof teamId !== 'string' || teamId.length === 0) return null;
  if (typeof bundleId !== 'string' || bundleId.length === 0) return null;
  return {
    key,
    keyId,
    teamId,
    bundleId,
    host: process.env['AW_APNS_HOST'] ?? 'api.push.apple.com:443',
  };
}

/** Mint a short-lived JWT for APNs token-based auth. */
function mintApnsJwt(cfg: ApnsConfig): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'ES256', kid: cfg.keyId };
  const claims = { iss: cfg.teamId, iat: now };
  const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o), 'utf8').toString('base64url');
  const signingInput = `${b64(header)}.${b64(claims)}`;
  // node:crypto does not support ES256 directly; we delegate to a
  // shell-out via `openssl dgst` only when the .p8 is the raw key.
  // In practice operators pass the *PEM-encoded* private key in
  // AW_APNS_KEY; we hand that to `createSign`.
  const signer = createSign('SHA256');
  signer.update(signingInput);
  signer.end();
  // The .p8 file is in PKCS#8 PEM — sign() accepts PEM directly.
  const signature = signer.sign({ key: cfg.key, dsaEncoding: 'ieee-p1363' });
  return `${signingInput}.${signature.toString('base64url')}`;
}

/** Send a single APNs push. Resolves to the result; never throws. */
export async function sendApns(
  _peerId: PeerId,
  deviceToken: string,
  payload: ApnsPayload,
  _env: unknown,
): Promise<ApnsResult> {
  const cfg = loadConfig();
  if (cfg === null) {
    return { ok: false, reason: 'not_configured' };
  }
  if (typeof deviceToken !== 'string' || deviceToken.length === 0) {
    return { ok: false, reason: 'missing_device_token' };
  }

  const jwt = mintApnsJwt(cfg);
  const body = JSON.stringify({
    aps: { alert: payload.alert, sound: 'default' },
    ...(payload.custom !== undefined ? { custom: payload.custom } : {}),
  });
  const opts = {
    host: cfg.host.split(':')[0]!,
    port: 443,
    method: 'POST' as const,
    path: `/3/device/${encodeURIComponent(deviceToken)}`,
    headers: {
      authorization: `bearer ${jwt}`,
      'apns-topic': cfg.bundleId,
      'apns-push-type': 'alert',
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(body, 'utf8'),
    },
  };

  return new Promise<ApnsResult>((resolve) => {
    const req = httpRequest(opts, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode === 200) {
          const raw = res.headers['apns-id'];
          const apnsId = Array.isArray(raw) ? raw[0] : raw;
          resolve({ ok: true, apnsId });
        } else {
          // Apple returns `{ reason: "BadDeviceToken" }` on 4xx/5xx.
          let reason = `http_${res.statusCode}`;
          try {
            const parsed: unknown = JSON.parse(text);
            if (typeof parsed === 'object' && parsed !== null) {
              const r = (parsed as { reason?: string }).reason;
              if (typeof r === 'string') reason = r;
            }
          } catch {
            // use the status code
          }
          resolve({ ok: false, reason });
        }
      });
    });
    req.on('error', (err: Error) => {
      resolve({ ok: false, reason: `network: ${err.message}` });
    });
    req.write(body);
    req.end();
  });
}
