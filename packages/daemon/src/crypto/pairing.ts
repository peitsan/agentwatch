// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §4.3
// Pairing flow: daemon generates a QR containing relay_url + pair_id +
// jwt + public keys; companion scans, performs ECDH, signs the daemon
// challenge, displays a 6-digit SAS. The user confirms the SAS matches
// on both sides (MITM defence) and daemon persists peer keys.
//
// v0.1 α STATUS: class shape and persistence paths are real; the crypto
// is stubbed (delegated to crypto-engine.ts). A real `initiate()` will
// not run until v0.2 β.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { PairingResult, PeerHello, PersistedPeer } from '../shared/protocol.js';

export interface PairingManagerOptions {
  readonly configDir: string;
}

export interface PairingInitResult extends PairingResult {
  /** 6-digit SAS to display on the daemon side (RFC 001 §4.3 step 5). */
  readonly sas: string;
  /** Local URL to encode in the QR (companion opens / pair / <pair_id>). */
  readonly qrPayload: string;
}

export class PairingManager {
  private readonly configDir: string;
  private readonly peersDir: string;
  private current: PairingInitResult | null = null;

  constructor(opts: PairingManagerOptions) {
    this.configDir = opts.configDir;
    this.peersDir = join(opts.configDir, 'keys', 'peers');
  }

  // TODO(v0.2): generate X25519 + Ed25519 key pair (crypto-engine.ts),
  // mint a short-lived JWT, build the QR payload, return the SAS derived
  // from `HKDF(ECDH(daemon_priv, companion_pub), "agentwatch-pair-v1", 32)`.
  initiate(_companionHello: PeerHello): PairingInitResult {
    throw new Error('PairingManager.initiate: not implemented in v0.1 α (see RFC 001 §4.3)');
  }

  // TODO(v0.2): verify companion's Ed25519 signature over the daemon
  // challenge, compare user-confirmed SAS, persist peer keys.
  async confirm(
    _pairId: string,
    _sas: string,
    _companionSig: string,
  ): Promise<PersistedPeer> {
    throw new Error('PairingManager.confirm: not implemented in v0.1 α (see RFC 001 §4.3)');
  }

  /** Write {@link PersistedPeer} to keys/peers/<peer_id>.json (mode 0600). */
  async persistToConfig(peer: PersistedPeer): Promise<void> {
    const path = join(this.peersDir, `${peer.peer_id}.json`);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(peer, null, 2), { mode: 0o600 });
  }

  /** Read {@link PersistedPeer} from keys/peers/<peer_id>.json. */
  async loadFromConfig(peerId: string): Promise<PersistedPeer | null> {
    const path = join(this.peersDir, `${peerId}.json`);
    try {
      const raw = await readFile(path, 'utf8');
      return JSON.parse(raw) as PersistedPeer;
    } catch {
      return null;
    }
  }

  /** Currently-in-progress pairing (cleared on confirm / timeout). */
  currentPairing(): PairingInitResult | null {
    return this.current;
  }

  async dispose(): Promise<void> {
    this.current = null;
  }
}
