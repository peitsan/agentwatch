// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §3.1, §6.1 (LAN mode)
// Bonjour / mDNS broadcast of `_agentwatch._tcp` so Companion clients on
// the same WiFi can discover the daemon without going through a Relay.
//
// v0.1 α STATUS: typed stub. Real impl in v0.2 β uses `bonjour-service`
// (npm) or platform-specific mDNS.

import { EventEmitter } from 'node:events';

import type { PeerHello } from '../shared/protocol.js';

export interface LanServerOptions {
  readonly configDir: string;
  readonly port: number;
  readonly peerId: string;
}

export interface LanAdvertisement {
  readonly name: string;
  readonly port: number;
  readonly txt: Readonly<Record<string, string>>;
}

/** v0.1 α stub. */
export class LanServer extends EventEmitter {
  readonly configDir: string;
  readonly port: number;
  readonly peerId: string;

  private advertising = false;

  constructor(opts: Partial<LanServerOptions> & { configDir: string }) {
    super({ captureRejections: true });
    this.configDir = opts.configDir;
    this.port = opts.port ?? 443;
    this.peerId = opts.peerId ?? 'unpaired-daemon';
  }

  /** Build the TXT-record payload (peer id + protocol version). */
  advertisement(): LanAdvertisement {
    return {
      name: `agentwatch-${this.peerId}`,
      port: this.port,
      txt: {
        peer_id: this.peerId,
        proto: '1',
        // Public keys are fetched via the LAN TCP channel, not broadcast.
      },
    };
  }

  /** Start advertising on `_agentwatch._tcp`. */
  async start(): Promise<void> {
    if (this.advertising) return;
    // TODO(v0.2): bonjour.publish({ name, type: 'agentwatch', port, txt })
    this.advertising = true;
    this.emit('started', this.advertisement());
  }

  /** Stop advertising; reverses side effects on dispose. */
  async stop(): Promise<void> {
    if (!this.advertising) return;
    // TODO(v0.2): bonjour.unpublishAll()
    this.advertising = false;
    this.emit('stopped');
  }

  /** Handle an inbound `PeerHello` from a Companion on the same LAN. */
  onPeerHello(_hello: PeerHello): void {
    // TODO(v0.2): validate + emit('peer:hello', hello)
  }

  async dispose(): Promise<void> {
    await this.stop();
    this.removeAllListeners();
  }
}
