// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.3
// Unit tests for PairingManager. v0.1 α: persistence path works on a
// tmp dir; initiate()/confirm() are documented as TODO.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PairingManager } from '../../src/crypto/pairing.js';
import type { PersistedPeer } from '../../src/shared/protocol.js';

/** Base64url (no padding) decode. */
function base64UrlDecode(s: string): Uint8Array {
  const b64 = s.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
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

  it('confirm() throws in v0.2 β', async () => {
    await expect(mgr.confirm('p', '123456', 'sig')).rejects.toThrow(
      /not implemented in v0\.2 β/,
    );
  });

  it.todo('generate a 6-digit SAS derived from the ECDH shared secret (v0.2 β)');
  it.todo('reject confirm() when SAS does not match (MITM defence) (v0.2 β)');
});
