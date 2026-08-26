// AgentWatch relay — v0.1 α scaffold — see RFC 001 §6
//
// Session registry unit tests. v0.1 α exercises the in-process implementation;
// the KV / D1 ports get their own tests once bindings are wired.

import { describe, it, expect, beforeEach } from 'vitest';
import { InMemorySessionRegistry } from '../src/core/session-registry.js';
import type { PeerInfo } from '../src/types.js';

function info(peerId: string, kind: PeerInfo['kind']): PeerInfo {
  return { peerId, publicKey: `pk-${peerId}`, kind, lastSeen: Date.now() };
}

describe('InMemorySessionRegistry', () => {
  let registry: InMemorySessionRegistry;

  beforeEach(() => {
    registry = new InMemorySessionRegistry();
  });

  it('round-trips a peer through register + lookup', async () => {
    await registry.register('a', info('a', 'daemon'));
    const got = await registry.lookup('a');
    expect(got?.peerId).toBe('a');
    expect(got?.kind).toBe('daemon');
  });

  it('returns null for an unknown peer', async () => {
    const got = await registry.lookup('nope');
    expect(got).toBeNull();
  });

  it('removes a peer on unregister', async () => {
    await registry.register('b', info('b', 'companion'));
    await registry.unregister('b');
    const got = await registry.lookup('b');
    expect(got).toBeNull();
  });

  it('lists every registered peer', async () => {
    await registry.register('d1', info('d1', 'daemon'));
    await registry.register('c1', info('c1', 'companion'));
    await registry.register('c2', info('c2', 'companion'));
    const all = await registry.listAll();
    expect(all.map((p) => p.peerId).sort()).toEqual(['c1', 'c2', 'd1']);
  });

  it('overwrites an existing entry when re-registered', async () => {
    await registry.register('x', { ...info('x', 'daemon'), publicKey: 'old' });
    await registry.register('x', { ...info('x', 'daemon'), publicKey: 'new' });
    const got = await registry.lookup('x');
    expect(got?.publicKey).toBe('new');
  });
});
