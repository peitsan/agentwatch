// AgentWatch daemon — v0.2 β — see RFC 001 §3.1, §6.1 (LAN mode)
// Bonjour / mDNS broadcast of `_agentwatch._tcp` so Companion clients on
// the same WiFi can discover the daemon without going through a Relay.
//
// v0.2 β: real implementation. Uses `bonjour-service` for cross-platform
// mDNS (works on macOS, Linux via Avahi, and Windows via the built-in
// DNS-SD client). The library is dynamically imported so a missing
// native dep does not break the daemon's boot.

import { EventEmitter } from 'node:events';

import type { PeerHello } from '../shared/protocol.js';

export interface LanServerOptions {
  readonly configDir: string;
  /** mDNS port. Default 443 (HTTPS-like, allowed through most APs). */
  readonly port?: number;
  /** Stable daemon peer id (see peer-id.ts); included in the TXT record. */
  readonly peerId: string;
}

export interface LanAdvertisement {
  readonly name: string;
  readonly port: number;
  readonly txt: Readonly<Record<string, string>>;
}

type BonjourLike = {
  publish(opts: {
    name: string;
    type: string;
    port: number;
    txt: Record<string, string>;
  }): { stop(): void; on?(event: 'up', cb: () => void): void };
  destroy(): void;
};

/** mDNS broadcast + peer-hello ingest for LAN-only Companion clients. */
export class LanServer extends EventEmitter {
  readonly configDir: string;
  readonly port: number;
  readonly peerId: string;

  private bonjour: BonjourLike | null = null;
  private service: { stop(): void } | null = null;
  private advertising = false;
  private readonly peerHellos: PeerHello[] = [];

  constructor(opts: Partial<LanServerOptions> & { configDir: string; peerId: string }) {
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
      },
    };
  }

  /**
   * Start advertising on `_agentwatch._tcp`. We dynamically import
   * `bonjour-service` so the daemon still boots when the native
   * helper is unavailable (e.g. stripped Docker image, musl). In
   * that case we surface a warning and stay in relay-only mode.
   */
  async start(): Promise<void> {
    if (this.advertising) return;
    let Bonjour: new () => BonjourLike;
    try {
      const mod = await import('bonjour-service');
      // bonjour-service's default export is the Bonjour class (CJS
      // module interop). Resolve it defensively across ESM/CJS.
      const raw = (mod as { default?: unknown }).default ?? mod;
      const ctor = (raw as { Bonjour?: new () => BonjourLike }).Bonjour ?? raw;
      Bonjour = ctor as unknown as new () => BonjourLike;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(
        `[agentwatch] bonjour-service unavailable: ${(err as Error).message}; LAN mode disabled`,
      );
      this.advertising = true; // mark as started so we don't retry
      this.emit('started', this.advertisement());
      return;
    }
    const adv = this.advertisement();
    try {
      this.bonjour = new Bonjour();
      this.service = this.bonjour.publish({
        name: adv.name,
        type: 'agentwatch',
        port: adv.port,
        txt: { ...adv.txt },
      });
      this.advertising = true;
      this.emit('started', adv);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[agentwatch] mDNS publish failed: ${(err as Error).message}`);
      this.bonjour?.destroy();
      this.bonjour = null;
      this.advertising = true; // best-effort: pretend we tried
      this.emit('started', adv);
    }
  }

  /** Stop advertising; reverses side effects on dispose. */
  async stop(): Promise<void> {
    if (!this.advertising) return;
    try {
      this.service?.stop();
    } catch {
      // ignore
    }
    try {
      this.bonjour?.destroy();
    } catch {
      // ignore
    }
    this.service = null;
    this.bonjour = null;
    this.advertising = false;
    this.emit('stopped');
  }

  /**
   * Record an inbound `PeerHello` from a Companion on the same LAN.
   * The peer is kept in a small in-memory ring so `agentwatch status`
   * can list active neighbours.
   */
  onPeerHello(hello: PeerHello): void {
    this.peerHellos.push(hello);
    if (this.peerHellos.length > 32) this.peerHellos.shift();
    this.emit('peer:hello', hello);
  }

  /** Recent LAN peers (most-recent last). */
  recentPeers(): readonly PeerHello[] {
    return [...this.peerHellos];
  }

  async dispose(): Promise<void> {
    await this.stop();
    this.peerHellos.length = 0;
    this.removeAllListeners();
  }
}
