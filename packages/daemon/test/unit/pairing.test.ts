// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.3
// Unit tests for PairingManager. v0.1 α: persistence path works on a
// tmp dir; initiate()/confirm() are documented as TODO.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PairingManager, type PairConfirmPayload } from '../../src/crypto/pairing.js';
import {
  canonicalJson,
  generateEd25519KeyPair,
  signEd25519,
} from '../../src/crypto/crypto-engine.js';
import type { PersistedPeer } from '../../src/shared/protocol.js';

/** Base64url (no padding) decode. */
function base64UrlDecode(s: string): Uint8Array {
  const b64 = s.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** Base64url (no padding) encode. */
function base64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

describe('crypto/pairing — v0.1 α surface', () => {
  let workDir: string;
  let mgr: PairingManager;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'agentwatch-pair-'));
    mgr = new PairingManager({ configDir: workDir });
  });

  afterEach(async () => {
    await mgr.dispose();
    await rm(workDir, { recursive: true, force: true });
  });

  it('persists and reloads a peer record', async () => {
    const peer: PersistedPeer = {
      peer_id: '01J0TEST0000000000000000A0',
      device_name: 'Paxon iPhone',
      os: 'ios',
      pub_x25519: 'AAAA',
      pub_ed25519: 'BBBB',
      paired_at: 1_700_000_000_000,
      last_seen_at: 1_700_000_000_000,
    };
    await mgr.persistToConfig(peer);
    const loaded = await mgr.loadFromConfig(peer.peer_id);
    expect(loaded).toEqual(peer);
  });

  it('returns null for an unknown peer id', async () => {
    const loaded = await mgr.loadFromConfig('not-a-real-peer');
    expect(loaded).toBeNull();
  });

  it('initiate() produces a QR payload + 6-digit SAS', () => {
    const r = mgr.initiate('ws://localhost:8787');
    expect(r.pair_id).toMatch(/^pair_[0-9a-f]{16}$/);
    expect(r.sas).toMatch(/^\d{6}$/);
    expect(r.qrPayload).toMatch(/^agentwatch:\/\/pair\?p=/);
    // base64url payload decodes to JSON with daemon_ecdh_pub etc.
    const b64 = r.qrPayload.split('p=')[1]!;
    const raw = base64UrlDecode(b64);
    const parsed = JSON.parse(new TextDecoder().decode(raw));
    expect(parsed.relay).toBe('ws://localhost:8787');
    expect(parsed.daemon_ecdh_pub).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parsed.daemon_ed25519_pub).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parsed.nonce).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parsed.pair_id).toBe(r.pair_id);
    // stabilising: same material cannot be reproduced, but the SAS changes
    // across runs because the key pair is fresh.
    const r2 = mgr.initiate('ws://localhost:8787');
    expect(r2.sas).not.toBe(r.sas);
  });

  it('confirm() persists a peer after a valid companion signature', async () => {
    const init = mgr.initiate('ws://localhost:8787');
    // Companion generates its own Ed25519 key and signs the canonical payload.
    const ed = generateEd25519KeyPair();
    const companionPeerId = 'companion-test-0001';
    const companionEcdhPub = 'c0mpan10n_ecdh_pub';
    const msg = canonicalJson({
      pair_id: init.qrJson.pair_id,
      companion_peer_id: companionPeerId,
      companion_ecdh_pub: companionEcdhPub,
      companion_ed25519_pub: base64Url(ed.publicKey),
      nonce: init.qrJson.nonce,
    });
    const sig = signEd25519(new TextEncoder().encode(msg), ed.secretKey);

    const payload: PairConfirmPayload = {
      kind: 'pair_confirm',
      pair_id: init.qrJson.pair_id,
      companion_peer_id: companionPeerId,
      companion_ecdh_pub: companionEcdhPub,
      companion_ed25519_pub: base64Url(ed.publicKey),
      nonce: init.qrJson.nonce,
      sas: init.sas,
      sig: base64Url(sig),
    };

    const peer = await mgr.confirm(payload);
    expect(peer.peer_id).toBe(companionPeerId);
    expect(peer.pub_ed25519).toBe(base64Url(ed.publicKey));
    // Persisted on disk.
    const loaded = await mgr.loadFromConfig(companionPeerId);
    expect(loaded).not.toBeNull();
    expect(loaded!.peer_id).toBe(companionPeerId);
    // Session consumed.
    expect(mgr.currentPairing()).toBeNull();
  });

  it('confirm() rejects a mismatched SAS (MITM defence)', async () => {
    const init = mgr.initiate('ws://localhost:8787');
    const ed = generateEd25519KeyPair();
    const companionPeerId = 'companion-test-bad-sas';
    const msg = canonicalJson({
      pair_id: init.qrJson.pair_id,
      companion_peer_id: companionPeerId,
      companion_ecdh_pub: 'x',
      companion_ed25519_pub: base64Url(ed.publicKey),
      nonce: init.qrJson.nonce,
    });
    const sig = signEd25519(new TextEncoder().encode(msg), ed.secretKey);
    await expect(
      mgr.confirm({
        kind: 'pair_confirm',
        pair_id: init.qrJson.pair_id,
        companion_peer_id: companionPeerId,
        companion_ecdh_pub: 'x',
        companion_ed25519_pub: base64Url(ed.publicKey),
        nonce: init.qrJson.nonce,
        sas: '000000', // wrong — should be init.sas
        sig: base64Url(sig),
      } as PairConfirmPayload),
    ).rejects.toThrow(/SAS mismatch/);
  });

  it('confirm() rejects a stale nonce (foreign QR)', async () => {
    const init = mgr.initiate('ws://localhost:8787');
    const ed = generateEd25519KeyPair();
    const msg = canonicalJson({
      pair_id: init.qrJson.pair_id,
      companion_peer_id: 'companion-test-stale',
      companion_ecdh_pub: 'x',
      companion_ed25519_pub: base64Url(ed.publicKey),
      nonce: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    });
    const sig = signEd25519(new TextEncoder().encode(msg), ed.secretKey);
    await expect(
      mgr.confirm({
        kind: 'pair_confirm',
        pair_id: init.qrJson.pair_id,
        companion_peer_id: 'companion-test-stale',
        companion_ecdh_pub: 'x',
        companion_ed25519_pub: base64Url(ed.publicKey),
        nonce: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        sas: init.sas,
        sig: base64Url(sig),
      } as PairConfirmPayload),
    ).rejects.toThrow(/nonce mismatch/);
  });

  it('confirm() rejects an invalid signature', async () => {
    const init = mgr.initiate('ws://localhost:8787');
    await expect(
      mgr.confirm({
        kind: 'pair_confirm',
        pair_id: init.qrJson.pair_id,
        companion_peer_id: 'companion-test-badsig',
        companion_ecdh_pub: 'x',
        companion_ed25519_pub: 'AAAA', // not a real pub key → verify fails
        nonce: init.qrJson.nonce,
        sas: init.sas,
        sig: 'AAAA',
      } as PairConfirmPayload),
    ).rejects.toThrow();
  });

  it('confirm() rejects a pair_id that does not match the active session', async () => {
    const init = mgr.initiate('ws://localhost:8787');
    await expect(
      mgr.confirm({
        kind: 'pair_confirm',
        pair_id: 'pair_ffffffffffffffff', // wrong
        companion_peer_id: 'x',
        companion_ecdh_pub: 'x',
        companion_ed25519_pub: 'x',
        nonce: init.qrJson.nonce,
        sas: init.sas,
        sig: 'x',
      } as PairConfirmPayload),
    ).rejects.toThrow(/pair_id does not match/);
  });
});
