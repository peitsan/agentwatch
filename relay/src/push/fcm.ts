// AgentWatch relay — v0.2 β — Firebase Cloud Messaging push channel.
//
// v0.2 β uses the FCM HTTP v1 API. Authentication: service-account
// JSON in `AW_FCM_SERVICE_ACCOUNT` (raw JSON, base64url, or
// `/path/to/file`). We mint a short-lived OAuth2 token via JWT
// exchange (no third-party dep).
//
// When the service account is missing, we degrade to
// `{ok:false, reason:'not_configured'}` so dev deployments do not
// hard-fail.

import { createSign } from 'node:crypto';
import { request as httpRequest } from 'node:https';

import type { PeerId } from '../types.js';

export interface FcmPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface FcmResult {
  ok: boolean;
  reason?: string;
  /** FCM-provided message name, useful for tracing. */
  messageName?: string;
}

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function loadServiceAccount(): ServiceAccount | null {
  const raw = process.env['AW_FCM_SERVICE_ACCOUNT'];
  if (typeof raw !== 'string' || raw.length === 0) return null;
  // Accept either raw JSON or base64url-encoded JSON.
  let text = raw;
  if (!raw.trimStart().startsWith('{')) {
    try {
      text = Buffer.from(raw, 'base64url').toString('utf8');
    } catch {
      return null;
    }
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj['project_id'] !== 'string' ||
      typeof obj['client_email'] !== 'string' ||
      typeof obj['private_key'] !== 'string'
    ) {
      return null;
    }
    return {
      project_id: obj['project_id'] as string,
      client_email: obj['client_email'] as string,
      private_key: obj['private_key'] as string,
      ...(typeof obj['token_uri'] === 'string' ? { token_uri: obj['token_uri'] as string } : {}),
    };
  } catch {
    return null;
  }
}

interface CachedToken {
  jwt: string;
  expiresAtMs: number;
}

let cachedToken: CachedToken | null = null;

/** Mint or refresh the OAuth2 access token for FCM. */
async function mintAccessToken(sa: ServiceAccount): Promise<string> {
  if (cachedToken !== null && cachedToken.expiresAtMs > Date.now() + 60_000) {
    return cachedToken.jwt;
  }
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: sa.token_uri ?? 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };
  const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o), 'utf8').toString('base64url');
  const signingInput = `${b64(header)}.${b64(claims)}`;
  const signer = createSign('SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(sa.private_key);
  const assertion = `${signingInput}.${signature.toString('base64url')}`;

  // Exchange the JWT for an access token.
  const tokenUri = sa.token_uri ?? 'https://oauth2.googleapis.com/token';
  const url = new URL(tokenUri);
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  }).toString();

  const accessToken: string = await new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: url.hostname,
        port: 443,
        method: 'POST',
        path: url.pathname + url.search,
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': Buffer.byteLength(body, 'utf8'),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode !== 200) {
            reject(new Error(`oauth2 http_${res.statusCode}: ${text.slice(0, 200)}`));
            return;
          }
          try {
            const parsed: unknown = JSON.parse(text);
            if (typeof parsed !== 'object' || parsed === null) {
              reject(new Error('oauth2: invalid response'));
              return;
            }
            const t = (parsed as { access_token?: unknown }).access_token;
            if (typeof t !== 'string') {
              reject(new Error('oauth2: missing access_token'));
              return;
            }
            resolve(t);
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });

  cachedToken = {
    jwt: accessToken,
    expiresAtMs: Date.now() + 55 * 60 * 1000, // refresh ~5min before exp
  };
  return accessToken;
}

/** Send a single FCM push. Resolves to the result; never throws. */
export async function sendFcm(
  _peerId: PeerId,
  deviceToken: string,
  payload: FcmPayload,
  _env: unknown,
): Promise<FcmResult> {
  const sa = loadServiceAccount();
  if (sa === null) {
    return { ok: false, reason: 'not_configured' };
  }
  if (typeof deviceToken !== 'string' || deviceToken.length === 0) {
    return { ok: false, reason: 'missing_device_token' };
  }

  let token: string;
  try {
    token = await mintAccessToken(sa);
  } catch (err) {
    return { ok: false, reason: `oauth2: ${(err as Error).message}` };
  }

  const message = {
    message: {
      token: deviceToken,
      notification: { title: payload.title, body: payload.body },
      ...(payload.data !== undefined ? { data: payload.data } : {}),
    },
  };
  const body = JSON.stringify(message);
  const host = 'fcm.googleapis.com';
  const path = `/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;

  return new Promise<FcmResult>((resolve) => {
    const req = httpRequest(
      {
        host,
        port: 443,
        method: 'POST',
        path,
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body, 'utf8'),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode === 200) {
            let name: string | undefined;
            try {
              const parsed: unknown = JSON.parse(text);
              if (typeof parsed === 'object' && parsed !== null) {
                const n = (parsed as { name?: unknown }).name;
                if (typeof n === 'string') name = n;
              }
            } catch {
              // ignore
            }
            resolve({ ok: true, ...(name !== undefined ? { messageName: name } : {}) });
          } else {
            let reason = `http_${res.statusCode}`;
            try {
              const parsed: unknown = JSON.parse(text);
              if (typeof parsed === 'object' && parsed !== null) {
                const err = (parsed as { error?: { status?: string; message?: string } }).error;
                if (err?.status) reason = err.status;
                else if (err?.message) reason = err.message;
              }
            } catch {
              // ignore
            }
            resolve({ ok: false, reason });
          }
        });
      },
    );
    req.on('error', (err: Error) => {
      resolve({ ok: false, reason: `network: ${err.message}` });
    });
    req.write(body);
    req.end();
  });
}
