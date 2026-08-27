// AgentWatch daemon — v0.2 β — see RFC 001 §4.5
// Unit tests for the decision-signature layer: companion signs a
// canonical-JSON envelope; daemon verifies Ed25519 + replay + clock.

import { beforeEach, describe, expect, it } from 'vitest';

import {
  decisionMessage,
  fromBase64Url,
  makeSignedDecision,
  signDecision,
  verifyDecision,
  _resetNonceLRU,
} from '../../src/crypto/decision-sig.js';
import { generateEd25519KeyPair } from '../../src/crypto/crypto-engine.js';

describe('crypto/decision-sig — real implementation (v0.2 β)', () => {
  beforeEach(() => {
    _resetNonceLRU();
  });

  it('makeSignedDecision round-trips through verifyDecision (ok)', () => {
    const kp = generateEd25519KeyPair();
    const body = makeSignedDecision({
      decision: 'allow',
      requestId: 'req-1',
      nonce: 'n-abc',
      deviceId: 'dev-1',
      secretKey: kp.secretKey,
    });
    const sig = fromBase64Url(body.sig);
    const res = verifyDecision(body, sig, kp.publicKey);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.body.decision).toBe('allow');
  });

  it('rejects a signature from the wrong key (bad_signature)', () => {
    const signer = generateEd25519KeyPair();
    const other = generateEd25519KeyPair();
    const body = makeSignedDecision({
      decision: 'allow',
      requestId: 'req-1',
      nonce: 'n-abc',
      deviceId: 'dev-1',
      secretKey: signer.secretKey,
    });
    const sig = fromBase64Url(body.sig);
    // Verify with a DIFFERENT public key → must fail.
    const res = verifyDecision(body, sig, other.publicKey);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('bad_signature');
  });

  it('rejects a replayed nonce (replay)', () => {
    const kp = generateEd25519KeyPair();
    const body = makeSignedDecision({
      decision: 'allow',
      requestId: 'req-1',
      nonce: 'n-replay',
      deviceId: 'dev-1',
      secretKey: kp.secretKey,
    });
    const sig = fromBase64Url(body.sig);
    expect(verifyDecision(body, sig, kp.publicKey).ok).toBe(true);
    // Same nonce → replay.
    const res = verifyDecision(body, sig, kp.publicKey);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('replay');
  });

  it('rejects a stale timestamp (stale_ts)', () => {
    const kp = generateEd25519KeyPair();
    const body = makeSignedDecision({
      decision: 'allow',
      requestId: 'req-1',
      nonce: 'n-stale',
      deviceId: 'dev-1',
      secretKey: kp.secretKey,
      ts: Date.now() - 10 * 60 * 1000, // 10 min ago > 5 min tolerance
    });
    const sig = fromBase64Url(body.sig);
    const res = verifyDecision(body, sig, kp.publicKey);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('stale_ts');
  });

  it('rejects a far-future timestamp (ts_too_far_future)', () => {
    const kp = generateEd25519KeyPair();
    const body = makeSignedDecision({
      decision: 'allow',
      requestId: 'req-1',
      nonce: 'n-future',
      deviceId: 'dev-1',
      secretKey: kp.secretKey,
      ts: Date.now() + 10 * 60 * 1000, // 10 min ahead > 5 min tolerance
    });
    const sig = fromBase64Url(body.sig);
    const res = verifyDecision(body, sig, kp.publicKey);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('ts_too_far_future');
  });

  it('rejects a malformed body (malformed)', () => {
    const kp = generateEd25519KeyPair();
    const sig = fromBase64Url(
      makeSignedDecision({
        decision: 'allow',
        requestId: 'req-1',
        nonce: 'n-x',
        deviceId: 'dev-1',
        secretKey: kp.secretKey,
      }).sig,
    );
    const bad = {
      kind: 'approval_response' as const,
      decision: 'allow' as const,
      // missing request_id → malformed
      nonce: 'n-x',
      ts: Date.now(),
      device_id: 'dev-1',
      sig: '',
    } as unknown as Parameters<typeof verifyDecision>[0];
    const res = verifyDecision(bad, sig, kp.publicKey);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('malformed');
  });

  it('decisionMessage canonicalises and drops sig/note/kind', () => {
    const kp = generateEd25519KeyPair();
    const body = makeSignedDecision({
      decision: 'deny',
      requestId: 'req-2',
      nonce: 'n-canon',
      deviceId: 'dev-2',
      secretKey: kp.secretKey,
      note: 'because reasons',
    });
    const msg1 = decisionMessage(body);
    // Dropping note/sig/kind must yield the identical signable bytes.
    const reordered = {
      device_id: body.device_id,
      ts: body.ts,
      nonce: body.nonce,
      decision: body.decision,
      request_id: body.request_id,
    };
    const msg2 = decisionMessage(reordered as typeof body);
    expect(new TextDecoder().decode(msg1)).toBe(new TextDecoder().decode(msg2));
  });

  it('signDecision produces a 64-byte signature', () => {
    const kp = generateEd25519KeyPair();
    const body = makeSignedDecision({
      decision: 'allow',
      requestId: 'req-3',
      nonce: 'n-sig',
      deviceId: 'dev-3',
      secretKey: kp.secretKey,
    });
    const sig = fromBase64Url(body.sig);
    expect(sig.length).toBe(64);
    // Deterministic: signing the same body twice gives the same bytes.
    const again = signDecision(body, kp.secretKey);
    expect(again).toEqual(sig);
  });
});
