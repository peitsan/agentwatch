// AgentWatch relay — v0.2 β — Web Push channel (RFC 8030).
//
// v0.2 β: real implementation. Encrypts the payload per
// RFC 8291 / RFC 8188 ("aesgcm" content-encoding) using the
// subscriber's `p256dh` + `auth` keys, derives an ECDH-ES shared
// secret, signs a VAPID JWT (ES256) with the operator's P-256 key,
// and POSTs to the endpoint.
//
// When VAPID keys are missing, we degrade to `{ok:false,
// reason:'not_configured'}` so dev deployments do not hard-fail.
//
// Crypto is hand-rolled against node:crypto (ECDH, HKDF, AES-128-GCM)
// to avoid pulling in the `web-push` npm package — keeps the Cloud
// build dependency-free.

import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  createSign,
  hkdfSync,
  randomBytes,
  type KeyObject,
} from 'node:crypto';
import { request as httpRequest } from 'node:https';

import type { PeerId } from '../types.js';

export interface WebPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string };
}

export interface WebPushPayload {
  title: string;
  body: string;
  /** Companion-side data (relay never sees blob). */
  data?: Record<string, string>;
  /** Time-to-live in seconds (0 = drop if device offline). */
  ttl?: number;
}

export interface WebPushResult {
  ok: boolean;
  reason?: string;
  /** Status code from the push service, when available. */
  status?: number;
}

interface VapidConfig {
  /** PEM-encoded private key (PKCS#8 EC P-256). */
  privateKey: KeyObject;
  /** Base64url-encoded uncompressed P-256 public key. */
  publicKey: string;
  /** Subject ("mailto:admin@example.com" or "https://example.com"). */
  subject: string;
}

function loadVapid(): VapidConfig | null {
  const pem = process.env['AW_VAPID_PRIVATE_KEY'];
  const pub = process.env['AW_VAPID_PUBLIC_KEY'];
  const subject = process.env['AW_VAPID_SUBJECT'];
  if (typeof pem !== 'string' || pem.length === 0) return null;
  if (typeof pub !== 'string' || pub.length === 0) return null;
  if (typeof subject !== 'string' || subject.length === 0) return null;
  try {
    const keyObj = createPrivateKey({ key: pem, format: 'pem' });
    return { privateKey: keyObj, publicKey: pub, subject };
  } catch {
    return null;
  }
}

const encoder = new TextEncoder();

/**
 * RFC 8188 aesgcm encryption, as specified by RFC 8291 §3.
 * Returns the request body: header (salt || rs || idlen || keyid)
 * followed by AES-128-GCM(ciphertext || authTag).
 */
function encryptPushPayload(
  recipientPubB64: string,
  authB64: string,
  payload: Uint8Array,
): Buffer {
  // Ephemeral P-256 keypair for ECDH-ES.
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const localPub = ecdh.getPublicKey(); // uncompressed 65 bytes
  const recipientPub = Buffer.from(recipientPubB64, 'base64url');
  const authSecret = Buffer.from(authB64, 'base64url');
  const ecdhSecret = ecdh.computeSecret(recipientPub);

  // RFC 8291 §3.2 — key derivation.
  //   prk     = HMAC-SHA-256(auth_secret, ecdh_secret)
  //   key_info = "WebPush: info\x00" || ua_public || as_public
  //   IKM     = HKDF-Expand(prk, key_info, 32)
  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\x00', 'utf8'),
    recipientPub,
    localPub,
  ]);
  const ikm = Buffer.from(hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32));

  //   cek_info  = "Content-Encoding: aes128gcm\x00" → cek  (16 bytes)
  //   nonce_info = "Content-Encoding: nonce\x00"    → nonce (12 bytes)
  const cek = hkdfSync(
    'sha256',
    ikm,
    Buffer.alloc(0),
    Buffer.from('Content-Encoding: aes128gcm\x00', 'utf8'),
    16,
  );
  const nonce = hkdfSync(
    'sha256',
    ikm,
    Buffer.alloc(0),
    Buffer.from('Content-Encoding: nonce\x00', 'utf8'),
    12,
  );

  const salt = randomBytes(16);
  const rs = 4096;

  // RFC 8188 record: 2-byte big-endian data length (excluding the
  // length field itself) followed by the data. Single record, no
  // extra padding.
  const padded = Buffer.allocUnsafe(2 + payload.length);
  padded.writeUInt16BE(payload.length, 0);
  Buffer.from(payload).copy(padded, 2);

  // aes128gcm header: salt(16) || rs(4) || idlen(1) || keyid.
  const rsBuf = Buffer.allocUnsafe(4);
  rsBuf.writeUInt32BE(rs, 0);
  const header = Buffer.concat([
    salt,
    rsBuf,
    Buffer.from([localPub.length]),
    localPub,
  ]);

  const cipher = createCipheriv('aes-128-gcm', Buffer.from(cek), Buffer.from(nonce));
  const ciphertext = Buffer.concat([cipher.update(padded), cipher.final()]);
  const tag = cipher.getAuthTag();

  return Buffer.concat([header, ciphertext, tag]);
}

/** Mint a VAPID JWT (ES256). Returns the `vapid t=..., k=...` header value. */
function mintVapidHeader(
  cfg: VapidConfig,
  audience: string,
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { typ: 'JWT', alg: 'ES256' };
  const claims = {
    aud: audience,
    exp: now + 12 * 3600,
    sub: cfg.subject,
  };
  const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o), 'utf8').toString('base64url');
  const signingInput = `${b64(header)}.${b64(claims)}`;
  const signer = createSign('SHA256');
  signer.update(signingInput);
  signer.end();
  const derSig = signer.sign({
    key: cfg.privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${signingInput}.${derSig.toString('base64url')}, k=${cfg.publicKey}`;
}

/** Send a single Web Push. Resolves to the result; never throws. */
export async function sendWebPush(
  _peerId: PeerId,
  subscription: WebPushSubscription,
  payload: WebPushPayload,
  _env: unknown,
): Promise<WebPushResult> {
  const cfg = loadVapid();
  if (cfg === null) {
    return { ok: false, reason: 'not_configured' };
  }
  if (typeof subscription.endpoint !== 'string' || subscription.endpoint.length === 0) {
    return { ok: false, reason: 'missing_endpoint' };
  }
  if (
    typeof subscription.keys.p256dh !== 'string' ||
    subscription.keys.p256dh.length === 0 ||
    typeof subscription.keys.auth !== 'string' ||
    subscription.keys.auth.length === 0
  ) {
    return { ok: false, reason: 'missing_keys' };
  }

  const bodyBytes = encoder.encode(
    JSON.stringify({
      title: payload.title,
      body: payload.body,
      ...(payload.data !== undefined ? { data: payload.data } : {}),
    }),
  );

  let encrypted: Buffer;
  try {
    encrypted = encryptPushPayload(subscription.keys.p256dh, subscription.keys.auth, bodyBytes);
  } catch (err) {
    return { ok: false, reason: `encrypt: ${(err as Error).message}` };
  }

  // VAPID JWT auth header.
  const endpointUrl = new URL(subscription.endpoint);
  const audience = `${endpointUrl.protocol}//${endpointUrl.host}`;
  let authHeader: string;
  try {
    authHeader = mintVapidHeader(cfg, audience);
  } catch (err) {
    return { ok: false, reason: `vapid: ${(err as Error).message}` };
  }

  const ttl = payload.ttl ?? 86400;

  // POST to the endpoint.
  return new Promise<WebPushResult>((resolve) => {
    const req = httpRequest(
      {
        host: endpointUrl.hostname,
        port: 443,
        method: 'POST',
        path: endpointUrl.pathname + endpointUrl.search,
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': encrypted.byteLength,
          'content-encoding': 'aes128gcm',
          ttl: String(ttl),
          authorization: authHeader,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode === 201 || res.statusCode === 200 || res.statusCode === 202) {
            resolve({ ok: true, status: res.statusCode ?? 0 });
          } else {
            resolve({
              ok: false,
              status: res.statusCode ?? 0,
              reason: `http_${res.statusCode}`,
            });
          }
        });
      },
    );
    req.on('error', (err: Error) => {
      resolve({ ok: false, reason: `network: ${err.message}` });
    });
    req.write(encrypted);
    req.end();
  });
}