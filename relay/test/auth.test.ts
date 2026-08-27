// AgentWatch relay — v0.2 β — see RFC 001 §6.1
// Unit tests for the auth layer: mTLS fingerprint verification and
// constant-time API key comparison.

import { describe, expect, it } from 'vitest';

import { verifyMtls, type MtlsOptions } from '../src/auth/mtls.js';
import { extractBearer, requireApiKey, verifyApiKey } from '../src/auth/api-key.js';

function mkRequest(headers: Record<string, string>): Request {
  return new Request('http://relay.local/ws', { headers });
}

describe('auth/mtls — fingerprint verification (v0.2 beta)', () => {
  const base: MtlsOptions = { mode: 'optional' };

  it('disabled mode always accepts', () => {
    const r = verifyMtls(mkRequest({}), { mode: 'disabled' });
    expect(r.ok).toBe(true);
    expect(r.context.fingerprint).toBeNull();
  });

  it('optional mode accepts a valid fingerprint', () => {
    const r = verifyMtls(mkRequest({ 'Cf-Client-Cert-Digest': 'abc123' }), base);
    expect(r.ok).toBe(true);
    expect(r.context.fingerprint).toBe('abc123');
  });

  it('optional mode accepts a missing cert', () => {
    const r = verifyMtls(mkRequest({}), base);
    expect(r.ok).toBe(true);
  });

  it('required mode rejects a missing cert', () => {
    const r = verifyMtls(mkRequest({}), { mode: 'required' });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/no client cert/);
  });

  it('required mode rejects a fingerprint not in the allowlist', () => {
    const r = verifyMtls(mkRequest({ 'Cf-Client-Cert-Digest': 'zzz' }), {
      mode: 'required',
      allowlist: new Set(['abc123']),
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/allowlist/);
  });

  it('required mode accepts a fingerprint in the allowlist', () => {
    const r = verifyMtls(mkRequest({ 'Cf-Client-Cert-Digest': 'abc123' }), {
      mode: 'required',
      allowlist: new Set(['abc123']),
    });
    expect(r.ok).toBe(true);
  });

  it('reads the nginx ssl_client_fingerprint header too', () => {
    const r = verifyMtls(mkRequest({ 'X-SSL-Client-Fingerprint': 'nginx-fp' }), {
      mode: 'required',
    });
    expect(r.ok).toBe(true);
    expect(r.context.fingerprint).toBe('nginx-fp');
  });
});

describe('auth/api-key — constant-time comparison (v0.2 beta)', () => {
  it('no key configured → allowed (dev mode)', () => {
    const r = verifyApiKey('anything', undefined);
    expect(r.ok).toBe(true);
  });

  it('correct token passes', () => {
    const r = verifyApiKey('secret-123', 'secret-123');
    expect(r.ok).toBe(true);
  });

  it('wrong token fails', () => {
    const r = verifyApiKey('secret-124', 'secret-123');
    expect(r.ok).toBe(false);
  });

  it('length mismatch fails fast', () => {
    const r = verifyApiKey('short', 'a-very-long-secret');
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('length_mismatch');
  });

  it('extractBearer pulls the token out of a Bearer header', () => {
    expect(extractBearer(mkRequest({ Authorization: 'Bearer abc.def' }))).toBe('abc.def');
    expect(extractBearer(mkRequest({}))).toBeNull();
  });

  it('requireApiKey allows when no env key is set', () => {
    const env = { AW_RELAY_API_KEY: undefined } as unknown as Env;
    const r = requireApiKey(mkRequest({}), env);
    expect(r.ok).toBe(true);
  });

  it('requireApiKey rejects a missing token when a key is set', () => {
    const env = { AW_RELAY_API_KEY: 'secret' } as unknown as Env;
    const r = requireApiKey(mkRequest({}), env);
    expect(r.ok).toBe(false);
  });

  it('requireApiKey accepts a valid bearer token', () => {
    const env = { AW_RELAY_API_KEY: 'secret' } as unknown as Env;
    const r = requireApiKey(mkRequest({ Authorization: 'Bearer secret' }), env);
    expect(r.ok).toBe(true);
  });
});