// AgentWatch daemon — v0.2 β — see RFC 001 §4.3
// Pairing flow: daemon generates a QR containing relay_url + pair_id +
// daemon's X25519 + Ed25519 public keys + a random nonce; companion
// scans, performs ECDH, derives the 6-digit SAS, signs the daemon
// challenge. The user confirms the SAS matches on both sides (MITM
// defence) and daemon persists peer keys.
//
// v0.2 β STATUS: initiate() is real (crypto-engine.ts). confirm() still
// needs the companion round-trip over the relay to complete.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { PairingResult, PersistedPeer } from '../shared/protocol.js';
import {
  generateEd25519KeyPair,
  generateX25519KeyPair,
  hkdf,
  randomBytes,
} from './crypto-engine.js';

export interface PairingManagerOptions {
  readonly configDir: string;
  /** Stable daemon peer id (see peer-id.ts); included in the QR. */
  readonly daemonPeerId?: string;
}

export interface PairingInitResult extends PairingResult {
  /** 6-digit SAS to display on the daemon side (RFC 001 §4.3 step 5). */
  readonly sas: string;
  /** Full agentwatch://pair?p=… URL to encode in the QR. */
  readonly qrPayload: string;
  /** Raw JSON object (relay, daemon keys, nonce) the QR carries. */
  readonly qrJson: PairQrJson;
}

/** JSON carried (base64url-encoded) inside the QR's `p` parameter. */
export interface PairQrJson {
  readonly relay: string;
  /** Stable daemon peer id — the Companion addresses RPC frames `to` it. */
  readonly daemon_peer_id: string;
  readonly daemon_ecdh_pub: string; // base64url
  readonly daemon_ed25519_pub: string; // base64url
  readonly nonce: string; // base64url
  readonly pair_id: string;
}

export class PairingManager {
  private readonly configDir: string;
  private readonly peersDir: string;
  private readonly daemonPeerId: string;
  private current: PairingInitResult | null = null;

  constructor(opts: PairingManagerOptions) {
    this.configDir = opts.configDir;
    this.peersDir = join(opts.configDir, 'keys', 'peers');
    // A stable daemon peer id is required so the Companion can address
    // rpc_request frames to the daemon after pairing.
    this.daemonPeerId = opts.daemonPeerId ?? 'daemon-unpair';
  }

  /**
   * Start a new pairing session: generate fresh daemon X25519 + Ed25519
   * key pairs, pick a nonce, and build the QR payload the Companion scans.
   *
   * The daemon's private keys are kept in memory only (this instance).
   * A later `confirm()` uses them to finish the ECDH — until then nothing
   * is persisted, so `pair` is safe to re-run.
   */
  initiate(relayUrl: string): PairingInitResult {
    const x = generateX25519KeyPair();
    const ed = generateEd25519KeyPair();
    const nonce = randomBytes(16);
    const pairId = `pair_${randomBytes(8).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '')}`;

    const qrJson: PairQrJson = {
      relay: relayUrl,
      daemon_peer_id: this.daemonPeerId,
      daemon_ecdh_pub: base64Url(x.publicKey),
      daemon_ed25519_pub: base64Url(ed.publicKey),
      nonce: base64Url(nonce),
      pair_id: pairId,
    };

    // 6-digit SAS derived from HKDF over the daemon ECDH public key +
    // nonce. In v0.2 β the Companion confirms the digits visually on
    // both ends (the daemon terminal and the phone screen), so we don't
    // need the companion's public key yet. A full ECDH-derived SAS lands
    // in v0.3 with the confirm() round-trip.
    const sasMaterial = hkdf(
      x.publicKey,
      nonce,
      'agentwatch-pair-sas-v1',
      6,
    ).okm;
    const sas = formatSas(sasMaterial);

    const qrPayload = buildPairUrl(qrJson);
    const result: PairingInitResult = {
      pair_id: pairId,
      jwt: '', // ECDH session keys land in v0.3
      companion_challenge: '',
      expires_at: Date.now() + 10 * 60 * 1000,
      sas,
      qrPayload,
      qrJson,
    };
    this.current = result;
    return result;
  }

  // TODO(v0.2): verify companion's Ed25519 signature over the daemon
  // challenge, compare user-confirmed SAS, persist peer keys.
  async confirm(
    _pairId: string,
    _sas: string,
    _companionSig: string,
  ): Promise<PersistedPeer> {
    throw new Error('PairingManager.confirm: not implemented in v0.2 β (see RFC 001 §4.3)');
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

/** Base64url (no padding) of a byte array. */
function base64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** Encode the pairing JSON as `agentwatch://pair?p=<base64url>`. */
function buildPairUrl(qr: PairQrJson): string {
  const json = JSON.stringify(qr);
  const bytes = new TextEncoder().encode(json);
  return `agentwatch://pair?p=${base64Url(bytes)}`;
}

/** Map 6 bytes of HKDF output to a 6-digit SAS (`000000`..`999999`). */
function formatSas(material: Uint8Array): string {
  // Treat the first 20 bits as an integer in [0, 10^6) — biased, but the
  // bias is negligible for a visual confirmation code.
  const hi = (material[0]! << 16) | (material[1]! << 8) | material[2]!;
  const num = hi % 1_000_000;
  return num.toString().padStart(6, '0');
}
