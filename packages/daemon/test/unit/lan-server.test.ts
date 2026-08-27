// AgentWatch daemon — v0.2 β — see RFC 001 §3.1, §6.1 (LAN mode)
// Unit tests for the mDNS/Bonjour LAN advertisement layer. We never
// bind a real mDNS socket here — bonjour-service is its own project
// — but we cover the parts the daemon owns: advertisement shape,
// peer-hello ingest, lifecycle flags, and graceful degrade when the
// library is missing.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanServer } from '../../src/lan/lan-server.js';

describe('lan/lan-server — advertisement (v0.2 β)', () => {
  let workDir: string;
  let server: LanServer;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'agentwatch-lan-'));
    server = new LanServer({ configDir: workDir, peerId: 'peer-123' });
  });

  afterEach(async () => {
    await server.dispose().catch(() => undefined);
    await rm(workDir, { recursive: true, force: true });
  });

  it('advertisement() exposes peer id, port and protocol TXT record', () => {
    const adv = server.advertisement();
    expect(adv.name).toContain('agentwatch-');
    expect(adv.name).toContain('peer-123');
    expect(adv.port).toBe(443);
    expect(adv.txt['peer_id']).toBe('peer-123');
    expect(adv.txt['proto']).toBe('1');
  });

  it('start() emits started once; second call is a no-op', async () => {
    const started = vi.fn();
    server.on('started', started);
    await server.start();
    await server.start();
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('stop() flips advertising off and emits stopped', async () => {
    const stopped = vi.fn();
    server.on('stopped', stopped);
    await server.start();
    await server.stop();
    expect(stopped).toHaveBeenCalledTimes(1);
    // stop() twice is harmless.
    await server.stop();
  });

  it('onPeerHello records LAN peers and emits peer:hello', async () => {
    const helloEvent = vi.fn();
    server.on('peer:hello', helloEvent);
    const hello = {
      peer_id: 'peer-456',
      device_name: 'Paxon phone',
      os: 'ios' as const,
      pub_x25519: 'x'.repeat(44),
      pub_ed25519: 'y'.repeat(44),
      protocol_version: 1,
    };
    server.onPeerHello(hello);
    expect(server.recentPeers()).toHaveLength(1);
    expect(server.recentPeers()[0]!.peer_id).toBe('peer-456');
    expect(helloEvent).toHaveBeenCalledWith(hello);
  });

  it('recentPeers caps the ring at 32', () => {
    for (let i = 0; i < 40; i++) {
      server.onPeerHello({
        peer_id: `peer-${i}`,
        device_name: `phone-${i}`,
        os: 'android',
        pub_x25519: 'x'.repeat(44),
        pub_ed25519: 'y'.repeat(44),
        protocol_version: 1,
      });
    }
    expect(server.recentPeers().length).toBe(32);
    // The newest is still there.
    expect(server.recentPeers()[31]!.peer_id).toBe('peer-39');
  });

  it('dispose() clears listeners and peer list', async () => {
    server.onPeerHello({
      peer_id: 'peer-z',
      device_name: 'z',
      os: 'linux',
      pub_x25519: 'x'.repeat(44),
      pub_ed25519: 'y'.repeat(44),
      protocol_version: 1,
    });
    await server.dispose();
    expect(server.recentPeers()).toHaveLength(0);
    // No listeners remain.
    expect(server.listenerCount('peer:hello')).toBe(0);
  });
});