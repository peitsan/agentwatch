// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.3
// Unit tests for PairingManager. v0.1 α: persistence path works on a
// tmp dir; initiate()/confirm() are documented as TODO.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PairingManager } from '../../src/crypto/pairing.js';
import type { PersistedPeer } from '../../src/shared/protocol.js';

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

  it('initiate() throws in v0.1 α', () => {
    expect(() =>
      mgr.initiate({
        peer_id: 'x',
        device_name: 'd',
        os: 'web',
        pub_x25519: 'AA',
        pub_ed25519: 'BB',
        protocol_version: 1,
      }),
    ).toThrow(/not implemented in v0\.1 α/);
  });

  it('confirm() throws in v0.1 α', async () => {
    await expect(mgr.confirm('p', '123456', 'sig')).rejects.toThrow(
      /not implemented in v0\.1 α/,
    );
  });

  it.todo('generate a 6-digit SAS derived from the ECDH shared secret (v0.2 β)');
  it.todo('reject confirm() when SAS does not match (MITM defence) (v0.2 β)');
});
